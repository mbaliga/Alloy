// The drawing's dimensions as plain lines and letters, so that every export shows the sizes the canvas shows. Each is laid out where the
// canvas draws it, but at a size for paper: 2.5 mm letters, as on a drawing sheet, larger on a large drawing. Letters that size can be larger
// than the rows were set apart for on the screen, so rows that would run into each other are moved out until they are clear. No DOM.
import { pageGeometry, refsOf, kindOfRef, nodeOfRef, dimLayout, DIM_TYPES } from './constraints.js';
import { formatLength } from './units.js';
import { walk, indexOf, boxOf, boxesOf, isEmpty, overlaps } from './scene.js';
import { outlinesOf, flattenTo } from './shapes.js';

export const DIM_LAYER = 'DIMENSIONS';
const INK = '#1e2328';
/** What a dimension says: "40 mm", "⌀10 mm", "R5 mm", "30°", in brackets when it only shows a size and does not set it. */
export function dimensionText(c, unit, { withExpr = false } = {}) {
  const t0 = c.type === 'angle' ? `${Math.round(Math.abs(c.value) * 100) / 100}°` : (c.type === 'radius' ? (c.diameter ? '⌀' : 'R') : '') + formatLength(c.value, unit, { withUnit: true });
  const t = withExpr && c.expr ? `${c.expr} = ${t0}` : t0; return c.driving === false ? `(${t})` : t;
}
/** Half the room a text takes along a direction, its letters always level. */
const reach = (t, size, d) => (Math.abs(d[0]) * Math.max(1, t.length) * 0.62 + Math.abs(d[1]) * 1.25) * size * 0.5;
/** Where the words of a straight dimension stand, for letters of `size`: beside the middle of its line, on the side away from what is measured. { out, off }: that side, and how far from the line. */
function besideLine(lay, t, size) {
  const along = [lay.b2[0] - lay.a2[0], lay.b2[1] - lay.a2[1]], n = Math.hypot(...along) || 1, u = [along[0] / n, along[1] / n], side = [u[1], -u[0]], s = (lay.a2[0] - lay.a[0]) * side[0] + (lay.a2[1] - lay.a[1]) * side[1] < 0 ? -1 : 1;
  return { u, out: [side[0] * s, side[1] * s], off: size * 0.8 + Math.abs(side[0]) * t.length * size * 0.28 };
}
/**
 * Moves the lines of straight dimensions out, away from what they measure, until no line or words of one run into those of another on the same
 * side, nor lies on the edge of the drawing. rows: [{ lay, t }], `b` the box of all the shapes; the ones nearest to them stay.
 */
function spread(rows, size, b) {
  const gap = size * 0.35, all = rows.map(({ lay, t }) => { const { u, out, off } = besideLine(lay, t, size), on = (p, d) => p[0] * d[0] + p[1] * d[1], k = Math.abs(u[0]) > Math.abs(u[1]) ? Math.sign(u[0]) : Math.sign(u[1]), w = [u[0] * k, u[1] * k], ends = [on(lay.a2, w), on(lay.b2, w)].sort((a, b) => a - b), mid = on(lay.mid, w), half = reach(t, size, w), deep = reach(t, size, out);
    return { lay, out, at: on(lay.mid, out), edge: Math.max(...[b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => on([x, y], out)))), line: ends, words: [mid - half, mid + half], from: off - deep, to: off + deep }; }).sort((a, b) => a.at - b.at || a.line[1] - a.line[0] - (b.line[1] - b.line[0])), meet = (p, q) => p[0] < q[1] - 1e-6 && q[0] < p[1] - 1e-6, done = [];
  for (const r of all) {
    let at = r.at > r.edge + 1e-6 ? Math.max(r.at, r.edge + size) : r.at; const near = done.filter((q) => q.out[0] * r.out[0] + q.out[1] * r.out[1] > 1 - 1e-9);
    for (let i = 0; i <= near.length; i++) { const hit = near.filter((q) => { const d = at - q.at, apart = (a0, a1, b0, b1) => d + a0 >= b1 + gap - 1e-9 || d + a1 <= b0 - gap + 1e-9; return (meet(r.line, q.line) && Math.abs(d) < gap) || (meet(r.words, q.words) && !apart(r.from, r.to, q.from, q.to)) || (meet(r.line, q.words) && !apart(0, 0, q.from, q.to)) || (meet(r.words, q.line) && !apart(r.from, r.to, 0, 0)); }); if (!hit.length) break; at = Math.max(at, ...hit.map((q) => q.at + q.to + gap)); }
    const by = at - r.at; if (by > 0) { const go = (p) => [p[0] + r.out[0] * by, p[1] + r.out[1] * by]; Object.assign(r.lay, { a2: go(r.lay.a2), b2: go(r.lay.b2), mid: go(r.lay.mid) }); } r.at = at; done.push(r);
  }
}
/** Whether the straight line from a to b runs through a box. */
function through([ax, ay], [bx, by], q) {
  let lo = 0, hi = 1; for (const [p, d, a, b] of [[ax, bx - ax, q.x0, q.x1], [ay, by - ay, q.y0, q.y1]]) { if (Math.abs(d) < 1e-12) { if (p < a || p > b) return false; continue; } const [s, t] = [(a - p) / d, (b - p) / d].sort((m, n) => m - n); lo = Math.max(lo, s); hi = Math.min(hi, t); } return lo <= hi;
}
/** A tick across the end of a dimension line that runs along `dir`, as the two ends of a short slanted line. */
const tick = (p, dir, s) => { const n = Math.hypot(...dir) || 1, u = [dir[0] / n, dir[1] / n], q = [u[0] + u[1], u[1] - u[0]]; return [[p[0] - q[0] * s, p[1] - q[1] * s], [p[0] + q[0] * s, p[1] + q[1] * s]]; };

/**
 * The dimensions on `page` whose layers are all among `nodes` and shown, as one group of lines and text, or null when there are none.
 * The group is not part of the drawing: exports add it, and it carries `layer` for DXF.
 */
export function dimensionGroup(page, nodes, unit) {
  const all = indexOf(page), inside = new Set([...walk(nodes)].filter(({ node }) => !(all.get(node.id) || { hidden: node.hidden }).hidden).map(({ node }) => node.id));
  const list = (page.constraints || []).filter((c) => DIM_TYPES.includes(c.type) && c.refs.every((r) => inside.has(nodeOfRef(r)))); if (!list.length) return null;
  const geo = pageGeometry(page, refsOf(page, list)), b = boxesOf(nodes), span = isEmpty(b) ? 100 : Math.max(b.x1 - b.x0, b.y1 - b.y0), size = Math.max(Math.min(2.5, span / 20), span / 120), s = size * 0.3, line = size * 0.07, kids = [];
  const stroke = { color: INK, width: line, opacity: 1, cap: 'butt', join: 'miter' }; let k = 0;
  const path = (pts) => kids.push({ id: `dim-${k++}`, type: 'path', name: 'Dimension', closed: false, fill: null, stroke, anchors: pts.map(([x, y]) => ({ x, y })) });
  const text = (t, x, y) => { const w = Math.max(1, t.length) * size * 0.62; kids.push({ id: `dim-${k++}`, type: 'text', name: t, text: t, size, font: 'sans', weight: 400, align: 'center', x: x - w / 2, y: y - size * 0.625, w, h: size * 1.25, fill: { color: INK, opacity: 1 }, stroke: null }); };
  const laid = list.filter((c) => c.refs.every((r) => kindOfRef(geo, r))).map((c) => ({ c, lay: dimLayout(geo, c), t: dimensionText(c, unit) })).filter((q) => q.lay); spread(laid.filter((q) => q.lay.kind === 'linear'), size, b);
  const shapes = [...walk(nodes)].map(({ node }) => node).filter((n) => inside.has(n.id) && ['rect', 'ellipse', 'path'].includes(n.type)).map((n) => ({ n, box: boxOf(n) })), lines = new Map(), linesOf = (n) => { if (!lines.has(n)) lines.set(n, n.type === 'path' && !n.closed ? [flattenTo(n.anchors, false, 0.1)] : outlinesOf(n, 0.1).map((l) => [...l, l[0]])); return lines.get(n); };
  const clear = (q) => !shapes.some(({ n, box }) => overlaps(box, q) && linesOf(n).some((l) => l.some((p, i) => i && through(l[i - 1], p, q)))) && kids.every((k) => (k.type === 'text' ? k.x >= q.x1 || k.x + k.w <= q.x0 || k.y >= q.y1 || k.y + k.h <= q.y0 : k.anchors.every((p, i, l) => !i || !through([l[i - 1].x, l[i - 1].y], [p.x, p.y], q))));
  const box = (t, x, y) => ({ x0: x - reach(t, size, [1, 0]), y0: y - size * 0.625, x1: x + reach(t, size, [1, 0]), y1: y + size * 0.625 }), mark = (c, draw) => { const from = kids.length; draw(); for (const k of kids.slice(from)) k.of = c.id; }, words = [];
  // all the lines first, then the words, each where nothing runs through them: beside the middle of their line if that is free, or else along it, on its
  // other side, past its ends, or further out at the end of a leader. Diameters come last, as they can stand at any side of their circle
  for (const { c, lay, t } of laid) mark(c, () => {
    if (lay.kind === 'linear') {
      const ext = (p, q) => { const d = [q[0] - p[0], q[1] - p[1]], n = Math.hypot(...d); if (n < size * 0.4) return; const u = [d[0] / n, d[1] / n]; path([[p[0] + u[0] * size * 0.3, p[1] + u[1] * size * 0.3], [q[0] + u[0] * size * 0.5, q[1] + u[1] * size * 0.5]]); }, along = [lay.b2[0] - lay.a2[0], lay.b2[1] - lay.a2[1]];
      ext(lay.a, lay.a2); ext(lay.b, lay.b2); path([lay.a2, lay.b2]); path(tick(lay.a2, along, s)); path(tick(lay.b2, along, s));
      const { u, out, off } = besideLine(lay, t, size), far = (a, o, lead) => ({ x: lay.mid[0] + u[0] * a + out[0] * o, y: lay.mid[1] + u[1] * a + out[1] * o, lead }), half = Math.hypot(...along) / 2, r = reach(t, size, u), room = Math.max(0, half - r), end = half + r + size * 0.8, steps = room ? [0, room / 2, -room / 2, room, -room] : [0];
      words.push({ c, t, lay, at: [...[off, -off].flatMap((o) => steps.map((a) => far(a, o))), far(end, 0), far(-end, 0), ...[2, 3, 4, 6, 8, 11, 15, 20].flatMap((n) => [far(0, off + n * size, out), far(0, -off - n * size, [-out[0], -out[1]])])] });
    } else if (lay.kind === 'angle') {
      const pts = [], m = Math.max(2, Math.ceil(Math.abs(lay.a1 - lay.a0) / (Math.PI / 24))); for (let i = 0; i <= m; i++) { const a = lay.a0 + ((lay.a1 - lay.a0) * i) / m; pts.push([lay.v[0] + lay.r * Math.cos(a), lay.v[1] + lay.r * Math.sin(a)]); } path(pts);
      const u = [(lay.mid[0] - lay.v[0]) / lay.r, (lay.mid[1] - lay.v[1]) / lay.r]; words.push({ c, t, lay, at: [0, 2, 3, 4, 6, 8, 11, 15, 20].map((n) => ({ x: lay.mid[0] + u[0] * (size * (0.8 + n) + Math.abs(u[0]) * t.length * size * 0.28), y: lay.mid[1] + u[1] * size * (0.9 + n), lead: n ? u : null })) });
    }
  });
  const put = ({ c, t, lay }, { x, y, lead }) => mark(c, () => { if (lead) { const d = reach(t, size, lead) + size * 0.2; path([lay.mid, [x - lead[0] * d, y - lead[1] * d]]); } text(t, x, y); }), free = (t) => (q) => clear(box(t, q.x, q.y));
  const moved = words.filter((w) => { if (!free(w.t)(w.at[0])) return true; put(w, w.at[0]); return false; }); for (const w of moved) put(w, w.at.find(free(w.t)) || w.at[0]);
  for (const { c, lay, t } of laid) if (lay.kind === 'radius') mark(c, () => {
    const own = (c.dim && c.dim.off) || 0, at = (turn, far = 1.5) => { const q = turn ? dimLayout(geo, { ...c, dim: { off: (own || -45) + turn } }) : lay, along = [q.e[0] - q.s[0], q.e[1] - q.s[1]], n = Math.hypot(...along) || 1, u = [along[0] / n, along[1] / n], end = [q.e[0] + u[0] * size * far, q.e[1] + u[1] * size * far], x = end[0] + Math.sign(u[0] || 1) * t.length * size * 0.33, y = end[1] + u[1] * size * 0.7, near = [q.e[0] + (end[0] - q.e[0]) * 0.3, q.e[1] + (end[1] - q.e[1]) * 0.3]; return { s: q.s, e: q.e, along, end, x, y, boxes: [box(t, x, y), { x0: Math.min(near[0], end[0]), y0: Math.min(near[1], end[1]), x1: Math.max(near[0], end[0]), y1: Math.max(near[1], end[1]) }] }; };
    const turns = [0, 90, -90, 180, 45, -45, 135, -135, 15, -15, 30, -30];
    let q = null; for (const far of [1.5, 4, 8]) for (const turn of turns) if (!q) { const p = at(turn, far); if (p.boxes.every(clear)) q = p; } q ||= at(0); path([q.s, q.end]); path(tick(q.e, q.along, s)); if (c.diameter) path(tick(q.s, q.along, s)); text(t, q.x, q.y);
  });
  return kids.length ? { id: 'dimensions', type: 'group', name: 'Dimensions', layer: DIM_LAYER, children: kids } : null;
}
