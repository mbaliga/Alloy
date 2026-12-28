// The holes a screw can go through, read from the triangles of a flat plate (a STEP file has no drill table). Pure numbers, no kernel.
// A hole counts when its rim shows on both flat faces, at the same place, and is round or a slot with round ends, and is as wide as a screw needs. A via, a pin
// hole, a cut-out for a part and a notch in the edge are none.
export const HOLE_MIN = 2, HOLE_MAX = 7.5; // mm across: an M2 passes 2.2, an M6 6.6
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The rims of one flat face at `level` along `axis`: closed loops of 2D points, the outline first. */
function rims(pos, idx, axis, level, tol) {
  const [a, b] = [0, 1, 2].filter((k) => k !== axis), at = new Map(), pts = [], id = (v) => { const x = pos[3 * v + a], y = pos[3 * v + b], k = Math.round(x * 500) + ',' + Math.round(y * 500); if (!at.has(k)) { at.set(k, pts.length); pts.push([x, y]); } return at.get(k); };
  const edges = new Map(), on = (v) => Math.abs(pos[3 * v + axis] - level) <= tol;
  for (let t = 0; t < idx.length; t += 3) {
    if (!on(idx[t]) || !on(idx[t + 1]) || !on(idx[t + 2])) continue;
    const q = [id(idx[t]), id(idx[t + 1]), id(idx[t + 2])]; if (q[0] === q[1] || q[1] === q[2] || q[0] === q[2]) continue;
    for (let i = 0; i < 3; i++) { const u = q[i], v = q[(i + 1) % 3], back = v + ':' + u; if (edges.has(back)) edges.delete(back); else edges.set(u + ':' + v, [u, v]); }
  }
  const next = new Map(); for (const [u, v] of edges.values()) { if (!next.has(u)) next.set(u, []); next.get(u).push(v); }
  const loops = [];
  for (const start of next.keys()) {
    while (next.get(start).length) {
      const loop = []; let u = start;
      do { const n = next.get(u); if (!n || !n.length) break; loop.push(pts[u]); u = n.pop(); } while (u !== start && loop.length <= pts.length);
      if (u === start && loop.length >= 3) loops.push(loop);
    }
  }
  const area = (l) => Math.abs(l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  return loops.map((l) => ({ l, A: area(l) })).sort((x, y) => y.A - x.A).map((x) => x.l);
}
/** The centre of the circle that fits the points best (least squares), or null. */
function circle(l) {
  const n = l.length, m = [l.reduce((s, p) => s + p[0], 0) / n, l.reduce((s, p) => s + p[1], 0) / n]; let uu = 0, vv = 0, uv = 0, p = 0, q = 0;
  for (const [x, y] of l) { const u = x - m[0], v = y - m[1], k = u * u + v * v; uu += u * u; vv += v * v; uv += u * v; p += u * k / 2; q += v * k / 2; }
  const D = uu * vv - uv * uv; return Math.abs(D) < 1e-12 ? null : [m[0] + (p * vv - q * uv) / D, m[1] + (q * uu - p * uv) / D];
}
/** A rim as a round hole or a slot with round ends: { c: [x, y], d, slot? } or null. */
function roundRim(l) {
  if (l.length < 8) return null;
  const c = circle(l), r = c && l.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])), R = r && r.reduce((s, v) => s + v, 0) / r.length;
  if (c && r.every((v) => Math.abs(v - R) <= Math.max(0.03, R * 0.03))) return { c, d: 2 * R };
  // the longest straight piece gives the direction of a slot; in a circle every piece is short
  let best = 0, u = [1, 0];
  l.forEach((p, i) => { const q = l[(i + 1) % l.length], n = Math.hypot(q[0] - p[0], q[1] - p[1]); if (n > best) { best = n; u = [(q[0] - p[0]) / n, (q[1] - p[1]) / n]; } });
  const span = (e) => { const v = l.map((p) => p[0] * e[0] + p[1] * e[1]); return [Math.min(...v), Math.max(...v)]; }, w = [-u[1], u[0]];
  const s = span(u), t = span(w), d = t[1] - t[0], len = s[1] - s[0]; if (!(d > 0 && len > 1.05 * d)) return null;
  const mid = [(s[0] + s[1]) / 2, (t[0] + t[1]) / 2], half = (len - d) / 2, tol = Math.max(0.04, d * 0.03);
  let far = 0; for (const p of l) { const x = Math.max(0, Math.abs(p[0] * u[0] + p[1] * u[1] - mid[0]) - half), y = p[0] * w[0] + p[1] * w[1] - mid[1]; if (Math.abs(Math.hypot(x, y) - d / 2) > tol) return null; far = Math.max(far, Math.hypot(x, y)); }
  return { c: [mid[0] * u[0] + mid[1] * w[0], mid[0] * u[1] + mid[1] * w[1]], d: Math.max(d, 2 * far), slot: len };
}
/** The screw holes of a plate given as triangles: [{ center: [x, y, z], axis, diameter, slot? }] in its own frame; [] when it is no plate or has none. */
export function plateHoles(pos, idx) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
  const size = mx.map((v, k) => v - mn[k]), axis = size.indexOf(Math.min(...size)); if (!(size[axis] > 0) || size[axis] > 0.12 * Math.max(...size)) return [];
  const [a, b] = [0, 1, 2].filter((k) => k !== axis), tol = Math.min(0.02, size[axis] * 0.05), read = (level) => rims(pos, idx, axis, level, tol).slice(1).map(roundRim).filter(Boolean);
  const top = read(mx[axis]); if (!top.length) return []; const low = read(mn[axis]), out = [];
  for (const h of top) {
    const q = low.find((o) => Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1]) <= 0.15); if (!q) continue; // blind, or closed below
    const d = Math.min(h.d, q.d); if (d < HOLE_MIN - 0.02 || d > HOLE_MAX) continue; // a countersunk hole is as wide as its narrow end
    const center = [0, 0, 0], ax = [0, 0, 0]; center[a] = r3(h.c[0]); center[b] = r3(h.c[1]); center[axis] = r3((mn[axis] + mx[axis]) / 2); ax[axis] = 1;
    out.push({ center, axis: ax, diameter: r3(Math.round(d * 100) / 100), ...(h.slot ? { slot: r3(h.slot) } : {}) });
  }
  return out.sort((p, q) => p.center[a] - q.center[a] || p.center[b] - q.center[b]);
}
