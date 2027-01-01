// A found route as a movement in time: where it is at any moment, how long each way of timing says it takes, and its height profile.
import { heightAt, coverAt } from './area.js'; import { walkTime } from './time.js'; import { driveLine, pointsOf } from './net.js'; import { passTime } from './time.js';

/** Points of a route: along the road links, or square to square over open ground. */
export function trackOf(g, r) { if (!r?.path) return null; const p = []; if (g.roads) { r.links.forEach((e, i) => { const q = pointsOf(g, e); for (let k = i ? 2 : 0; k < q.length; k++) p.push(q[k]); }); return { p: Float32Array.from(p), kinds: r.links.map((e) => ({ k: g.kind[e], n: pointsOf(g, e).length / 2 - 1, name: g.lines[g.line[e] < 0 ? -g.line[e] - 1 : g.line[e]].road.n })) }; } for (const k of r.path) p.push(g.x[k], g.y[k]); return { p: Float32Array.from(p), kinds: null }; }

/** Seconds at every point of a track, by one way of timing. */
export function timesOf(a, track, { who = 'truck', how = 'bends', load = 20, paths } = {}) {
  const { p } = track, n = p.length / 2, T = new Float32Array(n);
  if (who === 'foot') { const step = 25; for (let i = 1; i < n; i++) { const x = p[2 * i - 2], y = p[2 * i - 1], dx = p[2 * i] - x, dy = p[2 * i + 1] - y, d = Math.hypot(dx, dy), m = Math.max(1, Math.round(d / step)); let t = 0, h = heightAt(a, x, y); for (let q = 1; q <= m; q++) { const X = x + (dx * q) / m, Y = y + (dy * q) / m, z = heightAt(a, X, Y); let s = walkTime(how, d / m, Math.max(-d / m, Math.min(d / m, z - h)), paths?.(X, Y) ? 'path' : (coverAt(a, X, Y) === 'water' ? 'path' : coverAt(a, X, Y)), { load, high: z }); t += s; h = z; } T[i] = T[i - 1] + t; } return T; }
  let at = 0, base = 0; for (const s of track.kinds) { const q = p.subarray(at * 2, (at + s.n + 1) * 2); base = T[at]; driveLine(a, q, s.k, how, who, (i, t) => { T[at + i] = base + t; }); for (let i = 1; i <= s.n; i++) if (!T[at + i]) T[at + i] = T[at + i - 1]; at += s.n; } return T;
}
/** Extra seconds until the last vehicle of a column is in. */
export const tailOf = (n, gap, T, len) => passTime(n, gap, Math.max(1.5, (len / T[T.length - 1]) || 5));
export function lengthsOf(p) { const D = new Float32Array(p.length / 2); for (let i = 1; i < D.length; i++) D[i] = D[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]); return D; }
/** Where the movement is `t` seconds after its own start: { x, y, dir, done }. */
export function placeAt(p, T, t) { const n = T.length, end = T[n - 1]; if (t <= 0) return { x: p[0], y: p[1], dir: Math.atan2(p[3] - p[1], p[2] - p[0]), done: 0 }; if (t >= end) return { x: p[2 * n - 2], y: p[2 * n - 1], dir: Math.atan2(p[2 * n - 1] - p[2 * n - 3], p[2 * n - 2] - p[2 * n - 4]), done: 1 }; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= t) a = m; else b = m; } const f = (t - T[a]) / (T[b] - T[a] || 1); return { x: p[2 * a] + (p[2 * b] - p[2 * a]) * f, y: p[2 * a + 1] + (p[2 * b + 1] - p[2 * a + 1]) * f, dir: Math.atan2(p[2 * b + 1] - p[2 * a + 1], p[2 * b] - p[2 * a]), done: t / end, i: a, f }; }
export function profileOf(a, p, n = 90) { const D = lengthsOf(p), L = D[D.length - 1], z = []; let j = 0, up = 0, down = 0; for (let i = 0; i <= n; i++) { const d = (L * i) / n; while (j < D.length - 2 && D[j + 1] < d) j++; const f = (d - D[j]) / (D[j + 1] - D[j] || 1); z.push(heightAt(a, p[2 * j] + (p[2 * j + 2] - p[2 * j]) * f, p[2 * j + 1] + (p[2 * j + 3] - p[2 * j + 1]) * f)); if (i) { const s = z[i] - z[i - 1]; if (s > 0) up += s; else down -= s; } } return { z, up, down, len: L, lo: Math.min(...z), hi: Math.max(...z) }; }
/** Start times, in minutes, that bring every movement in together. The slowest sets off at 0. */
export function together(moves) { const end = Math.max(...moves.map((m) => m.dur + m.tail)); return moves.map((m) => (end - m.dur - m.tail) / 60); }
