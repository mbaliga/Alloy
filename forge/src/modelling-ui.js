// Inspector and Add-menu helpers for the F8 modelling tools (kept out of main.js): defaults for a new feature, body / sketch pickers
// and the point table of a sketch.
import { isPlain, unitWord, showValue, readValue } from './fields.js';
import { GROUPS } from '../../packages/core/src/modelling-types.js';

const FALLBACK_GROUP = { transform: 'Modify', split: 'Modify' };
/** Group of a feature type in the Add menu. */
export const groupOf = (k, T) => T.group || FALLBACK_GROUP[k] || 'Solids';

/** Fill the Add menu: optgroups Sketch / Solids / Modify / Combine / Pattern, then any other. */
export function fillAddMenu(sel, TYPES, h) {
  const groups = new Map(GROUPS.map((g) => [g, []]));
  for (const [k, T] of Object.entries(TYPES)) { if (T.noAdd) continue; const g = groupOf(k, T); (groups.get(g) || groups.set(g, []).get(g)).push([k, T]); }
  for (const [g, items] of groups) if (items.length) sel.append(h('optgroup', { label: g }, items.map(([k, T]) => h('option', { value: k, title: T.desc }, `${T.icon} ${T.label}`))));
}

const sketchesOf = (P) => P.features.filter((f) => f.type === 'sketch');
const nextName = (P, base) => { const taken = new Set(P.features.map((f) => f.name)); if (!taken.has(base)) return base; for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`; };

/** Sensible fields for a feature just added from the menu: the last sketch, the selected body, a second body to combine. */
export function addDefaults(type, P, bodies, target) {
  const sk = sketchesOf(P), closed = sk.filter((s) => !['points', 'spline'].includes(s.shape) || s.closed !== 'open'), open = sk.filter((s) => ['points', 'spline'].includes(s.shape) && s.closed === 'open');
  const other = bodies.find((b) => b !== target);
  switch (type) {
    case 'sketch': return { name: nextName(P, 'Sketch') };
    case 'extrude': case 'revolve': return { profile: (closed[closed.length - 1] || {}).name || 'Sketch' };
    case 'sweep': return { profile: (closed[closed.length - 1] || {}).name || 'Sketch', path: (open[open.length - 1] || {}).name || 'Path' };
    case 'loft': return { profiles: closed.slice(-2).map((s) => s.name).join('|') || 'Sketch|Sketch 2' };
    case 'combine': return { body: target, tool: other || 'Tool' };
    case 'align': return { body: target, to: other || '' };
    default: return {};
  }
}

/** Options for a field that names a sketch or a body, or null for a plain text box. */
export function pickList(fd, f, P, result) {
  const bodies = [...new Set([...(result?.bodies || []).map((b) => b.name), ...P.features.filter((x) => x.op !== 'ref' && x.body && x.body !== '*').map((x) => x.body)])];
  const sk = (open) => sketchesOf(P).filter((s) => (['points', 'spline'].includes(s.shape) && s.closed === 'open') === open).map((s) => s.name);
  const withCur = (list, blank) => { const c = f[fd.k]; const l = [...list]; if (c && !l.includes(c)) l.push(c); return blank ? ['', ...l] : l; };
  if (fd.k === 'profile') return withCur(sk(false));
  if (fd.k === 'path') return withCur(sk(true));
  if (['sweep', 'loft', 'sketch'].includes(f.type)) return fd.k === 'onBody' ? withCur(bodies, true) : null;
  if (fd.k === 'tool') return withCur(bodies.filter((b) => b !== f.body));
  if (fd.k === 'to') return withCur(bodies.filter((b) => b !== f.body), true);
  if (fd.k === 'body' && ['fillet', 'hollow', 'offset_body', 'combine', 'mirror_body', 'pattern_body', 'align'].includes(f.type)) return withCur(bodies);
  return null;
}

/** The point table of a sketch: one row per point (u, v, bulge) with remove, and an add row. `write(points)` stores the new list.
 *  `current()` gives the points as the document holds them now. The table is redrawn when the build of a change lands, so until then
 *  its rows are the points as last drawn; every edit starts from current(), so a quick edit then Add or Remove keeps the edit. */
export function pointTable(h, f, locked, write, current = () => f.pts) {
  const pts = Array.isArray(f.pts) ? f.pts : [];
  const now = () => { const c = current(); return Array.isArray(c) ? c : pts; };
  const unit = (c) => (c < 2 ? 'mm' : ''), un = unitWord('mm'); // the third column is a bulge, a plain number
  const cell = (i, c, ph) => h('input', { value: showValue(pts[i][c], unit(c)), placeholder: ph, title: c < 2 ? `${ph}, ${un}` : ph, spellcheck: 'false', disabled: locked, 'data-pt': `${i}.${c}`, onchange: (e) => { const n = now().map((p) => [...p]); if (!n[i]) return; n[i][c] = readValue(e.target.value, unit(c)); if (c === 2 && (e.target.value === '' || e.target.value === '0')) n[i] = n[i].slice(0, 2); write(n); } });
  const rows = pts.map((p, i) => h('div', { class: 'ptrow' }, h('span', { class: 'pn' }, String(i + 1)), cell(i, 0, 'u'), cell(i, 1, 'v'), cell(i, 2, 'bulge'),
    h('button', { class: 'i', type: 'button', title: 'Remove point', 'aria-label': 'Remove point', disabled: locked || pts.length <= 2, 'data-pt-del': String(i), onclick: () => { const n = now(); if (n.length > 2 && i < n.length) write(n.filter((_, j) => j !== i)); } }, '×')));
  const add = h('button', { class: 'chip', type: 'button', disabled: locked || pts.length >= 500, 'data-pt-add': '1', onclick: () => { const n = now(); if (n.length >= 500) return; const l = n[n.length - 1] || ['0', '0']; write([...n, [isPlain(l[0]) ? String(+l[0] + 10) : `(${l[0]}) + 10`, String(l[1] === '' ? 0 : l[1])]]); // 10 mm on from the last point, which may be an expression
  } }, 'Add point');
  return h('div', { class: 'pttable' }, ...rows, add);
}
