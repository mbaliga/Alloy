// The ground in the 3D view: a slab cut out of the land, true to scale, that streets, parks and buildings are laid on.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { colourAt, lightOn, sayHeight, numberSpots } from '../../../packages/site/src/relief.js';

export class Land {
  /** g: the ground (packages/site makeGround). Heights in the scene are above `zero`, the usual height here, so that nothing sits half a kilometre up. */
  constructor(g, box) {
    this.g = g; this.zero = Math.round(g.mean); const [a, b, c, d] = g.box, dx = Math.max(g.base ? g.base.dx : 5, Math.sqrt(((c - a) * (d - b)) / 1.4e5)); this.dx = dx; this.nx = Math.max(2, Math.round((c - a) / dx) + 1); this.ny = Math.max(2, Math.round((d - b) / dx) + 1); this.sx = (c - a) / (this.nx - 1); this.sy = (d - b) / (this.ny - 1); this.box = [a, b, c, d]; this.view = box;
    const r = g.range() || [this.zero, this.zero]; this.floor = r[0] - this.zero - Math.max(5, (r[1] - r[0]) * 0.18);
  }
  lift(x, y) { return this.g.stand(x, y) - this.zero; }
  /** Triangles of the slab: { pos, idx, top } with the first `top` corners on the surface and the sides after them. */
  mesh() {
    if (this.M) return this.M; const { nx, ny, sx, sy, box: [a, b], g } = this, pos = [], idx = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = a + i * sx, y = b + j * sy; pos.push(x, y, this.lift(x, y)); }
    const inside = (x, y) => g.patches.some((p) => x >= p.box[0] && x <= p.box[2] && y >= p.box[1] && y <= p.box[3] && p.heightAt(x, y) != null);
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const c = j * nx + i, x = a + i * sx, y = b + j * sy; if (g.patches.length && inside(x, y) && inside(x + sx, y) && inside(x, y + sy) && inside(x + sx, y + sy)) continue; idx.push(c, c + 1, c + nx + 1, c, c + nx + 1, c + nx); }
    for (const p of g.patches) { const at = pos.length / 3; if (p.surface) { for (const q of p.surface.points) pos.push(q[0], q[1], q[2] - this.zero + 0.01); for (const t of p.surface.triangles) idx.push(at + t[0], at + t[1], at + t[2]); continue; } const G = p.grid, k = Math.max(1, Math.ceil(Math.sqrt((G.nx * G.ny) / 1.6e5))), W = Math.floor((G.nx - 1) / k) + 1, H = Math.floor((G.ny - 1) / k) + 1, z = (i, j) => G.z[j * k * G.nx + i * k]; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const v = z(i, j); pos.push(G.x0 + i * k * G.dx, G.y0 + j * k * G.dx, v === v ? v - this.zero + 0.01 : 0); } for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) { const s = z(i, j) + z(i + 1, j) + z(i, j + 1) + z(i + 1, j + 1); if (s !== s) continue; const c = at + j * W + i; idx.push(c, c + 1, c + W + 1, c, c + W + 1, c + W); } }
    const top = pos.length / 3, rim = []; for (let i = 0; i < nx - 1; i++) rim.push(i); for (let j = 0; j < ny - 1; j++) rim.push(j * nx + nx - 1); for (let i = nx - 1; i > 0; i--) rim.push((ny - 1) * nx + i); for (let j = ny - 1; j > 0; j--) rim.push(j * nx); rim.forEach((c) => { pos.push(pos[3 * c], pos[3 * c + 1], pos[3 * c + 2], pos[3 * c], pos[3 * c + 1], this.floor); }); const n = rim.length, side = []; for (let i = 0; i < n; i++) { const p = top + 2 * i, q = top + 2 * ((i + 1) % n); side.push(p, p + 1, q + 1, p, q + 1, q); }
    return (this.M = { pos: new Float32Array(pos), idx, side, top });
  }
  /** The slab as a surface to look at: the map's own ground colour with light on the slopes, or the height scale. */
  surface({ colour, shade, dark, ends, lift }) {
    const { pos, idx, side, top } = this.mesh(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex([...idx, ...side]); g.computeVertexNormals(); const N = g.attributes.normal.array, C = new Float32Array(pos.length), base = [colour.r, colour.g, colour.b], q = new THREE.Color();
    // the light is worked out from the surface alone, not from the sides that hang below it
    const n = new Float32Array(3 * top), E = (k, a, b) => pos[3 * b + k] - pos[3 * a + k]; for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]], ux = E(0, a, b), uy = E(1, a, b), uz = E(2, a, b), vx = E(0, a, c), vy = E(1, a, c), vz = E(2, a, c), x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { n[3 * v] += x; n[3 * v + 1] += y; n[3 * v + 2] += z; } }
    for (let i = 0; i < pos.length / 3; i++) { if (i >= top) { C.set(base.map((v) => v * (dark ? 1.5 : 0.82)), 3 * i); continue; } const z = n[3 * i + 2] || 1, l = lightOn(-n[3 * i] / z, -n[3 * i + 1] / z, shade ? lift : lift * 0.6); if (shade) { const c = colourAt((pos[3 * i + 2] + this.zero - ends[0]) / (ends[1] - ends[0]), dark); q.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); C.set([q.r * l * l, q.g * l * l, q.b * l * l], 3 * i); } else C.set(base.map((v) => Math.min(1, v * (dark ? 1 + (l - 1) * 2.2 : l * l))), 3 * i); }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); void N; return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 }));
  }
  /** A second skin that shows only the shadows. */
  shadows(m) { const { pos, idx } = this.mesh(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.position.z = 0.36; o.receiveShadow = true; return o; }
  /** Lays something flat on the ground, `off` metres above it. Long edges are cut so that they bend with it; both sides of an edge are cut alike, so no gaps open. */
  drape(geo, off) {
    const p = geo.attributes.position.array, I = geo.index ? geo.index.array : [...Array(p.length / 3).keys()], most = Math.max(12, this.dx * 1.3), out = [], add = (a, b, c, deep) => { const L = (q, r) => Math.hypot(q[0] - r[0], q[1] - r[1]), m = (q, r) => [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2, (q[2] + r[2]) / 2], ab = deep < 9 && L(a, b) > most, bc = deep < 9 && L(b, c) > most, ca = deep < 9 && L(c, a) > most; if (!ab && !bc && !ca) { out.push(a, b, c); return; } const d = deep + 1;
      if (ab && bc && ca) { const x = m(a, b), y = m(b, c), z = m(c, a); add(a, x, z, d); add(x, b, y, d); add(z, y, c, d); add(x, y, z, d); } else if (ab && bc) { const x = m(a, b), y = m(b, c); add(x, b, y, d); add(a, x, y, d); add(a, y, c, d); } else if (bc && ca) { const y = m(b, c), z = m(c, a); add(z, y, c, d); add(a, b, y, d); add(a, y, z, d); } else if (ca && ab) { const z = m(c, a), x = m(a, b); add(a, x, z, d); add(x, b, c, d); add(x, c, z, d); } else if (ab) { const x = m(a, b); add(a, x, c, d); add(x, b, c, d); } else if (bc) { const y = m(b, c); add(a, b, y, d); add(a, y, c, d); } else { const z = m(c, a); add(a, b, z, d); add(z, b, c, d); } };
    for (let i = 0; i < I.length; i += 3) { const v = [I[i], I[i + 1], I[i + 2]].map((k) => [p[3 * k], p[3 * k + 1], p[3 * k + 2]]); add(...v, 0); } const P = new Float32Array(out.length * 3); out.forEach((q, i) => { P[3 * i] = q[0]; P[3 * i + 1] = q[1]; P[3 * i + 2] = this.lift(q[0], q[1]) + q[2] + off; }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.dispose(); return g;
  }
  /** Lowest and usual ground under an outline. */
  under(ring) { let lo = Infinity, s = 0; for (const p of ring) { const z = this.lift(p[0], p[1]); lo = Math.min(lo, z); s += z; } return [lo - 0.3, s / ring.length]; }
  /** Contour lines with their heights. sets: [{ lines, width, opacity, dash }]. */
  lines(sets, colour) {
    const G = new THREE.Group(); for (const s of sets) { const P = []; for (const c of s.lines) { const L = c.closed ? [...c.line, c.line[0]] : c.line; for (let i = 1; i < L.length; i++) P.push(L[i - 1][0], L[i - 1][1], c.z - this.zero + 0.55, L[i][0], L[i][1], c.z - this.zero + 0.55); } if (!P.length) continue; const g = new LineSegmentsGeometry().setPositions(P), m = new LineMaterial({ color: colour, linewidth: s.width, transparent: true, opacity: s.opacity, fog: true, dashed: !!s.dash, dashSize: 7, gapSize: 6 }), o = new LineSegments2(g, m); if (s.dash) o.computeLineDistances(); o.frustumCulled = false; G.add(o); } return G;
  }
  /** Numbers that keep their size on the screen. */
  numbers(lines, step, { ink, halo, px, most = 36 }) {
    const G = new THREE.Group(), made = new Map(), wide = this.box[2] - this.box[0], spots = lines.flatMap((c) => numberSpots(c.line, c.closed, wide / 3, wide / 40).map((s) => ({ ...s, z: c.z }))).filter((s) => !this.view || (s.x > this.view[0] && s.x < this.view[2] && s.y > this.view[1] && s.y < this.view[3])).slice(0, most);
    for (const s of spots) { const t = sayHeight(s.z, step); if (!made.has(t)) { const c = document.createElement('canvas'), k = 3; c.width = 52 * k; c.height = 20 * k; const x = c.getContext('2d'); x.font = `600 ${12 * k}px ui-monospace,Menlo,Consolas,monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 5 * k; x.strokeStyle = halo; x.strokeText(t, 26 * k, 10 * k); x.fillStyle = ink; x.fillText(t, 26 * k, 10 * k); const q = new THREE.CanvasTexture(c); q.colorSpace = THREE.SRGBColorSpace; made.set(t, new THREE.SpriteMaterial({ map: q, sizeAttenuation: false, depthTest: true, transparent: true, fog: true })); } const o = new THREE.Sprite(made.get(t)); o.position.set(s.x, s.y, s.z - this.zero + 4); o.scale.set(52 * px, 20 * px, 1); G.add(o); } return G;
  }
  /** Where a line of sight meets the ground: [x, y, height], or null. */
  meet(o, d) {
    const [a, b, c, e] = this.box; let t0 = 0, t1 = 2e4; for (const [p, v, lo, hi] of [[o.x, d.x, a, c], [o.y, d.y, b, e]]) { if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return null; continue; } const q = [(lo - p) / v, (hi - p) / v].sort((x, y) => x - y); t0 = Math.max(t0, q[0]); t1 = Math.min(t1, q[1]); } if (t0 >= t1) return null;
    const over = (t) => o.z + d.z * t - this.lift(o.x + d.x * t, o.y + d.y * t), n = 160; let p = t0; if (over(p) < 0) return null; for (let i = 1; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n; if (over(t) <= 0) { let lo = p, hi = t; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (over(m) > 0) lo = m; else hi = m; } const x = o.x + d.x * hi, y = o.y + d.y * hi, z = this.g.heightAt(x, y); return z == null ? null : [x, y, z]; } p = t; } return null;
  }
}
