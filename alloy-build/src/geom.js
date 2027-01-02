// Plane geometry for the building document. Pure, millimetres, counter-clockwise outlines.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const left = (u) => [-u[1], u[0]];
export const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const along = (a, u, d) => [a[0] + u[0] * d, a[1] + u[1] * d];
export const round = (p, s = 1) => p.map((v) => Math.round(v / s) * s + 0);
export const rot = (p, deg, c = [0, 0]) => { const r = deg * Math.PI / 180, x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)]; };

/** Where line p + s·u meets line q + t·v, or null when they are parallel. */
export function meet(p, u, q, v) {
  const d = cross(u, v); if (Math.abs(d) < 1e-9) return null;
  return along(p, u, cross(sub(q, p), v) / d);
}
export const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) a += cross(p[i], p[(i + 1) % p.length]); return a / 2; };
/** True when two sides of an outline cross each other. */
export function crossesItself(p) {
  const s = (u, w, x) => Math.sign(cross(sub(w, u), sub(x, u))), n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (!i && j === n - 1) continue; const a = p[i], b = p[i + 1], c = p[j], e = p[(j + 1) % n]; if (s(a, b, c) * s(a, b, e) < 0 && s(c, e, a) * s(c, e, b) < 0) return true; } return false;
}
export const ccw = (p) => (area(p) < 0 ? [...p].reverse() : p);
export const perimeter = (p) => p.reduce((s, q, i) => s + dist(q, p[(i + 1) % p.length]), 0);
export function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export function bounds(pts) {
  const b = { min: [Infinity, Infinity], max: [-Infinity, -Infinity] };
  for (const p of pts) for (let k = 0; k < 2; k++) { b.min[k] = Math.min(b.min[k], p[k]); b.max[k] = Math.max(b.max[k], p[k]); }
  return b;
}
/** Nearest point of segment ab to p: { p, t (0..1), d }. */
export function onSegment(p, a, b) {
  const ab = sub(b, a), l2 = dot(ab, ab) || 1, t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)), q = along(a, ab, t);
  return { p: q, t, d: dist(p, q) };
}
/** Drop repeated points and points in the middle of a straight run. */
/** Steps smaller than tol taken out of an outline, outwards: where a thinner wall carries on from a thicker one, a roof should not see a corner. */
export function unjog(pts, tol = 90) {
  let p = pts; for (let guard = 0; guard < 40; guard++) {
    const n = p.length; if (n < 6) return p; let hit = false;
    for (let i = 0; i < n && !hit; i++) { const at = (k) => p[(k + n) % n], a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), u = unit(sub(b, a)), v = unit(sub(d, c)); if (dist(b, c) > tol || dot(u, v) < 0.9999) continue; const inwards = dot(sub(c, b), left(u)) > 0, q = inwards ? meet(a, u, d, sub(at(i + 3), d)) : meet(d, v, a, sub(at(i - 2), a)); if (!q) continue; p = p.map((x) => (x === d && inwards ? q : x === a && !inwards ? q : x)).filter((x) => x !== b && x !== c); hit = true; }
    if (!hit) return p;
  } return p;
}
export function tidy(poly, eps = 0.5) {
  let p = poly.filter((q, i) => dist(q, poly[(i + 1) % poly.length]) > eps);
  p = p.filter((q, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length]; return Math.abs(cross(unit(sub(q, a)), unit(sub(b, q)))) > 1e-4; });
  return p;
}
/** Whether a point is inside an outline or no further than d from it. */
export const reaches = (p, poly, d) => inside(p, poly) || poly.some((a, i) => onSegment(p, a, poly[(i + 1) % poly.length]).d <= d);
/** Outline moved outward by d (mitred corners). For a shape with no narrow recess: sides that would meet run through each other. grown() in resolve.js closes them. */
export function offset(poly, d) {
  const p = ccw(poly), n = p.length;
  return p.map((q, i) => {
    const u = unit(sub(q, p[(i + n - 1) % n])), v = unit(sub(p[(i + 1) % n], q));
    const a = along(q, left(u), -d), b = along(q, left(v), -d);
    return meet(a, u, b, v) || a;
  });
}
export const isConvex = (poly) => { const p = ccw(poly); return p.every((q, i) => cross(sub(p[(i + 1) % p.length], q), sub(p[(i + 2) % p.length], p[(i + 1) % p.length])) > -1e-3); };
/** A point well inside the outline (for a label): the best of a small grid by distance to the edges. */
export function labelPoint(poly, holes = []) {
  const b = bounds(poly); let best = null, bd = -1;
  const N = 14;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const p = [b.min[0] + (b.max[0] - b.min[0]) * i / N, b.min[1] + (b.max[1] - b.min[1]) * j / N];
    if (!inside(p, poly) || holes.some((h) => inside(p, h))) continue;
    let d = Infinity; for (const l of [poly, ...holes]) for (let k = 0; k < l.length; k++) d = Math.min(d, onSegment(p, l[k], l[(k + 1) % l.length]).d);
    d -= dist(p, mid(b.min, b.max)) * 0.02; // prefer the middle on a tie
    if (d > bd) { bd = d; best = p; }
  }
  return best || poly[0];
}
/**
 * A right-angled outline as its largest rectangles: { ang (degrees), rects: [[x0,y0,x1,y1]] } in a frame turned by ang, or null when
 * the outline has a corner that is not square. The rectangles overlap; together they cover the outline exactly.
 */
export function maxRects(poly) {
  const p = tidy(ccw(poly)); if (p.length < 4) return null;
  let L = 0, ang = 0;
  p.forEach((q, i) => { const r = p[(i + 1) % p.length], l = dist(q, r); if (l > L + 1) { L = l; ang = Math.atan2(r[1] - q[1], r[0] - q[0]) * 180 / Math.PI; } });
  ang = ((ang % 90) + 90) % 90; if (ang > 89.99) ang = 0;
  const q = p.map((v) => rot(v, -ang));
  for (let i = 0; i < q.length; i++) { const d = sub(q[(i + 1) % q.length], q[i]); if (Math.min(Math.abs(d[0]), Math.abs(d[1])) > Math.max(1, len(d) * 0.005)) return null; }
  const uniq = (k) => q.map((v) => v[k]).sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 2);
  const xs = uniq(0), ys = uniq(1), W = xs.length - 1, H = ys.length - 1; if (W > 24 || H > 24) return null;
  const full = Array.from({ length: W }, (_, i) => Array.from({ length: H }, (_, j) => inside([(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2], q)));
  const ok = (a, b, c, d) => { if (a < 0 || c < 0 || b >= W || d >= H) return false; for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) if (!full[i][j]) return false; return true; };
  const rects = [];
  for (let a = 0; a < W; a++) for (let b = a; b < W; b++) for (let c = 0; c < H; c++) for (let d = c; d < H; d++)
    if (ok(a, b, c, d) && !ok(a - 1, b, c, d) && !ok(a, b + 1, c, d) && !ok(a, b, c - 1, d) && !ok(a, b, c, d + 1)) rects.push([xs[a], ys[c], xs[b + 1], ys[d + 1]]);
  return { ang, rects };
}
/** Parallel lines clipped to loops (even-odd): the vector hatch every output shares. Returns [[p, q], ...]. */
export function hatch(loops, deg, gap) {
  const out = [], L = loops.map((l) => l.map((p) => rot(p, -deg))), all = L.flat(); if (!all.length) return out;
  const b = bounds(all);
  for (let y = Math.ceil(b.min[1] / gap) * gap + gap * 0.137; y < b.max[1]; y += gap) {
    const xs = [];
    for (const l of L) for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1])); }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.01) out.push([rot([xs[i], y], deg), rot([xs[i + 1], y], deg)]);
  }
  return out;
}
