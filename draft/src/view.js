// The view onto the infinite canvas: where the camera is, how far it is zoomed, and what the rulers and the grid show at that zoom.
// Pure functions, no DOM, so every number here is tested in Node.
//
// World units are millimetres with y pointing down, as in SVG, PDF and the browser: the rulers grow right and down. A camera is
// { x, y, z }: the world point at the top-left of the canvas, and z screen pixels per millimetre.
import { UNITS, fromMm, formatLength } from './units.js';

/** Zoom limits in screen pixels per millimetre: from a 1 km site plan on a phone to a 5 µm detail on a desktop. */
export const Z_MIN = 0.002, Z_MAX = 4000;
/** 100 %: one CSS pixel per pixel unit, so 96 CSS pixels to the inch, as Figma, Illustrator and the browser measure it. */
export const Z_100 = 1 / UNITS.px;

export const clampZ = (z) => Math.min(Z_MAX, Math.max(Z_MIN, z));
export const toScreen = (c, [x, y]) => [(x - c.x) * c.z, (y - c.y) * c.z];
export const toWorld = (c, [sx, sy]) => [c.x + sx / c.z, c.y + sy / c.z];
export const pan = (c, dx, dy) => ({ ...c, x: c.x - dx / c.z, y: c.y - dy / c.z });

/** Zoom by `factor` about a screen point: the world point under it stays under it. */
export function zoomAt(c, factor, [sx, sy]) {
  const z = clampZ(c.z * factor);
  if (z === c.z) return c;
  const [wx, wy] = toWorld(c, [sx, sy]);
  return { x: wx - sx / z, y: wy - sy / z, z };
}

/** Zoom to `z` (100 % by default) about the middle of a viewport { w, h }. */
export const zoomTo = (c, v, z = Z_100) => zoomAt(c, z / c.z, [v.w / 2, v.h / 2]);

/** The camera that shows a world box { x0, y0, x1, y1 } whole in a viewport, centred, with `margin` screen pixels round it. */
export function fit(box, v, margin = 48) {
  const bw = Math.max(box.x1 - box.x0, 1e-6), bh = Math.max(box.y1 - box.y0, 1e-6);
  const z = clampZ(Math.min((v.w - 2 * margin) / bw, (v.h - 2 * margin) / bh));
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  return { x: cx - v.w / 2 / z, y: cy - v.h / 2 / z, z };
}

/** The world box a camera shows in a viewport. */
export const visible = (c, v) => ({ x0: c.x, y0: c.y, x1: c.x + v.w / c.z, y1: c.y + v.h / c.z });

/** The smallest of 1, 2 and 5 times a power of ten that is at least `min` (min > 0). */
export function niceStep(min) {
  if (!(min > 0) || !Number.isFinite(min)) throw new Error('niceStep needs a positive number');
  const p = 10 ** Math.floor(Math.log10(min));
  for (const m of [1, 2, 5, 10]) if (m * p >= min * (1 - 1e-12)) return m * p;
  return 10 * p;
}
const minorOf = (step) => { const m = Math.round(step / 10 ** Math.floor(Math.log10(step) + 1e-12)); return m === 2 ? 4 : 5; };

/**
 * The marks on one ruler. `axis` is 'x' (the top ruler) or 'y' (the left one), `length` its length in screen pixels. Numbers are
 * in `unit`, a label at least `minLabel` pixels from the next. Returns { step (in unit), major: [{ at, value, label }], minor: [at] },
 * `at` in screen pixels along the ruler.
 */
export function rulerTicks(c, axis, length, unit = 'mm', { minLabel = 56 } = {}) {
  const zu = c.z * UNITS[unit]; // screen pixels per unit
  const step = niceStep(minLabel / zu), sub = step / minorOf(step), origin = fromMm(axis === 'x' ? c.x : c.y, unit);
  const first = Math.ceil(origin / sub - 1e-9), last = Math.floor((origin + length / zu) / sub + 1e-9);
  const major = [], minor = [], per = Math.round(step / sub);
  if (last - first > 4000) throw new Error('ruler marks: too many'); // cannot happen with minLabel >= 1; a guard, not a limit
  for (let i = first; i <= last; i++) {
    const value = i * sub, at = (value - origin) * zu;
    if (((i % per) + per) % per === 0) { const v = Math.round(value / step) * step; major.push({ at, value: v, label: formatLength(v * UNITS[unit], unit) }); }
    else minor.push(at);
  }
  return { step, major, minor };
}

/**
 * The square grid's lines along one axis. `size` is the grid spacing in mm and `every` how many cells make a major line. When the
 * cells would be closer than `minPx` the grid coarsens to its major lines (and then to theirs), so it never turns to a grey wash.
 * Returns { spacing (mm), lines: [{ at, major }] }, or { spacing: 0, lines: [] } when even that is too dense.
 */
export function gridLines(c, axis, length, size, { every = 5, minPx = 6, maxLines = 2000 } = {}) {
  if (!(size > 0)) return { spacing: 0, lines: [] };
  let spacing = size, majorEvery = Math.max(1, every | 0);
  for (let k = 0; spacing * c.z < minPx; k++) { if (k > 8) return { spacing: 0, lines: [] }; spacing *= majorEvery; }
  const o = axis === 'x' ? c.x : c.y, first = Math.ceil(o / spacing - 1e-9), last = Math.floor((o + length / c.z) / spacing + 1e-9);
  if (last - first > maxLines) return { spacing: 0, lines: [] };
  const lines = [];
  for (let i = first; i <= last; i++) lines.push({ at: (i * spacing - o) * c.z, major: majorEvery > 1 && ((i % majorEvery) + majorEvery) % majorEvery === 0 });
  return { spacing, lines };
}

/** The pixel grid shows once one pixel unit is at least this many screen pixels wide, in a document drawn in pixels. */
export const PIXEL_GRID_AT = 8;
export const showPixelGrid = (c, unit) => unit === 'px' && c.z * UNITS.px >= PIXEL_GRID_AT;

/** The nearest multiple of `step` (a grid snap). */
export const snapTo = (v, step) => (step > 0 ? Math.round(v / step) * step : v);

/** The guide nearest a screen point, within `tol` pixels, or null. Guides are { id, axis: 'x' | 'y', pos (mm) }: an x guide is a vertical line. */
export function guideAt(c, guides, [sx, sy], tol = 5) {
  let best = null, bestD = tol;
  for (const g of guides || []) {
    const d = Math.abs(g.axis === 'x' ? (g.pos - c.x) * c.z - sx : (g.pos - c.y) * c.z - sy);
    if (d <= bestD) { best = g; bestD = d; }
  }
  return best;
}

/** The zoom as people read it: 100 % is Z_100. */
export const zoomPercent = (c) => { const p = (c.z / Z_100) * 100; return p >= 10 ? `${Math.round(p)}%` : p >= 0.1 ? `${p.toFixed(1)}%` : `${p.toPrecision(1)}%`; };
