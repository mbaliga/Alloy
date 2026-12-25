// Where a drawing or picture without coordinates goes: matched points give its size, turn and spot. Two points settle it; from the third on
// every point also shows how far off the match is. A drawing is never stretched to hide a wrong point.

/** pairs: [{ from: [x, y], to: [X, Y] }], both with y up. Returns { m, scale, turn (degrees), off: [metres], error } with X = m0 x - m1 y + m2, Y = m1 x + m0 y + m3. */
export function match(pairs) {
  const n = pairs.length; if (n < 2) return null; const c = (k) => [0, 1].map((i) => pairs.reduce((s, p) => s + p[k][i], 0) / n), f = c('from'), t = c('to'); let a = 0, b = 0, q = 0; for (const p of pairs) { const x = p.from[0] - f[0], y = p.from[1] - f[1], X = p.to[0] - t[0], Y = p.to[1] - t[1]; a += x * X + y * Y; b += x * Y - y * X; q += x * x + y * y; }
  if (!(q > 0) || !(Math.hypot(a, b) > 0)) return null; a /= q; b /= q; const m = [a, b, t[0] - a * f[0] + b * f[1], t[1] - b * f[0] - a * f[1]], off = pairs.map((p) => { const w = put(m, p.from); return Math.hypot(w[0] - p.to[0], w[1] - p.to[1]); }); return { m, scale: Math.hypot(a, b), turn: (Math.atan2(b, a) * 180) / Math.PI, off, error: n > 2 ? Math.sqrt(off.reduce((s, d) => s + d * d, 0) / (n - 2)) : null };
}
export const put = (m, [x, y]) => [m[0] * x - m[1] * y + m[2], m[1] * x + m[0] * y + m[3]];
/** The point that spoils a match of four or more: leaving it out brings the error down to a third or less. */
export function odd(pairs) { if (pairs.length < 4) return -1; const all = match(pairs); let best = -1, low = all.error / 3; pairs.forEach((_, i) => { const e = match(pairs.filter((_q, k) => k !== i))?.error; if (e != null && e < low) { low = e; best = i; } }); return best; }
/** Two points on top of each other, or nearly, turn a small slip of the finger into a large error. */
export const tooClose = (pairs, wide) => pairs.some((p, i) => pairs.some((q, k) => k > i && Math.hypot(p.from[0] - q.from[0], p.from[1] - q.from[1]) < wide * 0.05));
