// How height looks, the same in every app: one scale from low (blue, darker) to high (sand, lighter), with the light from the north-west on the
// slopes. Lightness rises all the way, so the order can be read without seeing the colours and with any kind of colour blindness.
import { STEPS, usualSlope } from './ground.js';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const SCALE = { light: ['#6897bd', '#97bac7', '#c4d2c3', '#e6ddb6', '#f8edca'].map(hex), dark: ['#15304a', '#274e5c', '#446255', '#676546', '#8f7849'].map(hex) };
/** The colour of a height, t = 0 (lowest) to 1 (highest), as [r, g, b] 0 to 255. */
export function colourAt(t, dark = false) { const S = SCALE[dark ? 'dark' : 'light'], u = Math.max(0, Math.min(1, t)) * (S.length - 1), i = Math.min(S.length - 2, Math.floor(u)), f = u - i; return [0, 1, 2].map((k) => S[i][k] + (S[i + 1][k] - S[i][k]) * f); }
export const css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
export const scaleCss = (dark, way = 'to right') => `linear-gradient(${way},${SCALE[dark ? 'dark' : 'light'].map((c, i, a) => `${css(c)} ${(i / (a.length - 1)) * 100}%`).join(',')})`;

/** Ends for the scale: the range, a little wider when the ground is nearly flat, so that jitter of the data does not look like hills. */
export function scaleEnds([lo, hi], vertical = 0) { const least = Math.max(2 * vertical, 1), mid = (lo + hi) / 2; return hi - lo >= least ? [lo, hi] : [mid - least / 2, mid + least / 2]; }
/** Light on a slope: 1 on flat ground, less on the side away from the north-west. gx, gy: rise per metre to the east and north. */
export function lightOn(gx, gy, lift) { const a = -gx * lift, b = -gy * lift, l = Math.sqrt(a * a + b * b + 1), s = (-0.5 * a + 0.5 * b + 0.7071) / l / 0.7071; return Math.max(0.72, Math.min(1.16, 0.45 + 0.55 * s)); }
/** How much slopes are raised for the light alone, so that a gentle city still shows its shape. */
export const liftFor = (g) => Math.max(1, Math.min(9, 0.42 / Math.max(0.01, usualSlope(g))));

/** A grid as a picture: { width, height, data } in RGBA with north at the top, one pixel to a cell. ends = [lowest, highest] of the scale. */
export function gridImage(g, { ends, dark = false, tint = true, lift = liftFor(g) }) {
  const { nx, ny, z, dx } = g, data = new Uint8ClampedArray(nx * ny * 4), span = ends[1] - ends[0] || 1;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, o = ((ny - 1 - j) * nx + i) * 4, v = z[c]; if (v !== v) continue; const w = i ? z[c - 1] : v, e = i < nx - 1 ? z[c + 1] : v, s = j ? z[c - nx] : v, n = j < ny - 1 ? z[c + nx] : v, l = lightOn(((e === e ? e : v) - (w === w ? w : v)) / ((i && i < nx - 1 ? 2 : 1) * dx), ((n === n ? n : v) - (s === s ? s : v)) / ((j && j < ny - 1 ? 2 : 1) * dx), lift);
    if (tint) { const q = colourAt((v - ends[0]) / span, dark); for (let k = 0; k < 3; k++) data[o + k] = q[k] * l; data[o + 3] = 255; } else { data[o] = data[o + 1] = data[o + 2] = l < 1 ? 0 : 255; data[o + 3] = Math.abs(1 - l) * 255; }
  }
  return { width: nx, height: ny, data };
}
/** Which lines are drawn heavier and carry their height: every fifth, or all of them when there are only a few. */
export const isMain = (z, step, count = Infinity) => count <= 5 || Math.abs(z / (step * 5) - Math.round(z / (step * 5))) < 1e-6;
/** A height in words: as fine as the step needs, never finer than it is known. */
export function sayHeight(z, step = 1) { const d = step < 0.2 ? 2 : step < 1 ? (Math.abs(step * 10 - Math.round(step * 10)) > 1e-9 ? 2 : 1) : 0; return z.toFixed(d).replace(/^-/, '−'); }
/** How closely a reading may be shown for heights known to within `vertical` metres. */
export const readingStep = (vertical) => (vertical < 0.1 ? 0.01 : vertical < 1 ? 0.1 : 1);
/** Places for the numbers along a line, no closer than `every` metres: [{ x, y, a }], a = the angle of the line there, kept upright. */
export function numberSpots(line, closed, every, room) {
  const L = closed ? [...line, line[0]] : line, c = [0]; for (let i = 1; i < L.length; i++) c.push(c[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); const T = c.at(-1); if (T < room * 1.6) return []; const n = Math.max(1, Math.floor(T / every)), out = [];
  for (let k = 0; k < n; k++) { const s = (T * (k + 0.5)) / n, at = (d) => { const q = Math.max(0, Math.min(T, d)); let lo = 0, hi = c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= q) lo = m; else hi = m; } const f = (q - c[lo]) / (c[hi] - c[lo] || 1); return [L[lo][0] + (L[hi][0] - L[lo][0]) * f, L[lo][1] + (L[hi][1] - L[lo][1]) * f]; }, p = at(s - room / 2), q = at(s + room / 2), m = at(s); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < room * 0.8) continue; let a = Math.atan2(q[1] - p[1], q[0] - p[0]); if (a > Math.PI / 2) a -= Math.PI; if (a <= -Math.PI / 2) a += Math.PI; out.push({ x: m[0], y: m[1], a }); }
  return out;
}
/** Short strokes on the low side of a line round a hollow, `every` metres apart and `long` metres long: [[from, to]]. */
export function hollowTicks(line, every, long) { const out = [], L = [...line, line[0]]; const turn = line.reduce((s, p, i) => { const w = line[(i + 1) % line.length]; return s + p[0] * w[1] - w[0] * p[1]; }, 0) > 0 ? 1 : -1; let left = every / 2; for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue; for (; left <= l; left += every) { const x = a[0] + ((b[0] - a[0]) * left) / l, y = a[1] + ((b[1] - a[1]) * left) / l; out.push([[x, y], [x - (turn * (b[1] - a[1]) * long) / l, y + (turn * (b[0] - a[0]) * long) / l]]); } left -= l; } return out; }
export { STEPS };
