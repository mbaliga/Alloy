import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createTaps } from './taps.js';
import { builtOr } from './export-list.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { viewDirIn, classifyView, dirAngles, shiftInto } from './viewnav.js';
import { toModel, fromModel } from '../../packages/core/src/sides.js';
import { orientBox, tintFor, rotInFile } from '../../packages/core/src/assembly.js';
import { num, VIEWPORT, bedSize } from '../../packages/core/src/tokens.js';
import { colorsFor, nearestPoint, interpolateSurface, sampleVoxel, sliceImage, slicePlane, vectorSegments } from '../../packages/core/src/ext/overlay.js';

// viewport tokens (packages/tokens/theme.json): the two themes and the fixed viewport colours
const vpTheme = (t) => ({ bg: num(t.bg), line: t.line_rgb, glow: t.glow_rgb, edge: num(t.edge), vol: num(t.vol), grey: t.grey });
const THEMES = { dark: vpTheme(VIEWPORT.dark), light: vpTheme(VIEWPORT.light) };
const VC = Object.fromEntries(Object.entries(VIEWPORT.fixed).map(([k, v]) => [k, num(v)]));

// Infinite-feeling grid: lines brighten and "bloom" around the model and dissolve to nothing with distance.
function makeGrid() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uCenter: { value: new THREE.Vector2() }, uR: { value: 40 }, uStep: { value: 1 },
      uLine: { value: new THREE.Vector3(...THEMES.dark.line) }, uGlow: { value: new THREE.Vector3(...THEMES.dark.glow) }, uAmt: { value: 1 }, uFloor: { value: new THREE.Matrix4() }, // the model turned so its way up is z
    },
    vertexShader: 'varying vec2 vP; uniform mat4 uFloor; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = (uFloor * vec4(w.xyz,1.0)).xy; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      varying vec2 vP; uniform vec2 uCenter; uniform float uR, uStep, uAmt; uniform vec3 uLine, uGlow;
      float grid(vec2 p, float s){ vec2 g = p / s; vec2 w = fwidth(g); vec2 a = abs(fract(g - 0.5) - 0.5) / w; float l = 1.0 - min(min(a.x, a.y), 1.0);
        float fade = 1.0 - smoothstep(0.25, 0.9, max(w.x, w.y)); return l * fade; }
      void main(){
        float d = length(vP - uCenter);
        float near = exp(-pow(d / (uR * 0.85), 2.0));            // bloom core
        float far = 1.0 - smoothstep(uR * 0.55, uR * 2.3, d);       // dissolve into nothing
        float minor = grid(vP, uStep), major = grid(vP, uStep * 10.0);
        float l = max(minor * 0.35, major) * far * far;
        vec3 col = mix(uLine, uGlow, near * 0.75);
        float a = (l * (0.16 + 0.6 * near) + near * near * 0.12) * uAmt;
        if (a < 0.003) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.renderOrder = -1;
  return m;
}

export function createView(el, cb) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.localClippingEnabled = true;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
  const persp = new THREE.PerspectiveCamera(35, 1, 0.5, 8000);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -8000, 8000);
  let cam = persp;
  persp.up.set(0, 0, 1); ortho.up.set(0, 0, 1);
  persp.position.set(90, -120, 90);
  const controls = new OrbitControls(persp, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.12;

  let theme = THEMES.dark;
  scene.fog = new THREE.Fog(theme.bg, 200, 900);
  const sky = new THREE.HemisphereLight(VC.sky_light, VC.ground_light, 1.15); scene.add(sky);
  const key = new THREE.DirectionalLight(0xffffff, 1.25); key.position.set(60, -80, 140); scene.add(key);
  const fill = new THREE.DirectionalLight(VC.fill_light, 0.45); fill.position.set(-90, 70, 30); scene.add(fill);

  const floor = new THREE.Group(); scene.add(floor); // the ground and the print bed, turned with the way up
  const grid = makeGrid(); floor.add(grid);
  const volGroup = new THREE.Group(); floor.add(volGroup);
  const modelGroup = new THREE.Group(); scene.add(modelGroup);
  const markGroup = new THREE.Group(); scene.add(markGroup);
  const hoverGroup = new THREE.Group(); scene.add(hoverGroup); // what Measure mode is pointing at: the face and the box of the thing
  const overlayGroup = new THREE.Group(); scene.add(overlayGroup);
  const ghostGroup = new THREE.Group(); scene.add(ghostGroup); // the preview of a feature or primitive about to be placed (tools.js): never part of the project
  const asmGroup = new THREE.Group(); scene.add(asmGroup); // imported assemblies (reference ghosts, view only: never in a build)
  const keepGroup = new THREE.Group(); scene.add(keepGroup); // wire boxes of the regions kept from the original case (src/keep-region-ui.js)
  let overlayList = [];
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  let clipOn = false, edgesOn = true, bounds = new THREE.Box3(new THREE.Vector3(-30, -30, 0), new THREE.Vector3(30, 30, 20));
  let frame = 'part', pickables = [], printVol = bedSize(), last = null, meta = {};

  // ── gizmo
  const proxy = new THREE.Object3D(); scene.add(proxy);
  const gizmo = new TransformControls(persp, renderer.domElement);
  gizmo.setSize(0.85);
  const gHelper = gizmo.getHelper ? gizmo.getHelper() : gizmo;
  scene.add(gHelper);
  let gizmoCb = null;
  gizmo.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (!e.value && gizmoCb) gizmoCb.end(read());
  });
  gizmo.addEventListener('objectChange', () => { if (gizmoCb && gizmo.dragging) gizmoCb.change(read()); });
  const D = 180 / Math.PI;
  function read() {
    const e = new THREE.Euler().setFromQuaternion(proxy.quaternion, 'ZYX');
    return { pos: proxy.position.toArray(), rot: [e.x * D, e.y * D, e.z * D] };
  }
  function attachGizmo(pos, rot, mode, snap, cbs) {
    proxy.position.fromArray(pos);
    proxy.rotation.set(rot[0] / D, rot[1] / D, rot[2] / D, 'ZYX');
    gizmo.setMode(mode); gizmo.setSpace(mode === 'rotate' ? 'local' : 'world');
    gizmo.setTranslationSnap(snap ? snap.t : null); gizmo.setRotationSnap(snap ? snap.r / D : null);
    gizmoCb = cbs;
    if (gizmo.object !== proxy) gizmo.attach(proxy);
  }
  function detachGizmo() { gizmoCb = null; gizmo.detach(); controls.enabled = true; }

  function clear(g) { while (g.children.length) { const c = g.children.pop(); c.geometry?.dispose(); if (c.material) [].concat(c.material).forEach((m) => m.dispose()); } }

  function geom(vw) {
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(vw.pos, 3));
    g0.setIndex(new THREE.BufferAttribute(vw.idx, 1));
    const g = toCreasedNormals(g0, (35 * Math.PI) / 180); g0.dispose(); return g;
  }
  const inside = (bb) => bb.min[0] >= -printVol[0] / 2 - 1e-3 && bb.max[0] <= printVol[0] / 2 + 1e-3 && bb.min[1] >= -printVol[1] / 2 - 1e-3 && bb.max[1] <= printVol[1] / 2 + 1e-3 && bb.min[2] >= -1e-3 && bb.max[2] <= printVol[2] + 1e-3;

  function drawVolume() {
    clear(volGroup);
    const [x, y, z] = printVol;
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(x, y, z));
    const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: theme.vol, dashSize: 3, gapSize: 3, transparent: true, opacity: 0.18, fog: true }));
    l.computeLineDistances(); l.position.set(0, 0, z / 2); volGroup.add(l);
  }

  function setResult(built, m = {}) {
    const res = builtOr(built);
    last = res; meta = m;
    if (m.printVolume) printVol = m.printVolume;
    if (m.frame) setFrame(m.frame);
    clear(modelGroup); pickables = [];
    const box = new THREE.Box3();
    const clipArr = () => (clipOn ? [clip] : []);
    const hidden = m.hidden || new Set();
    for (const b of res.bodies) {
      if (hidden.has(b.name) || (m.solo && m.solo !== b.name)) continue;
      const g = geom(b.view);
      const fits = b.noPlate || inside(b.bbox);
      const sel = m.selBody === b.name;
      const mat = new THREE.MeshStandardMaterial({ color: fits ? b.color : theme.grey, roughness: 0.82, metalness: 0, clippingPlanes: clipArr(), emissive: sel ? VC.selected_glow : 0x000000 });
      const mesh = new THREE.Mesh(g, mat); mesh.userData = { body: b.name };
      const back = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: VC.back_face, side: THREE.BackSide, clippingPlanes: clipArr() })); back.userData.body = b.name;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 32), new THREE.LineBasicMaterial({ color: sel ? VC.accent : theme.edge, transparent: true, opacity: sel ? 0.95 : 0.4, clippingPlanes: clipArr() }));
      edges.userData.edge = true; edges.userData.body = b.name; edges.visible = edgesOn || sel;
      modelGroup.add(mesh, back, edges); pickables.push(mesh);
      box.union(new THREE.Box3(new THREE.Vector3(...b.bbox.min), new THREE.Vector3(...b.bbox.max)));
    }
    for (const r of res.refs) {
      if (hidden.has(r.name)) continue;
      const g = geom(r.view);
      modelGroup.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: VC.preview, transparent: true, opacity: 0.2, depthWrite: false, clippingPlanes: clipArr() })));
      modelGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 32), new THREE.LineBasicMaterial({ color: VC.preview, transparent: true, opacity: 0.65, clippingPlanes: clipArr() })));
    }
    for (const a of asms.values()) if (a.obj.visible) box.union(a.wbox);
    if (!box.isEmpty()) bounds = box;
    placeGrid();
    applyBodyPreview();
  }
  // A body that was just moved or turned shows at its new place at once, while the exact build (which can take seconds on the B-rep kernel) is still running.
  // Purely a display: the meshes are shifted by a matrix; the real geometry replaces them when the build lands (clearBodyPreview).
  const bodyPrev = new Map(); // body name -> { dpos:[x,y,z], rot:[rx,ry,rz] degrees ZYX, centre:[x,y,z] }
  function applyBodyPreview() {
    for (const o of modelGroup.children) {
      const n = o.userData && o.userData.body; if (!n) continue;
      const p = bodyPrev.get(n);
      if (!p) { if (!o.matrixAutoUpdate) { o.matrixAutoUpdate = true; o.matrix.identity(); o.updateMatrix(); } continue; }
      const c = new THREE.Vector3(...(p.centre || [0, 0, 0])), d = new THREE.Vector3(...(p.dpos || [0, 0, 0]));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot || [0, 0, 0]).map((v) => v / D), 'ZYX'));
      const m = new THREE.Matrix4().makeTranslation(c.x + d.x, c.y + d.y, c.z + d.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      o.matrixAutoUpdate = false; o.matrix.copy(m); o.matrixWorldNeedsUpdate = true;
    }
  }
  function setBodyPreview(name, p) { if (p) bodyPrev.set(name, p); else bodyPrev.delete(name); applyBodyPreview(); }
  function clearBodyPreview() { if (bodyPrev.size) { bodyPrev.clear(); applyBodyPreview(); } }
  function placeGrid() {
    // grid follows the model
    const mc = bounds.getCenter(new THREE.Vector3()), ms = bounds.getSize(new THREE.Vector3()), c = new THREE.Vector3(...fromModel(mc.toArray(), frame)), s = new THREE.Vector3(...fromModel(ms.toArray(), frame));
    const R = Math.max(Math.hypot(s.x, s.y) * 0.6, 20);
    const u = grid.material.uniforms;
    u.uCenter.value.set(c.x, c.y); u.uR.value = R;
    u.uStep.value = Math.pow(10, Math.floor(Math.log10(Math.max(R, 10) / 2.5)));
    grid.scale.set(R * 10, R * 10, 1); grid.position.set(c.x, c.y, Math.min(0, c.z - s.z / 2) - 0.01);
    drawVolume();
  }

  // ── imported assemblies, drawn as a reference ghost in the 'ref' look (translucent fill + edges). Each assembly is ONE merged
  // fill mesh and ONE line set (two draw calls whatever the part count), with an RGBA colour per vertex: a part's tag tint,
  // hover highlight and visibility are writes into its vertex range, not new objects. The orientation is the group matrix.
  const asms = new Map(); // id -> { pv, obj, fill, lines, lineRanges, st, wbox }
  let asmHover = null, capCaseOnly = false;
  const FILL_A = { base: 0.14, tagged: 0.3, hot: 0.62, case: 0.06 }, LINE_A = { base: 0.5, tagged: 0.8, hot: 1, case: 0.6 };
  function asmBuild(id, pv) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(pv.pos); // a copy: moving a part (part-ops.js offsets) writes into it, never into the cached preview
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(pv.idx, 1));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(pv.verts * 4), 4, true));
    const cl = clipOn ? [clip] : [];
    const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: cl }));
    // feature edges per part, concatenated so they stay one draw call; lineRanges[i] = [first line vertex, count]
    const chunks = [], lineRanges = []; let nl = 0;
    for (const p of pv.parts) {
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.BufferAttribute(pv.pos.subarray(p.v0 * 3, (p.v0 + p.vn) * 3), 3));
      const li = new Uint32Array(p.tn * 3); for (let k = 0; k < li.length; k++) li[k] = pv.idx[p.t0 * 3 + k] - p.v0;
      pg.setIndex(new THREE.BufferAttribute(li, 1));
      const eg = new THREE.EdgesGeometry(pg, 32), a = eg.getAttribute('position').array;
      chunks.push(a); lineRanges.push([nl, a.length / 3]); nl += a.length / 3; pg.dispose(); eg.dispose();
    }
    const lp = new Float32Array(nl * 3); let o = 0; for (const c of chunks) { lp.set(c, o); o += c.length; }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(nl * 4), 4, true));
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, clippingPlanes: cl }));
    fill.renderOrder = 2; lines.renderOrder = 3; fill.frustumCulled = false; lines.frustumCulled = false; // parts move: the first bounding sphere is not theirs
    const obj = new THREE.Group(); obj.matrixAutoUpdate = false; obj.add(fill, lines); obj.userData.asm = id;
    asmGroup.add(obj);
    const box = new THREE.Box3(); for (const p of pv.parts) box.union(new THREE.Box3(new THREE.Vector3(...p.box.min), new THREE.Vector3(...p.box.max)));
    return { pv, obj, fill, lines, lineRanges, box, st: null, wbox: new THREE.Box3(), pos, lineBase: lp.slice(), boxes: pv.parts.map((p) => ({ min: [...p.box.min], max: [...p.box.max] })), off: pv.parts.map(() => null), rot: pv.parts.map(() => null) };
  }
  function asmDispose(a) { asmGroup.remove(a.obj); a.fill.geometry.dispose(); a.fill.material.dispose(); a.lines.geometry.dispose(); a.lines.material.dispose(); }
  const rgb = (hex) => { const c = new THREE.Color(hex); return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; };
  function partLook(a, id, i) {
    const st = a.st, tag = st.tags[i] || '';
    if (st.onlyUntagged && tag) return null;
    if (capCaseOnly && tag !== 'case') return null; // an off-screen render (capture) draws only the original case as the ghost
    if (st.hid && st.hid[i]) return null; // hidden or deleted (part-ops.js)
    const hot = (asmHover && asmHover.id === id && asmHover.i === i) || (st.sel === i);
    const k = hot ? 'hot' : tag === 'case' ? 'case' : tag ? 'tagged' : 'base'; // an original case stays a faint shell so the board shows through
    return { c: rgb(hot ? tintFor('hover', theme === THEMES.light ? 'light' : 'dark') : tintFor(tag, theme === THEMES.light ? 'light' : 'dark')), fa: FILL_A[k], la: LINE_A[k] };
  }
  function paintPart(a, id, i) {
    const p = a.pv.parts[i], L = partLook(a, id, i), [l0, ln] = a.lineRanges[i];
    const fc = a.fill.geometry.getAttribute('color'), lc = a.lines.geometry.getAttribute('color');
    const put = (arr, v0, vn, alpha) => { const r = L ? L.c[0] : 0, g = L ? L.c[1] : 0, b = L ? L.c[2] : 0, al = L ? Math.round(alpha * 255) : 0; for (let v = v0; v < v0 + vn; v++) { const o = v * 4; arr[o] = r; arr[o + 1] = g; arr[o + 2] = b; arr[o + 3] = al; } };
    put(fc.array, p.v0, p.vn, L ? L.fa : 0); put(lc.array, l0, ln, L ? L.la : 0);
    fc.addUpdateRange(p.v0 * 4, p.vn * 4); lc.addUpdateRange(l0 * 4, ln * 4);
    fc.needsUpdate = true; lc.needsUpdate = true;
  }
  function paintAll(a, id) {
    const fc = a.fill.geometry.getAttribute('color'), lc = a.lines.geometry.getAttribute('color');
    for (let i = 0; i < a.pv.parts.length; i++) paintPart(a, id, i);
    fc.clearUpdateRanges(); lc.clearUpdateRanges(); fc.needsUpdate = true; lc.needsUpdate = true; // one full upload
  }
  // A part moved by an offset in the oriented frame (mm): the same shift in the file's frame is written into the part's own vertices
  // and edge lines (from the unmoved copies), its pick box and the assembly's box. `off` = [x,y,z] or null.
  function asmMove(a, i, off, o9, rot) {
    const m = o9 || a.orient9, d = off ? [m[0] * off[0] + m[3] * off[1] + m[6] * off[2], m[1] * off[0] + m[4] * off[1] + m[7] * off[2], m[2] * off[0] + m[5] * off[1] + m[8] * off[2]] : [0, 0, 0]; // transpose: oriented -> file frame
    const p = a.pv.parts[i], [l0, ln] = a.lineRanges[i], B = a.pv.pos, P = a.pos, LB = a.lineBase, LP = a.lines.geometry.getAttribute('position').array;
    // a turned part: rot (degrees, oriented frame, the gizmo's order) about the middle of its own box, written into the file-frame vertices
    const turned = rot && rot.some((x) => x), R = turned ? rotInFile(m, rot) : null, c = [0, 1, 2].map((k) => (p.box.min[k] + p.box.max[k]) / 2);
    const put = (dst, src, v) => {
      if (!R) { dst[v] = src[v] + d[0]; dst[v + 1] = src[v + 1] + d[1]; dst[v + 2] = src[v + 2] + d[2]; return; }
      const x = src[v] - c[0], y = src[v + 1] - c[1], z = src[v + 2] - c[2];
      dst[v] = c[0] + R[0] * x + R[1] * y + R[2] * z + d[0]; dst[v + 1] = c[1] + R[3] * x + R[4] * y + R[5] * z + d[1]; dst[v + 2] = c[2] + R[6] * x + R[7] * y + R[8] * z + d[2];
    };
    for (let v = p.v0 * 3; v < (p.v0 + p.vn) * 3; v += 3) put(P, B, v);
    for (let v = l0 * 3; v < (l0 + ln) * 3; v += 3) put(LP, LB, v);
    if (R) {
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let q = 0; q < 8; q++) { const t = [q & 1 ? p.box.max[0] : p.box.min[0], q & 2 ? p.box.max[1] : p.box.min[1], q & 4 ? p.box.max[2] : p.box.min[2]], o = [0, 1, 2].map((k) => t[k] - c[k]); for (let k = 0; k < 3; k++) { const w = c[k] + R[k * 3] * o[0] + R[k * 3 + 1] * o[1] + R[k * 3 + 2] * o[2] + d[k]; if (w < mn[k]) mn[k] = w; if (w > mx[k]) mx[k] = w; } }
      a.boxes[i] = { min: mn, max: mx };
    } else a.boxes[i] = { min: p.box.min.map((v, k) => v + d[k]), max: p.box.max.map((v, k) => v + d[k]) };
    a.off[i] = off ? [...off] : null; a.rot[i] = turned ? [...rot] : null;
    a.fill.geometry.getAttribute('position').needsUpdate = true; a.lines.geometry.getAttribute('position').needsUpdate = true;
  }
  function asmRebox(a) {
    a.box.makeEmpty(); for (let i = 0; i < a.boxes.length; i++) if (!(a.st && a.st.hid && a.st.hid[i])) a.box.union(new THREE.Box3(new THREE.Vector3(...a.boxes[i].min), new THREE.Vector3(...a.boxes[i].max)));
    if (a.box.isEmpty()) a.box.union(new THREE.Box3(new THREE.Vector3(...a.pv.parts[0].box.min), new THREE.Vector3(...a.pv.parts[0].box.max)));
    const ob = orientBox({ min: a.box.min.toArray(), max: a.box.max.toArray() }, a.orient9); a.wbox.set(new THREE.Vector3(...ob.min), new THREE.Vector3(...ob.max));
  }
  /** Live preview while a part is dragged: the part's offset (oriented frame, mm) without a new list. */
  function setPartOffset(id, i, off, rot) { const a = asms.get(id); if (!a || !a.pv.parts[i]) return; asmMove(a, i, off, null, rot || a.rot[i]); asmRebox(a); }
  /** list: [{ id, preview, orient (9 ints), tags: [tag per part], hid: [bool per part], offsets: [[x,y,z] | null per part], hidden, onlyUntagged, sel (part index or null) }] */
  function setAssemblies(list) {
    const keep = new Set(list.map((x) => x.id));
    for (const [id, a] of asms) if (!keep.has(id)) { asmDispose(a); asms.delete(id); }
    for (const it of list) {
      let a = asms.get(it.id);
      if (a && a.pv !== it.preview) { asmDispose(a); asms.delete(it.id); a = null; }
      if (!a) { a = asmBuild(it.id, it.preview); asms.set(it.id, a); }
      const m = it.orient || [1, 0, 0, 0, 1, 0, 0, 0, 1];
      a.obj.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1); a.obj.matrixWorldNeedsUpdate = true;
      a.orient9 = m; const offs = it.offsets || [], rots = it.rots || [];
      for (let i = 0; i < a.pv.parts.length; i++) { const o = offs[i] || null, c = a.off[i], r = rots[i] || null, cr = a.rot[i]; if ((o || c || r || cr) && (JSON.stringify(o) !== JSON.stringify(c) || JSON.stringify(r) !== JSON.stringify(cr))) asmMove(a, i, o, m, r); }
      a.st = { tags: it.tags || [], hid: it.hid || null, onlyUntagged: !!it.onlyUntagged, sel: it.sel ?? null };
      asmRebox(a);
      a.obj.visible = !it.hidden;
      paintAll(a, it.id);
    }
    if (last) setResult(last, meta);
  }
  /** Highlight one part (a hovered or focused row), or none. */
  function hoverPart(id, i) {
    const prev = asmHover; asmHover = id == null || i == null ? null : { id, i };
    for (const h of [prev, asmHover]) { if (!h) continue; const a = asms.get(h.id); if (a && a.pv.parts[h.i]) paintPart(a, h.id, h.i); }
  }
  // The nearest visible assembly part under a ray: part boxes first, then the triangles of the candidates only.
  const _inv = new THREE.Matrix4(), _r = new THREE.Ray(), _b = new THREE.Box3(), _t = new THREE.Vector3(), _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3();
  function asmRay(wray) {
    let best = null;
    for (const [id, a] of asms) {
      if (!a.obj.visible) continue;
      a.obj.updateMatrixWorld(true); _inv.copy(a.obj.matrixWorld).invert(); _r.copy(wray).applyMatrix4(_inv);
      const cand = [];
      a.pv.parts.forEach((p, i) => { if (!partLook(a, id, i)) return; _b.min.fromArray(a.boxes[i].min).subScalar(1e-3); _b.max.fromArray(a.boxes[i].max).addScalar(1e-3); const q = _r.intersectBox(_b, _t); if (q) cand.push([_r.origin.distanceTo(q), i]); });
      cand.sort((x, y) => x[0] - y[0]);
      const P = a.pos, I = a.pv.idx;
      let hit = null;
      for (const [d0, i] of cand) {
        if (hit && d0 > hit.d) break;
        const p = a.pv.parts[i];
        for (let t = p.t0; t < p.t0 + p.tn; t++) {
          _A.fromArray(P, I[t * 3] * 3); _B.fromArray(P, I[t * 3 + 1] * 3); _C.fromArray(P, I[t * 3 + 2] * 3);
          const q = _r.intersectTriangle(_A, _B, _C, false, _t);
          if (q) { const d = _r.origin.distanceTo(q); if (!hit || d < hit.d) hit = { d, i, p: q.clone() }; }
        }
      }
      if (hit) { const wp = hit.p.applyMatrix4(a.obj.matrixWorld), d = wray.origin.distanceTo(wp); if (!best || d < best.distance) best = { asm: id, part: hit.i, point: wp.toArray(), distance: d }; }
    }
    return best;
  }
  /** For tests and the perf note: what is drawn for each assembly. */
  function asmInfo() {
    return [...asms].map(([id, a]) => {
      const fc = a.fill.geometry.getAttribute('color').array;
      return { id, visible: a.obj.visible, parts: a.pv.parts.length, tris: a.pv.tris, drawCalls: 2, lineVerts: a.lines.geometry.getAttribute('position').count,
        box: { min: a.wbox.min.toArray(), max: a.wbox.max.toArray() }, matrix: a.obj.matrix.toArray(), partBoxes: a.boxes.map((b) => orientBox(b, a.orient9 || [1, 0, 0, 0, 1, 0, 0, 0, 1])),
        colors: a.pv.parts.map((p) => [...fc.subarray(p.v0 * 4, p.v0 * 4 + 4)]), hover: asmHover };
    });
  }
  function asmBox() { const b = new THREE.Box3(); for (const a of asms.values()) if (a.obj.visible) b.union(a.wbox); return b.isEmpty() ? null : { min: b.min.toArray(), max: b.max.toArray() }; }

  function fogFor(dist) { const r = bounds.getSize(new THREE.Vector3()).length(); scene.fog.near = dist + r * 0.4; scene.fog.far = dist + r * 4 + 300; }

  let framed = null; // the box last framed (Fit all = null), so switching projection keeps the same framing
  function fit(box) {
    framed = box || null;
    const B = box ? new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)) : bounds;
    const c = B.getCenter(new THREE.Vector3()), s = B.getSize(new THREE.Vector3());
    const r = Math.max(s.length() / 2, 10) * (asms.size ? 1.3 : 1); // room around an assembly (and the HUD)
    const dir = new THREE.Vector3().subVectors(cam.position, controls.target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(...viewDirIn('iso', frame)).normalize();
    controls.target.copy(c);
    if (cam === persp) {
      const vf = (persp.fov * Math.PI) / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * persp.aspect);
      const dist = r / Math.sin(Math.min(vf, hf) / 2);
      cam.position.copy(c).addScaledVector(dir, dist); fogFor(dist);
    } else { cam.position.copy(c).addScaledVector(dir, 600); ortho.zoom = 1; ortho.userData = { r }; resize(); fogFor(600); }
    controls.update();
  }

  /** Which way is up: 'part' (z) or 'case' (y, a case made round a board, packages/core/src/sides.js). The camera keeps the side it looks from. */
  function setFrame(next) {
    if (next === frame) return;
    const dir = fromModel(cam.position.clone().sub(controls.target).toArray(), frame); frame = next;
    const up = new THREE.Vector3(...toModel([0, 0, 1], frame)); for (const c of [persp, ortho]) c.up.copy(up);
    controls._quat.setFromUnitVectors(up, new THREE.Vector3(0, 1, 0)); controls._quatInverse.copy(controls._quat).invert(); // OrbitControls reads the way up once, when it is made
    floor.matrixAutoUpdate = false; floor.matrix.makeBasis(new THREE.Vector3(...toModel([1, 0, 0], frame)), new THREE.Vector3(...toModel([0, 1, 0], frame)), up); floor.matrixWorldNeedsUpdate = true;
    grid.material.uniforms.uFloor.value.copy(floor.matrix).invert();
    key.position.set(...toModel([60, -80, 140], frame)); fill.position.set(...toModel([-90, 70, 30], frame)); sky.position.copy(up);
    cam.position.copy(controls.target).add(new THREE.Vector3(...toModel(dir, frame))); controls.update(); placeGrid(); emitCamera();
  }
  function setView(name) {
    const c = bounds.getCenter(new THREE.Vector3());
    const d = viewDirIn(name, frame);
    controls.target.copy(c); cam.position.copy(c).add(new THREE.Vector3(...d).normalize().multiplyScalar(300)); fit(); emitCamera();
  }
  // The view the camera is in now: a standard name, or 'custom' once the user orbits away.
  function viewDir() { return cam.position.clone().sub(controls.target).toArray(); }
  let lastName = null;
  function emitCamera() {
    const dir = fromModel(viewDir(), frame), name = classifyView(dir);
    if (cb.onCamera) cb.onCamera({ name, ...dirAngles(dir), frame, ortho: cam === ortho });
    lastName = name;
  }
  controls.addEventListener('change', () => { if (cb.onCamera) emitCamera(); });

  // Navigation tool: what a one-pointer drag does (orbit, pan or zoom). Wheel and two fingers always work.
  let navMode = 'orbit';
  function setNav(mode) {
    navMode = ['orbit', 'pan', 'zoom'].includes(mode) ? mode : 'orbit';
    controls.mouseButtons.LEFT = { orbit: THREE.MOUSE.ROTATE, pan: THREE.MOUSE.PAN, zoom: THREE.MOUSE.DOLLY }[navMode];
    controls.touches.ONE = navMode === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }
  function setOrtho(on) {
    const next = on ? ortho : persp;
    if (next === cam) return;
    next.position.copy(cam.position); next.quaternion.copy(cam.quaternion);
    cam = next; controls.object = cam; gizmo.camera = cam; controls.update(); fit(framed); emitCamera();
  }

  // The section plane, drawn as a faint mint sheet with an outline so the cut reads as a thing you can slide.
  const secPlane = new THREE.Group(); secPlane.visible = false; scene.add(secPlane);
  const secFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: VC.accent, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
  const secEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: VC.accent, transparent: true, opacity: 0.8 }));
  secPlane.add(secFill, secEdge);
  function placeSecPlane(axis, offset) {
    const c = bounds.getCenter(new THREE.Vector3()), s = bounds.getSize(new THREE.Vector3()), pad = 1.15;
    secPlane.rotation.set(0, 0, 0);
    if (axis === 'x') { secPlane.rotation.set(0, Math.PI / 2, 0); secPlane.position.set(offset, c.y, c.z); secPlane.scale.set(s.z * pad, s.y * pad, 1); }
    else if (axis === 'y') { secPlane.rotation.set(Math.PI / 2, 0, 0); secPlane.position.set(c.x, offset, c.z); secPlane.scale.set(s.x * pad, s.z * pad, 1); }
    else { secPlane.position.set(c.x, c.y, offset); secPlane.scale.set(s.x * pad, s.y * pad, 1); }
  }
  let secState = null;
  function setSection(axis, offset) {
    secState = axis != null ? { axis, offset } : null;
    clipOn = axis != null;
    secPlane.visible = clipOn;
    if (clipOn) { placeSecPlane(axis, offset); }
    if (clipOn) { clip.normal.set(axis === 'x' ? -1 : 0, axis === 'y' ? -1 : 0, axis === 'z' ? -1 : 0); clip.constant = offset; }
    for (const g of [modelGroup, asmGroup]) g.traverse((o) => { if (o.material) { o.material.clippingPlanes = clipOn ? [clip] : []; o.material.needsUpdate = true; } });
  }
  function setEdges(on) { edgesOn = on; if (last) setResult(last, meta); }
  function setTheme(name) {
    theme = THEMES[name] || THEMES.dark;
    renderer.setClearColor(theme.bg); scene.fog.color.setHex(theme.bg);
    const u = grid.material.uniforms; u.uLine.value.set(...theme.line); u.uGlow.value.set(...theme.glow); u.uAmt.value = name === 'light' ? 1.25 : 1;
    for (const [id, a] of asms) if (a.st) paintAll(a, id);
    if (last) setResult(last, meta);
  }
  function getBounds() { return { min: bounds.min.toArray(), max: bounds.max.toArray() }; }

  // ── picking (ignored while the gizmo is being used)
  const ray = new THREE.Raycaster();
  const taps = createTaps(); // a tap, a drag or a pinch: mouse, finger and pen (src/taps.js)
  let press = 0, hoverXY = null, hoverRaf = 0;
  const OPEN_TOL = 0.75; // mm of slack around an opening box when a click is tested against it
  function openingAt(r, hitDist) {
    let best = null; const tmp = new THREE.Vector3();
    for (const o of cb.getOpenings() || []) {
      const bx = o.box, q = r.intersectBox(new THREE.Box3(new THREE.Vector3(bx[0] - OPEN_TOL, bx[2] - OPEN_TOL, bx[4] - OPEN_TOL), new THREE.Vector3(bx[1] + OPEN_TOL, bx[3] + OPEN_TOL, bx[5] + OPEN_TOL)), tmp);
      if (!q) continue;
      const d = q.distanceTo(r.origin); if (d > hitDist + 0.3 || (best && d >= best.d)) continue;
      best = { name: o.name, d, point: q.toArray() };
    }
    return best;
  }
  function hitAt(x, y, shift, withAsm = false) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hits = ray.intersectObjects(pickables, false).filter((h) => !clipOn || clip.distanceToPoint(h.point) <= 0);
    let body = hits.length ? { point: hits[0].point.toArray(), normal: hits[0].face.normal.toArray(), body: hits[0].object.userData.body, shift: !!shift } : null;
    let dist = hits.length ? hits[0].distance : Infinity;
    // a connector opening of the case (cb.getOpenings: [{ name, box }]): a ray that enters its box before it reaches the shell goes through the hole,
    // so the click is on that opening (and the connector behind it), not on the wall or the far side of the case
    const op = withAsm && cb.getOpenings ? openingAt(ray.ray, dist) : null;
    if (op) { body = { ...(body || { point: op.point, normal: null, body: null, shift: !!shift }), opening: op.name }; dist = op.d; }
    if (!withAsm || !asms.size) return body;
    const a = asmRay(ray.ray);
    if (a && clipOn && clip.distanceToPoint(new THREE.Vector3(...a.point)) > 0) return body;
    return a && (!body || a.distance < dist) ? { point: a.point, normal: null, body: null, asm: a.asm, part: a.part, shift: !!shift } : body;
  }
  renderer.domElement.addEventListener('pointerdown', (e) => {
    const ok = taps.down(e, !!gizmo.axis); if (ok === null) return;
    clearTimeout(press);
    // long-press (touch / pen) opens the same context menu as a right-click
    if (ok && e.pointerType !== 'mouse') press = setTimeout(() => { const d = taps.start; if (d && cb.onContext) { taps.drop(); cb.onContext(hitAt(d.x, d.y, false, true), d.x, d.y); } }, 520);
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (taps.move(e)) clearTimeout(press);
    // hover (a mouse, or a pen held above the screen; a finger has no hover, it taps): one pick per animation frame, never while a button is held or the gizmo is used
    if (cb.onHover && e.pointerType !== 'touch' && !e.buttons && !gizmo.dragging) {
      hoverXY = [e.clientX, e.clientY, e.shiftKey];
      if (!hoverRaf) hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; const h = hoverXY; if (h) cb.onHover(hitAt(h[0], h[1], false, true), h[0], h[1], overlayGroup.children.length ? probe(h[0], h[1]) : null); });
    }
  });
  renderer.domElement.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') return; hoverXY = null; if (cb.onHover) cb.onHover(null, 0, 0, null); });
  renderer.domElement.addEventListener('contextmenu', (e) => {
    e.preventDefault(); clearTimeout(press); taps.drop();
    if (cb.onContext && !gizmo.dragging) cb.onContext(hitAt(e.clientX, e.clientY, false, true), e.clientX, e.clientY);
  });
  renderer.domElement.addEventListener('pointercancel', (e) => { taps.drop(e); if (!taps.start) clearTimeout(press); }); // the system took the gesture (a swipe home, a call)
  renderer.domElement.addEventListener('pointerup', (e) => {
    const tap = taps.up(e, gizmo.dragging); if (!taps.start) clearTimeout(press);
    if (!tap || e.button === 2) return;
    // a tap on an overlay point reads its value (probe) instead of selecting what is behind it
    if (overlayGroup.children.length && cb.onProbe && !(cb.isPicking && cb.isPicking()) && !(cb.tapMeasures && cb.tapMeasures())) { const pr = probe(e.clientX, e.clientY); if (pr) { cb.onProbe(pr); return; } }
    if (cb.onPick) cb.onPick(hitAt(e.clientX, e.clientY, e.shiftKey, true), { probe: overlayGroup.children.length ? probe(e.clientX, e.clientY) : null, x: e.clientX, y: e.clientY, shift: e.shiftKey });
  });

  function setKeepBoxes(list) {
    clear(keepGroup);
    for (const { box: b, kind } of list) {
      const g = new THREE.BoxGeometry(b[1] - b[0], b[3] - b[2], b[5] - b[4]), e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: kind === 'draft' ? VC.draft : VC.accent, depthTest: false }));
      e.position.set((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2); e.renderOrder = 9; keepGroup.add(e);
      if (kind === 'draft') { const f = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: VC.draft, transparent: true, opacity: 0.14, depthWrite: false, depthTest: false })); f.position.copy(e.position); f.renderOrder = 8; keepGroup.add(f); } else g.dispose();
    }
  }

  // ── placement ghost (src/tools.js): translucent solids in the feature's own frame. g = { at, euler, spin, tone: 'cut'|'add'|'bad', parts: [...] }.
  //   euler is the kernel's X, Y, Z rotation in degrees (the DIR_ROT of a hole), spin turns about the local Z first.
  //   part = { shape: 'cyl', d, d2?, z0, z1 } | { shape: 'box', w, h, z0, z1, rr? } | { shape: 'obround', L, W, z0, z1 } | { shape: 'sphere', d }
  const GHOST = { cut: VC.ghost_cut, add: VC.accent, bad: VC.ghost_bad };
  function ghostGeom(p) {
    const D = Math.PI / 180;
    if (p.shape === 'sphere') return new THREE.SphereGeometry(Math.max(p.d, 0.01) / 2, 24, 16);
    const z0 = p.z0 ?? 0, z1 = p.z1 ?? 1, hz = Math.max(z1 - z0, 0.01);
    let g;
    if (p.shape === 'cyl') { g = new THREE.CylinderGeometry(Math.max(p.d2 ?? p.d, 0.01) / 2, Math.max(p.d, 0.01) / 2, hz, 40, 1); g.rotateX(D * 90); g.scale(1, 1, 1); g.translate(0, 0, z0 + hz / 2); }
    else if (p.shape === 'box' && !(p.rr > 0.01)) g = new THREE.BoxGeometry(Math.max(p.w, 0.01), Math.max(p.h, 0.01), hz).translate(0, 0, z0 + hz / 2);
    else {
      const sh = new THREE.Shape();
      if (p.shape === 'box') { const w = p.w / 2, h = p.h / 2, r = Math.min(p.rr, w, h); sh.moveTo(-w + r, -h); sh.lineTo(w - r, -h); sh.absarc(w - r, -h + r, r, -Math.PI / 2, 0); sh.lineTo(w, h - r); sh.absarc(w - r, h - r, r, 0, Math.PI / 2); sh.lineTo(-w + r, h); sh.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); sh.lineTo(-w, -h + r); sh.absarc(-w + r, -h + r, r, Math.PI, 1.5 * Math.PI); }
      else { const r = Math.max(p.W, 0.01) / 2, k = Math.max(p.L / 2 - r, 0); sh.absarc(k, 0, r, -Math.PI / 2, Math.PI / 2, false); sh.absarc(-k, 0, r, Math.PI / 2, 1.5 * Math.PI, false); }
      g = new THREE.ExtrudeGeometry(sh, { depth: hz, bevelEnabled: false, curveSegments: 20 }); g.translate(0, 0, z0);
    }
    return g;
  }
  function setGhost(g) {
    clear(ghostGroup); if (!g) return;
    const col = GHOST[g.tone] || GHOST.add, root = new THREE.Group();
    root.position.fromArray(g.at);
    const e = g.euler || [0, 0, 0], D = Math.PI / 180;
    root.quaternion.setFromEuler(new THREE.Euler(e[0] * D, e[1] * D, e[2] * D, 'ZYX')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (g.spin || 0) * D));
    for (const p of g.parts) {
      const geo = ghostGeom(p);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide }));
      m.renderOrder = 11; m.position.fromArray(p.off || [0, 0, 0]);
      const ed = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthTest: false }));
      ed.renderOrder = 12; ed.position.copy(m.position);
      root.add(m, ed);
    }
    ghostGroup.add(root);
    ghostGroup.userData.parts = g.parts.length;
  }
  /** The point where the pointer's ray meets the ground plane (z = 0), or null (parallel or behind the camera). */
  function groundAt(x, y) {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), cam);
    const o = ray.ray.origin, d = ray.ray.direction; if (Math.abs(d.z) < 1e-6) return null;
    const t = -o.z / d.z; return t > 0 ? [o.x + d.x * t, o.y + d.y * t, 0] : null;
  }
  const setCursor = (c) => { renderer.domElement.style.cursor = c || ''; };
  /** Highlight what Measure mode points at: `tris` (Float32Array of triangle corners) as a tinted face, `box` {min,max} as a thin outline. null clears. */
  function setHighlight(hl) {
    clear(hoverGroup); if (!hl) return;
    if (hl.tris && hl.tris.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(hl.tris, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: hl.color || VC.highlight, transparent: true, opacity: hl.opacity ?? 0.5, depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
      m.renderOrder = 8; hoverGroup.add(m);
    }
    if (hl.box) {
      const b = hl.box, g = new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]), e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: VC.highlight, transparent: true, opacity: 0.8, depthTest: false }));
      e.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2); e.renderOrder = 9; hoverGroup.add(e); g.dispose();
    }
  }
  /** The camera's screen axes in model space (right, up) and the section plane, for "as drawn" sizes. */
  function camBasis() {
    cam.updateMatrixWorld(true); const m = cam.matrixWorld.elements;
    return { right: [m[0], m[1], m[2]], up: [m[4], m[5], m[6]], ortho: cam === ortho, section: secState ? { ...secState } : null };
  }
  function setMarks(points) {
    clear(markGroup);
    const s = Math.max(bounds.getSize(new THREE.Vector3()).length() / 120, 0.4);
    for (const p of points) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(s, 12, 8), new THREE.MeshBasicMaterial({ color: VC.highlight, depthTest: false }));
      m.position.fromArray(p); m.renderOrder = 10; markGroup.add(m);
    }
    if (points.length === 2) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p))), new THREE.LineBasicMaterial({ color: VC.highlight, depthTest: false }));
      l.renderOrder = 10; markGroup.add(l);
    }
  }

  // ── overlays: colour-mapped points and boxes (extensions), and analysis fields: a surface map on a body and a voxel slice plane.
  // Colour is paired with a legend and a probe (see ext/overlay.js and the legend in the page); the probe prints the exact value.
  function setOverlays(list) {
    clear(overlayGroup); overlayList = list.filter((o) => o.ov.kind === 'points' || o.ov.kind === 'vectors');
    for (const { ov, range, opacity = 1 } of list) {
      const first = overlayGroup.children.length;
      if (ov.kind === 'points') {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(ov.positions), 3));
        g.setAttribute('color', new THREE.BufferAttribute(colorsFor(ov, range), 3));
        const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true }));
        pts.renderOrder = 8; overlayGroup.add(pts);
      } else if (ov.kind === 'box') {
        const sz = ov.max.map((v, i) => v - ov.min[i]), c = ov.max.map((v, i) => (v + ov.min[i]) / 2);
        const l = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...sz)), new THREE.LineDashedMaterial({ color: VC.accent, dashSize: 2, gapSize: 2 }));
        l.computeLineDistances(); l.position.set(...c); l.renderOrder = 8; overlayGroup.add(l);
      } else if (ov.kind === 'surface') {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(ov.mesh.pos), 3));
        g.setIndex(new THREE.BufferAttribute(Uint32Array.from(ov.mesh.idx), 1));
        g.setAttribute('color', new THREE.BufferAttribute(colorsFor({ values: ov.values }, range), 3));
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        m.renderOrder = 7; m.userData.overlay = ov; overlayGroup.add(m);
      } else if (ov.kind === 'slice') {
        const { w, h, rgba } = sliceImage(ov.field, ov.axis, ov.index, range), pl = slicePlane(ov.field, ov.axis, ov.index);
        const tex = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
        const ai = { x: 0, y: 1, z: 2 }, P = (u, v) => { const o = [0, 0, 0]; o[ai[pl.axis]] = pl.at; o[ai[pl.u.axis]] = u; o[ai[pl.v.axis]] = v; return o; };
        const [u0, u1] = pl.u.range, [v0, v1] = pl.v.range, g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from([...P(u0, v0), ...P(u1, v0), ...P(u1, v1), ...P(u0, v1)]), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]), 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
        m.renderOrder = 7; m.userData.overlay = ov; overlayGroup.add(m);
      } else if (ov.kind === 'vectors') {
        // arrows or streamlines as line segments, coloured by speed with the same map as the legend
        const sg = vectorSegments(ov), g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(sg.positions, 3));
        g.setAttribute('color', new THREE.BufferAttribute(colorsFor({ values: sg.values }, range), 3));
        const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
        l.renderOrder = 8; overlayGroup.add(l);
      }
      // the layer's opacity (Layers sheet) applies to everything this overlay added
      if (opacity < 1) for (let i = first; i < overlayGroup.children.length; i++) { const mt = overlayGroup.children[i].material; mt.transparent = true; mt.opacity *= opacity; mt.depthWrite = false; }
    }
  }
  function probe(x, y) {
    const r = renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3();
    // a surface map or a slice: read the value at the ray hit (barycentric on the triangle, or the voxel cell)
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, cam);
    const meshes = overlayGroup.children.filter((o) => o.isMesh);
    for (const hit of ray.intersectObjects(meshes, false)) {
      const ov = hit.object.userData.overlay; if (!ov) continue;
      const p = hit.point.toArray();
      const value = ov.kind === 'surface' ? interpolateSurface(ov.mesh.pos, ov.mesh.idx, ov.values, hit.faceIndex, p) : sampleVoxel(ov.field, p[0], p[1], p[2]);
      if (value == null || !Number.isFinite(value)) continue;
      return { value, position: p, label: ov.label, unit: ov.unit, validity: ov.validity, range: ov.range, distance: 0 };
    }
    const project = (px, py, pz) => { v.set(px, py, pz).project(cam); if (v.z > 1 || v.z < -1) return null; return { x: ((v.x + 1) / 2) * r.width + r.left, y: ((1 - v.y) / 2) * r.height + r.top, depth: v.z }; };
    let best = null;
    for (const { ov, range } of overlayList) { const n = nearestPoint(ov, project, x, y); if (n && (!best || n.distance < best.distance)) best = { ...n, label: ov.label, unit: ov.unit, validity: ov.validity, range, vector: ov.vectors ? [...ov.vectors.subarray(3 * n.index, 3 * n.index + 3)] : undefined }; }
    return best;
  }

  let dirty = 1, frameCount = 0; // render on demand (the loop below)
  const kick = () => { dirty = 1; };
  let inset = 0; // px of the canvas covered at the bottom (the open sheet on a phone)
  function setInset(px) { px = Math.max(0, Math.round(px || 0)); if (px !== inset) { inset = px; resize(); } }
  let insetL = 0; // px of the canvas covered at the left (the panel on a tablet): centre the model in the free part
  function setSideInset(px) { px = Math.max(0, Math.round(px || 0)); if (px !== insetL) { insetL = px; resize(); } }
  function resize() {
    kick();
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    persp.aspect = w / h;
    for (const c of [persp, ortho]) if (inset > 0 || insetL > 0) c.setViewOffset(w, h, -insetL / 2, inset / 2, w, h); else c.clearViewOffset(); // a phone sheet covers the bottom: centre the model in what is left
    persp.updateProjectionMatrix();
    const rad = (ortho.userData?.r || 60) * 1.6;
    ortho.left = -rad * (w / h); ortho.right = rad * (w / h); ortho.top = rad; ortho.bottom = -rad; ortho.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el); resize();
  setTheme('dark');
  // screen position (client pixels) of a document point, for DOM markers that follow the model (risk pins); visible is false behind the camera or off screen
  const frameCbs = new Set(), _pv = new THREE.Vector3();
  function screenPoint(x, y, z) {
    const r = renderer.domElement.getBoundingClientRect(); _pv.set(x, y, z).project(cam);
    const sx = ((_pv.x + 1) / 2) * r.width + r.left, sy = ((1 - _pv.y) / 2) * r.height + r.top;
    return { x: sx, y: sy, visible: _pv.z > -1 && _pv.z < 1 && sx >= r.left && sx <= r.right && sy >= r.top && sy <= r.bottom };
  }
  const onFrame = (fn) => { frameCbs.add(fn); return () => frameCbs.delete(fn); };
  // Render on demand: a frame is drawn only when something changed (a view call, the camera, a pointer or key on the canvas, a resize),
  // so an idle model costs nothing (a 226-part assembly used to keep the main thread busy redrawing the same picture every frame).
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'wheel', 'touchstart', 'touchmove', 'touchend']) renderer.domElement.addEventListener(t, kick, { passive: true });
  for (const t of ['keydown', 'keyup']) addEventListener(t, kick, { passive: true });
  // the device can take the graphics away (memory, a driver that restarts). three.js builds its own side again; the picture made for the Render page is made anew, and a frame is drawn
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (cb.onGraphics) cb.onGraphics(false); });
  renderer.domElement.addEventListener('webglcontextrestored', () => { envTex = null; resize(); kick(); if (cb.onGraphics) cb.onGraphics(true); });
  controls.addEventListener('change', kick); controls.addEventListener('start', kick); controls.addEventListener('end', kick);
  gizmo.addEventListener('change', kick);
  (function loop() {
    requestAnimationFrame(loop);
    if (controls.update()) kick(); // damping still moving the camera
    if (gizmo.dragging) kick();
    if (dirty <= 0) return;
    dirty--; frameCount++; renderer.render(scene, cam); for (const f of frameCbs) f();
  })();


  /**
   * Off-screen renders from the same scene, lights and materials as the live view (reports, the design loop's pictures). specs: [{ view: 'iso'|'top'|..., section?: { axis, frac } }].
   * opts: { width, height, type, quality, theme: 'light'|'dark', ghost: 'case' (only the original case of an imported board, faint) | 'none', grid }. Returns data URLs.
   * The live camera, theme, section and ghost state are put back afterwards.
   */
  function capture(specs, o = {}) {
    const w = o.width || 640, hh = o.height || 480, out = [];
    const prev = { p: persp.position.clone(), q: persp.quaternion.clone(), t: controls.target.clone(), cam, sec: secState, theme: theme === THEMES.light ? 'light' : 'dark', ratio: renderer.getPixelRatio(), vis: [...asms].map(([id, a]) => [id, a.obj.visible]), gz: gHelper.visible, grid: grid.visible, vol: volGroup.visible, mark: markGroup.visible };
    const dist0 = persp.position.distanceTo(controls.target);
    try {
      if (o.theme && o.theme !== prev.theme) setTheme(o.theme);
      if (o.ghost) {
        capCaseOnly = o.ghost === 'case';
        for (const [id, a] of asms) { const hasCase = (a.st.tags || []).includes('case'); a.obj.visible = o.ghost === 'case' && hasCase && !!(a.st); paintAll(a, id); }
      }
      gHelper.visible = false; grid.visible = !!o.grid; volGroup.visible = false; markGroup.visible = false; hoverGroup.visible = false;
      renderer.setPixelRatio(1); renderer.setSize(w, hh, false);
      cam = persp; persp.aspect = w / hh; persp.clearViewOffset(); persp.updateProjectionMatrix();
      const c = bounds.getCenter(new THREE.Vector3()), s = bounds.getSize(new THREE.Vector3()), r = Math.max(s.length() / 2, 10) * 1.12;
      const vf = (persp.fov * Math.PI) / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * persp.aspect), dist = r / Math.sin(Math.min(vf, hf) / 2);
      for (const sp of specs) {
        const sec = sp.section;
        if (sec) { const k = { x: 0, y: 1, z: 2 }[sec.axis]; setSection(sec.axis, bounds.min.getComponent(k) + (sec.frac ?? 0.5) * s.getComponent(k)); } else setSection(null);
        const d = new THREE.Vector3(...viewDirIn(sp.view, frame)).normalize();
        persp.up.set(...toModel([0, 0, 1], frame)); persp.position.copy(c).addScaledVector(d, dist); persp.lookAt(c); persp.updateMatrixWorld(); fogFor(dist);
        secPlane.visible = false; renderer.render(scene, persp); out.push(renderer.domElement.toDataURL(o.type || 'image/png', o.quality ?? 0.8));
      }
    } finally {
      capCaseOnly = false; gHelper.visible = prev.gz; grid.visible = prev.grid; volGroup.visible = prev.vol; markGroup.visible = prev.mark; hoverGroup.visible = true;
      if (prev.sec) setSection(prev.sec.axis, prev.sec.offset); else setSection(null);
      if (o.theme && o.theme !== prev.theme) setTheme(prev.theme);
      for (const [id, a] of asms) { const v = prev.vis.find((x) => x[0] === id); if (v) a.obj.visible = v[1]; paintAll(a, id); }
      renderer.setPixelRatio(prev.ratio); cam = prev.cam; persp.position.copy(prev.p); persp.quaternion.copy(prev.q); controls.target.copy(prev.t);
      resize(); fogFor(dist0); controls.update();
    }
    return out;
  }

  /**
   * Render tab (src/render/ui.js): the model AT THE LIVE POSE, at a chosen pixel size, as three layers read back as RGBA (top row first):
   * beauty (PBR looks per body over a flat backdrop), mask (white object on black, its red channel is the object's alpha, soft at the edges) and depth
   * (near = white, far = black, tight to the model). frame = { x, y, w, h } in canvas CSS pixels (the framing guide): only that part of the live view is drawn,
   * so the picture is exactly what the guide shows. looks(name) -> { color, finish } for a body; asmLook -> the same for imported parts; dropCase hides the
   * parts tagged as the original case. Edges are not drawn: the edge map is computed from depth and mask (src/render/pixels.js). Everything is put back afterwards.
   */
  let envTex = null;
  function captureLayers(o = {}) {
    const w = Math.max(16, Math.round(o.width || 1024)), hh = Math.max(16, Math.round(o.height || 1024)), W = el.clientWidth || 1, H = el.clientHeight || 1;
    const bg = new THREE.Color(o.backdrop || VC.render_backdrop);
    const prev = { theme: theme === THEMES.light ? 'light' : 'dark', ratio: renderer.getPixelRatio(), sec: secState, fog: scene.fog, bgc: scene.background, env: scene.environment, near: cam.near, far: cam.far, clear: renderer.getClearColor(new THREE.Color()), clearA: renderer.getClearAlpha(),
      vis: [gHelper, grid, volGroup, markGroup, hoverGroup, overlayGroup, ghostGroup, keepGroup, secPlane].map((g) => [g, g.visible]) };
    const swapped = [], hiddenObjs = [], asmSaved = [];
    const PHYS = { matte: { roughness: 0.9, metalness: 0 }, satin: { roughness: 0.5, metalness: 0, clearcoat: 0.15 }, gloss: { roughness: 0.14, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }, metal: { roughness: 0.3, metalness: 1 }, translucent: { roughness: 0.25, metalness: 0, transmission: 0.7, thickness: 2, transparent: true, opacity: 0.85 } };
    const phys = (lk, fallback) => new THREE.MeshPhysicalMaterial({ color: new THREE.Color((lk && lk.color) || fallback || VC.default_body), ...(PHYS[(lk && lk.finish) || 'satin'] || PHYS.satin) });
    const read = () => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(renderer.domElement, 0, 0, w, hh); return x.getImageData(0, 0, w, hh).data; };
    let out = null;
    try {
      if (!envTex) { try { const pm = new THREE.PMREMGenerator(renderer); envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); } catch (_) { envTex = null; } }
      setSection(null); for (const [g] of prev.vis) g.visible = false;
      scene.fog = null; scene.background = null; scene.environment = envTex; prev.envI = scene.environmentIntensity; scene.environmentIntensity = 0.45;
      for (const c of modelGroup.children) {
        const front = c.isMesh && c.userData && c.userData.body && c.material && c.material.side !== THREE.BackSide;
        if (front) { swapped.push([c, c.material]); c.material = phys(o.looks ? o.looks(c.userData.body) : null, '#' + c.material.color.getHexString()); }
        else if (c.visible) { hiddenObjs.push(c); c.visible = false; }
      }
      for (const [id, a] of asms) {
        if (!a.obj.visible) continue;
        const fc = a.fill.geometry.getAttribute('color'), lk = o.asmLook ? o.asmLook(id) : null, col = new THREE.Color((lk && lk.color) || VC.default_assembly), arr = fc.array;
        asmSaved.push([a, id, a.fill.material, a.lines.visible]);
        for (let i = 0; i < a.pv.parts.length; i++) { const p = a.pv.parts[i], st = a.st || {}, gone = (st.hid && st.hid[i]) || (o.dropCase && (st.tags || [])[i] === 'case'); for (let v = p.v0; v < p.v0 + p.vn; v++) { const k = v * 4; arr[k] = arr[k + 1] = arr[k + 2] = 255; arr[k + 3] = gone ? 0 : 255; } }
        fc.clearUpdateRanges(); fc.needsUpdate = true;
        const m = phys(lk, '#' + col.getHexString()); m.vertexColors = true; m.alphaTest = 0.5; m.side = THREE.DoubleSide; a.fill.material = m; a.lines.visible = false;
      }
      renderer.setPixelRatio(1); renderer.setSize(w, hh, false);
      const fr = o.frame;
      if (cam === persp) { persp.aspect = W / H; if (fr) persp.setViewOffset(W, H, fr.x - insetL / 2, fr.y + inset / 2, fr.w, fr.h); else if (inset > 0 || insetL > 0) persp.setViewOffset(W, H, -insetL / 2, inset / 2, W, H); else persp.clearViewOffset(); }
      else if (fr) ortho.setViewOffset(W, H, fr.x - insetL / 2, fr.y + inset / 2, fr.w, fr.h);
      cam.updateProjectionMatrix();
      const beauty = (() => { renderer.setClearColor(bg, 1); renderer.render(scene, cam); return read(); })();
      // mask: everything drawn white on black
      const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, alphaTest: 0.5, vertexColors: false });
      const asmWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, alphaTest: 0.5, vertexColors: true });
      const put = (m, am) => { for (const [c] of swapped) c.material = m; for (const [a] of asmSaved) a.fill.material = am; };
      const keepPhys = swapped.map(([c]) => c.material), keepAsm = asmSaved.map(([a]) => a.fill.material);
      renderer.setClearColor(0x000000, 1); put(white, asmWhite); renderer.render(scene, cam); const mask = read();
      // depth: near and far hug the model's bounding sphere, so the grey levels are spent on the object
      const ctr = bounds.getCenter(new THREE.Vector3()), rad = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 1), dc = cam.position.distanceTo(ctr);
      if (cam === persp) { cam.near = Math.max(0.1, dc - rad * 1.05); cam.far = dc + rad * 1.05; } else { cam.near = dc - rad * 1.05; cam.far = dc + rad * 1.05; }
      cam.updateProjectionMatrix();
      const dm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), adm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, alphaTest: 0.5 }); adm.vertexColors = true;
      put(dm, adm); renderer.render(scene, cam); const depth = read();
      for (let i = 0; i < swapped.length; i++) swapped[i][0].material = keepPhys[i]; for (let i = 0; i < asmSaved.length; i++) asmSaved[i][0].fill.material = keepAsm[i];
      white.dispose(); asmWhite.dispose(); dm.dispose(); adm.dispose();
      out = { width: w, height: hh, beauty, mask, depth };
    } finally {
      for (const [c, m] of swapped) { if (c.material !== m) c.material.dispose(); c.material = m; }
      for (const c of hiddenObjs) c.visible = true;
      for (const [a, id, m, lv] of asmSaved) { if (a.fill.material !== m) a.fill.material.dispose(); a.fill.material = m; a.lines.visible = lv; paintAll(a, id); }
      for (const [g, v] of prev.vis) g.visible = v;
      scene.fog = prev.fog; scene.background = prev.bgc; scene.environment = prev.env; if (prev.envI != null) scene.environmentIntensity = prev.envI; renderer.setClearColor(prev.clear, prev.clearA);
      cam.near = prev.near; cam.far = prev.far; if (cam === ortho) ortho.clearViewOffset();
      if (prev.sec) setSection(prev.sec.axis, prev.sec.offset); else setSection(null);
      renderer.setPixelRatio(prev.ratio); resize(); controls.update();
    }
    return out;
  }
  /** Move the camera away from (k > 1) or towards the target by a factor: the Render tab fits the model to its framing guide after a Fit. */
  /** Slides the picture, with no zoom and no turn, until the middle of a box stands between two heights of the window. Nothing moves when it does already. */
  function reveal(box, top, bottom) {
    cam.updateMatrixWorld(true);
    const c = box.min.map((v, i) => (v + box.max[i]) / 2), r = renderer.domElement.getBoundingClientRect(), [dx, dy] = shiftInto(screenPoint(...c), { left: r.left + 40, right: r.right - 40, top, bottom }); if (!dx && !dy) return;
    const far = new THREE.Vector3(...c).sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3()));
    const mm = cam === persp ? (2 * far * Math.tan((persp.fov * Math.PI) / 360)) / r.height : (ortho.top - ortho.bottom) / ortho.zoom / r.height, b = camBasis();
    const by = new THREE.Vector3(...b.right).multiplyScalar(-dx * mm).addScaledVector(new THREE.Vector3(...b.up), dy * mm);
    controls.target.add(by); cam.position.add(by); controls.update(); emitCamera();
  }
  function zoomBy(k) { if (!(k > 0)) return; if (cam === persp) { const d = persp.position.clone().sub(controls.target).multiplyScalar(k); persp.position.copy(controls.target).add(d); fogFor(d.length()); } else { ortho.zoom /= k; ortho.updateProjectionMatrix(); } controls.update(); emitCamera(); }
  /** The live canvas size in CSS pixels and the part of it that a sheet covers (the framing guide fits the rest). */
  const viewSize = () => ({ w: el.clientWidth || 1, h: el.clientHeight || 1, insetB: inset, insetL });

  const toScreen = (p) => { const v = new THREE.Vector3(...p).project(cam), r = renderer.domElement.getBoundingClientRect(); return [((v.x + 1) / 2) * r.width + r.left, ((1 - v.y) / 2) * r.height + r.top]; };
  const api = { setInset, setSideInset, reveal, setAssemblies, setPartOffset, hoverPart, asmInfo, asmBox, toScreen, pickAt: (x, y) => hitAt(x, y, false, true), setHighlight, camBasis, hoverCount: () => hoverGroup.children.length, setGhost, ghostCount: () => ghostGroup.children.length, groundAt, setCursor, cursor: () => renderer.domElement.style.cursor, viewDir, emitCamera, isOrtho: () => cam === ortho, setResult, setOverlays, probe, screenPoint, onFrame, fit, setView, setNav, setGrid: (on) => { grid.visible = !!on; }, gridOn: () => grid.visible, getNav: () => navMode, setOrtho, setSection, setEdges, setMarks, setKeepBoxes, capture, captureLayers, viewSize, zoomBy, setTheme, getBounds, attachGizmo, detachGizmo, setBodyPreview, clearBodyPreview, bodyPreviewCount: () => bodyPrev.size, bodyShift: (name) => { const o = modelGroup.children.find((c) => c.userData && c.userData.body === name && c.isMesh); return o && !o.matrixAutoUpdate ? o.matrix.elements.slice(12, 15) : null; }, isDragging: () => gizmo.dragging, snapshot: () => { renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png'); } };
  // every call that can change the picture asks for a frame; reads (called from frame callbacks, every frame) do not, or the view would never rest
  const READS = new Set(['asmInfo', 'asmBox', 'toScreen', 'pickAt', 'camBasis', 'hoverCount', 'ghostCount', 'groundAt', 'cursor', 'viewDir', 'isOrtho', 'probe', 'screenPoint', 'gridOn', 'getNav', 'viewSize', 'getBounds', 'bodyPreviewCount', 'bodyShift', 'isDragging', 'snapshot']);
  for (const [k, fn] of Object.entries(api)) if (typeof fn === 'function' && !READS.has(k)) api[k] = function (...a) { kick(); return fn.apply(this, a); };
  api.frames = () => frameCount; api.requestFrame = kick;
  return api;
}
