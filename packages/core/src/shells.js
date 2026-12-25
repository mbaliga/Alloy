// The closed shells of a triangle mesh, sorted into solids: a hollow body is an outer shell with voids inside it, a body in several pieces is several solids.
/** Triangles joined over an edge that exactly two of them use (two pieces that only touch along an edge or at a corner stay apart): { of: component per triangle, count, open }. */
export function components(pos, idx) {
  const T = idx.length / 3, V = pos.length / 3, up = new Int32Array(T).map((_, i) => i), root = (t) => { while (up[t] !== t) { up[t] = up[up[t]]; t = up[t]; } return t; };
  const edge = new Map(); let open = false; // key -> triangle, or -1 when a second one has the same direction
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const key = idx[t * 3 + k] * V + idx[t * 3 + (k + 1) % 3]; edge.set(key, edge.has(key) ? -1 : t); }
  for (const [key, t] of edge) { const a = Math.floor(key / V), b = key % V, o = edge.get(b * V + a); if (o === undefined) open = true; else if (t >= 0 && o >= 0 && a < b) up[root(t)] = root(o); }
  const id = new Map(), of = new Int32Array(T); for (let t = 0; t < T; t++) { const r = root(t); if (!id.has(r)) id.set(r, id.size); of[t] = id.get(r); }
  return { of, count: id.size, open };
}
/** The mesh with vertices at the same place made one. */
export function weld(pos, idx) {
  const at = new Map(), to = new Uint32Array(pos.length / 3), out = [];
  for (let v = 0; v < to.length; v++) { const p = [0, 1, 2].map((k) => Math.round(pos[v * 3 + k] * 1e5) / 1e5 + 0), key = p.join(); if (!at.has(key)) { at.set(key, out.length / 3); out.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } to[v] = at.get(key); }
  const tri = []; for (let i = 0; i < idx.length; i += 3) { const a = to[idx[i]], b = to[idx[i + 1]], c = to[idx[i + 2]]; if (a !== b && b !== c && c !== a) tri.push(a, b, c); }
  return { pos: Float64Array.from(out), idx: Uint32Array.from(tri) };
}
/** How often the triangles go round p, by solid angle: 1 inside a closed shell, 0 outside. */
function winding(pos, idx, tris, p) {
  let w = 0;
  for (const t of tris) {
    const v = [0, 1, 2].map((k) => { const q = idx[t * 3 + k] * 3; return [pos[q] - p[0], pos[q + 1] - p[1], pos[q + 2] - p[2]]; }), [a, b, c] = v, [la, lb, lc] = v.map((q) => Math.hypot(...q));
    const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], det = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    w += Math.atan2(det, la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
  }
  return w / (2 * Math.PI);
}
/**
 * The solids of a mesh: { pos, idx, of, solids: [{ outer, voids }], flip }. `of` is the shell of each triangle, `flip` the shells that were inside out
 * (no solid around them, so not a void). An open mesh cannot be sorted: it stays one solid of one shell (0).
 */
export function solidsOf(pos, idx) {
  let c = components(pos, idx);
  if (c.open) { const w = weld(pos, idx), cw = components(w.pos, w.idx); if (!cw.open) { pos = w.pos; idx = w.idx; c = cw; } } // each face with its own vertices
  if (c.open) return { pos, idx, of: new Int32Array(idx.length / 3), solids: [{ outer: 0, voids: [] }], flip: new Set() };
  const sh = Array.from({ length: c.count }, (_, id) => ({ id, vol: 0, tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
  for (let t = 0; t < c.of.length; t++) {
    const s = sh[c.of[t]], [a, b, d] = [0, 1, 2].map((k) => idx[t * 3 + k] * 3); s.tris.push(t);
    s.vol += (pos[a] * (pos[b + 1] * pos[d + 2] - pos[b + 2] * pos[d + 1]) + pos[a + 1] * (pos[b + 2] * pos[d] - pos[b] * pos[d + 2]) + pos[a + 2] * (pos[b] * pos[d + 1] - pos[b + 1] * pos[d])) / 6;
    for (const q of [a, b, d]) for (let k = 0; k < 3; k++) { s.min[k] = Math.min(s.min[k], pos[q + k]); s.max[k] = Math.max(s.max[k], pos[q + k]); }
  }
  const real = sh.filter((s) => Math.abs(s.vol) > 1e-9), solids = new Map(), flip = new Set(); // a shell with no volume is a fold, not a piece
  const outer = real.filter((s) => s.vol > 0); for (const s of outer) solids.set(s.id, { outer: s.id, voids: [] });
  for (const s of real.filter((q) => q.vol < 0)) {
    // a point just inside the void: off the middle of its largest triangle, along the normal (a void's normals point into it)
    let best = null; for (const t of s.tris) { const [a, b, d] = [0, 1, 2].map((k) => idx[t * 3 + k] * 3), u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[d + k] - pos[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (!best || l > best.l) best = { l, p: [0, 1, 2].map((k) => (pos[a + k] + pos[b + k] + pos[d + k]) / 3 + n[k] / l * 1e-4) }; }
    const round = outer.filter((o) => s.min.every((m, k) => m >= o.min[k] - 1e-6 && s.max[k] <= o.max[k] + 1e-6) && winding(pos, idx, o.tris, best.p) > 0.5).sort((x, y) => x.vol - y.vol)[0];
    if (round) solids.get(round.id).voids.push(s.id); else { flip.add(s.id); solids.set(s.id, { outer: s.id, voids: [] }); }
  }
  return { pos, idx, of: c.of, solids: solids.size ? [...solids.values()] : [{ outer: 0, voids: [] }], flip };
}
