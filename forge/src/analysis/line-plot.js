// The small curve beside a result, built from nodes: its name and the labels of its ticks come from a package or from the project, so they are only ever set as text, never as markup.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = String(text); return e; };
/** linePlot({ w, h, label, points: [[x, y]], ticks: [{ x, text }] }) -> an svg element, w x (h + 2) in its own units. */
export function linePlot({ w, h, label, points, ticks = [] }) {
  const s = el('svg', { viewBox: `0 0 ${w} ${h + 2}`, width: '100%', height: h + 2, role: 'img', 'aria-label': label }), n = (v) => (+v).toFixed(1);
  s.append(el('polyline', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, points: points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ') }));
  for (const t of ticks) s.append(el('line', { x1: n(t.x), x2: n(t.x), y1: 0, y2: h, stroke: 'currentColor', 'stroke-opacity': '.35', 'stroke-dasharray': '2 2' }), el('text', { x: n(t.x + 2), y: 9, 'font-size': 8, fill: 'currentColor' }, t.text));
  return s;
}
