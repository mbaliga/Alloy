// The drawing's dimensions as plain lines and letters, so that every export shows the sizes the canvas shows. Each is laid out where the
// canvas draws it, but at a size for paper: 2.5 mm letters, as on a drawing sheet, larger on a large drawing. No DOM.
import { pageGeometry, kindOfRef, nodeOfRef, dimLayout, DIM_TYPES } from './constraints.js';
import { formatLength } from './units.js';
import { walk, indexOf, boxesOf, isEmpty } from './scene.js';

export const DIM_LAYER = 'DIMENSIONS';
const INK = '#1e2328';
/** What a dimension says: "40 mm", "⌀10 mm", "R5 mm", "30°", in brackets when it only shows a size and does not set it. */
export function dimensionText(c, unit, { withExpr = false } = {}) {
  const t0 = c.type === 'angle' ? `${Math.round(Math.abs(c.value) * 100) / 100}°` : (c.type === 'radius' ? (c.diameter ? '⌀' : 'R') : '') + formatLength(c.value, unit, { withUnit: true });
  const t = withExpr && c.expr ? `${c.expr} = ${t0}` : t0; return c.driving === false ? `(${t})` : t;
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
  const geo = pageGeometry(page), b = boxesOf(nodes), span = isEmpty(b) ? 100 : Math.max(b.x1 - b.x0, b.y1 - b.y0), size = Math.max(Math.min(2.5, span / 20), span / 120), s = size * 0.3, line = size * 0.07, kids = [];
  const stroke = { color: INK, width: line, opacity: 1, cap: 'butt', join: 'miter' }; let k = 0;
  const path = (pts) => kids.push({ id: `dim-${k++}`, type: 'path', name: 'Dimension', closed: false, fill: null, stroke, anchors: pts.map(([x, y]) => ({ x, y })) });
  const text = (t, x, y) => { const w = Math.max(1, t.length) * size * 0.62; kids.push({ id: `dim-${k++}`, type: 'text', name: t, text: t, size, font: 'sans', weight: 400, align: 'center', x: x - w / 2, y: y - size * 0.625, w, h: size * 1.25, fill: { color: INK, opacity: 1 }, stroke: null }); };
  for (const c of list) {
    const from = kids.length;
    if (!c.refs.every((r) => kindOfRef(geo, r))) continue; const lay = dimLayout(geo, c), t = dimensionText(c, unit); if (!lay) continue;
    if (lay.kind === 'linear') {
      const ext = (p, q) => { const d = [q[0] - p[0], q[1] - p[1]], n = Math.hypot(...d); if (n < size * 0.4) return; const u = [d[0] / n, d[1] / n]; path([[p[0] + u[0] * size * 0.3, p[1] + u[1] * size * 0.3], [q[0] + u[0] * size * 0.5, q[1] + u[1] * size * 0.5]]); }, along = [lay.b2[0] - lay.a2[0], lay.b2[1] - lay.a2[1]];
      ext(lay.a, lay.a2); ext(lay.b, lay.b2); path([lay.a2, lay.b2]); path(tick(lay.a2, along, s)); path(tick(lay.b2, along, s));
      // the words sit beside the middle of the line, on the side away from what is measured
      const n = Math.hypot(...along) || 1, side = [along[1] / n, -along[0] / n], out = (lay.a2[0] - lay.a[0]) * side[0] + (lay.a2[1] - lay.a[1]) * side[1] < 0 ? -1 : 1, off = size * 0.8 + Math.abs(side[0]) * t.length * size * 0.28;
      text(t, lay.mid[0] + side[0] * out * off, lay.mid[1] + side[1] * out * off);
    } else if (lay.kind === 'radius') { const along = [lay.e[0] - lay.s[0], lay.e[1] - lay.s[1]], n = Math.hypot(...along) || 1, u = [along[0] / n, along[1] / n], end = [lay.e[0] + u[0] * size * 1.5, lay.e[1] + u[1] * size * 1.5]; path([lay.s, end]); path(tick(lay.e, along, s)); if (c.diameter) path(tick(lay.s, along, s)); text(t, end[0] + Math.sign(u[0] || 1) * t.length * size * 0.33, end[1] + u[1] * size * 0.7); }
    else { const pts = [], m = Math.max(2, Math.ceil(Math.abs(lay.a1 - lay.a0) / (Math.PI / 24))); for (let i = 0; i <= m; i++) { const a = lay.a0 + ((lay.a1 - lay.a0) * i) / m; pts.push([lay.v[0] + lay.r * Math.cos(a), lay.v[1] + lay.r * Math.sin(a)]); } path(pts); const u = [(lay.mid[0] - lay.v[0]) / lay.r, (lay.mid[1] - lay.v[1]) / lay.r]; text(t, lay.mid[0] + u[0] * (size * 0.8 + Math.abs(u[0]) * t.length * size * 0.28), lay.mid[1] + u[1] * size * 0.9); }
    for (const k of kids.slice(from)) k.of = c.id;
  }
  return kids.length ? { id: 'dimensions', type: 'group', name: 'Dimensions', layer: DIM_LAYER, children: kids } : null;
}
