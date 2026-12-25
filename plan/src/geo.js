// Plane geometry for Plan. Everything after import is in metres, x east and y north, about the area's origin.
const RAD = Math.PI / 180, R = 6378137;

/**
 * Metres in a degree at a latitude, on the WGS 84 earth. Until 24 Dec 2026 Plan used a ball as wide as the equator, which made every
 * length north to south 0.58 % too long at Hyderabad and 0.38 % at London. Maps opened before then hold those metres, so they keep the ball.
 */
const E2 = 0.00669437999014;
export function degree(lat, ball = false) { if (ball) return { y: R * RAD, x: R * RAD * Math.cos(lat * RAD) }; const q = 1 - E2 * Math.sin(lat * RAD) ** 2; return { y: ((R * (1 - E2)) / q ** 1.5) * RAD, x: (R / Math.sqrt(q)) * Math.cos(lat * RAD) * RAD }; }
/** Local projection about an origin. Good to well under 0.1 % for areas up to about 10 km across. */
export function projector(lat0, lon0, ball = false) {
  const { x: k, y: m } = degree(lat0, ball);
  return {
    lat0, lon0,
    to: (lat, lon) => [(lon - lon0) * k, (lat - lat0) * m],
    from: (x, y) => [lat0 + y / m, lon0 + x / k],
  };
}
/** The projection a map was opened with. */
export const gridOf = (base) => projector(...base.origin, base.earth !== 'wgs84');
export const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lineLength = (p) => { let L = 0; for (let i = 1; i < p.length; i++) L += hyp(p[i - 1], p[i]); return L; };
export const cumLength = (p) => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + hyp(p[i - 1], p[i])); return c; };

/** Point and unit direction at distance s along a polyline with cumulative lengths c. */
export function along(p, c, s) {
  const n = p.length - 1;
  if (s <= 0) return seg(p, 0, c, s);
  if (s >= c[n]) return seg(p, n - 1, c, s);
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  return seg(p, lo, c, s);
}
function seg(p, i, c, s) {
  const a = p[i], b = p[i + 1], L = c[i + 1] - c[i] || 1e-9, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, d = s - c[i];
  return { x: a[0] + ux * d, y: a[1] + uy * d, ux, uy };
}
/** The part of a polyline between two distances. */
export function slice(p, s0, s1) {
  const c = cumLength(p), a = along(p, c, s0), b = along(p, c, s1), out = [[a.x, a.y]];
  for (let i = 1; i < p.length - 1; i++) if (c[i] > s0 + 0.01 && c[i] < s1 - 0.01) out.push(p[i]);
  out.push([b.x, b.y]);
  return out;
}
/** Polyline moved sideways by d metres (positive = to the left of travel), mitred at the bends. */
export function offsetLine(p, d) {
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[Math.min(n - 1, i + 1)];
    let u1 = unit(a, b), u2 = unit(b, c);
    if (!u1) u1 = u2; if (!u2) u2 = u1; if (!u1) { out.push([b[0], b[1]]); continue; }
    let nx = -(u1[1] + u2[1]), ny = u1[0] + u2[0]; const l = Math.hypot(nx, ny);
    if (l < 1e-6) { nx = -u1[1]; ny = u1[0]; } else { nx /= l; ny /= l; }
    const cos = Math.max(0.5, nx * -u1[1] + ny * u1[0]);
    out.push([b[0] + (nx * d) / cos, b[1] + (ny * d) / cos]);
  }
  return out;
}
export const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return l < 1e-9 ? null : [dx / l, dy / l]; };

/** Signed area of a ring (positive = counter-clockwise). */
export function area(r) { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function centroid(r) {
  let a = 0, x = 0, y = 0; const o = r[0];
  for (let i = 0, n = r.length; i < n; i++) { const px = r[i][0] - o[0], py = r[i][1] - o[1], q = r[(i + 1) % n], qx = q[0] - o[0], qy = q[1] - o[1], k = px * qy - qx * py; a += k; x += (px + qx) * k; y += (py + qy) * k; }
  return Math.abs(a) < 1e-9 ? [o[0], o[1]] : [o[0] + x / (3 * a), o[1] + y / (3 * a)];
}
export function inRing(pt, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
export function bounds(pts, b = [Infinity, Infinity, -Infinity, -Infinity]) { for (const p of pts) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; } return b; }
/** Nearest point on a polyline: { d, s, x, y }. */
export function nearest(p, x, y) {
  let best = { d: Infinity, s: 0, x: 0, y: 0 }, acc = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)), qx = a[0] + t * dx, qy = a[1] + t * dy, d = Math.hypot(x - qx, y - qy), L = Math.sqrt(L2);
    if (d < best.d) best = { d, s: acc + t * L, x: qx, y: qy };
    acc += L;
  }
  return best;
}
/** Metres between a ring and a line, and how far along the line: { d, s }. 0 when the line runs through the ring. */
export function apart(ring, line) {
  let best = { d: Infinity, s: 0 }, acc = 0; const n = ring.length, take = (d, s) => { if (d < best.d) best = { d, s }; }, out = [...ring, ring[0]];
  for (const q of ring) { const h = nearest(line, q[0], q[1]); take(h.d, h.s); }
  for (let i = 0; i < line.length; i++) { if (i) acc += hyp(line[i - 1], line[i]); if (inRing(line[i], ring)) return { d: 0, s: acc }; take(nearest(out, line[i][0], line[i][1]).d, acc); if (i) { const L = hyp(line[i - 1], line[i]); for (let k = 0; k < n; k++) { const h = cross(line[i - 1], line[i], ring[k], ring[(k + 1) % n]); if (h) return { d: 0, s: acc - L + h[0] * L }; } } }
  return best;
}
/** Where two segments cross, as fractions [t, u], or null. */
export function cross(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], k = rx * sy - ry * sx;
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}
export const simple = (r) => { const n = r.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (cross(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return false; } return true; };
/** The rings of an area with any holes, outer one way round and holes the other, so that a plain fill leaves the holes empty. */
export const areaRings = (a) => [area(a.ring) < 0 ? [...a.ring].reverse() : a.ring, ...(a.holes || []).map((h) => (area(h) > 0 ? [...h].reverse() : h))];
/**
 * A ring pulled in by d metres on every side, or null when nothing is left. The sides move in together: one that shrinks to nothing on the
 * way (a cut corner, a small step) drops out and its neighbours meet. Where the shape pinches in two, the larger part is kept.
 */
export function inset(ring, d) {
  const r = dedupe(area(ring) < 0 ? [...ring].reverse() : ring); if (r.length < 3) return null; if (d <= 0) return r;
  let E = r.map((p, i) => ({ p, u: unit(p, r[(i + 1) % r.length]) })), t = 0; if (E.some((e) => !e.u)) return null;
  // where two neighbouring sides meet once both have moved in by q: a point that moves in a straight line
  const at = (a, b, q) => { const k = a.u[0] * b.u[1] - a.u[1] * b.u[0], x = b.p[0] - b.u[1] * q, y = b.p[1] + b.u[0] * q; if (Math.abs(k) < 1e-3) return a.u[0] * b.u[0] + a.u[1] * b.u[1] < 0 ? null : [x, y]; const s = ((a.p[0] - a.u[1] * q - x) * a.u[1] - (a.p[1] + a.u[0] * q - y) * a.u[0]) / -k; return [x + b.u[0] * s, y + b.u[1] * s]; };
  const ringAt = (q) => { const V = E.map((e, i) => at(E[(i + E.length - 1) % E.length], e, q)); return V.includes(null) ? null : V; }, size = (V, i) => { const a = V[i], b = V[(i + 1) % V.length]; return (b[0] - a[0]) * E[i].u[0] + (b[1] - a[1]) * E[i].u[1]; };
  for (;;) {
    if (E.length < 3) return null; const n = E.length, back = E.findIndex((e, i) => { const q = E[(i + n - 1) % n]; return Math.abs(q.u[0] * e.u[1] - q.u[1] * e.u[0]) < 1e-3 && q.u[0] * e.u[0] + q.u[1] * e.u[1] < 0; });
    if (back >= 0) { const a = E[(back + n - 1) % n], e = E[back], p = at(E[(back + n - 2) % n], a, t), q = at(e, E[(back + 1) % n], t); if (!p || !q) return null; E.splice((p[0] - q[0]) * a.u[0] + (p[1] - q[1]) * a.u[1] > 0 ? (back + n - 1) % n : back, 1); continue; } // two sides met face to face: the shorter is used up
    const V = ringAt(t), W = ringAt(d); let first = null;
    for (let i = 0; i < E.length; i++) { const a = size(V, i), b = size(W, i); if (b > 1e-9) continue; const q = a <= 0 ? t : t + ((d - t) * a) / (a - b); if (!first || q < first.q) first = { q, i }; }
    if (!first) { let best = null; for (const l of loops(W)) { const A = area(l); if (A > 0.5 && (!best || A > best.A) && l.every((p) => nearest([...r, r[0]], p[0], p[1]).d > d - 0.05 && inRing(p, r))) best = { A, l }; } return best && best.A < area(r) ? best.l : null; }
    E.splice(first.i, 1); t = first.q;
  }
}
/** A ring that crosses itself, cut at its crossings into plain ones. */
function loops(r, deep = 0) {
  const n = r.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const h = cross(r[i], r[i + 1], r[j], r[(j + 1) % n]); if (!h) continue; const x = [r[i][0] + (r[i + 1][0] - r[i][0]) * h[0], r[i][1] + (r[i + 1][1] - r[i][1]) * h[0]]; if (deep > 20) return []; return [[x, ...r.slice(i + 1, j + 1)], [x, ...r.slice(j + 1), ...r.slice(0, i + 1)]].map(dedupe).filter((q) => q.length > 2).flatMap((q) => loops(q, deep + 1)); } return [r];
}
export const dedupe = (r) => { const o = r.filter((p, i) => i === 0 || hyp(p, r[i - 1]) > 0.02); if (o.length > 1 && hyp(o[0], o[o.length - 1]) < 0.02) o.pop(); return o; };

/** A grid of boxes for "what is near here" questions. */
export class Grid {
  constructor(size = 60) { this.size = size; this.m = new Map(); }
  add(item, b) { const z = this.size; for (let i = Math.floor(b[0] / z); i <= Math.floor(b[2] / z); i++) for (let j = Math.floor(b[1] / z); j <= Math.floor(b[3] / z); j++) { const k = i + ',' + j, a = this.m.get(k); if (a) a.push(item); else this.m.set(k, [item]); } }
  near(x, y, r) { const z = this.size, out = new Set(); for (let i = Math.floor((x - r) / z); i <= Math.floor((x + r) / z); i++) for (let j = Math.floor((y - r) / z); j <= Math.floor((y + r) / z); j++) for (const it of this.m.get(i + ',' + j) || []) out.add(it); return out; }
}
/** Seeded random numbers (mulberry32), so a run can be repeated exactly. */
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.normal = () => { let u = 0; while (!u) u = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * f()); };
  return f;
}
