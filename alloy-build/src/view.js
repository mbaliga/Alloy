// The 3D and plan view (three.js, WebGL). It draws bodies and previews and answers "what is under the pointer". It never changes the building.
// The document is in millimetres; the scene is in metres, Z up.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { num, VIEWPORT } from '../../packages/core/src/tokens.js';
import { massMesh } from './land.js';
import { MATERIALS } from './doc.js';
import { createSkyView } from './skyview.js';
import { createFlatView } from './flatview.js';
import { fitIn } from './fit.js';

const K = 1e-3, hex = (h) => new THREE.Color(h), AXC = VIEWPORT.axes, FX = VIEWPORT.fixed;
const TH = (t) => ({ bg: num(VIEWPORT[t].bg), line: VIEWPORT[t].line_rgb, glow: VIEWPORT[t].glow_rgb, edge: num(VIEWPORT[t].edge) });
const THEMES = { dark: TH('dark'), light: TH('light') }, UPZ = new THREE.Vector3(0, 0, 1);

function makeGrid() { // the family's grid: it blooms under the model and dissolves with distance
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uC: { value: new THREE.Vector2() }, uR: { value: 12 }, uL: { value: new THREE.Vector3() }, uG: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 vP; uniform vec2 uC; uniform float uR; uniform vec3 uL, uG;
      float g(vec2 p, float s){ vec2 q = p / s, w = fwidth(q), a = abs(fract(q - 0.5) - 0.5) / w; return (1.0 - min(min(a.x, a.y), 1.0)) * (1.0 - smoothstep(0.25, 0.9, max(w.x, w.y))); }
      void main(){ float d = length(vP - uC), n = exp(-pow(d / (uR * 0.9), 2.0)), f = 1.0 - smoothstep(uR * 0.7, uR * 3.0, d);
        float l = max(g(vP, 1.0) * 0.4, g(vP, 5.0)) * f * f, a = l * (0.16 + 0.5 * n); if (a < 0.003) discard; gl_FragColor = vec4(mix(uL, uG, n * 0.6), a); }` }));
  m.renderOrder = -1; return m;
}

/** onLost(true) when the device takes the graphics away, onLost(false) when they are back. Without graphics at all the answer is a flat view: every call is there, and nothing is drawn. */
export function createView(el, { onFrame, onLost } = {}) {
  THREE.Object3D.DEFAULT_UP.copy(UPZ); let R; try { R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false }); } catch (e) { return createFlatView(el); }
  R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.localClippingEnabled = true; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.toneMapping = THREE.NoToneMapping; el.appendChild(R.domElement);
  const scene = new THREE.Scene(), persp = new THREE.PerspectiveCamera(38, 1, 0.1, 600), ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -500, 500); let cam = persp, theme = THEMES.light, dirty = true, isPlan = false;
  persp.position.set(-9, -16, 12); const ctl = new OrbitControls(persp, R.domElement); ctl.enableDamping = true; ctl.dampingFactor = 0.14; ctl.maxPolarAngle = Math.PI * 0.94; ctl.zoomToCursor = true; ctl.addEventListener('change', () => { dirty = true; });
  scene.fog = new THREE.Fog(theme.bg, 60, 220);
  const hemi = new THREE.HemisphereLight(num(FX.sky_light), 0x7d8689, 2.1), sun = new THREE.DirectionalLight(0xffffff, 2), fill = new THREE.DirectionalLight(num(FX.fill_light), 0.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; fill.position.set(8, 10, 6); scene.add(hemi, sun, sun.target, fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.17 })); ground.receiveShadow = true; let land = 0; ground.position.z = -0.002; const grid = makeGrid(); scene.add(ground, grid);
  const G = { model: new THREE.Group(), cap: new THREE.Group(), over: new THREE.Group(), face: new THREE.Group(), under: new THREE.Group() }; Object.values(G).forEach((g) => scene.add(g));
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0), meshes = new Map(); // key -> { sig, mesh, edges, body }
  let planes = [], sel = new Set(), box = new THREE.Box3(), top = Infinity, hiddenRoof = false, sunDir = [-0.8, -0.42, 0.85];

  const matOf = (b) => { const c = hex(MATERIALS[b.mat]?.color || FX.default_body); return b.mat === 'glass' ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }); };
  function setBodies(bodies) {
    const live = new Set(); box = new THREE.Box3();
    for (const b of bodies) {
      live.add(b.key); const m = meshes.get(b.key); box.expandByPoint(new THREE.Vector3(...b.bbox.min).multiplyScalar(K)); box.expandByPoint(new THREE.Vector3(...b.bbox.max).multiplyScalar(K));
      if (m && m.sig === b.sig && m.body.mat === b.mat) { m.body = b; m.mesh.userData.body = b; continue; }
      if (m) drop(m); const g0 = new THREE.BufferGeometry(), p = new Float32Array(b.mesh.pos.length); for (let i = 0; i < p.length; i++) p[i] = b.mesh.pos[i] * K; g0.setAttribute('position', new THREE.BufferAttribute(p, 3)); g0.setIndex(new THREE.BufferAttribute(b.mesh.idx, 1));
      const g = toCreasedNormals(g0, 0.45); g0.dispose(); const mesh = new THREE.Mesh(g, matOf(b)); mesh.castShadow = b.mat !== 'glass'; mesh.receiveShadow = true; mesh.userData.body = b;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 22), new THREE.LineBasicMaterial({ color: theme.edge, transparent: true, opacity: 0.55 })); G.model.add(mesh, e); meshes.set(b.key, { sig: b.sig, mesh, edges: e, body: b });
    }
    for (const [k, m] of meshes) if (!live.has(k)) { drop(m); meshes.delete(k); }
    style(); placeGrid(); aim(); dirty = true;
  }
  const drop = (m) => { G.model.remove(m.mesh, m.edges); m.mesh.geometry.dispose(); m.mesh.material.dispose(); m.edges.geometry.dispose(); m.edges.material.dispose(); };
  function style() {
    for (const { mesh, edges, body } of meshes.values()) {
      const on = sel.has(body.id) || sel.has(body.el.of), roof = ['roof', 'parapet', 'dormer', 'dormer-roof'].includes(body.role) || body.el.type === 'dormer'; mesh.visible = edges.visible = body.bbox.min[2] < top - 1 && !(hiddenRoof && roof);
      mesh.material.clippingPlanes = edges.material.clippingPlanes = planes; mesh.material.side = planes.length ? THREE.DoubleSide : THREE.FrontSide;
      mesh.material.emissive.set(on ? num(FX.accent) : 0); mesh.material.emissiveIntensity = on ? 0.1 : 0; edges.material.color.set(on ? (theme === THEMES.dark ? num(FX.accent) : 0x0b7a58) : theme.edge); edges.material.opacity = on ? 1 : 0.55;
    }
  }
  function placeGrid() { const e = box.isEmpty(), c = e ? new THREE.Vector3(4, 3, 0) : box.getCenter(new THREE.Vector3()), s = e ? new THREE.Vector3(10, 10, 3) : box.getSize(new THREE.Vector3()), r = Math.max(8, Math.hypot(s.x, s.y) * 0.75), u = grid.material.uniforms; u.uC.value.set(c.x, c.y); u.uR.value = r; grid.scale.set(r * 7, r * 7, 1); grid.position.set(c.x, c.y, land - 0.004); }
  /** The ground outside, flat at a height or shaped by a survey, with the plot and the neighbours (land.js). */
  let siteKey = null, landMesh = null, covered = false, reliefG = null, dark = false;
  /** What lies underfoot where neither a survey nor its shading draws the ground: a flat floor, by day one that only takes shadows, by night one that also takes the moonlight. */
  const floor = () => { const flat = !covered && !landMesh; if (landMesh) landMesh.visible = !covered; grid.visible = flat; ground.visible = flat && !isPlan && !dark; night.floor.visible = flat && !isPlan; };
  const landG = new THREE.Group(); scene.add(landG);
  /** Contours and shading (relief.js): a group to draw, or null. `cover` = it brings its own surface, which takes the place of the plain one. */
  function relief(group, cover = false) { if (reliefG) { scene.remove(reliefG); reliefG.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); }); } reliefG = group; covered = !!group && cover; if (group) scene.add(group); floor(); dirty = true; }
  function setLand(mm, L) {
    if (Math.abs(land - mm * K) > 1e-6) { land = mm * K; ground.position.z = land - 0.002; grid.position.z = land - 0.004; dirty = true; }
    const key = L ? L.site : null; if (key === siteKey) return; siteKey = key; dirty = true; for (const m of [...landG.children]) { landG.remove(m); m.geometry.dispose(); m.material.dispose(); } landMesh = null; floor(); if (!L) return;
    const mesh = (pos, idx, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const f = g.toNonIndexed(); g.dispose(); f.computeVertexNormals(); const m = new THREE.Mesh(f, mat); landG.add(m); return m; }, line = (pts, color, dash) => { const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))), m = new THREE.Line(g, dash ? new THREE.LineDashedMaterial({ color, dashSize: 0.5, gapSize: 0.3 }) : new THREE.LineBasicMaterial({ color })); if (dash) m.computeLineDistances(); landG.add(m); return m; };
    if (L.surface) { const m = mesh(L.surface.points.flat(), L.surface.triangles.flat(), new THREE.MeshStandardMaterial({ color: 0xcfd6c4, roughness: 1, side: THREE.DoubleSide })); m.receiveShadow = true; landMesh = m; floor(); }
    for (const n of L.neighbours) { const b = massMesh(n), m = mesh(b.mesh.pos.map((v) => v * K), b.mesh.idx, new THREE.MeshStandardMaterial({ color: 0xdfe3e4, roughness: 1, transparent: true, opacity: 0.75 })); m.castShadow = true; }
    const on = (p) => [p[0] * K, p[1] * K, (L.heightAt(p) ?? mm) * K + 0.03], ring = (o) => { const out = []; o.forEach((p, i) => { const q = o[(i + 1) % o.length], N = L.surface ? 16 : 1; for (let j = 0; j < N; j++) out.push(on([p[0] + (q[0] - p[0]) * j / N, p[1] + (q[1] - p[1]) * j / N])); }); out.push(out[0]); return out; };
    if (L.plot) { line(ring(L.plot.outline), 0xb3432f); if (L.plot.may) line(ring(L.plot.may), 0xb3432f, true); }
  }
  function aim() { const c = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()), r = box.isEmpty() ? 10 : box.getSize(new THREE.Vector3()).length() * 0.75 + 2, d = new THREE.Vector3(...sunDir).normalize(); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(d, r * 2.5); const s = sun.shadow.camera; s.left = s.bottom = -r * 1.4; s.right = s.top = r * 1.4; s.near = 0.1; s.far = r * 6; s.updateProjectionMatrix(); sun.shadow.needsUpdate = true; }
  /** dir: unit vector to the sun, or null for the studio light. */
  function setSun(dir) { const up = dir && dir[2] > 0; sunDir = dir ? (up ? dir : [0, 0, 1]) : [-0.8, -0.42, 0.85]; sun.intensity = dir ? (up ? 2.6 * Math.min(1, dir[2] * 5 + 0.15) : 0) : 2.7; hemi.intensity = dir ? (up ? 2.2 : 0.6) : 2.7; aim(); dirty = true; }
  /**
   * The night, drawn by skyview.js over the light setSun gave. dir: unit vector to the moon, or to the sun at dusk. null goes back to the day, where clear (0 to 1)
   * is how much of a clear day's direct sun comes through the haze: what is lost lights the shadows.
   */
  const night = createSkyView({ scene, hemi, sun, fill });
  function setSky(sky, clear = 1) {
    dirty = true; dark = !!sky; floor(); if (!sky) { night.set(null); const lost = sun.intensity * (1 - clear); sun.intensity -= lost; hemi.intensity += lost * 0.45; return; }
    if (sky.dir) { sunDir = sky.dir; aim(); } const c = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()), r = box.isEmpty() ? 10 : box.getSize(new THREE.Vector3()).length(); night.set({ ...sky, at: { x: c.x, y: c.y, z: land, r: Math.max(30, r * 6) } });
  }
  /** Plan mode: looking straight down at a level, cut `cut` mm above it. caps: [{ loops, color }] drawn on the cut. */
  function setPlan(on, z = 0, cutZ = 0, caps = [], lines = []) {
    const was = isPlan; isPlan = on; planes = on ? [clip] : []; clip.constant = cutZ * K; top = on ? cutZ : Infinity; clear(G.cap);
    if (on) for (const c of caps) { const sh = shapes(c.loops); if (!sh.length) continue; const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: hex(c.color) })); m.position.z = cutZ * K + 0.001; m.scale.setScalar(K); const l = c.loops.flatMap((q) => q.flatMap((p, i) => { const n = q[(i + 1) % q.length]; return [p[0] * K, p[1] * K, 0, n[0] * K, n[1] * K, 0]; })), lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); const e = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: theme.edge })); e.position.z = cutZ * K + 0.004; G.cap.add(m, e); }
    if (on && lines.length) { const l = lines.flatMap((q) => q.pts.flatMap((p, i) => { const n = q.pts[i + 1] || (q.closed ? q.pts[0] : null); return n ? [p[0] * K, p[1] * K, 0, n[0] * K, n[1] * K, 0] : []; })), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); const e = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: theme.edge })); e.position.z = cutZ * K + 0.004; G.cap.add(e); }
    if (on !== was) { cam = on ? ortho : persp; ctl.object = cam; ctl.enableRotate = !on; ctl.screenSpacePanning = true; nav(); if (on) { ortho.up.set(0, 1, 0); } resize(); frame(); }
    sun.castShadow = !on; floor(); style(); dirty = true;
  }
  /** Drawings to trace: [{ key, kind:'image', url, corners, z, fade } | { key, kind:'dxf', lines, z, fade }], in mm. In plan they lie just under the cut, so floors do not hide them. */
  const under = new Map(); let underAt = [];
  function setUnder(list) {
    const live = new Set(list.map((u) => u.key)); for (const [k, m] of under) if (!live.has(k)) { G.under.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); under.delete(k); }
    for (const u of list) {
      let m = under.get(u.key);
      if (!m && u.kind === 'image') { const g = new THREE.BufferGeometry(), c = u.corners.map((p) => [p[0] * K, p[1] * K, 0]); g.setAttribute('position', new THREE.Float32BufferAttribute([c[0], c[1], c[2], c[0], c[2], c[3]].flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); const t = new THREE.TextureLoader().load(u.url, () => { dirty = true; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false })); }
      if (!m) { let n = 0; for (const l of u.lines) n += (l.length - 1) * 6; const a = new Float32Array(n); let i = 0; for (const l of u.lines) for (let j = 1; j < l.length; j++) { a[i++] = l[j - 1][0] * K; a[i++] = l[j - 1][1] * K; i++; a[i++] = l[j][0] * K; a[i++] = l[j][1] * K; i++; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x3f6f8f, transparent: true, depthWrite: false })); }
      m.material.opacity = u.fade; m.position.z = (isPlan ? top - 2 : u.z + 6) * K; m.renderOrder = 1; if (!under.has(u.key)) { under.set(u.key, m); G.under.add(m); }
    }
    underAt = list.flatMap((u) => u.corners); dirty = true;
  }
  /** While a drawing tool is held, the left button, one finger and the pen draw; the right or middle button and two fingers move the view. `finger` = a pen is in use, so a finger moves the view. */
  let drawing = false, fingerNav = false;
  function nav(d = drawing, finger = fingerNav) { drawing = d; fingerNav = finger; const M = THREE.MOUSE, T = THREE.TOUCH, one = isPlan ? 'PAN' : 'ROTATE'; ctl.mouseButtons = { LEFT: d ? null : M[one], MIDDLE: isPlan ? M.PAN : M.ROTATE, RIGHT: d ? M[one] : M.PAN }; ctl.touches = { ONE: d && !finger ? null : T[one], TWO: isPlan ? T.DOLLY_PAN : T.DOLLY_PAN }; }
  function shapes(loops) { const A = (l) => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0), out = loops.filter((l) => A(l) > 0).map((l) => new THREE.Shape(l.map((p) => new THREE.Vector2(p[0], p[1])))), inn = (p, s) => { let c = false; const q = s.getPoints(); for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i].y > p[1]) !== (q[j].y > p[1]) && p[0] < (q[j].x - q[i].x) * (p[1] - q[i].y) / (q[j].y - q[i].y) + q[i].x) c = !c; return c; }; for (const l of loops) if (A(l) < 0) { const s = out.find((x) => inn(l[0], x)); if (s) s.holes.push(new THREE.Path(l.map((p) => new THREE.Vector2(p[0], p[1])))); } return out; }
  const clear = (g) => { while (g.children.length) { const c = g.children.pop(); c.geometry?.dispose(); c.material?.dispose(); } };

  // ── what is under the pointer
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(); const cast = (x, y) => { const r = R.domElement.getBoundingClientRect(); v2.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1); cam.updateMatrixWorld(); ray.setFromCamera(v2, cam); return ray; }; // the camera as it is now, also before the next picture is drawn
  const visible = (h) => !(planes.length && h.point.z > clip.constant + 1e-4) && h.object.visible;
  /** { id, key, role, point (mm), normal, tri } of the nearest visible body, or null. */
  function pick(x, y, filter) { const hits = cast(x, y).intersectObjects([...meshes.values()].filter((m) => m.mesh.visible && (!filter || filter(m.body))).map((m) => m.mesh), false); let h = hits.find(visible);
    if (isPlan && planes.length) { const c = clip.constant, n = new Map(); for (const q of hits) if (q.point.z < c && q.object.visible) n.set(q.object, (n.get(q.object) || 0) + 1); const cut = [...n].find(([o, k]) => k % 2 && o.userData.body.bbox.max[2] * K > c); if (cut) { const b = cut[0].userData.body, q = onPlane(x, y, c / K); return { id: b.id, key: b.key, role: b.role, el: b.el, point: [...q, c / K], normal: [0, 0, 1], dist: 0 }; } } // what the plan cuts through lies on top
    if (!h) return null; const n = h.face.normal, b = h.object.userData.body; return { id: b.id, key: b.key, role: b.role, el: b.el, point: h.point.toArray().map((v) => v / K), normal: [n.x, n.y, n.z], dist: h.distance }; }
  /** Where the pointer meets the horizontal plane z (mm), or null. */
  function onPlane(x, y, z) { const r = cast(x, y).ray, d = r.direction.z; if (Math.abs(d) < 1e-4) return null; const t = (z * K - r.origin.z) / d; if (t < 0 && !isPlan) return null; const p = r.at(t, new THREE.Vector3()); return Math.abs(p.x) > 400 || Math.abs(p.y) > 400 ? null : [p.x / K, p.y / K]; }
  /** Position along the line p + s·n nearest to the pointer's ray, in mm. */
  function alongLine(x, y, p, n) { const r = cast(x, y).ray, o = new THREE.Vector3(...p).multiplyScalar(K), d = new THREE.Vector3(...n), w = o.clone().sub(r.origin), b = d.dot(r.direction), den = 1 - b * b; if (den < 1e-4) return null; return ((b * w.dot(r.direction) - w.dot(d)) / den) / K; }
  const toScreen = (p) => { cam.updateMatrixWorld(); const v = new THREE.Vector3(p[0] * K, p[1] * K, (p[2] || 0) * K).project(cam), r = R.domElement.getBoundingClientRect(); return [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top, v.z < 1]; };
  /** Millimetres in the model per screen pixel near p. */
  const mmPerPx = (p) => { const h = R.domElement.clientHeight || 1; return cam === ortho ? (ortho.top - ortho.bottom) / ortho.zoom / h / K : 2 * Math.tan(persp.fov * Math.PI / 360) * persp.position.distanceTo(new THREE.Vector3(p[0] * K, p[1] * K, (p[2] || 0) * K)) / h / K; };

  /** Light up the flat face a pick landed on. */
  function showFace(h, color = FX.accent) {
    clear(G.face); dirty = true; if (!h) return; const m = meshes.get(h.key); if (!m) return; const arc = h.el.path?.arc && Math.abs(h.normal[2]) < 0.1 ? h.el.path.arc : null, away = (x, y, a, b) => Math.sign((x / K - arc.c[0]) * a + (y / K - arc.c[1]) * b), N = m.mesh.geometry.attributes.normal.array, w0 = arc && away(h.point[0] * K, h.point[1] * K, h.normal[0], h.normal[1]); const p = m.mesh.geometry.attributes.position.array, n = h.normal, w = h.point[0] * K * n[0] + h.point[1] * K * n[1] + h.point[2] * K * n[2], out = [];
    for (let i = 0; i < p.length; i += 9) { let ok = true; if (arc) ok = Math.abs(N[i + 2]) < 0.1 && away(p[i], p[i + 1], N[i], N[i + 1]) === w0 && Math.abs(Math.hypot(p[i] / K - arc.c[0], p[i + 1] / K - arc.c[1]) - Math.hypot(h.point[0] - arc.c[0], h.point[1] - arc.c[1])) < 8; else for (let k = 0; k < 9 && ok; k += 3) if (Math.abs(p[i + k] * n[0] + p[i + k + 1] * n[1] + p[i + k + 2] * n[2] - w) > 1e-3) ok = false; if (ok) for (let k = 0; k < 9; k++) out.push(p[i + k] + (arc ? N[i + k] : n[k % 3]) * 0.003); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); G.face.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: hex(color), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: planes })));
  }
  /** Preview marks: [{ k:'line'|'area', pts (mm, [x,y,z]), color, closed, dash }]. */
  function overlay(list) {
    clear(G.over); dirty = true;
    for (const i of list) {
      const c = hex(i.color || (theme === THEMES.dark ? FX.accent : '#0b7a58')), P = i.pts.map((p) => new THREE.Vector3(p[0] * K, p[1] * K, (p[2] || 0) * K));
      if (i.k === 'area') { const g = new THREE.ShapeGeometry(new THREE.Shape(P.map((p) => new THREE.Vector2(p.x, p.y)))), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthTest: false })); m.position.z = P[0].z + 0.004; m.renderOrder = 5; G.over.add(m); continue; }
      const g = new THREE.BufferGeometry().setFromPoints(i.closed ? [...P, P[0]] : P), l = new THREE.Line(g, i.dash ? new THREE.LineDashedMaterial({ color: c, dashSize: 0.15, gapSize: 0.1, depthTest: false, transparent: true }) : new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true })); if (i.dash) l.computeLineDistances(); l.renderOrder = 6; G.over.add(l);
    }
  }
  function frame(only) {
    ctl.enableDamping = false; ctl.update(); // a view that still glides after a finger let go stops here, or it would drift off what is shown
    const b = new THREE.Box3(); if (only) for (const m of meshes.values()) if (only.has(m.body.id)) { b.expandByPoint(new THREE.Vector3(...m.body.bbox.min).multiplyScalar(K)); b.expandByPoint(new THREE.Vector3(...m.body.bbox.max).multiplyScalar(K)); } if (!only && (isPlan || box.isEmpty())) { if (!box.isEmpty()) b.copy(box); for (const p of underAt) b.expandByPoint(new THREE.Vector3(p[0] * K, p[1] * K, 0)); } if (b.isEmpty()) b.copy(box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(9, 7, 3)) : box);
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), w = el.clientWidth || 1, h = el.clientHeight || 1, asp = w / h;
    if (isPlan) { const H = Math.max(s.y, s.x / asp) * 1.5 + 1; ortho.zoom = 1; ortho.top = H / 2; ortho.bottom = -H / 2; ortho.right = H * asp / 2; ortho.left = -H * asp / 2; ortho.position.set(c.x, c.y, 100); ctl.target.set(c.x, c.y, 0); ortho.updateProjectionMatrix(); } else { const r = s.length() / 2 + 0.5, d = r / Math.sin(persp.fov * Math.PI / 360) / Math.min(1, asp) * 1.02, dir = persp.position.clone().sub(ctl.target).normalize(); if (!(dir.length() > 0.5) || dir.z > 0.98) dir.set(-0.5, -0.8, 0.5).normalize(); ctl.target.copy(c); persp.position.copy(c).addScaledVector(dir, d); }
    ctl.update(); ctl.enableDamping = true; dirty = true;
  }
  /** While a card lies over a part of the window: brings points (mm) into the part that is free, r in pixels. goBack() returns to where the view stood before, unless it was moved by hand since. */
  let stood = null, left = null; const where = () => [...cam.position.toArray(), ...ctl.target.toArray(), ortho.zoom], same = (a) => !!a && a.cam === cam && a.at.every((v, i) => Math.abs(v - where()[i]) < 1e-6);
  function showIn(pts, r) { ctl.enableDamping = false; ctl.update(); if (stood && !same(left)) stood = null; const from = { cam, at: where() }, moved = fitIn(cam, ctl.target, pts.map((p) => new THREE.Vector3(p[0] * K, p[1] * K, (p[2] || 0) * K)), r, el.clientWidth || 1, el.clientHeight || 1); ctl.update(); ctl.enableDamping = true; if (!moved) return; stood ||= from; left = { cam, at: where() }; dirty = true; }
  function goBack() { if (stood && same(left)) { ctl.enableDamping = false; ctl.update(); const a = stood.at; cam.position.set(...a.slice(0, 3)); ctl.target.set(...a.slice(3, 6)); ortho.zoom = a[6]; ortho.updateProjectionMatrix(); ctl.update(); ctl.enableDamping = true; dirty = true; } stood = left = null; }
  function look(dir) { const d = persp.position.distanceTo(ctl.target); persp.position.copy(ctl.target).addScaledVector(new THREE.Vector3(...dir).normalize(), d); ctl.update(); frame(); }
  function resize() { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; R.setSize(w, h); const up = Math.round(Math.min(52, h * 0.07)); persp.aspect = w / h; persp.setViewOffset(w, h, 0, up, w, h); ortho.setViewOffset(w, h, 0, up, w, h); persp.updateProjectionMatrix(); const H = ortho.top - ortho.bottom; ortho.right = H * w / h / 2; ortho.left = -ortho.right; ortho.updateProjectionMatrix(); dirty = true; }
  function setTheme(t) { theme = THEMES[t]; scene.background = new THREE.Color(theme.bg); scene.fog.color.set(theme.bg); const u = grid.material.uniforms; u.uL.value.set(...theme.line); u.uG.value.set(...theme.glow); ground.material.opacity = t === 'dark' ? 0.42 : 0.17; style(); dirty = true; }
  new ResizeObserver(resize).observe(el); resize(); setTheme('light');
  let lost = false; R.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; onLost?.(true); }); R.domElement.addEventListener('webglcontextrestored', () => { lost = false; dirty = true; sun.shadow.needsUpdate = true; onLost?.(false); });
  (function loop() { requestAnimationFrame(loop); ctl.update(); if (dirty && !lost && !document.hidden) { dirty = false; night.follow(cam); R.render(scene, cam); onFrame?.(); } })();
  return { setLand, relief, ray: (x, y) => { const r = cast(x, y).ray; return { o: r.origin.clone(), d: r.direction.clone() }; }, el: R.domElement, controls: ctl, setBodies, setPlan, setUnder, setSun, setSky, setTheme, pick, onPlane, alongLine, toScreen, mmPerPx, showFace, overlay, frame, showIn, goBack, look, nav, select(ids) { sel = new Set(ids); style(); dirty = true; }, roof(hide) { hiddenRoof = hide; style(); dirty = true; }, shot() { R.render(scene, cam); return new Promise((ok) => R.domElement.toBlob(ok, 'image/png')); }, get plan() { return isPlan; }, stats: () => ({ calls: R.info.render.calls, triangles: R.info.render.triangles }) };
}
