// 2D profiles (sketches) for the modelling tools (F8). Pure functions, no kernel: a sketch feature becomes a work plane plus
// typed 2D segments; the Manifold kernel (kernel-profile.js) samples them to polygons and the OCCT kernel (occt/modify.js)
// builds exact wires from the same segments. Segments (u, v on the plane):
//   { t:'line', a, b }   { t:'arc', a, m, b } (three-point arc)   { t:'circle', c, r }   { t:'ellipse', c, rx, ry }

const D2R = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
export const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const PLANE_NAMES = ['xy', 'xz', 'yz'];
export const FACE_DIRS = ['+z', '-z', '+x', '-x', '+y', '-y'];
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const neg = (a) => a.map((v) => -v);
// (u, v) for a plane; n = u x v. xz looks from the front, so its normal is -y.
const PLANE_UV = { xy: [AX.x, AX.y], xz: [AX.x, AX.z], yz: [AX.y, AX.z] };
export const FACE_UV = { '+z': [AX.x, AX.y], '-z': [AX.x, neg(AX.y)], '+x': [AX.y, AX.z], '-x': [AX.y, neg(AX.z)], '+y': [AX.z, AX.x], '-y': [AX.x, AX.z] };

/** The work plane of a sketch feature: { o, u, v, n } in world mm. `bounds(bodyName)` gives { min, max } of a built body (for a plane on a body's face). */
export function sketchPlane(f, num, bounds) {
  const off = num(f.offset || '0');
  if (f.onBody) {
    const bb = bounds && bounds(f.onBody);
    if (!bb) throw new Error(`sketch "${f.name}": body "${f.onBody}" has nothing built yet, so there is no face to sketch on`);
    const d = f.onFace || '+z', [u, v] = FACE_UV[d];
    if (!u) throw new Error(`sketch "${f.name}": face must be one of ${FACE_DIRS.join(' ')}`);
    const n = cross3(u, v), ai = d[1] === 'x' ? 0 : d[1] === 'y' ? 1 : 2, s = d[0] === '+' ? 1 : -1;
    const o = [0, 0, 0]; o[ai] = (s > 0 ? bb.max[ai] : bb.min[ai]) + s * off;
    return { o, u, v, n };
  }
  const uv = PLANE_UV[f.plane || 'xy'];
  if (!uv) throw new Error(`sketch "${f.name}": plane must be xy, xz or yz`);
  const [u, v] = uv, n = cross3(u, v);
  return { o: n.map((c) => c * off), u, v, n };
}
export const toWorld = (pl, p, w = 0) => [0, 1, 2].map((i) => pl.o[i] + p[0] * pl.u[i] + p[1] * pl.v[i] + w * pl.n[i]);

// ── points of a sketch: [x, y] or [x, y, bulge] (bulge = tan(angle / 4) of the arc to the next point, + is counter-clockwise)
function arcFromBulge(p, q, b) {
  const d = sub(q, p), c = len(d); if (c < 1e-9) return null;
  const rn = [d[1] / c, -d[0] / c], s = b * c / 2, m = add([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], [rn[0] * s, rn[1] * s]);
  return { t: 'arc', a: p, m, b: q };
}
function polySegs(pts, closed) {
  const n = pts.length, segs = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p = pts[i], q = pts[(i + 1) % n], b = p[2] || 0;
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9) continue;
    segs.push(Math.abs(b) > 1e-9 ? arcFromBulge(p, q, b) : { t: 'line', a: [p[0], p[1]], b: [q[0], q[1]] });
  }
  return segs;
}
/** Catmull-Rom through the points, sampled to `per` points a span (the sketch "spline" shape; used as a sweep path and a profile). */
export function splinePoints(pts, closed, per = 12) {
  const n = pts.length, out = [];
  const g = (i) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  if (!closed) out.push([pts[n - 1][0], pts[n - 1][1]]);
  return out;
}

export const SHAPES = ['rect', 'rounded_rect', 'circle', 'ellipse', 'polygon', 'slot', 'points', 'spline'];

/** Evaluate a sketch feature into { segs, closed, plane } (segments in the plane's u, v). Throws a plain message on bad input. */
export function sketchSegs(f, num) {
  const w = num(f.w || '0'), h = num(f.h || '0'), r = num(f.r || '0'), c = [num(f.cx || '0'), num(f.cy || '0')];
  const need = (ok, msg) => { if (!ok) throw new Error(`sketch "${f.name}": ${msg}`); };
  switch (f.shape) {
    case 'rect': case 'rounded_rect': {
      need(w > 0 && h > 0, 'width and height must be above 0');
      const rr = f.shape === 'rect' ? 0 : Math.max(0, Math.min(r, Math.min(w, h) / 2 - 1e-6));
      const x0 = c[0] - w / 2, x1 = c[0] + w / 2, y0 = c[1] - h / 2, y1 = c[1] + h / 2;
      if (rr < 1e-6) return { closed: true, segs: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p, i, a) => ({ t: 'line', a: p, b: a[(i + 1) % 4] })) };
      const segs = [];
      const corners = [[x1 - rr, y0 + rr, 270], [x1 - rr, y1 - rr, 0], [x0 + rr, y1 - rr, 90], [x0 + rr, y0 + rr, 180]];
      const pt = (cc, a) => [cc[0] + rr * Math.cos(a * D2R), cc[1] + rr * Math.sin(a * D2R)];
      for (const cc of corners) segs.push({ t: 'arc', a: pt(cc, cc[2]), m: pt(cc, cc[2] + 45), b: pt(cc, cc[2] + 90) });
      const out = [];
      for (let i = 0; i < 4; i++) { out.push(segs[i]); const nx = segs[(i + 1) % 4]; if (len(sub(nx.a, segs[i].b)) > 1e-9) out.push({ t: 'line', a: segs[i].b, b: nx.a }); }
      return { closed: true, segs: out };
    }
    case 'circle': need(w > 0, 'diameter must be above 0'); return { closed: true, segs: [{ t: 'circle', c, r: w / 2 }] };
    case 'ellipse': need(w > 0 && h > 0, 'width and height must be above 0'); return { closed: true, segs: [{ t: 'ellipse', c, rx: w / 2, ry: h / 2 }] };
    case 'polygon': {
      const n = Math.round(num(f.n || '6')); need(n >= 3 && n <= 200, 'sides must be 3 to 200'); need(w > 0, 'diameter must be above 0');
      const pts = [...Array(n)].map((_, i) => [c[0] + (w / 2) * Math.cos((2 * Math.PI * i) / n), c[1] + (w / 2) * Math.sin((2 * Math.PI * i) / n)]);
      return { closed: true, segs: polySegs(pts, true) };
    }
    case 'slot': {
      need(w > 0 && h > 0 && w >= h, 'slot needs length >= width > 0 (w = length, h = width)');
      const rr = h / 2, cc = w / 2 - rr;
      const segs = [
        { t: 'line', a: [c[0] - cc, c[1] - rr], b: [c[0] + cc, c[1] - rr] },
        { t: 'arc', a: [c[0] + cc, c[1] - rr], m: [c[0] + cc + rr, c[1]], b: [c[0] + cc, c[1] + rr] },
        { t: 'line', a: [c[0] + cc, c[1] + rr], b: [c[0] - cc, c[1] + rr] },
        { t: 'arc', a: [c[0] - cc, c[1] + rr], m: [c[0] - cc - rr, c[1]], b: [c[0] - cc, c[1] - rr] },
      ].filter((s) => s.t === 'arc' || len(sub(s.b, s.a)) > 1e-9);
      return { closed: true, segs };
    }
    case 'points': case 'spline': {
      const raw = Array.isArray(f.pts) ? f.pts : [];
      const pts = raw.map((p, i) => {
        if (!Array.isArray(p) || p.length < 2) throw new Error(`sketch "${f.name}": point ${i + 1} must be [x, y]`);
        return [num(String(p[0])), num(String(p[1])), p[2] == null || p[2] === '' ? 0 : num(String(p[2]))];
      });
      const closed = f.closed !== 'open';
      need(pts.length >= (closed ? 3 : 2), `needs at least ${closed ? 3 : 2} points`);
      if (f.shape === 'spline') { const sp = splinePoints(pts, closed); return { closed, spline: pts, segs: polySegs(sp, closed) }; }
      return { closed, segs: polySegs(pts, closed) };
    }
  }
  throw new Error(`sketch "${f.name}": unknown shape "${f.shape}"`);
}

// ── sampling
function arcCentre(a, m, b) {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a[0] ** 2 + a[1] ** 2, m2 = m[0] ** 2 + m[1] ** 2, b2 = b[0] ** 2 + b[1] ** 2;
  return [(a2 * (m[1] - b[1]) + m2 * (b[1] - a[1]) + b2 * (a[1] - m[1])) / d, (a2 * (b[0] - m[0]) + m2 * (a[0] - b[0]) + b2 * (m[0] - a[0])) / d];
}
function sampleSeg(s, seg) {
  if (s.t === 'line') return [s.a];
  if (s.t === 'circle' || s.t === 'ellipse') {
    const rx = s.t === 'circle' ? s.r : s.rx, ry = s.t === 'circle' ? s.r : s.ry;
    return [...Array(seg)].map((_, i) => [s.c[0] + rx * Math.cos((2 * Math.PI * i) / seg), s.c[1] + ry * Math.sin((2 * Math.PI * i) / seg)]);
  }
  const c = arcCentre(s.a, s.m, s.b); if (!c) return [s.a];
  const r = len(sub(s.a, c)), ang = (p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  const a0 = ang(s.a), am = ang(s.m), a1 = ang(s.b);
  const norm = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const ccw = norm(am - a0) < norm(a1 - a0);
  let sweep = ccw ? norm(a1 - a0) : -norm(a0 - a1);
  if (Math.abs(sweep) < 1e-9) sweep = ccw ? 2 * Math.PI : -2 * Math.PI;
  const n = Math.max(2, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * seg));
  return [...Array(n)].map((_, i) => [c[0] + r * Math.cos(a0 + (sweep * i) / n), c[1] + r * Math.sin(a0 + (sweep * i) / n)]);
}
/** Sample segments to a polyline of [u, v] (closed: the last point is not repeated; open: the end point is included). */
export function samplePoly(segs, closed, seg = 48) {
  const pts = [];
  for (const s of segs) pts.push(...sampleSeg(s, seg));
  if (!closed && segs.length) { const l = segs[segs.length - 1]; pts.push(l.t === 'line' || l.t === 'arc' ? l.b : l.c); }
  return pts;
}
/** True when a closed polygon runs across itself. Corners that only touch are not a crossing. */
export function crosses(p) {
  const n = p.length, side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const box = p.map((a, i) => { const b = p[(i + 1) % n]; return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; });
  for (let i = 0; i < n - 2; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; const A = box[i], B = box[j]; if (A[1] <= B[0] || B[1] <= A[0] || A[3] <= B[2] || B[3] <= A[2]) continue;
    const a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n], e = 1e-7 * (1 + Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(d[0] - c[0], d[1] - c[1]));
    const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
    if (((s1 > e && s2 < -e) || (s1 < -e && s2 > e)) && ((s3 > e && s4 < -e) || (s3 < -e && s4 > e))) return true;
  }
  return false;
}
/** A drawn profile that crosses itself has no inside to speak of: refused in words, on both kernels. */
export function checkProfile(f, segs, closed) { if (closed && (f.shape === 'points' || f.shape === 'spline') && crosses(samplePoly(segs, true, 48))) throw new Error(`sketch "${f.name}" crosses itself: move its points so that the outline does not run over itself`); }
export const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
export const ccw = (p) => (polyArea(p) < 0 ? [...p].reverse() : p);
export function segsBBox(segs, seg = 48) {
  const pts = samplePoly(segs, true, seg), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 2; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { lo, hi };
}

/** Scale segments about a point (sx, sy). A circle under unequal scale becomes an ellipse; an arc stays a three-point arc through the scaled points. */
export function scaleSegs(segs, sx, sy, c) {
  const P = (p) => [c[0] + (p[0] - c[0]) * sx, c[1] + (p[1] - c[1]) * sy];
  return segs.map((s) => {
    if (s.t === 'line') return { t: 'line', a: P(s.a), b: P(s.b) };
    if (s.t === 'arc') return { t: 'arc', a: P(s.a), m: P(s.m), b: P(s.b) };
    if (s.t === 'circle') return Math.abs(sx - sy) < 1e-9 ? { t: 'circle', c: P(s.c), r: s.r * sx } : { t: 'ellipse', c: P(s.c), rx: s.r * sx, ry: s.r * sy };
    return { t: 'ellipse', c: P(s.c), rx: s.rx * sx, ry: s.ry * sy };
  });
}
/** The circle that touches every side of a closed outline of straight lines, from inside: { c, r } | null. Every triangle and every regular polygon has one; a rectangle that is no square has none. */
function insideCircle(segs) {
  if (segs.length < 3 || segs.some((s) => s.t !== 'line')) return null;
  const sign = polyArea(segs.map((s) => s.a)) < 0 ? -1 : 1, E = segs.map(({ a, b }) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l < 1e-9 ? null : { n: [(-sign * (b[1] - a[1])) / l, (sign * (b[0] - a[0])) / l], a }; }).filter(Boolean); // n: into the outline
  // n . (c - a) = r for every side: three sides that are not parallel give c and r, the others must agree
  for (let i = 1; i < E.length - 1; i++) {
    const [p, q, s] = [E[0], E[i], E[i + 1]], row = (u, v) => [u.n[0] - v.n[0], u.n[1] - v.n[1], u.n[0] * u.a[0] + u.n[1] * u.a[1] - v.n[0] * v.a[0] - v.n[1] * v.a[1]], [A, B] = [row(p, q), row(q, s)], det = A[0] * B[1] - A[1] * B[0]; if (Math.abs(det) < 1e-9) continue;
    const c = [(A[2] * B[1] - A[1] * B[2]) / det, (A[0] * B[2] - A[2] * B[0]) / det], r = p.n[0] * (c[0] - p.a[0]) + p.n[1] * (c[1] - p.a[1]);
    return r > 1e-6 && E.every((e) => Math.abs(e.n[0] * (c[0] - e.a[0]) + e.n[1] * (c[1] - e.a[1]) - r) < 1e-6 * Math.max(1, r)) ? { c, r } : null;
  }
  return null;
}
/** Draft (taper) of an extrusion of `height` at `deg` degrees: the scale of the far end and the point it is scaled about. Exact for circles, rectangles along the axes, triangles and
 *  regular polygons (every side moves in by the same distance); an approximation for other shapes: it scales the outline along its box, it does not offset it. */
export function taperScale(segs, height, deg) {
  if (!deg) return { sx: 1, sy: 1, c: [0, 0] };
  const { lo, hi } = segsBBox(segs), w = hi[0] - lo[0], hh = hi[1] - lo[1], d = height * Math.tan(deg * D2R);
  const round = insideCircle(segs), sx = 1 - (round ? d / round.r : (2 * d) / w), sy = round ? sx : 1 - (2 * d) / hh;
  if (sx <= 0.01 || sy <= 0.01) throw new Error(`taper of ${deg}° over ${height} mm closes the profile: use a smaller angle or a shorter extrusion`);
  if (round) return { sx, sy, c: round.c };
  return { sx, sy, c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2] };
}

/** Where each corner of a closed polygon lies along it (0..1), and the points at given places along it. */
const along = (poly) => { const L = [0]; for (let i = 0; i < poly.length; i++) L.push(L[i] + Math.hypot(...[0, 1, 2].map((c) => poly[(i + 1) % poly.length][c] - poly[i][c]))); const tot = L[poly.length] || 1; return L.map((v) => v / tot); };
function pointsAt(poly, L, at) {
  let j = 0; return at.map((s) => { while (j < poly.length - 1 && L[j + 1] < s) j++; const t = Math.min(1, (s - L[j]) / Math.max(1e-12, L[j + 1] - L[j])), a = poly[j], b = poly[(j + 1) % poly.length]; return a.map((v, c) => v + (b[c] - v) * t); });
}
/** Resample a closed polygon to n points by arc length. */
export const resampleRing = (poly, n) => pointsAt(poly, along(poly), [...Array(n)].map((_, i) => i / n));
/**
 * The rings of a loft through closed polygons: as many points on each, in step with one another, and every corner of every profile kept where it is. Profiles with as many corners
 * as each other are joined corner to corner; others by how far along the outline a point lies.
 */
export function loftRings(polys, least = 24) {
  const m = polys[0].length;
  if (polys.every((p) => p.length === m)) { // corner to corner, each side split evenly so that a turned side stays smooth
    const out = [polys[0]]; for (let i = 1; i < polys.length; i++) out.push(alignRing(out[i - 1], polys[i]));
    const k = Math.max(1, Math.ceil(least / m)); return out.map((r) => r.flatMap((p, i) => { const q = r[(i + 1) % m]; return [...Array(k)].map((_, j) => p.map((v, c) => v + (q[c] - v) * (j / k))); }));
  }
  const N = 180, turned = [polys[0]]; let last = resampleRing(polys[0], N);
  for (let i = 1; i < polys.length; i++) { // the place on the outline that lies nearest the start of the one before becomes its start
    const start = alignRing(last, resampleRing(polys[i], N)), rev = [...polys[i]].reverse(), same = (p) => { const u = resampleRing(p, N), s = u.findIndex((q) => Math.hypot(...q.map((v, c) => v - start[0][c])) < 1e-7); return s >= 0 && Math.hypot(...u[(s + 1) % N].map((v, c) => v - start[1][c])) < 1e-7 ? s / N : null; };
    let p = polys[i], s = same(p); if (s == null) { p = rev; s = same(p) ?? 0; }
    const L = along(p), k = L.slice(0, -1).filter((v) => v < s - 1e-9).length, head = pointsAt(p, L, [s])[0], rest = [...p.slice(k), ...p.slice(0, k)];
    turned.push(Math.hypot(...head.map((v, c) => v - rest[0][c])) < 1e-9 ? rest : [head, ...rest]); last = start;
  }
  const Ls = turned.map(along), own = Ls.flatMap((L) => L.slice(0, -1)), even = [...Array(least)].map((_, i) => i / least).filter((v) => !own.some((o) => Math.abs(o - v) < 0.25 / least)), at = [...own, ...even].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 1e-7);
  return turned.map((p, i) => pointsAt(p, Ls[i], at));
}
/** Rotate/flip ring `b` so it lines up with ring `a` (minimal total distance), for lofts. */
export function alignRing(a, b) {
  const n = a.length, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const best = (pts) => { let bs = 0, bd = Infinity; for (let s = 0; s < n; s++) { let d = 0; for (let i = 0; i < n; i += 2) d += dist(a[i], pts[(i + s) % n]); if (d < bd) { bd = d; bs = s; } } return { s: bs, d: bd }; };
  const rev = [...b].reverse(), f = best(b), r = best(rev), pick = f.d <= r.d ? [b, f.s] : [rev, r.s];
  return [...Array(n)].map((_, i) => pick[0][(i + pick[1]) % n]);
}
