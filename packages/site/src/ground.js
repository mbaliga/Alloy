// The height of the ground over an area, as a grid: free satellite heights, a drone's model, or a survey laid on a grid. What stands on it,
// the lines drawn from it and the rain that will run over it all read the same numbers. Metres, x east and y north, row 0 is the south row,
// x0 and y0 the middle of the south-west cell, NaN where nothing is known. Plain code, no library.
import { surface, insideOf } from './terrain.js';

/** A grid filled by asking for the height at each place. box = [x0, y0, x1, y1]. */
export function gridFrom([x0, y0, x1, y1], dx, f) {
  const nx = Math.max(2, Math.round((x1 - x0) / dx) + 1), ny = Math.max(2, Math.round((y1 - y0) / dx) + 1), z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = f(x0 + i * dx, y0 + j * dx); z[j * nx + i] = v == null ? NaN : v; }
  return { x0, y0, dx, nx, ny, z };
}
export const boxOf = (g) => [g.x0, g.y0, g.x0 + (g.nx - 1) * g.dx, g.y0 + (g.ny - 1) * g.dx];
/** Lowest and highest known height, inside a box when one is given. */
export function rangeOf(g, box = null) {
  let lo = Infinity, hi = -Infinity; for (let j = 0; j < g.ny; j++) { const y = g.y0 + j * g.dx; if (box && (y < box[1] || y > box[3])) continue; for (let i = 0; i < g.nx; i++) { const x = g.x0 + i * g.dx; if (box && (x < box[0] || x > box[2])) continue; const v = g.z[j * g.nx + i]; if (v < lo) lo = v; if (v > hi) hi = v; } }
  return lo <= hi ? [lo, hi] : null;
}

// Cubic weights over four neighbours. "soft" leans on them all, which takes the jitter out of satellite heights; "exact" goes through every one.
const soft = (t) => { const u = 1 - t; return [(u * u * u) / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (t * t * t) / 6]; };
const exact = (t) => [((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, ((t - 1) * t * t) / 2];
/** The height at a place, smooth between the grid's points, or null outside or next to a gap. */
export function gridHeight(g, x, y, smooth = false) {
  const { nx, ny, z } = g, u = (x - g.x0) / g.dx, v = (y - g.y0) / g.dx; if (!(u >= -1e-6 && v >= -1e-6 && u <= nx - 1 + 1e-6 && v <= ny - 1 + 1e-6)) return null;
  const i = Math.max(0, Math.min(nx - 2, Math.floor(u))), j = Math.max(0, Math.min(ny - 2, Math.floor(v))), s = u - i, t = v - j, c = z[j * nx + i], d = z[j * nx + i + 1], e = z[(j + 1) * nx + i], f = z[(j + 1) * nx + i + 1], flat = c * (1 - s) * (1 - t) + d * s * (1 - t) + e * (1 - s) * t + f * s * t; if (!(flat === flat)) return null;
  const a = (smooth ? soft : exact)(s), b = (smooth ? soft : exact)(t); let sum = 0; // past the rim the grid is carried on in a straight line, so a slope does not flatten out there
  const at = (p, q) => z[q * nx + p], row = (q) => { let r = 0; for (let k = 0; k < 4; k++) { const p = i + k - 1; r += a[k] * (p < 0 ? 2 * at(0, q) - at(1, q) : p >= nx ? 2 * at(nx - 1, q) - at(nx - 2, q) : at(p, q)); } return r; };
  for (let k = 0; k < 4; k++) { const q = j + k - 1; sum += b[k] * (q < 0 ? 2 * row(0) - row(1) : q >= ny ? 2 * row(ny - 1) - row(ny - 2) : row(q)); } return sum === sum ? sum : flat;
}
/** The same ground on a finer grid. */
export const refine = (g, dx, smooth = false) => gridFrom(boxOf(g), dx, (x, y) => gridHeight(g, x, y, smooth));

/** Steps a contour interval may take, in metres. */
export const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
/** The closest spacing the heights support: nine in ten heights must lie within half a step of the truth. `relative` compares two places near each other, which is what the shape of a line rests on. */
export const finestStep = (t) => STEPS.find((s) => s >= 2 * (t.relative ?? t.vertical) - 1e-9) ?? STEPS.at(-1);
/** A spacing that suits the zoom: lines about `gap` pixels apart on ground of the usual steepness, never closer than `finest`, and at least a few across the whole height. */
export function autoStep({ slope, perM, finest, relief, gap = 26 }) { const want = (gap / perM) * Math.max(slope, 0.004), most = Math.max(finest, relief / 3); return STEPS.find((s) => s >= finest - 1e-9 && s >= Math.min(want, most) - 1e-9) ?? STEPS.at(-1); }
/** How steep the ground usually is: the middle value of the slopes, as a fraction. */
export function usualSlope(g) { const s = [], k = Math.max(1, Math.floor(Math.sqrt((g.nx * g.ny) / 4000))); for (let j = 1; j < g.ny - 1; j += k) for (let i = 1; i < g.nx - 1; i += k) { const c = j * g.nx + i, v = Math.hypot(g.z[c + 1] - g.z[c - 1], g.z[c + g.nx] - g.z[c - g.nx]) / (2 * g.dx); if (v === v) s.push(v); } s.sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; }

/**
 * Lines of equal height at whole multiples of `step`: { z, line, closed, hollow }. `hollow` marks a closed line with lower ground inside it.
 * Higher ground is always on the left of a line as it runs. Rings smaller than `least` m² are left out: they are smaller than the heights can show.
 */
export function gridContours(g, step, { least = 0, skip = null } = {}) {
  const { nx, ny, z, x0, y0, dx } = g, out = [], r = rangeOf(g); if (!(step > 0) || !r) return out;
  for (let k = Math.ceil(r[0] / step - 1e-9); k * step <= r[1] + 1e-9; k++) {
    const h = Math.round(k * step * 1e6) / 1e6, next = new Map(), into = new Set(), pt = new Map(); // a corner exactly at the height counts as above it
    const on = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), id = lo * 2 + (hi - lo === 1 ? 0 : 1); if (!pt.has(id)) { const f = Math.min(1 - 1e-6, Math.max(1e-6, (h - z[lo]) / (z[hi] - z[lo]))), i = lo % nx, j = (lo - i) / nx; pt.set(id, hi - lo === 1 ? [x0 + (i + f) * dx, y0 + j * dx] : [x0 + i * dx, y0 + (j + f) * dx]); } return id; };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, c = d + 1, A = z[a] >= h, B = z[b] >= h, C = z[c] >= h, D = z[d] >= h, n = A + B + C + D; if (n === 0 || n === 4) continue; if (!(z[a] + z[b] + z[c] + z[d] === z[a] + z[b] + z[c] + z[d]) || skip?.(x0 + (i + 0.5) * dx, y0 + (j + 0.5) * dx)) continue;
      // walk round the cell: the line comes in where the ground drops and goes out where it rises, so the high side is on the left
      const q = [a, b, c, d], up = [A, B, C, D], falls = [], rises = []; for (let m = 0; m < 4; m++) { const m1 = (m + 1) % 4; if (up[m] && !up[m1]) falls.push(m); if (!up[m] && up[m1]) rises.push(m); }
      const mid = falls.length === 2 && (z[a] + z[b] + z[c] + z[d]) / 4 >= h; // a saddle: which two corners are joined
      falls.forEach((m) => { const w = falls.length === 1 ? rises[0] : mid ? (m + 1) % 4 : (m + 3) % 4, s = on(q[w], q[(w + 1) % 4]), e = on(q[m], q[(m + 1) % 4]); next.set(e, s); into.add(s); });
    }
    const walk = (s) => { const l = [s]; for (let c = next.get(s); c != null; c = next.get(c)) { next.delete(l.at(-1)); if (c === s) return [l, true]; l.push(c); } return [l, false]; };
    const emit = ([l, closed]) => { const line = l.map((id) => pt.get(id)); if (line.length < 2) return; const A = closed ? line.reduce((s, p, i) => { const w = line[(i + 1) % line.length]; return s + p[0] * w[1] - w[0] * p[1]; }, 0) / 2 : 0; if (closed && Math.abs(A) < least) return; out.push({ z: h, line, closed, hollow: closed && A < 0 }); };
    for (const s of [...next.keys()]) if (!into.has(s) && next.has(s)) emit(walk(s)); for (const s of [...next.keys()]) if (next.has(s)) emit(walk(s));
  }
  return out;
}
/** Marks the closed lines of any surface that have lower ground inside, for lines that were not made by gridContours. */
export function markHollows(lines, heightAt) {
  return lines.map((c) => { if (!c.closed || c.line.length < 3) return { ...c, hollow: false }; const L = c.line, turn = L.reduce((s, p, i) => { const w = L[(i + 1) % L.length]; return s + p[0] * w[1] - w[0] * p[1]; }, 0) > 0 ? 1 : -1; let vote = 0; for (let k = 0; k < 5; k++) { const i = Math.floor((k * L.length) / 5), a = L[i], b = L[(i + 1) % L.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = Math.min(0.5, l / 4), v = heightAt([(a[0] + b[0]) / 2 - (turn * (b[1] - a[1]) * e) / l, (a[1] + b[1]) / 2 + (turn * (b[0] - a[0]) * e) / l]); if (v != null) vote += v < c.z ? 1 : -1; } return { ...c, hollow: vote > 0 }; });
}

/** How deep each cell lies below the level at which water would find a way out over the edge of the grid (priority flood). Same order as z. */
export function hollows(g) {
  const { nx, ny, z } = g, N = nx * ny, fill = new Float64Array(N).fill(Infinity), H = [], push = (c, h) => { H.push([h, c]); let i = H.length - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } }, pop = () => { const t = H[0], e = H.pop(); if (H.length) { H[0] = e; let i = 0; for (;;) { let m = 2 * i + 1; if (m >= H.length) break; if (m + 1 < H.length && H[m + 1][0] < H[m][0]) m++; if (H[m][0] >= H[i][0]) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return t; };
  const known = (c) => z[c] === z[c]; for (let c = 0; c < N; c++) { if (!known(c)) continue; const i = c % nx, j = (c - i) / nx; if (!i || !j || i === nx - 1 || j === ny - 1 || !known(c - 1) || !known(c + 1) || !known(c - nx) || !known(c + nx)) { fill[c] = z[c]; push(c, z[c]); } }
  while (H.length) { const [h, c] = pop(); const i = c % nx; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if ((!di && !dj) || i + di < 0 || i + di >= nx) continue; const e = c + dj * nx + di; if (e < 0 || e >= N || fill[e] !== Infinity || !known(e)) continue; fill[e] = Math.max(z[e], h); push(e, fill[e]); } }
  const d = new Float32Array(N); for (let c = 0; c < N; c++) d[c] = fill[c] === Infinity ? 0 : fill[c] - z[c]; return d;
}

// ── measured ground over free ground
const REACH = 90; // metres over which free heights are bent to meet a survey at its edge
/** The outline of a cloud of points without the long thin triangles that only close its hollows. Null when the plain hull is as good. */
export function outlineOf(s) {
  const T = s.triangles, P = s.points, len = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]), all = T.flatMap((t) => [len(t[0], t[1]), len(t[1], t[2]), len(t[2], t[0])]).sort((a, b) => a - b); if (T.length < 4) return null; const far = 5 * all[all.length >> 1], key = (a, b) => (a < b ? a + ':' + b : b + ':' + a), on = new Map(), live = new Set(T.keys()), deg = new Map();
  T.forEach((t, n) => { for (let i = 0; i < 3; i++) { const k = key(t[i], t[(i + 1) % 3]); on.set(k, [...(on.get(k) || []), n]); } }); const rim = (k) => on.get(k).filter((n) => live.has(n)); let cut = false;
  const q = [...on.keys()].filter((k) => rim(k).length === 1); for (const t of T) for (const v of t) deg.set(v, (deg.get(v) || 0) + 1);
  while (q.length) { const k = q.pop(), r = rim(k); if (r.length !== 1) continue; const [a, b] = k.split(':').map(Number); if (len(a, b) <= far) continue; const t = T[r[0]]; if (t.some((v) => deg.get(v) < 2)) continue; live.delete(r[0]); cut = true; for (const v of t) deg.set(v, deg.get(v) - 1); for (let i = 0; i < 3; i++) q.push(key(t[i], t[(i + 1) % 3])); }
  if (!cut) return null; const step = new Map(); for (const n of live) for (let i = 0; i < 3; i++) { const a = T[n][i], b = T[n][(i + 1) % 3]; if (rim(key(a, b)).length === 1) { if (step.has(a)) return null; step.set(a, b); } } const s0 = step.keys().next().value, ring = []; let c = s0; do { ring.push([P[c][0], P[c][1]]); c = step.get(c); } while (c !== s0 && c != null && ring.length <= step.size); return ring.length === step.size && c === s0 ? ring : null; // more than one piece: keep the plain hull
}
const mid = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
/** One survey as something to stand on: { rec, shift, heightAt, contours, edge, box, range }. */
function patchOf(rec, under) {
  const shiftBy = (raw, pts) => (rec.local && under ? Math.round(mid(pts.map(([x, y, z]) => { const f = under(x, y); return f == null ? NaN : f - z; }).filter((v) => v === v)) * 100) / 100 || 0 : 0);
  if (rec.grid) { const g = { ...rec.grid }, smooth = rec.grade === 'C', pts = []; for (let j = 0; j < g.ny; j += Math.ceil(g.ny / 25)) for (let i = 0; i < g.nx; i += Math.ceil(g.nx / 25)) { const v = g.z[j * g.nx + i]; if (v === v) pts.push([g.x0 + i * g.dx, g.y0 + j * g.dx, v]); } const shift = shiftBy(g, pts); if (shift) g.z = g.z.map((v) => v + shift); const [a, b, c, d] = boxOf(g), rim = rimOf(g); return { rec, shift, grid: g, box: [a, b, c, d], edge: null, rim, range: rangeOf(g), heightAt: (x, y) => gridHeight(g, x, y, smooth), contours: (step) => gridContours(g, step, { least: smooth ? 4 * g.dx * g.dx : 0 }) }; }
  let s = surface(rec); const edge = rec.edge || outlineOf(s); if (edge && !rec.edge) s = surface({ ...rec, edge }); if (!s.triangles.length) throw new Error('These points make no surface.'); const shift = shiftBy(null, s.points.filter((_, i) => i % Math.ceil(s.points.length / 400) === 0)), up = (z) => (z == null ? null : z + shift), use = shift ? surface({ points: s.points.map((p) => [p[0], p[1], p[2] + shift]), breaks: rec.breaks?.map((l) => l.map((p) => [p[0], p[1], p[2] + shift])) || [], edge }) : s; // moved first, so that lines fall on whole metres of the height shown
  return { rec, shift, surface: use, box: [use.box.min[0], use.box.min[1], use.box.max[0], use.box.max[1]], edge, rim: rimOfTriangles(use), range: [use.box.min[2], use.box.max[2]], heightAt: (x, y) => use.heightAt([x, y]), contours: (step) => markHollows(use.contours(step), use.heightAt) };
}
/** Places along the edge of what a survey knows, with their heights. */
function rimOfTriangles(s) { const n = new Map(); for (const t of s.triangles) for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3], k = a < b ? a + ':' + b : b + ':' + a; n.set(k, (n.get(k) || 0) + 1); } const out = [], P = s.points; for (const [k, c] of n) if (c === 1) { const [a, b] = k.split(':').map((i) => P[i]), m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15)); for (let i = 0; i < m; i++) out.push([0, 1, 2].map((q) => a[q] + ((b[q] - a[q]) * i) / m)); } return out; }
function rimOf(g) { const out = [], ok = (i, j) => i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.z[j * g.nx + i] === g.z[j * g.nx + i], k = Math.max(1, Math.round(15 / g.dx)); for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) if (ok(i, j) && (i + j) % k === 0 && !(ok(i - 1, j) && ok(i + 1, j) && ok(i, j - 1) && ok(i, j + 1))) out.push([g.x0 + i * g.dx, g.y0 + j * g.dx, g.z[j * g.nx + i]]); return out; }

/**
 * The ground of an area: free heights everywhere, and measured ones wherever a survey covers. A better grade wins, then the newer survey.
 * free and each survey are records as in the site format, free always with a grid. Returns null when there is nothing at all.
 */
export function makeGround({ free = null, surveys = [] }) {
  if (!free && !surveys.length) return null; const rough = free?.grid || null, smooth = free?.grade === 'C', under = rough ? (x, y) => gridHeight(rough, x, y, smooth) : null;
  const patches = surveys.map((r) => patchOf(r, under)).map((p, i) => [p, i]).sort((a, b) => (a[0].rec.grade < b[0].rec.grade ? -1 : a[0].rec.grade > b[0].rec.grade ? 1 : b[1] - a[1])).map((q) => q[0]);
  const over = (x, y) => { for (const p of patches) if (x >= p.box[0] && x <= p.box[2] && y >= p.box[1] && y <= p.box[3]) { const z = p.heightAt(x, y); if (z != null) return [z, p]; } return null; };
  // the free heights on a finer grid, bent so that they meet each survey at its edge
  let base = null; if (rough) {
    const rims = patches.map((p) => ({ b: p.box, pts: p.rim.map(([x, y, z]) => { const f = under(x, y); return f == null ? null : [x, y, z - f]; }).filter(Boolean) })), bend = (x, y) => { let s = 0, w = 0; for (const r of rims) { if (x < r.b[0] - REACH || x > r.b[2] + REACH || y < r.b[1] - REACH || y > r.b[3] + REACH) continue; let near = Infinity, a = 0, b = 0; for (const p of r.pts) { const d2 = (p[0] - x) ** 2 + (p[1] - y) ** 2, k = 1 / (d2 * d2 + 1e-3); if (d2 < near) near = d2; a += k * p[2]; b += k; } const d = Math.sqrt(near); if (d < REACH && b) { const t = 1 - d / REACH, f = t * t * (3 - 2 * t); s += (a / b) * f * f; w += f; } } return w ? s / w : 0; };
    const dx = Math.max(rough.dx / 3, Math.sqrt(((rough.nx - 1) * (rough.ny - 1) * rough.dx * rough.dx) / 9e5)); base = gridFrom(boxOf(rough), dx, (x, y) => { const z = under(x, y); return z == null ? null : z + (patches.length ? bend(x, y) : 0); });
  }
  const at = (x, y) => { const o = over(x, y); if (o) return { z: o[0], from: o[1].rec, shift: o[1].shift }; const z = base ? gridHeight(base, x, y) : null; return z == null ? null : { z, from: free, shift: 0 }; }, zAt = (x, y) => { const o = over(x, y); return o ? o[0] : base ? gridHeight(base, x, y) : null; };
  const box = base ? boxOf(base) : patches.reduce((b, p) => [Math.min(b[0], p.box[0]), Math.min(b[1], p.box[1]), Math.max(b[2], p.box[2]), Math.max(b[3], p.box[3])], [Infinity, Infinity, -Infinity, -Infinity]), clamp = (x, y) => zAt(Math.max(box[0], Math.min(box[2], x)), Math.max(box[1], Math.min(box[3], y)));
  let mean = null; const typical = () => { if (mean == null) { if (base) { let s = 0, n = 0; for (const v of base.z) if (v === v) { s += v; n++; } mean = n ? s / n : 0; } else mean = patches.reduce((s, p) => s + (p.range[0] + p.range[1]) / 2, 0) / patches.length; } return mean; };
  return {
    free, base, rough, patches, box, at, heightAt: zAt, get mean() { return typical(); },
    /** A height for anything that has to stand somewhere, also just outside what is known. */
    stand: (x, y) => clamp(x, y) ?? typical(),
    /** Lines everywhere: [{ z, line, closed, hollow, rec }]. */
    contours(step) { const covered = patches.length ? (x, y) => !!over(x, y) : null, out = base ? gridContours(base, step, { least: smooth ? 4 * rough.dx * rough.dx : 0, skip: covered }).map((c) => ({ ...c, rec: free })) : []; patches.forEach((p, i) => { for (const c of p.contours(step)) { if (!i) { out.push({ ...c, rec: p.rec }); continue; } const top = patches.slice(0, i); let run = []; const flush = () => { if (run.length > 1) out.push({ z: c.z, line: run, closed: false, hollow: false, rec: p.rec }); run = []; }; const hid = (q) => top.some((t) => t.heightAt(q[0], q[1]) != null); if (!c.line.some(hid)) { out.push({ ...c, rec: p.rec }); continue; } for (const q of c.closed ? [...c.line, c.line[0]] : c.line) hid(q) ? flush() : run.push(q); flush(); } }); return out; },
    range(b = null) { const r = [base && rangeOf(base, b), ...patches.map((p) => (!b || (p.box[0] < b[2] && p.box[2] > b[0] && p.box[1] < b[3] && p.box[3] > b[1]) ? p.range : null))].filter(Boolean); return r.length ? [Math.min(...r.map((q) => q[0])), Math.max(...r.map((q) => q[1]))] : null; },
    slope: base ? usualSlope(base) : 0.02,
    /** Between two places: { rise, run, slope, line: [[distance, height]] }. */
    between(a, b, n = 60) { const run = Math.hypot(b[0] - a[0], b[1] - a[1]), za = zAt(...a), zb = zAt(...b); if (za == null || zb == null || run < 0.01) return null; const line = []; for (let i = 0; i <= n; i++) { const z = zAt(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); if (z != null) line.push([(run * i) / n, z]); } return { rise: zb - za, run, slope: (zb - za) / run, line, vertical: Math.hypot(at(...a).from.relative ?? at(...a).from.vertical, at(...b).from.relative ?? at(...b).from.vertical) }; },
  };
}
export { insideOf };

// ── a grid as text, for a file
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const toB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 3) { const a = u[i], b = u[i + 1], c = u[i + 2]; s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] + (b == null ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c == null ? '=' : B64[c & 63]); } return s; };
const fromB64 = (s) => { const T = new Int8Array(128).fill(-1); [...B64].forEach((c, i) => { T[c.charCodeAt(0)] = i; }); const n = s.replace(/=+$/, '').length, u = new Uint8Array(Math.floor((n * 3) / 4)); let o = 0; for (let i = 0; i < n; i += 4) { const a = T[s.charCodeAt(i)], b = T[s.charCodeAt(i + 1)], c = i + 2 < n ? T[s.charCodeAt(i + 2)] : 0, d = i + 3 < n ? T[s.charCodeAt(i + 3)] : 0; if ((a | b | c | d) < 0) throw new Error('The heights in this file are damaged.'); u[o++] = (a << 2) | (b >> 4); if (o < u.length) u[o++] = ((b & 15) << 4) | (c >> 2); if (o < u.length) u[o++] = ((c & 3) << 6) | d; } return u; };
/** Heights as 16-bit steps from the lowest one, 5 cm or finer unless the ground spans more than 3 km. */
export function packGrid(g) { const r = rangeOf(g) || [0, 0], unit = Math.max(0.01, Math.ceil(((r[1] - r[0]) / 65000) * 1000) / 1000), u = new Uint8Array(g.z.length * 2); g.z.forEach((v, i) => { const q = v === v ? Math.round((v - r[0]) / unit) : 65535; u[2 * i] = q & 255; u[2 * i + 1] = q >> 8; }); return { x0: g.x0, y0: g.y0, dx: g.dx, nx: g.nx, ny: g.ny, from: r[0], unit, z: toB64(u) }; }
/** A grid from a file or another part of the app, checked. Takes what packGrid makes, or plain numbers with null for a gap. */
export function readGrid(g) {
  const bad = (m) => { throw new Error(m); }; for (const k of ['x0', 'y0', 'dx', 'nx', 'ny']) if (!Number.isFinite(g?.[k])) bad('The height grid is not complete.'); if (!(g.dx > 0) || !Number.isInteger(g.nx) || !Number.isInteger(g.ny) || g.nx < 2 || g.ny < 2 || g.nx * g.ny > 4e6) bad('The height grid has a size Alloy cannot use.');
  let z; if (typeof g.z === 'string') { const u = fromB64(g.z); if (u.length !== g.nx * g.ny * 2) bad('The heights in this file are damaged.'); z = new Float32Array(g.nx * g.ny); for (let i = 0; i < z.length; i++) { const q = u[2 * i] | (u[2 * i + 1] << 8); z[i] = q === 65535 ? NaN : g.from + q * g.unit; } } else { if (!g.z || g.z.length !== g.nx * g.ny) bad('The height grid has the wrong number of heights.'); z = Float32Array.from(g.z, (v) => (v == null || !Number.isFinite(+v) || Math.abs(v) > 12000 ? NaN : +v)); }
  return { x0: g.x0, y0: g.y0, dx: g.dx, nx: g.nx, ny: g.ny, z };
}
