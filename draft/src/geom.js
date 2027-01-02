// Moving and sizing on the canvas: smart guides (line up edges and middles with what is near, equal gaps), the distances shown
// while moving, measuring from the selection to what is under the pointer, and resizing by a handle. Boxes are { x0, y0, x1, y1 }
// in millimetres. `tol` is how close counts, in millimetres (the caller turns its pixel tolerance into millimetres at the zoom).
import { at as placeOn, line, crossings, around, boxOfEdge, near } from './curves.js';
import { nearestOn } from './edit.js';

const mids = (b) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
const xs = (b) => [b.x0, (b.x0 + b.x1) / 2, b.x1], ys = (b) => [b.y0, (b.y0 + b.y1) / 2, b.y1];
export const shift = (b, dx, dy) => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });

/**
 * Snap a moving box to the others, to guides and to the grid. Returns { dx, dy, lines, gaps } where dx, dy are the corrections to
 * add to the move, `lines` the alignment lines to draw ({ axis: 'x' | 'y', at, from, to }: an x line is vertical) and `gaps` the
 * equal spacings found ({ axis, a: [from, to], b: [from, to], size }). Smart guides win over the grid, guides over both. `only`: the one way it may still
 * move, 'x' or 'y'.
 */
export function smartSnap(box, others, { tol, guides = [], grid = 0, only = null } = {}) {
  const best = { x: null, y: null };
  const offer = (axis, diff, why) => { if ((!only || axis === only) && Math.abs(diff) <= tol && (!best[axis] || Math.abs(diff) < Math.abs(best[axis].diff) - 1e-12 || (Math.abs(Math.abs(diff) - Math.abs(best[axis].diff)) <= 1e-12 && why.rank < best[axis].why.rank))) best[axis] = { diff, why }; };
  for (const g of guides) { const own = g.axis === 'x' ? xs(box) : ys(box); for (const v of own) offer(g.axis, g.pos - v, { rank: 0, kind: 'guide', at: g.pos }); }
  for (const o of others) {
    for (const v of xs(box)) for (const t of xs(o)) offer('x', t - v, { rank: 1, kind: 'edge', at: t, other: o });
    for (const v of ys(box)) for (const t of ys(o)) offer('y', t - v, { rank: 1, kind: 'edge', at: t, other: o });
  }
  // equal gaps between the box and its nearest neighbours on each side, when both neighbours overlap it across the gap
  for (const axis of ['x', 'y']) {
    const lo = axis === 'x' ? 'x0' : 'y0', hi = axis === 'x' ? 'x1' : 'y1', clo = axis === 'x' ? 'y0' : 'x0', chi = axis === 'x' ? 'y1' : 'x1';
    const across = others.filter((o) => o[clo] <= box[chi] && o[chi] >= box[clo]);
    const before = across.filter((o) => o[hi] <= box[lo] + tol).sort((a, b) => b[hi] - a[hi])[0], after = across.filter((o) => o[lo] >= box[hi] - tol).sort((a, b) => a[lo] - b[lo])[0];
    if (before && after) { const g1 = box[lo] - before[hi], g2 = after[lo] - box[hi]; offer(axis, (g2 - g1) / 2, { rank: 2, kind: 'equal', before, after }); }
  }
  if (grid > 0) for (const axis of ['x', 'y']) { const v = axis === 'x' ? box.x0 : box.y0; offer(axis, Math.round(v / grid) * grid - v, { rank: 3, kind: 'grid' }); }
  const dx = best.x ? best.x.diff : 0, dy = best.y ? best.y.diff : 0, moved = shift(box, dx, dy), lines = [], gaps = [];
  for (const axis of ['x', 'y']) {
    const b = best[axis]; if (!b) continue;
    if (b.why.kind === 'edge' || b.why.kind === 'guide') {
      const span = b.why.other ? [Math.min(axis === 'x' ? moved.y0 : moved.x0, axis === 'x' ? b.why.other.y0 : b.why.other.x0), Math.max(axis === 'x' ? moved.y1 : moved.x1, axis === 'x' ? b.why.other.y1 : b.why.other.x1)] : null;
      lines.push({ axis, at: b.why.at, from: span ? span[0] : -Infinity, to: span ? span[1] : Infinity });
    }
    if (b.why.kind === 'equal') {
      const lo = axis === 'x' ? 'x0' : 'y0', hi = axis === 'x' ? 'x1' : 'y1';
      gaps.push({ axis, a: [b.why.before[hi], moved[lo]], b: [moved[hi], b.why.after[lo]], size: moved[lo] - b.why.before[hi] });
    }
  }
  return { dx, dy, lines, gaps };
}

/**
 * The distances to show from box `a` to box `b`: between facing edges when they are apart, or from each side of `a` to the same side
 * of `b` when `a` sits inside `b`. Each is { axis, from, to, at, size }: a horizontal span (axis 'x') from x=from to x=to drawn at y=at.
 */
export function measure(a, b) {
  const out = [], [mx, my] = mids(a);
  const ovY = a.y0 <= b.y1 && a.y1 >= b.y0, ovX = a.x0 <= b.x1 && a.x1 >= b.x0;
  const atY = ovY ? (Math.max(a.y0, b.y0) + Math.min(a.y1, b.y1)) / 2 : my, atX = ovX ? (Math.max(a.x0, b.x0) + Math.min(a.x1, b.x1)) / 2 : mx;
  const inX = a.x0 >= b.x0 && a.x1 <= b.x1, inY = a.y0 >= b.y0 && a.y1 <= b.y1;
  if (inX && inY) { // a inside b: the four margins
    out.push({ axis: 'x', from: b.x0, to: a.x0, at: my, size: a.x0 - b.x0 }, { axis: 'x', from: a.x1, to: b.x1, at: my, size: b.x1 - a.x1 });
    out.push({ axis: 'y', from: b.y0, to: a.y0, at: mx, size: a.y0 - b.y0 }, { axis: 'y', from: a.y1, to: b.y1, at: mx, size: b.y1 - a.y1 });
    return out.filter((d) => d.size > 1e-9);
  }
  if (a.x1 < b.x0) out.push({ axis: 'x', from: a.x1, to: b.x0, at: atY, size: b.x0 - a.x1 });
  else if (b.x1 < a.x0) out.push({ axis: 'x', from: b.x1, to: a.x0, at: atY, size: a.x0 - b.x1 });
  if (a.y1 < b.y0) out.push({ axis: 'y', from: a.y1, to: b.y0, at: atX, size: b.y0 - a.y1 });
  else if (b.y1 < a.y0) out.push({ axis: 'y', from: b.y1, to: a.y0, at: atX, size: a.y0 - b.y1 });
  return out;
}

/** How far to the right a box has to go to lie clear of the others, `gap` from the one it lands beside. */
export function clearOf(box, others, gap) { let dx = 0; for (;;) { const on = others.filter((o) => o.x0 < box.x1 + dx && o.x1 > box.x0 + dx && o.y0 < box.y1 && o.y1 > box.y0); if (!on.length) return dx; dx = Math.max(...on.map((o) => o.x1)) + gap - box.x0; } }
/** `v` to a round number of its size: the nearest of 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten, or with `up` the next 1, 2 or 5. */
export function roundly(v, up = false) { const t = 10 ** Math.floor(Math.log10(v) + 1e-9), m = v / t, list = up ? [1, 2, 5, 10] : [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10], q = up ? list.find((x) => x >= m - 1e-9) : list.reduce((a, b) => (Math.abs(Math.log(b / m)) < Math.abs(Math.log(a / m)) ? b : a)); return Number((q * t).toPrecision(6)); }

export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
/** Where each handle sits on a box. */
export const handlePoint = (b, h) => [h.includes('w') ? b.x0 : h.includes('e') ? b.x1 : (b.x0 + b.x1) / 2, h.includes('n') ? b.y0 : h.includes('s') ? b.y1 : (b.y0 + b.y1) / 2];

/**
 * The box after dragging handle `h` of `start` to world point `pt`. `ratio` keeps the proportions (Shift), `centre` resizes about the
 * middle (Alt). A drag past the opposite side flips round it instead of turning the box inside out. A side that is being dragged never
 * ends shorter than `min`; one that is not keeps its size, however thin.
 */
export function resize(start, h, [px, py], { ratio = false, centre = false, min = 0.01 } = {}) {
  const [cx, cy] = mids(start), w0 = start.x1 - start.x0, h0 = start.y1 - start.y0;
  const sx = h.includes('w') ? -1 : h.includes('e') ? 1 : 0, sy = h.includes('n') ? -1 : h.includes('s') ? 1 : 0;
  const ax = centre ? cx : sx < 0 ? start.x1 : start.x0, ay = centre ? cy : sy < 0 ? start.y1 : start.y0; // the point that stays
  let w = sx ? (px - ax) * sx * (centre ? 2 : 1) : w0, hh = sy ? (py - ay) * sy * (centre ? 2 : 1) : h0;
  if (ratio && w0 > 0 && h0 > 0) {
    const k = sx && sy ? Math.max(Math.abs(w) / w0, Math.abs(hh) / h0) * Math.sign((Math.abs(w) / w0 >= Math.abs(hh) / h0 ? w : hh) || 1) : sx ? w / w0 : hh / h0;
    w = w0 * k; hh = h0 * k;
  }
  const fw = w < 0, fh = hh < 0; w = sx ? Math.max(Math.abs(w), min) : Math.abs(w); hh = sy ? Math.max(Math.abs(hh), min) : Math.abs(hh);
  let x0, y0;
  if (centre) { x0 = cx - w / 2; y0 = cy - hh / 2; }
  else {
    x0 = sx === 0 ? (ratio ? cx - w / 2 : start.x0) : (sx > 0) !== fw ? ax : ax - w;
    y0 = sy === 0 ? (ratio ? cy - hh / 2 : start.y0) : (sy > 0) !== fh ? ay : ay - hh;
  }
  return { x0, y0, x1: x0 + w, y1: y0 + hh };
}

const nearest = (list, v, tol) => { let best = null, d = tol; for (const q of list) { const e = Math.abs(q - v); if (e <= d && (best === null || e < d)) { best = q; d = e; } } return best; };
/** Where a side can come to rest: the guides first, then the sides and middles of other things, then the grid. { at, line } where line says that it is not just the grid. */
function restAt(v, axis, { guides = [], others = [], tol = 0, grid = 0 }) {
  const g = tol > 0 ? nearest(guides.filter((q) => q.axis === axis).map((q) => q.pos), v, tol) : null; if (g !== null) return { at: g, line: true };
  const o = tol > 0 ? nearest(others.flatMap((b) => (axis === 'x' ? [b.x0, (b.x0 + b.x1) / 2, b.x1] : [b.y0, (b.y0 + b.y1) / 2, b.y1])), v, tol) : null; if (o !== null) return { at: o, line: true };
  return { at: grid > 0 ? Math.round(v / grid) * grid : v, line: false };
}
/**
 * resize() with the dragged edges on a guide, on a side or the middle of something else, or on the grid, in that order: { box, lines }. With
 * `ratio` the longer side goes there and the other follows from the proportions, so they stay exact. `grid` is the spacing in mm, 0 for none;
 * `tol` is how near a guide or a side has to be.
 */
export function resizeTo(start, h, pt, { grid = 0, guides = [], others = [], tol = 0, ratio = false, centre = false, min = 0.01 } = {}) {
  const free = resize(start, h, pt, { ratio, centre, min }), to = { guides, others, tol, grid }, lines = [], rest = (v, axis) => { const r = restAt(v, axis, to); if (r.line) lines.push({ axis, at: r.at }); return r.at; }, done = (box) => ({ box, lines }); if (centre) return done(free);
  const w0 = start.x1 - start.x0, h0 = start.y1 - start.y0, sx = /[ew]/.test(h), sy = /[ns]/.test(h);
  if (ratio && w0 > 0 && h0 > 0) {
    const byX = sx && (!sy || w0 >= h0), ax = h.includes('w') ? start.x1 : start.x0, ay = h.includes('n') ? start.y1 : start.y0;
    const at = byX ? rest(Math.abs(free.x0 - ax) > Math.abs(free.x1 - ax) ? free.x0 : free.x1, 'x') : rest(Math.abs(free.y0 - ay) > Math.abs(free.y1 - ay) ? free.y0 : free.y1, 'y');
    const k = byX ? Math.abs(at - ax) / w0 : Math.abs(at - ay) / h0; if (!(k > 0)) return { box: free, lines: [] };
    const w = w0 * k, hh = h0 * k, left = sx ? free.x1 - ax <= ax - free.x0 : false, up = sy ? free.y1 - ay <= ay - free.y0 : false, [cx, cy] = mids(start);
    const x0 = !sx ? cx - w / 2 : left ? ax - w : ax, y0 = !sy ? cy - hh / 2 : up ? ay - hh : ay; return done({ x0, y0, x1: x0 + w, y1: y0 + hh });
  }
  const b = { ...free }; if (h.includes('w')) b.x0 = rest(b.x0, 'x'); if (h.includes('e')) b.x1 = rest(b.x1, 'x'); if (h.includes('n')) b.y0 = rest(b.y0, 'y'); if (h.includes('s')) b.y1 = rest(b.y1, 'y');
  return (sx && !(b.x1 > b.x0)) || (sy && !(b.y1 > b.y0)) ? { box: free, lines: [] } : done(b);
}
/** resizeTo() with the grid alone. */
export const resizeOnGrid = (start, h, pt, o = {}) => resizeTo(start, h, pt, o).box;

/** The columns or rows of a layout grid on a frame, from its left or its top: [[from, to], ...]. */
export function bandsOf(n, { kind, count, gutter, margin }) { const cell = ((kind === 'columns' ? n.w : n.h) - 2 * margin - (count - 1) * gutter) / count; return cell > 0 ? Array.from({ length: count }, (_, i) => { const a = margin + i * (cell + gutter); return [a, a + cell]; }) : []; }
/** A frame's layout grids as guides: both edges of every column and row, and of a square grid the lines next to `by`, { x: [...], y: [...] }. */
export function gridGuides(n, by) {
  return (n.grids || []).flatMap((lg) => (lg.kind === 'square' ? ['x', 'y'].flatMap((axis) => by[axis].map((v) => ({ axis, pos: n[axis] + Math.round((v - n[axis]) / lg.size) * lg.size })).filter((g) => g.pos >= n[axis] - 1e-9 && g.pos <= n[axis] + (axis === 'x' ? n.w : n.h) + 1e-9))
    : bandsOf(n, lg).flat().map((v) => (lg.kind === 'columns' ? { axis: 'x', pos: n.x + v } : { axis: 'y', pos: n.y + v }))));
}

const SNAP_MS = 4;
/** The nearest place where two of `sides` cross, or one of them and one of `rails` (the guides met, as sides), or null: { at, rail }. Only what lies near `w` is looked at, for SNAP_MS at most. */
function crossingBy(w, sides, rails, tol) {
  const all = [...rails, ...sides.flatMap((e) => around(e, w, tol))].map((e) => ({ e, b: boxOfEdge(e) })), until = performance.now() + SNAP_MS; let best = null;
  for (let j = rails.length; j < all.length; j++) for (let i = 0; i < j; i++) {
    if (!near(all[j].b, all[i].b)) continue; if (performance.now() > until) return best;
    for (const [t] of crossings(all[j].e, all[i].e, tol / 100)) { const p = placeOn(all[j].e, t), d = Math.hypot(p[0] - w[0], p[1] - w[1]), rail = i < rails.length; if (d <= tol * (rail ? Math.SQRT2 : 1) && (!best || d < best.d)) best = { at: p, d, rail }; }
  }
  return best;
}
/**
 * The nearest place on one of `sides`, or null. On a level or an upright side the way along it keeps to the grid. Where the steps of the grid are
 * far enough apart to aim at, a place on it that is nearer than the side is what was meant.
 */
function besideOf(w, sides, tol, grid) {
  let best = null; for (const e of sides) for (const q of around(e, w, tol)) { const { d, u } = nearestOn([q], w, tol / 200); if (d <= tol && (!best || d < best.d)) best = { e, d, at: placeOn(q, u) }; } if (!best) return null;
  const { e, d, at } = best, flat = e.k !== 'l' ? -1 : [0, 1].findIndex((i) => Math.abs(e.p[i] - e.q[i]) < 1e-6); if (!(grid > 0)) return at;
  const g = w.map((v) => Math.round(v / grid) * grid), off = flat < 0 ? Math.hypot(g[0] - w[0], g[1] - w[1]) : Math.abs(g[flat] - w[flat]); if (grid >= 2 * tol && off < d) return null;
  if (flat >= 0) { const j = 1 - flat; if (g[j] >= Math.min(e.p[j], e.q[j]) && g[j] <= Math.max(e.p[j], e.q[j])) return flat ? [g[0], at[1]] : [at[0], g[1]]; } return at;
}
/**
 * Where drawing near `w` lands: the crossing of two guides, else the nearest of `points` (corners, middles, ends), else where two of `sides` (edges,
 * as in curves.js) or a side and a guide cross, else a guide in one direction, else a side, and the grid for what is left. Returns
 * { at: [x, y], mark, lines }: `mark` when it is a point worth showing, `lines` the guides met.
 */
export function snapPoint(w, { tol, guides = [], points = [], sides = [], grid = 0 }) {
  const on = ['x', 'y'].map((axis, i) => nearest(guides.filter((g) => g.axis === axis).map((g) => g.pos), w[i], tol)), lines = on.map((at, i) => ({ axis: 'xy'[i], at })).filter((l) => l.at !== null); if (lines.length === 2) return { at: on, mark: true, lines };
  let best = null, d = tol; for (const q of points) { const e = Math.hypot(q[0] - w[0], q[1] - w[1]); if (e <= d) { d = e; best = q; } } if (best) return { at: [best[0], best[1]], mark: true, lines: [] };
  const rails = lines.map(({ axis, at }) => (axis === 'x' ? line([at, w[1] - 2 * tol], [at, w[1] + 2 * tol]) : line([w[0] - 2 * tol, at], [w[0] + 2 * tol, at]))), x = crossingBy(w, sides, rails, tol); if (x) return { at: [...x.at], mark: true, lines: x.rail ? lines : [] };
  const on1 = lines.length ? null : besideOf(w, sides, tol, grid); if (on1) return { at: [...on1], mark: true, lines: [] };
  return { at: on.map((v, i) => (v !== null ? v : grid > 0 ? Math.round(w[i] / grid) * grid : w[i])), mark: false, lines };
}

const WAYS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const wayTo = (a, w) => WAYS[(Math.round(Math.atan2(w[1] - a[1], w[0] - a[0]) / (Math.PI / 4)) + 8) % 8];
/** The place at coordinate `i` = `v` on the line from `a` the way `u` goes. */
const placeAt = (a, u, i, v) => (i ? [u[0] ? a[0] + u[0] * u[1] * (v - a[1]) : a[0], v] : [v, u[1] ? a[1] + u[0] * u[1] * (v - a[0]) : a[1]]);
/** The place next to `w` straight from `a`: level, upright or at 45 degrees. */
export function straightTo(a, w) { const u = wayTo(a, w), i = u[0] ? 0 : 1; return placeAt(a, u, i, u[0] && u[1] ? a[0] + (w[0] - a[0] + u[0] * u[1] * (w[1] - a[1])) / 2 : w[i]); }
/**
 * Where a line drawn straight from `a` towards `w` ends: on a guide it meets, else level with a corner that is near or where it meets a side, else on
 * the grid. It never leaves its way. Returns what snapPoint() does.
 */
export function snapAlong(a, w, { tol, guides = [], points = [], sides = [], grid = 0 }) {
  const free = straightTo(a, w), u = wayTo(a, w), i = u[0] ? 0 : 1, flat = !(u[0] && u[1]), far = (p) => Math.hypot(p[0] - free[0], p[1] - free[1]), done = (at, lines = []) => ({ at, mark: true, lines }); let best = null; const offer = (p, line = null) => { const d = far(p); if (d <= tol && (!best || d < best.d)) best = { p, d, line }; };
  for (const g of guides) { const k = g.axis === 'x' ? 0 : 1; if (u[k]) offer(placeAt(a, u, k, g.pos), { axis: g.axis, at: g.pos }); } if (best) return done(best.p, [best.line]);
  for (const q of points) if (flat ? far(q) <= tol : Math.abs((q[0] - a[0]) * u[1] - (q[1] - a[1]) * u[0]) < 1e-6) offer(placeAt(a, u, i, q[i])); if (best) return done(best.p);
  const by = (s) => [free[0] + s * 2 * tol * u[0], free[1] + s * 2 * tol * u[1]], way = line(by(-1), by(1)); for (const e of sides) for (const q of around(e, free, 2 * tol)) for (const [t] of crossings(way, q, tol / 100)) offer(placeAt(a, u, i, e.k === 'l' && Math.abs(e.p[i] - e.q[i]) < 1e-9 ? e.p[i] : placeOn(way, t)[i]));
  const on = grid > 0 ? placeAt(a, u, i, Math.round(free[i] / grid) * grid) : free; return best && !(grid >= 2 * tol && far(on) < best.d) ? done(best.p) : { at: on, mark: false, lines: [] };
}

/**
 * Moves that line boxes up: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom', against `ref` (the selection's box, or the
 * frame a single layer sits in). Returns one { dx, dy } per box.
 */
export function alignMoves(boxes, how, ref) {
  const mid = (a, b) => (a + b) / 2;
  return boxes.map((b) => ({
    dx: how === 'left' ? ref.x0 - b.x0 : how === 'right' ? ref.x1 - b.x1 : how === 'hcenter' ? mid(ref.x0, ref.x1) - mid(b.x0, b.x1) : 0,
    dy: how === 'top' ? ref.y0 - b.y0 : how === 'bottom' ? ref.y1 - b.y1 : how === 'vcenter' ? mid(ref.y0, ref.y1) - mid(b.y0, b.y1) : 0,
  }));
}
/** Moves that space three or more boxes evenly along `axis` ('x' or 'y'): the first and last stay, the gaps between all become equal. */
export function distributeMoves(boxes, axis) {
  const lo = axis === 'x' ? 'x0' : 'y0', hi = axis === 'x' ? 'x1' : 'y1', out = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 3) return out;
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[a][lo] - boxes[b][lo] || a - b), first = boxes[order[0]], last = boxes[order.at(-1)];
  const sizes = order.reduce((s, i) => s + boxes[i][hi] - boxes[i][lo], 0), gap = (Math.max(last[hi], first[hi]) - first[lo] - sizes) / (order.length - 1);
  let at = first[lo];
  for (const i of order) { const d = at - boxes[i][lo]; if (axis === 'x') out[i].dx = d; else out[i].dy = d; at += boxes[i][hi] - boxes[i][lo] + gap; }
  return out;
}
