// The ground as triangles between known points. Heights are in metres above the sheet's 0. Lines that must stay edges (the top of a bank, a kerb,
// a wall) are breaklines. Plain code with no library, so every app and the tests get the same surface.

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const inCircle = (a, b, c, d) => { const ax = a[0] - d[0], ay = a[1] - d[1], bx = b[0] - d[0], by = b[1] - d[1], cx = c[0] - d[0], cy = c[1] - d[1], p = ax * ax + ay * ay, q = bx * bx + by * by, r = cx * cx + cy * cy; return ax * (by * r - q * cy) - ay * (bx * r - q * cx) + p * (bx * cy - by * cx); };
export const areaOf = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
export const insideOf = ([x, y], p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

/** Delaunay triangles of points, with the given pairs kept as edges. Returns [[i, j, k]], counter-clockwise. */
export function triangulate(P, pairs = []) {
  const n = P.length; if (n < 3) return []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const D = Math.max(x1 - x0, y1 - y0, 1) * 1e4, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, V = [...P.map((p) => [p[0], p[1]]), [cx - D, cy - D], [cx + D, cy - D], [cx, cy + D]]; // inside one very large triangle
  const T = [[n, n + 1, n + 2]], N = [[-1, -1, -1]]; // N[t][i]: the triangle across the edge from corner i to the next
  const cells = Math.max(1, Math.round(Math.sqrt(n) / 2)), order = [...Array(n).keys()].map((i) => { const r = Math.min(cells - 1, Math.floor((V[i][1] - y0) / (y1 - y0 || 1) * cells)); return [r, r % 2 ? -V[i][0] : V[i][0], i]; }).sort((a, b) => a[0] - b[0] || a[1] - b[1]); let at = 0;
  const swapN = (t, from, to) => { if (t >= 0) N[t][N[t].indexOf(from)] = to; };
  const find = (p) => { let t = at; for (let k = 0; k < T.length + 10; k++) { const i = [0, 1, 2].find((j) => orient(V[T[t][j]], V[T[t][(j + 1) % 3]], p) < 0); if (i == null) return t; const u = N[t][i]; if (u < 0) return t; t = u; } return T.findIndex((q) => [0, 1, 2].every((j) => orient(V[q[j]], V[q[(j + 1) % 3]], p) >= 0)); };
  /** Turn the edge shared by t (its corner i to the next) and its neighbour to the other diagonal. */
  const flip = (t, i) => { const u = N[t][i], j = N[u].indexOf(t), a = T[t][i], b = T[t][(i + 1) % 3], c = T[t][(i + 2) % 3], d = T[u][(j + 2) % 3], bc = N[t][(i + 1) % 3], ca = N[t][(i + 2) % 3], ad = N[u][(j + 1) % 3], db = N[u][(j + 2) % 3]; T[t] = [a, d, c]; N[t] = [ad, u, ca]; T[u] = [d, b, c]; N[u] = [db, bc, t]; swapN(ad, u, t); swapN(bc, t, u); };
  const settle = (q) => { while (q.length) { const [t, v] = q.pop(), i = T[t].indexOf(v); if (i < 0) continue; const e = (i + 1) % 3, u = N[t][e]; if (u < 0) continue; const d = T[u][(N[u].indexOf(t) + 2) % 3]; if (inCircle(V[T[t][0]], V[T[t][1]], V[T[t][2]], V[d]) > 0) { flip(t, e); q.push([t, v], [u, v]); } } };
  for (const [, , i] of order) { const p = V[i], t = find(p), [a, b, c] = T[t], [ab, bc, ca] = N[t], u = T.length, w = u + 1; T[t] = [a, b, i]; N[t] = [ab, u, w]; T.push([b, c, i], [c, a, i]); N.push([bc, w, t], [ca, t, u]); swapN(bc, t, u); swapN(ca, t, w); at = t; settle([[t, i], [u, i], [w, i]]); }
  const held = new Set(), name = (i, j) => (i < j ? i + ':' + j : j + ':' + i); for (const [a, b] of pairs) if (a !== b) { keep(a, b); held.add(name(a, b)); }
  function keep(a, b) { // turn the edges that cross a-b until none does (Sloan 1993); a point on the way cuts the line in two
    const ts = T.map((t, i) => i).filter((t) => T[t].includes(a)), L = Math.hypot(V[b][0] - V[a][0], V[b][1] - V[a][1]), side = (m) => { const o = orient(V[a], V[b], V[m]); return Math.abs(o) < L * 1e-6 ? 0 : Math.sign(o); }, ahead = (m) => (V[m][0] - V[a][0]) * (V[b][0] - V[a][0]) + (V[m][1] - V[a][1]) * (V[b][1] - V[a][1]) > 0; if (ts.some((t) => T[t].includes(b))) return; let t = -1, e = 0;
    for (const k of ts) { const i = T[k].indexOf(a), q = T[k][(i + 1) % 3], r = T[k][(i + 2) % 3], on = [q, r].find((m) => !side(m) && ahead(m)); if (on != null) { held.add(name(a, on)); return keep(on, b); } if (side(q) < 0 && side(r) > 0) { t = k; e = (i + 1) % 3; } } if (t < 0) return;
    const strip = [t], cross = []; // the triangles a-b runs through, and the edges it crosses: right end, left end
    for (;;) { const p = T[t][e], q = T[t][(e + 1) % 3], u = N[t][e], j = N[u].indexOf(t), d = T[u][(j + 2) % 3]; if (held.has(name(p, q))) throw new Error('Two breaklines cross'); cross.push([p, q]); strip.push(u); if (d === b) break; const o = side(d); if (!o) { keep(a, d); held.add(name(a, d)); return keep(d, b); } t = u; e = (j + (o > 0 ? 1 : 2)) % 3; }
    for (let guard = 0; cross.length && guard < 1e5; guard++) {
      const [p, q] = cross.shift(); t = strip.find((k) => { const i = T[k].indexOf(p); return i >= 0 && T[k][(i + 1) % 3] === q; }); e = T[t].indexOf(p); const c = T[t][(e + 2) % 3], u = N[t][e], d = T[u][(N[u].indexOf(t) + 2) % 3];
      if (orient(V[c], V[p], V[d]) > 1e-12 && orient(V[d], V[q], V[c]) > 1e-12) { flip(t, e); if (c !== a && c !== b && d !== a && d !== b && side(c) !== side(d)) cross.push(side(c) < 0 ? [c, d] : [d, c]); } else cross.push([p, q]);
    }
  }
  return T.filter((t) => t.every((i) => i < n));
}

/**
 * A surface from survey points [x, y, z], breaklines [[x, y, z], ...] and, if there is one, the outline it is known within.
 * Returns { points, triangles, box, heightAt(p), contours(step), against(pad, z), slopeAt(p) }.
 */
export function surface({ points = [], breaks = [], edge = null }) {
  const P = [], at = new Map(), put = (p) => { const k = Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000); if (!at.has(k)) { at.set(k, P.length); P.push([p[0], p[1], p[2]]); } return at.get(k); }; points.forEach(put); const pairs = breaks.flatMap((l) => l.slice(1).map((q, i) => [put(l[i]), put(q)]));
  let T = triangulate(P, pairs); const mid = (t) => [0, 1].map((k) => (P[t[0]][k] + P[t[1]][k] + P[t[2]][k]) / 3); if (edge) T = T.filter((t) => insideOf(mid(t), edge));
  const box = P.length ? { min: [0, 1, 2].map((k) => P.reduce((m, p) => Math.min(m, p[k]), Infinity)), max: [0, 1, 2].map((k) => P.reduce((m, p) => Math.max(m, p[k]), -Infinity)) } : null;
  const G = Math.max(1, Math.ceil(Math.sqrt(T.length))), cell = Array.from({ length: G * G }, () => []), ix = (v, k) => Math.max(0, Math.min(G - 1, Math.floor((v - box.min[k]) / (box.max[k] - box.min[k] || 1) * G)));
  T.forEach((t, n) => { const X = t.map((i) => P[i][0]), Y = t.map((i) => P[i][1]); for (let i = ix(Math.min(...X), 0); i <= ix(Math.max(...X), 0); i++) for (let j = ix(Math.min(...Y), 1); j <= ix(Math.max(...Y), 1); j++) cell[j * G + i].push(n); });
  const under = (p) => { if (!T.length) return null; for (const n of cell[ix(p[1], 1) * G + ix(p[0], 0)]) { const [a, b, c] = T[n].map((i) => P[i]), A = orient(a, b, c), u = orient(b, c, p) / A, v = orient(c, a, p) / A, w = 1 - u - v; if (u > -1e-9 && v > -1e-9 && w > -1e-9) return { a, b, c, u, v, w }; } return null; };
  const heightAt = (p) => { const q = under(p); return q ? q.u * q.a[2] + q.v * q.b[2] + q.w * q.c[2] : null; };
  /** How steep the ground is at a point, as a fraction (0.1 = 1 in 10), and the way water runs. */
  const slopeAt = (p) => { const q = under(p); if (!q) return null; const { a, b, c } = q, A = orient(a, b, c), gx = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / A, gy = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / A, s = Math.hypot(gx, gy); return { slope: s, down: s ? [-gx / s, -gy / s] : [0, 0] }; };
  return { points: P, triangles: T, box, heightAt, slopeAt, contours: (step, base = 0) => contours(P, T, box, step, base), against: (pad, z) => earthwork(P, T, pad, z) };
}

/** Lines of equal height, each { z, line, closed }, at whole multiples of `step`, counted from `base` under the sheet's 0: with 0 at 541 m above the sea and a step of 2 they lie at 542, 544. */
function contours(P, T, box, step, base = 0) {
  const out = []; if (!(step > 0) || !T.length) return out;
  for (let k = Math.ceil((box.min[2] + base) / step - 1e-9); k * step - base <= box.max[2] + 1e-9; k++) {
    const z = Math.round((k * step - base) * 1e6) / 1e6, up = (i) => P[i][2] >= z, ends = new Map(), key = (i, j) => (i < j ? i + ':' + j : j + ':' + i), pt = new Map(); // a corner exactly at the height counts as above it, so no line runs along two edges at once
    for (const t of T) { const c = [0, 1, 2].filter((i) => up(t[i]) !== up(t[(i + 1) % 3])).map((i) => [t[i], t[(i + 1) % 3]]); if (c.length !== 2) continue; const K = c.map(([i, j]) => { const k2 = key(i, j); if (!pt.has(k2)) { const a = P[Math.min(i, j)], b = P[Math.max(i, j)], f = (z - a[2]) / (b[2] - a[2]); pt.set(k2, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } return k2; }); for (const [a, b] of [K, [K[1], K[0]]]) { if (!ends.has(a)) ends.set(a, []); ends.get(a).push(b); } }
    const left = new Set(ends.keys()), walk = (s) => { const l = [s]; left.delete(s); for (;;) { const n = ends.get(l.at(-1)).find((x) => left.has(x)); if (!n) return l; left.delete(n); l.push(n); } };
    const emit = (l, closed) => { const line = l.map((x) => pt.get(x)).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6); if (line.length > 1) out.push({ z, line, closed }); };
    for (const [s, n] of ends) if (n.length === 1 && left.has(s)) emit(walk(s), false); for (const s of ends.keys()) if (left.has(s)) emit(walk(s), true);
  }
  return out;
}

/** Ears off a simple outline: triangles that cover it once. */
export function ears(poly) {
  const p = areaOf(poly) < 0 ? [...poly].reverse() : [...poly], out = []; let guard = 0;
  while (p.length > 3 && guard++ < 1e4) { let cut = false; for (let i = 0; i < p.length; i++) { const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], o = orient(a, b, c); if (Math.abs(o) < 1e-12) { p.splice(i, 1); cut = true; break; } if (o < 0 || p.some((q) => q !== a && q !== b && q !== c && orient(a, b, q) >= 0 && orient(b, c, q) >= 0 && orient(c, a, q) >= 0)) continue; out.push([a, b, c]); p.splice(i, 1); cut = true; break; } if (!cut) break; }
  if (p.length === 3) out.push(p); return out;
}
/** Digging and filling to make the ground level at height z inside an outline: { cut, fill, area } in m³ and m². Exact on the triangles. */
function earthwork(P, T, pad, z) {
  let cut = 0, fill = 0, area = 0; const E = ears(pad), clip = (poly, f) => { const out = []; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], u = f(a), v = f(b); if (u >= 0) out.push(a); if (u * v < 0) { const t = u / (u - v); out.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t)); } }); return out; };
  const vol = (q) => { let s = 0; for (let i = 1; i + 1 < q.length; i++) s += orient(q[0], q[i], q[i + 1]) / 2 * ((q[0][2] + q[i][2] + q[i + 1][2]) / 3 - z); return s; };
  for (const t of T) for (const e of E) { let q = t.map((i) => P[i]); for (let i = 0; i < 3 && q.length; i++) q = clip(q, (p) => orient(e[i], e[(i + 1) % 3], p)); if (q.length < 3) continue; area += areaOf(q); cut += vol(clip(q, (p) => p[2] - z)); fill -= vol(clip(q, (p) => z - p[2])); }
  return { cut, fill, area };
}
