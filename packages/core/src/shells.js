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
const NEAR = 1e-4; // mm: how far apart two points may be and still be one. Far below anything drawn or printed, and above what rounding to 32-bit numbers leaves between two faces of one edge
/** The mesh with vertices at the same place made one, and the triangles that this leaves without an area taken out. `near`: how far apart "the same place" may be. */
export function weld(pos, idx, near = NEAR) {
  const n = pos.length / 3, to = new Uint32Array(n), out = [], same = new Map(), cells = new Map();
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], exact = `${x},${y},${z}`, have = same.get(exact); if (have !== undefined) { to[v] = have; continue; }
    // cells of twice the distance: a point as near as that is in this cell or in the next one on the side it leans to
    const q = [x, y, z].map((c) => c / (2 * near)), f = q.map(Math.floor), s = q.map((c, k) => (c - f[k] < 0.5 ? -1 : 1)); let hit = -1;
    for (let m = 0; m < 8 && hit < 0; m++) for (const u of cells.get(`${f[0] + (m & 1 ? s[0] : 0)},${f[1] + (m & 2 ? s[1] : 0)},${f[2] + (m & 4 ? s[2] : 0)}`) || []) if (Math.hypot(out[u * 3] - x, out[u * 3 + 1] - y, out[u * 3 + 2] - z) <= near) { hit = u; break; }
    if (hit < 0) { hit = out.length / 3; out.push(x, y, z); const key = f.join(), l = cells.get(key); if (l) l.push(hit); else cells.set(key, [hit]); }
    same.set(exact, hit); to[v] = hit;
  }
  const tri = []; for (let i = 0; i < idx.length; i += 3) { const a = to[idx[i]], b = to[idx[i + 1]], c = to[idx[i + 2]]; if (a !== b && b !== c && c !== a) tri.push(a, b, c); }
  return { pos: Float64Array.from(out), idx: Uint32Array.from(tri) };
}
/** How many edges are not shared by exactly two triangles, one in each direction, by the numbers of their vertices. */
export function openEdges(pos, idx) {
  const V = pos.length / 3, edge = new Map(); let open = 0;
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const key = idx[t + k] * V + idx[t + (k + 1) % 3]; edge.set(key, (edge.get(key) || 0) + 1); }
  for (const [key, n] of edge) { const a = Math.floor(key / V), b = key % V; if (n !== 1 || edge.get(b * V + a) !== 1) open++; }
  return open;
}
/**
 * A mesh whose triangles share their vertices, as a file that names an edge by its two vertices needs. A mesh that does is returned as it is. One where each face brings its own vertices is
 * welded, and where the body only touches itself, or another piece, along an edge or at a corner, each side gets its own vertices again.
 */
export function sharedMesh(pos, idx) {
  if (!openEdges(pos, idx)) return { pos, idx };
  const w = weld(pos, idx); if (!openEdges(w.pos, w.idx)) return w;
  const parts = [false, true].map((film) => unpinched(w, film)), best = [w, ...parts].sort((x, y) => openEdges(x.pos, x.idx) - openEdges(y.pos, y.idx) || (x === w ? -1 : 0))[0]; return best;
}
/** The welded mesh with the triangles at an edge taken two by two: where four meet, each goes with the one across the solid between them. `film`: two that lie on each other go together. */
function unpinched(w, film) {
  const p = w.pos, ix = w.idx, V = p.length / 3, up = Int32Array.from(ix, (_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, edge = new Map(), at = (v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
  for (let i = 0; i < ix.length; i++) { const key = ix[i] * V + ix[i - (i % 3) + (i + 1) % 3], l = edge.get(key); if (l) l.push(i); else edge.set(key, [i]); }
  const next = (i) => i - (i % 3) + (i + 1) % 3, join = (i, j) => { up[root(i)] = root(next(j)); up[root(next(i))] = root(j); }; // corner i starts a to b, corner j starts b to a
  for (const [key, l] of edge) {
    const a = Math.floor(key / V), b = key % V, back = (edge.get(b * V + a) || []).slice(); if (!back.length) continue; if (l.length === 1 && back.length === 1) { join(l[0], back[0]); continue; }
    const A = at(a), e = at(b).map((v, k) => v - A[k]), le = Math.hypot(...e), dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], cross = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const off = (i) => at(ix[next(next(i))]).map((v, k) => v - A[k]), flat = (d) => { const s = dot(d, e) / (le * le); return d.map((v, k) => v - s * e[k]); }, u = flat(off(l[0])), v = cross(e, u).map((q) => q / le), turn = (i) => { const d = flat(off(i)); return Math.atan2(dot(d, v), dot(d, u)); };
    for (const i of l) { if (!back.length) break; const t = turn(i), way = (j) => { const q = (t - turn(j)) % (2 * Math.PI); const r = q < 0 ? q + 2 * Math.PI : q; return r < 1e-6 || r > 2 * Math.PI - 1e-6 ? (film ? 0 : 2 * Math.PI) : r; }; back.sort((x, y) => way(x) - way(y)); join(i, back.shift()); }
  }
  const to = new Map(), out = [], tri = new Uint32Array(ix.length); for (let i = 0; i < ix.length; i++) { const r = root(i); if (!to.has(r)) { to.set(r, out.length / 3); out.push(...at(ix[i])); } tri[i] = to.get(r); }
  return { pos: Float64Array.from(out), idx: tri };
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
