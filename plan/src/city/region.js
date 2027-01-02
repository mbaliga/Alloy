// The region someone draws: a ring of corners as [latitude, longitude], how big it is, what is wrong with it, and the few ways to change it.
import { degree, area, bounds, centroid, simple, hyp, nearest } from '../geo.js';

/** Square kilometres. Up to `easy` a phone keeps up; between that and `most` Plan opens it and says it will be slow; more than `most` it does not open. */
export const SIZE = { least: 0.02, easy: 5, most: 10 };
/** The same in kilometres of street, which is what the drivers really cost. Only known once the streets are here: the old city of Hyderabad has 29 km in a square kilometre, its suburbs 12. */
export const STREETS = { easy: 150, most: 300 };

const middle = (ring) => { const b = bounds(ring); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
/** The ring in metres about its middle, x east and y north, and the way back. */
export function metres(ring, o = middle(ring)) { const d = degree(o[0]); return { ring: ring.map(([la, lo]) => [(lo - o[1]) * d.x, (la - o[0]) * d.y]), back: ([x, y]) => [o[0] + y / d.y, o[1] + x / d.x], origin: o }; }
export const km2 = (ring) => (ring.length < 3 ? 0 : Math.abs(area(metres(ring).ring)) / 1e6);
/** [south, west, north, east] */
export const boxOf = (ring) => bounds(ring);
export const centreOf = (ring) => { const m = metres(ring); return m.back(centroid(m.ring)); };

/** The state of a region, in words for the screen: { ok, level: 'none' | 'bad' | 'slow' | 'good', text, fix }. */
export function judge(ring) {
  if (!ring || ring.length < 3) return { ok: false, level: 'none', text: '' }; const a = km2(ring), m = metres(ring).ring;
  if (!simple(m)) return { ok: false, level: 'bad', text: 'The outline crosses itself. Move a corner to untangle it.' };
  if (a < SIZE.least) return { ok: false, level: 'bad', text: 'Too small to hold any traffic. Draw a few streets or more.', fix: 'Make it bigger' };
  if (a > SIZE.most) return { ok: false, level: 'bad', text: `Too big to simulate every driver. Plan takes up to ${SIZE.most} km².`, fix: 'Make it fit' };
  if (a > SIZE.easy) return { ok: true, level: 'slow', text: `Over ${SIZE.easy} km² opens, but runs slowly on a phone.` };
  return { ok: true, level: 'good', text: '' };
}
/** What the streets that came back say about it: { ok, text, km2 } with the size to shrink to when there are too many. */
export function judgeStreets(km, ring) {
  if (km > STREETS.most) return { ok: false, text: `${Math.round(km)} km of streets is more than Plan can simulate. It takes up to ${STREETS.most} km.`, km2: (km2(ring) * STREETS.easy) / km };
  return { ok: true, text: km > STREETS.easy ? `${Math.round(km)} km of streets is a lot: on a phone the traffic will run slowly.` : '' };
}
/** The same shape about the same middle, at another size. */
export function resized(ring, want) { const m = metres(ring), c = centroid(m.ring), k = Math.sqrt(want / Math.max(1e-9, km2(ring))); return ring.map((_, i) => m.back([c[0] + (m.ring[i][0] - c[0]) * k, c[1] + (m.ring[i][1] - c[1]) * k])); }
export const fitted = (ring) => resized(ring, km2(ring) > SIZE.easy ? SIZE.easy * 0.98 : SIZE.least * 12);

export const rectangle = (a, b) => { const s = Math.min(a[0], b[0]), n = Math.max(a[0], b[0]), w = Math.min(a[1], b[1]), e = Math.max(a[1], b[1]); return [[s, w], [s, e], [n, e], [n, w]]; };
export function squareAt(at, km = 1.5) { const d = degree(at[0]), y = (km * 500) / d.y, x = (km * 500) / d.x; return rectangle([at[0] - y, at[1] - x], [at[0] + y, at[1] + x]); }
/** Moves corner i. A rectangle stays one: the corner across from it holds still. */
export function moveCorner(ring, i, to, box) { return box ? turnTo(rectangle(ring[(i + 2) % 4], to), to, i) : ring.map((p, k) => (k === i ? to : p)); }
const turnTo = (r, to, i) => { const k = r.findIndex((p) => p[0] === to[0] && p[1] === to[1]); return k < 0 ? r : r.map((_, n) => r[(n - i + k + 8) % 4]); };
/** Moves one side of a rectangle, the one between corner i and the next. */
export function moveSide(ring, i, to) { const j = (i + 1) % 4, k = Math.abs(ring[i][0] - ring[j][0]) < Math.abs(ring[i][1] - ring[j][1]) ? 0 : 1; return ring.map((p, n) => (n === i || n === j ? (k ? [p[0], to[1]] : [to[0], p[1]]) : p)); }
export const addCorner = (ring, i, at) => [...ring.slice(0, i + 1), at, ...ring.slice(i + 1)];
export const dropCorner = (ring, i) => (ring.length > 3 ? ring.filter((_, k) => k !== i) : ring);
export function shifted(ring, from, to) { return ring.map((p) => [p[0] + to[0] - from[0], p[1] + to[1] - from[1]]); }

/** A drawn or mapped line with fewer corners: none is further than `tol` metres from where the line ran. */
export function thinned(ring, tol, most = 80) {
  const m = metres(ring); let p = m.ring; if (p.length > 1 && hyp(p[0], p[p.length - 1]) < 0.5) p = p.slice(0, -1); if (p.length < 5) return p.map(m.back);
  let far = 0; for (let i = 0; i < p.length; i++) if (hyp(p[i], p[0]) > hyp(p[far], p[0])) far = i;
  for (let t = tol; ; t *= 1.4) { const a = run(p.slice(0, far + 1), t), b = run([...p.slice(far), p[0]], t), r = [...a.slice(0, -1), ...b.slice(0, -1)]; if (r.length <= most) return (r.length > 2 ? r : p.slice(0, 3)).map(m.back); }
}
function run(p, tol) { if (p.length < 3) return p; let d = 0, k = 0; const a = p[0], b = p[p.length - 1], line = hyp(a, b) < 1e-6 ? null : [a, b]; for (let i = 1; i < p.length - 1; i++) { const q = line ? nearest(line, p[i][0], p[i][1]).d : hyp(a, p[i]); if (q > d) { d = q; k = i; } } return d > tol ? [...run(p.slice(0, k + 1), tol).slice(0, -1), ...run(p.slice(k), tol)] : [a, b]; }

export const sizeText = (a) => (a < 0.0995 ? `${(a * 100).toFixed(a < 0.0095 ? 1 : 0)} hectares` : `${a.toFixed(a < 9.95 ? 1 : 0)} km²`);
export function spanText(ring) { const b = bounds(metres(ring).ring), f = (v) => (v < 995 ? `${Math.round(v / 10) * 10} m` : `${(v / 1000).toFixed(1)} km`); return `${f(b[2] - b[0])} across, ${f(b[3] - b[1])} north to south`; }
/** The same for the eye: 860 × 860 m. */
export function sidesText(ring) { const b = bounds(metres(ring).ring), v = [b[2] - b[0], b[3] - b[1]], km = Math.max(...v) >= 995, f = (q) => (km ? (q / 1000).toFixed(1) : `${Math.round(q / 10) * 10}`); return `${f(v[0])} × ${f(v[1])} ${km ? 'km' : 'm'}`; }
