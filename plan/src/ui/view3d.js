// The 3D view: the same plan as solids, with the sun where it is at that place, day and hour. three.js is loaded with the page but the
// scene is only built when the view is opened.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { offsetLine, centroid } from '../geo.js';
import { place, bez } from '../network.js';
import { TYPES } from '../sim.js';
import { Land } from './ground3d.js';

/** Sun height and bearing (radians, bearing clockwise from north) at local solar time. Good to about a degree. */
export function sunAt(lat, day, hour) {
  const d = Math.PI / 180, dec = -23.44 * d * Math.cos(((2 * Math.PI) / 365) * (day + 10)), H = (hour - 12) * 15 * d, f = lat * d;
  const h = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(-Math.sin(H) * Math.cos(dec), Math.cos(f) * Math.sin(dec) - Math.sin(f) * Math.cos(dec) * Math.cos(H));
  return { height: h, bearing: (az + 2 * Math.PI) % (2 * Math.PI) };
}
export class View3D {
  /** on: { lost, back }, told when the device takes the picture away for want of graphics memory and when it gives it back. */
  constructor(el, on = {}) {
    this.el = el; const r = (this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; this.old = true; this.level = 0; this.pace = 0; el.appendChild(r.domElement); r.domElement.style.touchAction = 'none';
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(38, 1, 2, 9000); this.cam.up.set(0, 0, 1); this.cam.position.set(-420, -720, 520); this.ctl = new OrbitControls(this.cam, r.domElement); this.ctl.enableDamping = true; this.ctl.dampingFactor = 0.12; this.ctl.maxPolarAngle = 1.5; this.ctl.minDistance = 25; this.ctl.maxDistance = 4000; this.ctl.zoomToCursor = true; this.ctl.addEventListener('change', () => { this.old = true; });
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6); this.sun.castShadow = true; { const k = matchMedia('(pointer:coarse)').matches ? 2048 : 4096; this.sun.shadow.mapSize.set(k, k); } this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6; this.sky = new THREE.HemisphereLight(0xffffff, 0x999999, 1.1); this.scene.add(this.sun, this.sun.target, this.sky); this.group = new THREE.Group(); this.scene.add(this.group);
    new ResizeObserver(() => this.size()).observe(el); this.size(); this.day = 355; this.hour = 15.5;
    const cv = r.domElement; cv.tabIndex = 0; cv.setAttribute('role', 'application'); cv.setAttribute('aria-roledescription', '3D view'); this.name(''); cv.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && this.key(e.key, e.shiftKey)) { e.preventDefault(); e.stopPropagation(); } });
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; on.lost?.(); }); cv.addEventListener('webglcontextrestored', () => { this.lost = false; this.old = true; this.at = null; this.r.shadowMap.needsUpdate = true; on.back?.(); }); // the scene is kept, so it is drawn again as it was
  }
  name(t) { this.r.domElement.setAttribute('aria-label', `${t ? `${t} in 3D` : '3D view'}. Arrow keys turn it, with Shift they move it, plus and minus go nearer and further.`); }
  /** One press of a key: arrows turn the view about its middle, with Shift they move it, plus and minus go nearer and further. True when the key did something. */
  key(k, shift) {
    const A = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k], C = this.ctl, T = C.target, v = this.cam.position.clone().sub(T), near = v.length(), zoom = { '+': 0.85, '=': 0.85, '-': 1 / 0.85, _: 1 / 0.85 }[k]; if (!A && !zoom) return false;
    if (zoom) v.setLength(Math.max(C.minDistance, Math.min(C.maxDistance, near * zoom))); else if (shift) { const h = Math.hypot(v.x, v.y) || 1, [fx, fy] = [-v.x / h, -v.y / h], d = near * 0.08; T.x += (fx * A[1] + fy * A[0]) * d; T.y += (fy * A[1] - fx * A[0]) * d; }
    else { const turn = Math.atan2(v.y, v.x) + A[0] * 0.12, tilt = Math.max(0.05, Math.min(C.maxPolarAngle, Math.acos(Math.max(-1, Math.min(1, v.z / near))) - A[1] * 0.08)); v.set(near * Math.sin(tilt) * Math.cos(turn), near * Math.sin(tilt) * Math.sin(turn), near * Math.cos(tilt)); }
    this.cam.position.copy(T).add(v); C.update(); this.old = true; return true;
  }
  size() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.old = true; this.r.setSize(w, h, false); this.r.domElement.style.width = w + 'px'; this.r.domElement.style.height = h + 'px'; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); const k = this.perPx(); this.landG?.traverse((o) => { if (o.isSprite) o.scale.set(52 * k, 20 * k, 1); }); }
  /** How large one pixel of the screen is at arm's length, for marks that keep their size. */
  perPx() { return (2 * Math.tan((this.cam.fov * Math.PI) / 360)) / (this.el.clientHeight || 800); }
  setSun(day, hour) { this.day = day; this.hour = hour; const s = sunAt(this.data?.view.origin[0] || 0, day, hour), R = this.reach || 1000, up = s.height > 0.02; this.sun.visible = up; this.sun.position.set(Math.sin(s.bearing) * Math.cos(s.height) * R * 2, Math.cos(s.bearing) * Math.cos(s.height) * R * 2, Math.max(0.05, Math.sin(s.height)) * R * 2); const D = this.dark; this.sun.intensity = up ? (D ? 1.2 : 1.6) + 0.8 * Math.min(1, Math.sin(s.height) * 2) : 0; this.sky.intensity = up ? (D ? 1.1 : 2.1) : 0.7; this.r.shadowMap.needsUpdate = true; this.old = true; return s; }
  /** Slower than eight frames a second for a while: fewer pixels, then coarser shadows, so that the page stays quick under the hand. */
  ease() { if (this.level > 2) return; this.level++; this.pace = 0; this.r.setPixelRatio([1, 0.75, 0.5][this.level - 1] * Math.min(1, devicePixelRatio || 1)); const k = [2048, 1024, 1024][this.level - 1], s = this.sun.shadow; if (s.mapSize.x > k) { s.mapSize.set(k, k); s.map?.dispose(); s.map = null; } this.r.shadowMap.needsUpdate = true; this.size(); }
  set(data, c, keep) {
    this.data = data; this.dark = !!c.dark; const v = data.view, G = this.group; for (const o of [...G.children]) { o.traverse((q) => { q.geometry?.dispose(); q.material?.map?.dispose(); q.material?.dispose?.(); }); G.remove(o); } const col = (h) => new THREE.Color(h); const ground = col(c.ground); this.scene.background = ground; const B = v.box, R = (this.reach = Math.hypot(B[2], B[3])); this.scene.fog = new THREE.Fog(ground, R, R * 4);
    const L = (this.land = this.ground?.g ? new Land(this.ground.g, B) : null), low = L ? L.floor - 0.4 : 0; this.landG = null;
    const mat = (h, o = {}) => new THREE.MeshLambertMaterial({ color: col(h), ...o }), paint = (h, o = {}) => new THREE.MeshBasicMaterial({ color: col(h), ...o }), flat = (geo, m, z) => { const o = new THREE.Mesh(L ? L.drape(geo, z) : geo, m); if (!L) o.position.z = z; G.add(o); return o; }, stand = (ring) => (L ? L.under(ring) : [0, 0]);
    // the ground keeps the map's own colours; only the shadows are laid over it
    { const o = new THREE.Mesh(new THREE.CircleGeometry(R * 4, 64), paint(c.ground)), m = new THREE.ShadowMaterial({ opacity: c.dark ? 0.5 : 0.24, color: 0x0a1a22, depthWrite: false }); o.position.z = low; G.add(o); if (L) G.add(L.shadows(m)); else { const s = new THREE.Mesh(new THREE.PlaneGeometry(R * 4, R * 4), m); s.position.z = 0.36; s.receiveShadow = true; G.add(s); } this.c = c; this.relief(); }
    const shapes = (rings) => rings.map((r) => new THREE.Shape(r.map((p) => new THREE.Vector2(p[0], p[1])))); const lands = (l) => l.map((a) => { const [q] = shapes([a.ring]); if (a.holes) q.holes = shapes(a.holes); return q; }), g = v.areas.filter((a) => a.kind === 'green'), w = v.areas.filter((a) => a.kind === 'water');
    if (g.length) flat(new THREE.ShapeGeometry(lands(g)), paint(c.green), 0.06); if (w.length) flat(new THREE.ShapeGeometry(lands(w)), paint(c.water), 0.12);
    const ribbon = (list, z) => { const P = [], I = []; for (const [pts, wd] of list) { const a = offsetLine(pts, wd / 2), b = offsetLine(pts, -wd / 2), n = P.length / 3; a.forEach((p, i) => { P.push(p[0], p[1], z, b[i][0], b[i][1], z); if (i) { const k = n + 2 * i; I.push(k - 2, k - 1, k, k - 1, k + 1, k); } }); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setIndex(I); q.computeVertexNormals(); return q; };
    flat(ribbon(v.roads.filter((r) => !r.closed).map((r) => [r.pts, (r.f + r.b) * r.laneW + 3]), 0.18), paint(c.kerb || c.edge, { side: THREE.DoubleSide }), 0); for (const q of v.rounds || []) { flat(new THREE.CircleGeometry(q.r - 2.6, 32).translate(q.x, q.y, 0), paint(c.green), 0.3); } flat(ribbon(v.roads.filter((r) => !r.closed).map((r) => [r.pts, (r.f + r.b) * r.laneW]), 0.26), paint(c.road, { side: THREE.DoubleSide }), 0); const closed = v.roads.filter((r) => r.closed); if (closed.length) flat(ribbon(closed.map((r) => [r.pts, (r.f + r.b) * r.laneW + 3]), 0.27), paint(c.green, { side: THREE.DoubleSide }), 0);
    G.add(this.solids(v.buildings.map((b) => { const [lo, z] = stand(b.ring); return [b.ring, lo, z + b.h]; }), mat(c.build3)));
    const plots = data.facts.filter(([, f]) => f.ring); if (plots.length) { const fl = []; for (const [p, f] of plots) { const [lo, z] = stand(f.ring); for (let i = 0; i < f.floors; i++) fl.push([f.ring, i ? z + i * p.floorH + 0.15 : lo + 0.15, z + (i + 1) * p.floorH - 0.25]); } G.add(this.solids(fl, new THREE.MeshLambertMaterial({ color: col(c.acc).lerp(new THREE.Color(0xffffff), c.dark ? 0 : 0.42) }))); }
    for (const [p] of data.facts) flat(new THREE.ShapeGeometry(shapes([p.ring])), paint(p.use === 'park' ? c.green : c.kerb || c.edge), 0.3);
    const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(c.ink), 6000); cars.castShadow = true; cars.count = 0; cars.frustumCulled = false; this.cars = cars; G.add(cars);
    const s = this.sun.shadow.camera; s.left = -R; s.right = R; s.top = R; s.bottom = -R; s.near = 1; s.far = R * 5; s.updateProjectionMatrix(); this.setSun(this.day, this.hour); if (!keep) { this.cam.position.set(-R * 0.45, -R * 0.95, R * 0.62); this.ctl.target.set(0, 0, 0); }
  }
  /** Puts the ground in the scene, or changes how it looks: `ground` = { g, lines, shade, ends, lift, sets, step, ink, halo }, from ui/ground.js. */
  relief() {
    this.old = true; const L = this.land, q = this.ground, G = this.group; if (this.landG) { G.remove(this.landG); this.landG.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); }); this.landG = null; } if (!L || !q?.g) return; const N = (this.landG = new THREE.Group());
    N.add(L.surface({ colour: new THREE.Color(this.c.ground), shade: q.shade, dark: this.dark, ends: q.ends, lift: q.lift })); if (q.lines) { N.add(L.lines(q.sets, q.ink)); N.add(L.numbers(q.sets.flatMap((s) => (s.number ? s.lines : [])), q.step, { ink: q.ink, halo: q.halo, px: this.perPx() })); } G.add(N);
  }
  /** The ground under a spot of the screen: [x, y, height], or null. */
  spot(cx, cy) { if (!this.land) return null; const b = this.r.domElement.getBoundingClientRect(), r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(((cx - b.left) / b.width) * 2 - 1, 1 - ((cy - b.top) / b.height) * 2), this.cam); return this.land.meet(r.ray.origin, r.ray.direction); }
  /** Many prisms in one mesh. */
  solids(list, m) {
    const P = [], N = []; for (const [ring, z0, z1] of list) { const n = ring.length; for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l; P.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z0, b[0], b[1], z1, a[0], a[1], z1); for (let k = 0; k < 6; k++) N.push(nx, ny, 0); }
      const v = ring.map((p) => new THREE.Vector2(p[0], p[1])); for (const t of THREE.ShapeUtils.triangulateShape(v, [])) { const [a, b, c] = t.map((i) => ring[i]), up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; for (const q of up ? [a, b, c] : [a, c, b]) { P.push(q[0], q[1], z1); N.push(0, 0, 1); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o;
  }
  look(ring) { const c = centroid(ring); this.ctl.target.set(c[0], c[1], this.land ? this.land.lift(c[0], c[1]) : 0); }
  /** The view at its full sharpness, handed to `put` as a canvas: for a picture to keep. */
  shot(sim, put) { if (this.lost) return false; const k = this.r.getPixelRatio(), full = Math.min(2, devicePixelRatio || 1), set = (v) => { if (k !== full) { this.r.setPixelRatio(v); this.size(); } }; set(full); this.frame(sim, 0, true); const ok = put(this.r.domElement); set(k); return ok; }
  /** Draws the view when something in it has moved since the last time, or when told to. */
  frame(sim, ahead = 0, force = false) {
    if (!this.data || this.lost) return; const now = performance.now(), at = sim ? sim.t + ahead : -1; this.ctl.update(); if (!force && !this.old && at === this.at) { this.last = 0; return; } const gap = this.last ? Math.min(400, now - this.last) : 0; this.last = now; if (gap > 0) { this.pace = this.pace ? this.pace * 0.8 + gap * 0.2 : gap; if (this.pace > 125 && (this.slow = (this.slow || 0) + 1) > 3) { this.slow = 0; this.ease(); } else if (this.pace <= 125) this.slow = 0; }
    if (at !== this.at && !(this.beat = ((this.beat || 0) + 1) % 8)) this.r.shadowMap.needsUpdate = true; this.at = at; this.old = false; const side = this.data.net.side, M = new THREE.Matrix4(); let i = 0;
    if (sim) for (const p of sim.P) for (const v of p.veh) { if (i >= 6000) break; const s = Math.min(p.len, v.s + v.v * ahead) - v.len / 2; let q; if (p.conns !== undefined) q = place(p, s, v.y, side); else { const a = place(p.from, p.from.len, v.y, side), b = place(p.to, 0, v.yb, side), u = Math.max(0, Math.min(1, s / p.len)), c = bez(a, b, u), e = bez(a, b, Math.min(1, u + 0.05)), f = bez(a, b, Math.max(0, u - 0.05)), h = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1; q = { x: c[0], y: c[1], ux: (e[0] - f[0]) / h, uy: (e[1] - f[1]) / h }; } const h = v.type === 'bus' || v.type === 'truck' ? 3.1 : v.type === 'two' ? 1.5 : 1.5; const L = this.land, a = L ? L.lift(q.x + (q.ux * v.len) / 2, q.y + (q.uy * v.len) / 2) : 0, e = L ? L.lift(q.x - (q.ux * v.len) / 2, q.y - (q.uy * v.len) / 2) : 0; M.set(q.ux * v.len, -q.uy * v.w, 0, q.x, q.uy * v.len, q.ux * v.w, 0, q.y, a - e, 0, h, h / 2 + 0.3 + (a + e) / 2, 0, 0, 0, 1); this.cars.setMatrixAt(i++, M); }
    this.cars.count = i; this.cars.instanceMatrix.needsUpdate = true; { const D = this.cam.position.distanceTo(this.ctl.target), R = this.reach, f = this.scene.fog; f.near = D + R * 0.5; f.far = D + R * 2; } /* the far side fades into the page, from wherever it is looked at */ this.r.render(this.scene, this.cam);
  }
}
export { TYPES };
