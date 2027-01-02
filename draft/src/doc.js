// The Alloy Draft document and the only way it changes: typed ops on the shared document base (packages/doc), each checked, applied
// all or nothing, logged in a sentence and undoable. A model, the rules or the person all go through the same ops; locks hold for all.
//
// v1 of the format holds the unit, the grid and pages with their guides and layers: frames, groups and shapes (rectangles, ellipses,
// paths and text, with a fill and a stroke). Later Draft items add to it; the file stays one JSON file with one guide per line, so a change to a guide is one line in git.
import { defineOps, applyOps, newId, stringify, readFile, OpError } from '../../packages/doc/src/index.js';
import { makeScope, checkSyntax } from '../../packages/core/src/expr.js';
import { TYPES as CON_TYPES, DIM_TYPES, pageGeometry, refsOf, geometryOf, kindOfRef, refsProblem, measure, signOf, solvePage, constraintWords, turnedWords, nodeOfRef, isRound, followRefs, afterTurn, raysOf, aimRays, settledBy } from './constraints.js';
import { isUnit, formatLength, UNIT_NAMES, UNITS, parseLength, parseNumber, asMeant } from './units.js';
import { inUnits, markLengths } from './exprs.js';
import { find, walk, indexOf, isLocked, boxOf, boxesOf, isEmpty, inside, overlaps } from './scene.js';
import { PRESET } from './presets.js';
import { KINDS, FONTS, DEFAULT_STYLE, DEFAULT_FILL, isColour, translate, scaleShape, dashOf, lineKind, LINES } from './shapes.js';
import { combine, HOW } from './booleans.js';
import { offsetClosed, offsetOpen, trimAt, filletAt, takeApart, nearestOn, joinEnds, MEETS } from './edit.js';
import { edgesOf, ringsOf, anchorsOf } from './curves.js';
import { turnShape, turnGuide, turnMap, mirrorMap, quartersOf } from './turn.js';
import { lightCopy, reshare } from './sharing.js';

export const FORMAT = 'alloy-draft', VERSION = 1;
const FILE = { format: FORMAT, version: VERSION, name: 'Alloy Draft', thing: 'drawing' };
/** The largest coordinate a guide or grid may have: a kilometre either way. Beyond it a typo is likelier than a drawing. */
export const LIMIT = 1e6;
export const GRID_DEFAULT = Object.freeze({ size: 10, every: 5, show: true, snap: true });
/** The grid a drawing starts with in each unit, so that what is drawn on it has round sizes: a quarter inch, a centimetre, 12 points, 10 pixels. */
const GRID_FOR = { mm: { size: 10, every: 5 }, cm: { size: 10, every: 5 }, in: { size: 6.35, every: 4 }, pt: { size: (12 * 25.4) / 72, every: 6 }, px: { size: (10 * 25.4) / 96, every: 10 } };
/** The grid that goes with a new unit, or null when the grid was set by hand and stays. */
const gridFor = (doc, units) => { const is = (g) => Math.abs(doc.grid.size - g.size) < 1e-9 && doc.grid.every === g.every, to = GRID_FOR[units]; return (is(GRID_FOR[doc.units]) || is(GRID_DEFAULT)) && !is(to) ? to : null; };

export function newDoc({ name = 'Untitled', units = 'mm' } = {}) {
  const page = { id: newId('pg'), name: 'Page 1', guides: [], nodes: [] };
  return { format: FORMAT, version: VERSION, id: newId('d'), name, units, grid: { ...GRID_DEFAULT, ...GRID_FOR[units] }, pages: [page] };
}

const pageOf = (doc, id) => { const p = doc.pages.find((q) => q.id === id); if (!p) throw new Error('That page is not in this drawing.'); return p; };
const guideOf = (doc, id) => { for (const p of doc.pages) { const g = p.guides.find((q) => q.id === id); if (g) return { page: p, guide: g }; } throw new Error('That guide is not in this drawing.'); };
const finite = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} has to be a number.`); if (Math.abs(v) > LIMIT) throw new Error(`${what} is too large${/angle$/.test(what) ? '' : ': 1 km at most'}.`); return v; };
const axisOk = (a) => { if (a !== 'x' && a !== 'y') throw new Error('A guide runs down (x) or across (y).'); return a; };
const where = (doc, g) => `${g.axis === 'x' ? 'x' : 'y'} = ${formatLength(g.pos, doc.units, { withUnit: true })}`;
export const TAGS = ['red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey'];
const idsOk = (p, ids) => { if (!Array.isArray(ids) || !ids.length) throw new Error('Pick at least one layer.'); const all = indexOf(p); for (const id of ids) if (!all.has(id)) throw new Error('That layer is not on this page.'); return [...new Set(ids)]; };
/** Drop ids whose ancestor is also listed: moving a frame already moves what is in it. */
const topOnly = (p, ids) => { const set = new Set(ids), all = indexOf(p); return ids.filter((id) => { let f = all.get(id); while (f && f.parent) { if (set.has(f.parent.id)) return false; f = all.get(f.parent.id); } return true; }); };
const deep = (p, ids) => { const all = indexOf(p); return ids.flatMap((id) => { const f = all.get(id); return f ? [...walk([f.node])].map(({ node }) => node.id) : [id]; }); };
/** The locked layers among `ids` and what is in them: what a step over many layers has to ask about, without looking each one up. */
const lockedIn = (p, ids) => { const all = indexOf(p); return deep(p, ids).filter((id) => { const e = all.get(id); return !e || e.locked; }); };
const namesOf = (p, ids) => (ids.length > 2 ? `${ids.length} layers` : ids.map((id) => (find(p, id) || { node: { name: id } }).node.name).join(' and '));
const moveWords = (doc, dx, dy) => [dx ? `${formatLength(Math.abs(dx), doc.units, { withUnit: true })} ${dx > 0 ? 'right' : 'left'}` : '', dy ? `${formatLength(Math.abs(dy), doc.units, { withUnit: true })} ${dy > 0 ? 'down' : 'up'}` : ''].filter(Boolean).join(' and ');
const unit01 = (v, what) => { if (typeof v !== 'number' || !(v >= 0 && v <= 1)) throw new Error(`${what} goes from 0 to 1.`); return v; };
/** A fill { color, opacity } or null for none. */
function fillOk(f) {
  if (f === null) return null; if (!f || typeof f !== 'object') throw new Error('A fill is a colour, or none.');
  if (!isColour(f.color)) throw new Error('A colour is written #rrggbb.'); return { color: f.color.toLowerCase(), opacity: unit01(f.opacity ?? 1, 'Opacity') };
}
/** A stroke { color, width, opacity, cap, join, dash? } or null for none. `line` ('solid', 'dashed', 'centre') gives the dashes for its width. */
function strokeOk(st) {
  if (st === null) return null; if (!st || typeof st !== 'object') throw new Error('A stroke is a colour and a width, or none.');
  if (!isColour(st.color)) throw new Error('A colour is written #rrggbb.');
  const width = finite(st.width ?? 0.5, 'A stroke width'); if (!(width > 0 && width <= 1000)) throw new Error('A stroke width goes from just above 0 to 1 m.');
  const cap = st.cap ?? 'round', join = st.join ?? 'round';
  if (!['butt', 'round', 'square'].includes(cap)) throw new Error('A line end is butt, round or square.'); if (!['miter', 'round', 'bevel'].includes(join)) throw new Error('A corner is miter, round or bevel.');
  const o = { color: st.color.toLowerCase(), width, opacity: unit01(st.opacity ?? 1, 'Opacity'), cap, join };
  if (st.line !== undefined) { if (st.line !== 'solid' && !LINES[st.line]) throw new Error('A line is solid, dashed or centre.'); const d = dashOf(st.line, width); if (d) o.dash = d; return o; }
  if (st.dash !== undefined && st.dash !== null) { if (!Array.isArray(st.dash) || st.dash.length > 8 || !st.dash.every((v) => Number.isFinite(v) && v >= 0) || !st.dash.some((v) => v > 0)) throw new Error('A dash is a short list of lengths.'); if (st.dash.length) o.dash = st.dash; }
  return o;
}
const anchorsOk = (list) => {
  if (!Array.isArray(list) || list.length < 2 || list.length > 20000) throw new Error('A path needs at least two points.');
  return list.map((a) => { const o = { x: finite(a.x, 'A point'), y: finite(a.y, 'A point') }; for (const [h, v] of [['ix', 'iy'], ['ox', 'oy']]) if (a[h] !== undefined || a[v] !== undefined) { o[h] = finite(a[h], 'A handle'); o[v] = finite(a[v], 'A handle'); } return o; });
};
const textOk = (t) => { const v = String(t ?? ''); if (!v.trim()) throw new Error('Text needs at least one letter.'); if (v.length > 20000) throw new Error('That text is too long for one layer.'); return v; };
const sizeOk = (v) => { const n = finite(v, 'A text size'); if (!(n >= 0.1 && n <= 2000)) throw new Error('A text size goes from 0.1 mm to 2 m.'); return n; };
const fontOk = (f) => { if (!(f in FONTS)) throw new Error('A font is sans, serif or mono.'); return f; };
const alignOk = (a) => { if (!['left', 'center', 'right'].includes(a)) throw new Error('Text lines up left, center or right.'); return a; };
const parentOk = (p, id) => { if (id === undefined) return; const f = find(p, id); if (!f || !['frame', 'group'].includes(f.node.type)) throw new Error('A layer can go inside a frame or a group, or on the page.'); if (isLocked(p, id)) throw new Error(`${f.node.name} is locked. Unlock it first.`); };
/** Gives free names on a page, "Line 1", "Line 2" and on, having read the names there once. */
const namer = (p) => { const used = new Set([...walk(p.nodes)].map(({ node }) => node.name)), next = new Map(), call = (base, from = 1) => { let n = next.get(base) || from; while (used.has(`${base} ${n}`)) n++; next.set(base, n + 1); used.add(`${base} ${n}`); return `${base} ${n}`; }; call.used = used; return call; };
/** What a copy of a layer is called: its own name while that is free, or else the next number. Text is called by its words, and a group or a frame somebody named names a layer in CAD files, so those keep theirs. */
function copyName(call, n) { const m = n.name.match(/^(.*\S) \d+$/); if (!call.used.has(n.name)) { call.used.add(n.name); return n.name; } return n.type === 'text' || (n.children && !/^(Group|Frame) \d+$/.test(n.name)) ? n.name : call(m ? m[1] : n.name, m ? 1 : 2); }
const freeName = (p, base) => namer(p)(base);
const KIND_NAME = { rect: 'Rectangle', ellipse: 'Ellipse', path: 'Path', text: 'Text' };
const gridsOk = (list) => {
  if (!Array.isArray(list) || list.length > 8) throw new Error('A frame takes up to 8 layout grids.');
  return list.map((g) => {
    if (!['columns', 'rows', 'square'].includes(g.kind)) throw new Error('A layout grid is columns, rows or square.');
    if (g.kind === 'square') { const size = finite(g.size, 'A grid size'); if (!(size > 0)) throw new Error('A grid size has to be above zero.'); return { kind: 'square', size }; }
    if (!Number.isInteger(g.count) || g.count < 1 || g.count > 100) throw new Error('A layout grid has 1 to 100 columns or rows.');
    const gutter = finite(g.gutter ?? 0, 'A gutter'), margin = finite(g.margin ?? 0, 'A margin'); if (gutter < 0 || margin < 0) throw new Error('Gutters and margins cannot be negative.');
    return { kind: g.kind, count: g.count, gutter, margin };
  });
};
/** The name of a CAD layer a group came from, or goes to. */
const layerOk = (v) => typeof v === 'string' && v.length > 0 && v.length <= 255 && !/[\u0000-\u001f]/.test(v);
const isShape = (n) => KINDS.includes(n.type);
/** Move any layer (frame or shape) by dx, dy; groups have no position of their own. */
const shiftNode = (n, dx, dy) => { if (n.type !== 'group') translate(n, dx, dy); };
/** Put a layer into the box { x, y, w, h }: a shape is scaled, a frame takes the size, and a group scales what is in it. `own`: by itself, not as one of several. */
function fitInto(p, n, op, own = true) {
  const b = boxOf(n), sx = op.w / Math.max(b.x1 - b.x0, 1e-12), sy = op.h / Math.max(b.y1 - b.y0, 1e-12), nb = { x0: op.x, y0: op.y, x1: op.x + op.w, y1: op.y + op.h };
  if (isShape(n)) { scaleShape(n, b, nb, own); return; }
  if (n.type === 'frame') { // what is inside keeps its place against the frame's top left corner, as in Figma
    const dx = op.x - n.x, dy = op.y - n.y, moved = new Set([n.id]);
    for (const { node } of walk(n.children)) { moved.add(node.id); shiftNode(node, dx, dy); }
    for (const g of p.guides) if (g.frame && moved.has(g.frame)) g.pos += g.axis === 'x' ? dx : dy;
    n.x = op.x; n.y = op.y; n.w = op.w; n.h = op.h; return;
  }
  for (const { node } of walk(n.children)) { if (node.type === 'frame') { node.x = op.x + (node.x - b.x0) * sx; node.y = op.y + (node.y - b.y0) * sy; node.w *= sx; node.h *= sy; } else if (isShape(node)) scaleShape(node, b, nb); } // a group scales what is in it
}
/** A group goes with the last layer that was in it. */
const dropEmpty = (list) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i]; if (!n.children) continue; dropEmpty(n.children); if (n.type === 'group' && !n.children.length) list.splice(i, 1); } };
/** The numbers of the dimensions that lie wholly in these layers, `by` times as large: everything in them grew alike. One that follows a formula keeps to it. */
function growDims(p, ids, by) {
  if (!p.constraints) return; const own = new Set(conWithin(p, ids).whole.map((c) => c.id)); p.constraints = p.constraints.map((c) => (own.has(c.id) ? { ...c, ...(c.value !== undefined && c.type !== 'angle' && !c.expr ? { value: c.value * by } : {}), ...(c.dim && c.dim.off !== undefined && c.type !== 'radius' ? { dim: { ...c.dim, off: c.dim.off * by } } : {}) } : c));
}
/** How much layers grow when each is put into its box, when that is alike for all of them and both ways, or null. */
const growth = (list) => { let by = null; for (const [n, op] of list) { const b = boxOf(n); for (const [v, was] of [[op.w, b.x1 - b.x0], [op.h, b.y1 - b.y0]]) { if (was < 1e-9 && v < 1e-9) continue; const k = v / was; if (!(k > 0 && k < Infinity) || (by !== null && Math.abs(k / by - 1) > 1e-6)) return null; by ??= k; } } return Number.isFinite(by) && Math.abs(by - 1) > 1e-12 ? by : null; };
/** The layers a style step reaches: those picked, and for a group the shapes in it. */
export const styled = (p, ids) => { const out = new Map(), all = indexOf(p), add = (n) => { if (n.type === 'group') n.children.forEach(add); else out.set(n.id, n); }; for (const id of ids) { const e = all.get(id); if (e) add(e.node); } return [...out.values()]; };
/** The layer with the largest box. */
export const largest = (nodes) => { const size = (n) => { const b = boxOf(n); return (b.x1 - b.x0) * (b.y1 - b.y0); }; return nodes.reduce((m, n) => (size(n) > size(m) ? n : m)); };
const guideWords = (doc, g) => `The ${g.axis === 'x' ? 'vertical' : 'horizontal'} guide at ${where(doc, g)}`;

const RESERVED = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'abs', 'min', 'max', 'round', 'floor', 'ceil', 'pow', 'hypot', 'pi', 'tau', ...Object.keys(UNITS)]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const TYPE_CAP = { coincident: 'Joined', parallel: 'Parallel', perpendicular: 'Square', equal: 'Equal', horizontal: 'Level', vertical: 'Upright', tangent: 'Touching', fixed: 'Fixed' };
const fmtOf = (doc) => (v) => formatLength(v, doc.units, { withUnit: true });
/** Why an expression does not work, as the end of a sentence of Draft's own. */
function exprWords(e, typed = '') { // the words name only what was typed, never what it was turned into to work it out
  const t = String(e && e.message ? e.message : e).replace(/^(?:unknown parameter|There is no parameter called) "([^"]+)"/, 'there is no parameter called $1').replace(/^parameter cycle at "(.+)"$/, '$1 depends on itself').replace(/^"(.+)" is worked out from itself$/, '$1 depends on itself').replace(/ in ".*"$/, '').replace(/^".*" stops halfway/, 'it stops halfway').replace(/^".*": write a part of a number with a point.*$/, 'write a part of a number with a point, such as 0.5').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()), odd = t.match(/^"(.*)" does not belong there$/);
  return odd ? `${typed.includes(odd[1]) && odd[1] !== '(' ? t : 'it cannot be read as a sum'}. Try 3.5, 3 1/2in or width / 2` : t;
}
const stop = (s) => (/[.?!]$/.test(s) ? s : s + '.');
/** The rays of an angle, when they are what they have to be. */
const raysOk = (r) => (Array.isArray(r) && r.length === 2 && r.every((k) => k === 1 || k === -1) ? [...r] : null);
/** A dimension's number, checked: a length above 0, or an angle; angles keep the side they were drawn on. */
function dimValue(type, v, now) {
  const n = finite(v, type === 'angle' ? 'An angle' : 'A length');
  if (type === 'angle') { if (!(Math.abs(n) > 0 && Math.abs(n) < 360)) throw new Error('An angle goes from just above 0° to just under 360°.'); return Math.sign(now || 1) * Math.abs(n); }
  if (!(n > 0)) throw new Error(type === 'radius' ? 'A radius has to be above zero.' : 'A distance has to be above zero. To make two points meet, join them instead.');
  return n;
}
/** The drawing's parameters, ready to work out expressions: { ev(text), get(name), values() }. Lengths come out in the unit parameters are written in, whatever unit a number in them carries. */
export function scopeOf(doc, params = doc.params || []) { const u = exprUnits(doc), s = makeScope(params.map((q) => ({ ...q, expr: inUnits(q.expr, u) }))); return { ev: (t) => s.ev(inUnits(t, u)), get: (n) => s.get(n), values: () => s.values() }; }
/**
 * A typed value or expression for a dimension: a length with or without a unit ("40", "1.5in", "10 + 2mm"), or an expression with
 * parameters ("width / 2", "width - 5mm"). A plain number is in the drawing's unit for a length and in degrees for an angle. Returns { value, expr? }.
 */
function valueOf(doc, type, typed, now) {
  const text = type === 'angle' ? typed : asMeant(typed, doc.units);
  if (type !== 'angle') { const r = parseLength(text, doc.units); if (!r.error) return { value: dimValue(type, r.mm, now), expr: null }; }
  else { const n = parseNumber(text); if (Number.isFinite(n)) return { value: dimValue(type, n, now), expr: null }; }
  const expr = type === 'angle' || exprUnits(doc) === doc.units ? text.trim() : markLengths(text.trim(), doc.units); // a bare length is in the unit the drawing shows, as everywhere else: it is kept with that unit beside it, because the parameters are in another
  let v; try { v = scopeOf(doc).ev(expr); } catch (e) { throw new Error(stop(`"${typed}": ${exprWords(e, typed)}`)); }
  return { value: dimValue(type, type === 'angle' ? v : v * UNITS[exprUnits(doc)], now), expr };
}
export { valueOf as dimensionValue };
/** What an expression kept in the drawing comes to now. Its bare numbers are in the unit expressions are written in, whatever the drawing shows since. */
const exprValue = (doc, type, expr, now) => { let v; try { v = scopeOf(doc).ev(expr); } catch (e) { throw new Error(stop(`"${expr}": ${exprWords(e, expr)}`)); } return dimValue(type, type === 'angle' ? v : v * UNITS[exprUnits(doc)], now); };
/**
 * The unit of the lengths in parameters and expressions. "width = 40" does not say what it is 40 of, so it keeps the unit it was written in:
 * when the drawing changes its unit, `exprUnits` remembers the old one until no parameter and no expression is left.
 */
export const exprUnits = (doc) => doc.exprUnits || doc.units;
export const hasExpr = (doc) => !!(doc.params && doc.params.length) || doc.pages.some((p) => (p.constraints || []).some((c) => c.expr));
/** The constraints that lie wholly within a set of layers, and how many reach outside it. */
const conWithin = (p, ids) => { const t = (p.constraints || []).filter((c) => c.refs.some((r) => ids.has(nodeOfRef(r)))), whole = t.filter((c) => c.refs.every((r) => ids.has(nodeOfRef(r)))); return { whole, cut: t.length - whole.length }; };
const reRef = (c, map, id) => ({ ...JSON.parse(JSON.stringify(c)), id, refs: c.refs.map((r) => { const k = nodeOfRef(r); return map[k] + r.slice(k.length); }) });
const leftWords = (n) => (n ? `; ${n} ${n === 1 ? 'dimension or constraint that also holds' : 'dimensions or constraints that also hold'} other layers ${n === 1 ? 'was' : 'were'} not copied` : '');
/** A line to draw a shape that had only a fill, once it is no longer a closed shape. */
const lineOf = (n) => n.stroke || (n.fill ? { color: n.fill.color, width: 0.5, opacity: n.fill.opacity, cap: 'round', join: 'round' } : null);
/** An open path has no inside: what fill it was given goes, and a line in its colour is drawn where there was none. */
const unfilled = (n) => { if (n.anchors && !n.closed && n.fill) { n.stroke = lineOf(n); n.fill = null; } return n; };
const openPath = (n) => n.type === 'path' && !n.closed;
/** Why a dimension on a round outline of a path takes no size. */
const roundWords = (p, refs) => { const n = find(p, nodeOfRef(refs.find(isRound))).node; return n.rings ? `This hole is part of ${n.name}, so its size only shows here. Take the shape apart to change it.` : `${n.name} is an outline, not a circle, so its size only shows here.`; };
/** Points changed by a step: a new number of points renumbers them, so constraints follow the places, not the numbers. */
const newPoints = (p, n, set) => { const was = geometryOf(n), k = n.anchors.length; set(); if (n.anchors.length !== k) followRefs(p, was, [n]); };

/** After sides of a layer may have come to run the other way: on which side of them the constraints on it lie now. */
function resign(p, id) { const geo = pageGeometry(p, refsOf(p)); for (const c of p.constraints) if (c.refs.some((r) => nodeOfRef(r) === id) && c.refs.every((r) => kindOfRef(geo, r))) { if (c.type === 'angle') { aimRays(geo, c); c.value = measure(geo, c); } delete c.sign; const sign = signOf(p, c); if (sign !== undefined) c.sign = sign; } }

const newNodeId = (ctx, type) => ctx.newId(type === 'group' ? 'gr' : type === 'frame' ? 'f' : 's');
const middleOf = (p, ids, about) => { if (Array.isArray(about)) return [finite(about[0], 'A centre'), finite(about[1], 'A centre')]; const b = boxesOf(ids.map((id) => find(p, id).node)); if (isEmpty(b)) throw new Error('There is nothing in that group to turn.'); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
const levelWords = (p, ids) => (ids.some((id) => [...walk([find(p, id).node])].some(({ node }) => node.type === 'text')) ? '; text stays level' : '');
/** Put layers, with what is in them, the guides of their frames and the constraints on them, through a turn or a mirror. */
function turnAll(p, ids, f, quarters) {
  const nodes = ids.flatMap((id) => [...walk([find(p, id).node])].map(({ node }) => node)), moved = new Set(nodes.map((n) => n.id)), was = { points: {}, lines: {}, circles: {} };
  if ((p.constraints || []).some((c) => c.refs.some((r) => moved.has(nodeOfRef(r))))) for (const n of nodes) { const g = geometryOf(n); for (const [r, q] of Object.entries(g.points)) was.points[r] = f(...q); Object.assign(was.lines, g.lines); Object.assign(was.circles, g.circles); }
  for (const n of nodes) turnShape(n, f, quarters); for (const g of p.guides) if (g.frame && moved.has(g.frame)) turnGuide(g, f, quarters);
  // a rectangle's sides always run the same way, so one turned half round or mirrored meets its old sides backwards: offer both ways
  for (const [r, [a, b]] of Object.entries({ ...was.lines })) was.lines[r] = backwards(nodes, r, was, a, b) ? [b, a] : [a, b];
  followRefs(p, was, nodes); afterTurn(p, moved, quarters);
}
const backwards = (nodes, r, was, a, b) => { const n = nodes.find((q) => q.id === nodeOfRef(r)); if (!n || (n.type !== 'rect' && n.type !== 'frame')) return false; const [x0, y0] = was.points[a], [x1, y1] = was.points[b]; return Math.abs(y1 - y0) < 1e-6 ? x1 < x0 : Math.abs(x1 - x0) < 1e-6 ? y1 < y0 : false; };

/** The named parts of a fill or a stroke, for a change that leaves the rest as it is. */
function partOf(v, keys, what) { const o = {}; if (v && typeof v === 'object') for (const k of keys) if (v[k] !== undefined) o[k] = k === 'color' ? String(v[k]).toLowerCase() : v[k]; if (!Object.keys(o).length) throw new Error(`Say what to change in the ${what}.`); return o; }
/** Whether a style step changes this of a layer. */
function takes(n, k, op) {
  if (!(k in op)) return false; if (k === 'fill') return op.part ? !!n.fill : !(n.type === 'text' && op.fill === null) && !(op.fill && openPath(n)); if (k === 'stroke') return n.type !== 'frame' && n.type !== 'text' && (!op.part || !!n.stroke); return k === 'radius' && n.type === 'rect';
}

export const OPS = defineOps({
  set_param: {
    clean(op, doc) {
      const name = String(op.name ?? '').trim(), expr = asMeant(op.expr, exprUnits(doc)).trim().replace(/^(-?\d+),(\d+)$/, '$1.$2');
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name)) throw new Error('A parameter name starts with a letter and has only letters, digits and _ (such as width or hole_d).');
      if (RESERVED.has(name.toLowerCase())) throw new Error(`"${name}" is a word the expressions use already. Pick another name.`);
      if (!expr) throw new Error(`Give ${name} a value, such as 40 or width / 2.`);
      try { checkSyntax(inUnits(expr, exprUnits(doc))); scopeOf(doc, [...(doc.params || []).filter((q) => q.name !== name), { name, expr }]).get(name); } catch (e) { throw new Error(stop(`${name}: ${exprWords(e, expr)}`)); }
      return { op: 'set_param', name, expr };
    },
    apply(doc, op) { const ps = (doc.params = doc.params || []), q = ps.find((x) => x.name === op.name); if (q) q.expr = op.expr; else ps.push({ name: op.name, expr: op.expr }); },
    say: (op, doc) => `${op.name} ${(doc.params || []).some((q) => q.name === op.name) ? 'set to' : 'added as'} ${op.expr}`,
  },
  remove_param: {
    clean(op, doc) {
      const name = String(op.name ?? ''); if (!(doc.params || []).some((q) => q.name === name)) throw new Error(`There is no parameter called ${name}.`);
      const uses = new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`);
      const p = (doc.params || []).find((q) => q.name !== name && uses.test(q.expr)); if (p) throw new Error(`${p.name} uses ${name}. Change ${p.name} first.`);
      for (const pg of doc.pages) { const c = (pg.constraints || []).find((k) => k.expr && uses.test(k.expr)); if (c) throw new Error(`${cap(constraintWords(pg, c, fmtOf(doc)))} uses ${name}. Change it first.`); }
      return { op: 'remove_param', name };
    },
    apply(doc, op) { doc.params = doc.params.filter((q) => q.name !== op.name); },
    say: (op) => `${op.name} removed`,
  },
  add_constraint: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), type = op.type; if (!CON_TYPES.includes(type)) throw new Error(`"${type}" is not a constraint Draft knows.`);
      const refs = Array.isArray(op.refs) ? op.refs.map(String) : []; const geo = pageGeometry(p, refs), why = refsProblem(type, refs, geo); if (why) throw new Error(why);
      if (new Set(refs).size !== refs.length) throw new Error('A constraint needs two different things.');
      const c = { op: 'add_constraint', page: op.page, id: ctx.newId('k'), type, refs }, round = refs.some(isRound); if (round && (op.value !== undefined || op.expr)) throw new Error(roundWords(p, refs));
      if (op.axis !== undefined) { if (type !== 'distance' || !['x', 'y'].includes(op.axis) || refs.some((r) => !(r in geo.points))) throw new Error('Only a distance between two points can be taken across (x) or down (y).'); c.axis = op.axis; }
      if (op.diameter !== undefined) { if (type !== 'radius') throw new Error('Only a circle has a diameter.'); c.diameter = !!op.diameter; }
      if (type === 'angle') c.rays = raysOk(op.rays) || raysOf(geo, refs);
      if (DIM_TYPES.includes(type)) {
        const now = measure(geo, c); c.value = now;
        if (op.expr !== undefined && op.expr !== null && String(op.expr).trim() !== '') Object.assign(c, valueOf(doc, type, String(op.expr), now), { given: true });
        else if (op.value !== undefined) { c.value = dimValue(type, op.value, now); c.given = true; }
        if (op.dim !== undefined) c.dim = { off: finite(op.dim && op.dim.off !== undefined ? op.dim.off : 0, 'A dimension offset') };
        if (op.driving === false || round) c.driving = false;
      }
      return c;
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), { op: _, page, given, ...c } = op; const sign = signOf(p, c); if (sign !== undefined) c.sign = sign;
      (p.constraints = p.constraints || []).push(c);
    },
    say: (op, doc) => `${cap(constraintWords(pageOf(doc, op.page), op, fmtOf(doc)))} added`,
    targets: (op, doc) => [...new Set(op.refs.map(nodeOfRef))].filter((id) => find(pageOf(doc, op.page), id)),
  },
  set_constraint: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), c = (p.constraints || []).find((k) => k.id === op.id); if (!c) throw new Error('That constraint is no longer on this page.');
      const o = { op: 'set_constraint', page: op.page, id: op.id }; if (c.refs.some(isRound) && (op.expr !== undefined || op.value !== undefined || op.driving)) throw new Error(roundWords(p, c.refs));
      if (op.expr !== undefined || op.value !== undefined) {
        if (!DIM_TYPES.includes(c.type)) throw new Error(`${TYPE_CAP[c.type]} has no value to change.`);
        const now = c.value; if (op.expr !== undefined && op.expr !== null && String(op.expr).trim() !== '') Object.assign(o, valueOf(doc, c.type, String(op.expr), now)); else { o.value = dimValue(c.type, op.value, now); o.expr = null; }
      }
      if (op.rays !== undefined) { // the angle on another side of the corner: what is drawn stays, and the number is that of the other side
        if (c.type !== 'angle' || !raysOk(op.rays)) throw new Error('Only an angle can be taken on another side of its corner.'); const geo = pageGeometry(p, c.refs), v = c.refs.every((r) => kindOfRef(geo, r)) ? measure(geo, { ...c, rays: op.rays }) : c.value;
        o.rays = [...op.rays]; if (Math.abs(Math.abs(v) - Math.abs(c.value)) > 1e-9) { o.value = v; o.expr = null; } else if (Math.sign(v) !== Math.sign(c.value)) o.value = v;
      }
      if (op.off !== undefined) o.off = finite(op.off, 'A dimension offset');
      if (op.driving !== undefined) { if (!DIM_TYPES.includes(c.type)) throw new Error('Only a dimension can be made reference only.'); o.driving = !!op.driving; }
      if (Object.keys(o).length === 3) throw new Error('Nothing to change.');
      return o;
    },
    apply(doc, op) {
      const c = pageOf(doc, op.page).constraints.find((k) => k.id === op.id);
      if (op.value !== undefined) c.value = op.value; if (op.expr === null) delete c.expr; else if (op.expr !== undefined) c.expr = op.expr; if (op.rays) c.rays = op.rays;
      if (op.off !== undefined) c.dim = { ...(c.dim || {}), off: op.off };
      if (op.driving === false) c.driving = false; else if (op.driving === true) delete c.driving;
    },
    say: (op, doc) => { const p = pageOf(doc, op.page), c = p.constraints.find((k) => k.id === op.id); return op.value !== undefined ? `${cap(constraintWords(p, c, fmtOf(doc)))} set to ${c.type === 'angle' ? Math.round(Math.abs(op.value) * 100) / 100 + '°' : formatLength(op.value, doc.units, { withUnit: true })}${op.expr ? ` (${op.expr})` : ''}` : op.driving !== undefined ? `${cap(constraintWords(p, c, fmtOf(doc)))} made ${op.driving ? 'driving' : 'reference only'}` : `${cap(constraintWords(p, c, fmtOf(doc)))} moved`; },
    targets: (op, doc) => { const p = pageOf(doc, op.page), c = p.constraints.find((k) => k.id === op.id); return op.off !== undefined && op.value === undefined && op.driving === undefined ? [] : [...new Set(c.refs.map(nodeOfRef))].filter((id) => find(p, id)); },
  },
  remove_constraints: {
    clean(op, doc) { const p = pageOf(doc, op.page), ids = Array.isArray(op.ids) ? op.ids : []; if (!ids.length || !ids.every((id) => (p.constraints || []).some((k) => k.id === id))) throw new Error('Those constraints are no longer on this page.'); return { op: 'remove_constraints', page: op.page, ids: [...new Set(ids)] }; },
    apply(doc, op) { const p = pageOf(doc, op.page); p.constraints = p.constraints.filter((k) => !op.ids.includes(k.id)); },
    say: (op, doc) => { const p = pageOf(doc, op.page); return op.ids.length === 1 ? `${cap(constraintWords(p, p.constraints.find((k) => k.id === op.ids[0]), fmtOf(doc)))} removed` : `${op.ids.length} constraints removed`; },
  },
  rename_drawing: {
    clean(op) { const name = String(op.name ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80); if (!name) throw new Error('A drawing needs a name.'); return { op: 'rename_drawing', name }; },
    apply(doc, op) { doc.name = op.name; },
    say: (op) => `Drawing named ${op.name}`,
  },
  set_units: {
    clean(op) { if (!isUnit(op.units)) throw new Error(`"${op.units}" is not a unit Draft knows. Use mm, cm, in, pt or px.`); return { op: 'set_units', units: op.units }; },
    apply(doc, op) { const was = exprUnits(doc), grid = gridFor(doc, op.units); if (grid) doc.grid = { ...doc.grid, ...grid }; doc.units = op.units; if (hasExpr(doc) && was !== op.units) doc.exprUnits = was; else delete doc.exprUnits; },
    say: (op, doc) => `Units set to ${UNIT_NAMES[op.units].toLowerCase()}${gridFor(doc, op.units) ? `, the grid to ${formatLength(GRID_FOR[op.units].size, op.units, { withUnit: true })}` : ''}${hasExpr(doc) && exprUnits(doc) !== op.units ? `. Parameters stay in ${exprUnits(doc)}` : ''}`,
  },
  set_grid: {
    clean(op, doc) {
      const out = { op: 'set_grid' };
      if (op.size !== undefined) { finite(op.size, 'The grid size'); if (!(op.size > 0)) throw new Error('The grid size has to be more than zero.'); if (op.size < 0.001) throw new Error('The grid size has to be at least 0.001 mm.'); out.size = op.size; }
      if (op.every !== undefined) { if (!Number.isInteger(op.every) || op.every < 1 || op.every > 100) throw new Error('Major lines come every 1 to 100 cells.'); out.every = op.every; }
      for (const k of ['show', 'snap']) if (op[k] !== undefined) { if (typeof op[k] !== 'boolean') throw new Error(`Grid ${k} is on or off.`); out[k] = op[k]; }
      if (Object.keys(out).length === 1) throw new Error('Nothing to change on the grid.');
      return out;
    },
    apply(doc, op) { const { op: _, ...set } = op; doc.grid = { ...doc.grid, ...set }; },
    say(op, doc) {
      const p = [];
      if (op.size !== undefined) p.push(`size ${formatLength(op.size, doc.units, { withUnit: true })}`);
      if (op.every !== undefined) p.push(`a major line every ${op.every}`);
      if (op.show !== undefined) p.push(op.show ? 'shown' : 'hidden');
      if (op.snap !== undefined) p.push(op.snap ? 'snapping on' : 'snapping off');
      return `Grid: ${p.join(', ')}`;
    },
  },
  add_page: {
    clean(op, doc, ctx) { let n = 1; while (doc.pages.some((p) => p.name === `Page ${n}`)) n++; const name = String(op.name ?? '').trim() || `Page ${n}`; return { op: 'add_page', id: ctx.newId('pg'), name: name.slice(0, 80), after: op.after && doc.pages.some((p) => p.id === op.after) ? op.after : undefined }; },
    apply(doc, op) { const p = { id: op.id, name: op.name, guides: [], nodes: [] }, i = op.after ? doc.pages.findIndex((q) => q.id === op.after) + 1 : doc.pages.length; doc.pages.splice(i, 0, p); },
    say: (op) => `${op.name} added`,
  },
  rename_page: {
    clean(op, doc) { pageOf(doc, op.id); const name = String(op.name ?? '').trim(); if (!name) throw new Error('A page needs a name.'); return { op: 'rename_page', id: op.id, name: name.slice(0, 80) }; },
    apply(doc, op) { pageOf(doc, op.id).name = op.name; },
    say: (op, doc) => `${pageOf(doc, op.id).name} renamed ${op.name}`,
  },
  remove_page: {
    clean(op, doc) { pageOf(doc, op.id); if (doc.pages.length < 2) throw new Error('A drawing keeps at least one page.'); const p = pageOf(doc, op.id); if (p.guides.some((g) => g.locked) || [...walk(p.nodes)].some(({ node }) => node.locked)) throw new Error('This page has locked guides or layers. Unlock them first.'); return { op: 'remove_page', id: op.id }; },
    apply(doc, op) { doc.pages = doc.pages.filter((p) => p.id !== op.id); },
    say: (op, doc) => `${pageOf(doc, op.id).name} removed`,
  },
  add_guide: {
    clean(op, doc, ctx) { const p = pageOf(doc, op.page); if (op.frame !== undefined && !(find(p, op.frame) && find(p, op.frame).node.type === 'frame')) throw new Error('A guide can belong to a frame on its page, or to the page.'); return { op: 'add_guide', page: op.page, id: ctx.newId('g'), axis: axisOk(op.axis), pos: finite(op.pos, 'A guide position'), frame: op.frame }; },
    apply(doc, op) { const g = { id: op.id, axis: op.axis, pos: op.pos }; if (op.frame) g.frame = op.frame; pageOf(doc, op.page).guides.push(g); },
    say: (op, doc) => `${op.axis === 'x' ? 'Vertical' : 'Horizontal'} guide added at ${where(doc, op)}`,
  },
  move_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'move_guide', id: op.id, pos: finite(op.pos, 'A guide position') }; },
    apply(doc, op) { guideOf(doc, op.id).guide.pos = op.pos; },
    say: (op, doc) => `Guide moved to ${where(doc, { ...guideOf(doc, op.id).guide, pos: op.pos })}`,
    targets: (op) => [op.id],
  },
  remove_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'remove_guide', id: op.id }; },
    apply(doc, op) { const { page } = guideOf(doc, op.id); page.guides = page.guides.filter((g) => g.id !== op.id); },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} removed`,
    targets: (op) => [op.id],
  },
  lock_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'lock_guide', id: op.id }; },
    apply(doc, op) { guideOf(doc, op.id).guide.locked = true; },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} locked`,
  },
  unlock_guide: { // only a person unlocks: a model or the rules cannot take a lock away to get past it
    by: ['person'],
    clean(op, doc) { guideOf(doc, op.id); return { op: 'unlock_guide', id: op.id }; },
    apply(doc, op) { delete guideOf(doc, op.id).guide.locked; },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} unlocked`,
  },
  clear_guides: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (!p.guides.length) throw new Error('This page has no guides.'); return { op: 'clear_guides', page: op.page }; },
    apply(doc, op) { const p = pageOf(doc, op.page); p.guides = p.guides.filter((g) => g.locked); },
    say: (op, doc) => { const p = pageOf(doc, op.page), keep = p.guides.filter((g) => g.locked).length; return `Guides cleared from ${p.name}${keep ? `; ${keep} locked kept` : ''}`; },
  },

  add_frame: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), pre = op.preset !== undefined ? PRESET[op.preset] : null;
      if (op.preset !== undefined && !pre) throw new Error(`"${op.preset}" is not a frame size Draft knows.`);
      const w = finite(op.w ?? (pre && pre.w), 'A frame width'), h = finite(op.h ?? (pre && pre.h), 'A frame height');
      if (!(w > 0 && h > 0)) throw new Error('A frame needs a width and a height above zero.');
      parentOk(p, op.parent);
      const name = String(op.name ?? '').trim().slice(0, 80) || (pre ? pre.name : freeName(p, 'Frame'));
      return { op: 'add_frame', page: op.page, id: ctx.newId('f'), name, x: finite(op.x ?? 0, 'A frame position'), y: finite(op.y ?? 0, 'A frame position'), w, h, preset: pre ? pre.id : undefined, parent: op.parent };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), n = { id: op.id, type: 'frame', name: op.name, x: op.x, y: op.y, w: op.w, h: op.h, children: [] }; if (op.preset) n.preset = op.preset; (op.parent ? find(p, op.parent).node.children : p.nodes).push(n); },
    say: (op, doc) => `${op.name} added, ${formatLength(op.w, doc.units, { withUnit: true })} by ${formatLength(op.h, doc.units, { withUnit: true })}`,
  },
  move_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page), ids = idsOk(p, op.ids); const dx = finite(op.dx, 'A move'), dy = finite(op.dy, 'A move'); if (!dx && !dy) throw new Error('Nothing to move.'); return { op: 'move_nodes', page: op.page, ids: topOnly(p, ids), dx, dy }; },
    apply(doc, op) {
      const p = pageOf(doc, op.page), moved = new Set(), all = indexOf(p);
      for (const id of op.ids) for (const { node } of walk([all.get(id).node])) { shiftNode(node, op.dx, op.dy); moved.add(node.id); }
      for (const g of p.guides) if (g.frame && moved.has(g.frame)) g.pos += g.axis === 'x' ? op.dx : op.dy;
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} moved ${moveWords(doc, op.dx, op.dy)}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  set_box: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f) throw new Error('That layer is not on this page.');
      const x = finite(op.x, 'A position'), y = finite(op.y, 'A position'), w = finite(op.w, 'A width'), h = finite(op.h, 'A height');
      if (f.node.type === 'path' ? !(w >= 0 && h >= 0 && w + h > 0) : !(w > 0 && h > 0)) throw new Error('A width and a height have to be above zero.');
      if (f.node.type === 'group' && isEmpty(boxOf(f.node))) throw new Error('An empty group has no size.');
      return { op: 'set_box', page: op.page, id: op.id, x, y, w, h };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), n = find(p, op.id).node, by = n.type === 'group' ? growth([[n, op]]) : null; fitInto(p, n, op); if (by) growDims(p, new Set(deep(p, [op.id])), by); }, // a group that grows alike both ways takes the numbers of its dimensions with it
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} set to ${formatLength(op.w, doc.units, { withUnit: true })} by ${formatLength(op.h, doc.units, { withUnit: true })} at ${formatLength(op.x, doc.units)}, ${formatLength(op.y, doc.units)}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), [op.id]),
  },
  set_boxes: { // many layers sized in one step: what a drag on the handles of a selection makes
    clean(op, doc) {
      const p = pageOf(doc, op.page), list = Array.isArray(op.boxes) ? op.boxes : []; if (!list.length) throw new Error('Pick at least one layer.'); const all = indexOf(p);
      const boxes = list.map((b) => { const e = all.get(b && b.id); if (!e) throw new Error('That layer is not on this page.'); const o = { id: b.id, x: finite(b.x, 'A position'), y: finite(b.y, 'A position'), w: finite(b.w, 'A width'), h: finite(b.h, 'A height') }; if (e.node.type === 'path' ? !(o.w >= 0 && o.h >= 0 && o.w + o.h > 0) : !(o.w > 0 && o.h > 0)) throw new Error('A width and a height have to be above zero.'); return o; });
      return { op: 'set_boxes', page: op.page, boxes };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), all = indexOf(p), list = op.boxes.map((b) => [all.get(b.id).node, b]), by = list.length > 1 || list[0][0].type === 'group' ? growth(list) : null; for (const [n, b] of list) fitInto(p, n, b, list.length === 1); if (by) growDims(p, new Set(deep(p, op.boxes.map((b) => b.id))), by); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.boxes.map((b) => b.id))} sized`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.boxes.map((b) => b.id)),
  },
  scale_nodes: { // a file read in another unit: everything in the layers grows alike, sizes, letters, line widths (unless lines: false) and the numbers of their own dimensions
    clean(op, doc) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), by = finite(op.by, 'A scale'); if (!(by > 0)) throw new Error('A scale has to be above zero.');
      const about = middleOf(p, ids, op.about), b = boxesOf(ids.map((id) => find(p, id).node)); for (const [v, c] of [[b.x0, about[0]], [b.x1, about[0]], [b.y0, about[1]], [b.y1, about[1]]]) finite(c + (v - c) * by, 'That');
      for (const n of ids.flatMap((id) => [...walk([find(p, id).node])].map(({ node }) => node))) if (n.type === 'text') sizeOk(n.size * by);
      return { op: 'scale_nodes', page: op.page, ids, by, about, ...(op.lines === false ? { lines: false } : {}) };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), { by, about: [cx, cy] } = op, nodes = op.ids.flatMap((id) => [...walk([find(p, id).node])].map(({ node }) => node)), ids = new Set(nodes.map((n) => n.id)), b = { x0: cx - 1, y0: cy - 1, x1: cx + 1, y1: cy + 1 }, nb = { x0: cx - by, y0: cy - by, x1: cx + by, y1: cy + by };
      for (const n of nodes) {
        if (isShape(n)) scaleShape(n, b, nb); else if (n.type === 'frame') { n.x = cx + (n.x - cx) * by; n.y = cy + (n.y - cy) * by; n.w *= by; n.h *= by; if (n.grids) n.grids = n.grids.map((g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, ['size', 'gutter', 'margin'].includes(k) ? v * by : v]))); }
        if (n.stroke && op.lines !== false) n.stroke = { ...n.stroke, width: n.stroke.width * by, ...(n.stroke.dash ? { dash: n.stroke.dash.map((v) => v * by) } : {}) };
      }
      for (const g of p.guides) if (g.frame && ids.has(g.frame)) { const c = g.axis === 'x' ? cx : cy; g.pos = c + (g.pos - c) * by; }
      growDims(p, ids, by);
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} scaled by ${Math.round(op.by * 1e4) / 1e4}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  to_path: { // a rectangle or an ellipse as the path that draws the same line, so that its points can be moved and its outline cut
    clean(op, doc) { const p = pageOf(doc, op.page), ids = idsOk(p, op.ids); for (const id of ids) if (!['rect', 'ellipse'].includes(find(p, id).node.type)) throw new Error('Only a rectangle or an ellipse can be turned into a path.'); return { op: 'to_path', page: op.page, ids }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) { const n = find(p, id).node, was = geometryOf(n), anchors = anchorsOf(ringsOf(n)[0], true); for (const k of ['x', 'y', 'w', 'h', 'radius']) delete n[k]; Object.assign(n, { type: 'path', anchors, closed: true }); followRefs(p, was, [n]); } },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} turned into ${op.ids.length === 1 ? 'a path' : 'paths'}`,
    targets: (op) => op.ids,
  },
  rename_node: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (!find(p, op.id)) throw new Error('That layer is not on this page.'); const name = String(op.name ?? '').trim(); if (!name) throw new Error('A layer needs a name.'); return { op: 'rename_node', page: op.page, id: op.id, name: name.slice(0, 80) }; },
    apply(doc, op) { const n = find(pageOf(doc, op.page), op.id).node; if (n.layer === n.name && n.layer !== undefined) n.layer = op.name; n.name = op.name; },
    say: (op, doc) => `${find(pageOf(doc, op.page), op.id).node.name} renamed ${op.name}`,
    targets: (op) => [op.id],
  },
  show_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'show_nodes', page: op.page, ids: idsOk(p, op.ids), hidden: !!op.hidden }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) { const n = find(p, id).node; if (op.hidden) n.hidden = true; else delete n.hidden; } },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} ${op.hidden ? 'hidden' : 'shown'}`,
  },
  tag_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (op.tag !== null && !TAGS.includes(op.tag)) throw new Error(`A colour tag is one of ${TAGS.join(', ')}, or none.`); return { op: 'tag_nodes', page: op.page, ids: idsOk(p, op.ids), tag: op.tag }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) { const n = find(p, id).node; if (op.tag) n.tag = op.tag; else delete n.tag; } },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} ${op.tag ? `tagged ${op.tag}` : 'untagged'}`,
  },
  lock_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'lock_nodes', page: op.page, ids: idsOk(p, op.ids) }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) find(p, id).node.locked = true; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} locked`,
  },
  unlock_nodes: {
    by: ['person'],
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'unlock_nodes', page: op.page, ids: idsOk(p, op.ids) }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) delete find(p, id).node.locked; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} unlocked`,
  },
  remove_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'remove_nodes', page: op.page, ids: topOnly(p, idsOk(p, op.ids)) }; },
    apply(doc, op) {
      const p = pageOf(doc, op.page), gone = new Set();
      for (const id of op.ids) { const f = find(p, id); if (!f) continue; for (const { node } of walk([f.node])) gone.add(node.id); f.list.splice(f.index, 1); }
      p.guides = p.guides.filter((g) => !(g.frame && gone.has(g.frame))); dropEmpty(p.nodes);
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} deleted`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  reorder_node: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f) throw new Error('That layer is not on this page.');
      const parent = op.parent ?? null;
      if (parent !== null) { const t = find(p, parent); if (!t) throw new Error('That layer is not on this page.'); if ([...walk([f.node])].some(({ node }) => node.id === parent)) throw new Error('A layer cannot go inside itself.'); if (isLocked(p, parent)) throw new Error(`${t.node.name} is locked. Unlock it first.`); }
      const n = (parent === null ? p.nodes : find(p, parent).node.children).filter((x) => x.id !== op.id).length;
      if (!Number.isInteger(op.index) || op.index < 0 || op.index > n) throw new Error('That place in the layers list does not exist.');
      return { op: 'reorder_node', page: op.page, id: op.id, parent, index: op.index };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), f = find(p, op.id); f.list.splice(f.index, 1); (op.parent === null ? p.nodes : find(p, op.parent).node.children).splice(op.index, 0, f.node); dropEmpty(p.nodes); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} moved in the layers`,
    targets: (op) => [op.id],
  },
  group_nodes: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), parents = new Set(ids.map((id) => (find(p, id).parent || { id: null }).id));
      if (parents.size !== 1) throw new Error('Only layers side by side in one list can be grouped.');
      let n = 1; const names = new Set([...walk(p.nodes)].map(({ node }) => node.name)); while (names.has(`Group ${n}`)) n++;
      return { op: 'group_nodes', page: op.page, ids, id: ctx.newId('gr'), name: String(op.name ?? '').trim().slice(0, 80) || `Group ${n}` };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), list = find(p, op.ids[0]).list, idx = Math.max(...op.ids.map((id) => list.findIndex((x) => x.id === id)));
      const kids = list.filter((x) => op.ids.includes(x.id)), g = { id: op.id, type: 'group', name: op.name, children: kids };
      list.splice(idx + 1, 0, g); for (let i = list.length - 1; i >= 0; i--) if (op.ids.includes(list[i].id)) list.splice(i, 1); dropEmpty(p.nodes);
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} grouped as ${op.name}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  ungroup: {
    clean(op, doc) { const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'group') throw new Error('Only a group can be ungrouped.'); return { op: 'ungroup', page: op.page, id: op.id }; },
    apply(doc, op) { const f = find(pageOf(doc, op.page), op.id); f.list.splice(f.index, 1, ...f.node.children); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} ungrouped`,
    targets: (op) => [op.id],
  },
  duplicate_nodes: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), dx = finite(op.dx ?? 0, 'A move'), dy = finite(op.dy ?? 0, 'A move'), map = {}, names = {}, all = indexOf(p), call = namer(p);
      for (const id of ids) for (const { node } of walk([all.get(id).node])) { map[node.id] = newNodeId(ctx, node.type); names[node.id] = copyName(call, node); }
      const { whole, cut } = conWithin(p, new Set(Object.keys(map))), cons = Object.fromEntries(whole.map((c) => [c.id, ctx.newId('k')]));
      return { op: 'duplicate_nodes', page: op.page, ids, dx, dy, map, names, ...(whole.length ? { cons } : {}), ...(cut ? { cut } : {}) };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page);
      const copy = (n) => { const c = { ...JSON.parse(JSON.stringify({ ...n, children: undefined })), id: op.map[n.id], name: op.names[n.id] }; if (n.children) c.children = n.children.map(copy); delete c.locked; shiftNode(c, op.dx, op.dy); return c; };
      for (const id of op.ids) { const f = find(p, id); f.list.splice(f.index + 1, 0, copy(f.node)); }
      for (const g of [...p.guides]) if (g.frame && op.map[g.frame]) p.guides.push({ ...g, id: `${g.id}_${op.map[g.frame]}`, frame: op.map[g.frame], pos: g.pos + (g.axis === 'x' ? op.dx : op.dy), locked: undefined });
      if (op.cons) p.constraints.push(...p.constraints.filter((c) => op.cons[c.id]).map((c) => reRef(c, op.map, op.cons[c.id])));
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} duplicated${leftWords(op.cut)}`,
  },
  paste_nodes: { // layers from the clipboard, from this page, another page or another drawing: checked like a file, and given new ids
    clean(op, doc, ctx) {
      pageOf(doc, op.page); parentOk(pageOf(doc, op.page), op.parent); const dx = finite(op.dx ?? 0, 'A move'), dy = finite(op.dy ?? 0, 'A move');
      if (!Array.isArray(op.nodes) || !op.nodes.length) throw new Error('There is nothing to paste.');
      const nodes = cleanLayers(JSON.parse(JSON.stringify(op.nodes))), map = {}, call = namer(pageOf(doc, op.page)); for (const { node } of walk(nodes)) { map[node.id] = newNodeId(ctx, node.type); node.id = map[node.id]; node.name = copyName(call, node); delete node.locked; }
      const cons = cleanConstraints(op.constraints || []).filter((c) => c.refs.every((r) => map[nodeOfRef(r)])).map((c) => reRef(c, map, ctx.newId('k')));
      const plain = []; for (const c of cons) if (c.expr) { let v = NaN; try { v = exprValue(doc, c.type, c.expr, c.value); } catch (_) { /* its parameter is not in this drawing */ } if (!(Math.abs(v - c.value) < 1e-6)) { if (!plain.includes(c.expr)) plain.push(c.expr); delete c.expr; } } // the size comes along, as a plain number
      return { op: 'paste_nodes', page: op.page, parent: op.parent, dx, dy, nodes, constraints: cons, ...(plain.length ? { plain } : {}) };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), nodes = JSON.parse(JSON.stringify(op.nodes)); for (const { node } of walk(nodes)) shiftNode(node, op.dx, op.dy);
      (op.parent ? find(p, op.parent).node.children : p.nodes).push(...nodes); if (op.constraints.length) p.constraints = [...(p.constraints || []), ...JSON.parse(JSON.stringify(op.constraints))];
    },
    say: (op) => `${op.nodes.length > 2 ? `${op.nodes.length} layers` : op.nodes.map((n) => n.name).join(' and ')} pasted${op.plain ? `; ${op.plain.length === 1 ? `${op.plain[0]} is a plain size` : `${op.plain.length === 2 ? op.plain.join(' and ') : `${op.plain.length} formulas`} are plain sizes`} here` : ''}`,
  },
  turn_nodes: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), by = finite(op.by, 'An angle') % 360; if (!by) throw new Error('Type an angle to turn by, such as 90 or -45.');
      const quarters = quartersOf(by); for (const id of deep(p, ids)) { const n = find(p, id).node; if (n.type === 'frame' && quarters === null) throw new Error(`${n.name} is a frame, and a frame turns by quarter turns only.`); }
      return { op: 'turn_nodes', page: op.page, ids, by, about: middleOf(p, ids, op.about) };
    },
    apply(doc, op) { turnAll(pageOf(doc, op.page), op.ids, turnMap(op.by, op.about), quartersOf(op.by)); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} turned ${Math.round(Math.abs(op.by) * 100) / 100}° ${op.by > 0 ? 'counterclockwise' : 'clockwise'}${levelWords(pageOf(doc, op.page), op.ids)}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  mirror_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)); if (op.axis !== 'x' && op.axis !== 'y') throw new Error('A mirror swaps left and right (x) or top and bottom (y).'); return { op: 'mirror_nodes', page: op.page, ids, axis: op.axis, about: middleOf(p, ids, op.about) }; },
    apply(doc, op) { turnAll(pageOf(doc, op.page), op.ids, mirrorMap(op.axis, op.about), 0); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} mirrored ${op.axis === 'x' ? 'left to right' : 'top to bottom'}${levelWords(pageOf(doc, op.page), op.ids)}`,
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  add_shape: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page); if (!KINDS.includes(op.kind)) throw new Error('A shape is a rectangle, an ellipse, a path or text.'); parentOk(p, op.parent);
      const o = { op: 'add_shape', page: op.page, id: ctx.newId('s'), kind: op.kind, parent: op.parent };
      if (op.kind === 'path') { o.anchors = anchorsOk(op.anchors); o.closed = !!op.closed; }
      else {
        o.x = finite(op.x ?? 0, 'A position'); o.y = finite(op.y ?? 0, 'A position'); o.w = finite(op.w, 'A width'); o.h = finite(op.h, 'A height');
        if (!(o.w > 0 && o.h > 0)) throw new Error('A shape needs a width and a height above zero.');
      }
      if (op.kind === 'rect' && op.radius !== undefined) { o.radius = finite(op.radius, 'A corner radius'); if (o.radius < 0) throw new Error('A corner radius cannot be negative.'); }
      if (op.kind === 'text') { o.text = textOk(op.text); o.size = sizeOk(op.size ?? 12 * 25.4 / 72); o.font = fontOk(op.font ?? 'sans'); o.weight = op.weight === 700 ? 700 : 400; o.align = alignOk(op.align ?? 'left'); }
      o.fill = op.fill === undefined ? null : fillOk(op.fill); o.stroke = op.stroke === undefined ? null : strokeOk(op.stroke); unfilled(o);
      if (!o.fill && !o.stroke && op.kind !== 'text') throw new Error('A shape needs a fill, a stroke or both, or it cannot be seen.');
      if (op.kind === 'text' && !o.fill) throw new Error('Text needs a colour.');
      const base = op.kind === 'path' ? (o.anchors.length === 2 && !o.anchors.some((a) => a.ox !== undefined || a.ix !== undefined) ? 'Line' : 'Path') : KIND_NAME[op.kind];
      o.name = String(op.name ?? '').trim().slice(0, 80) || (op.kind === 'text' ? o.text.split('\n')[0].trim().slice(0, 40) || 'Text' : ctx.name ? ctx.name(base) : freeName(p, base));
      return o;
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), { op: _, page, parent, kind, ...rest } = op, n = { ...rest, type: kind };
      for (const k of Object.keys(n)) if (n[k] === undefined) delete n[k];
      (parent ? find(p, parent).node.children : p.nodes).push(n);
    },
    say: (op) => `${op.name} added`,
  },
  set_style: { // for one layer or many: in a group it is the shapes in it that change. With `part` only what is named changes, and only where there is a fill or a stroke already
    clean(op, doc) {
      const p = pageOf(doc, op.page), ids = idsOk(p, op.ids), list = styled(p, ids), one = ids.length === 1 && list.length === 1 && list[0].id === ids[0] ? list[0] : null, o = { op: 'set_style', page: op.page, ids, ...(op.part ? { part: true } : {}) };
      if (!list.length) throw new Error('There is nothing in that group to colour.');
      if (op.fill !== undefined) { o.fill = op.part ? partOf(op.fill, ['color', 'opacity'], 'fill') : fillOk(op.fill); if (op.part) fillOk({ color: '#000000', ...o.fill }); }
      if (op.stroke !== undefined) { o.stroke = op.part ? partOf(op.stroke, ['color', 'width', 'opacity', 'cap', 'join', 'line'], 'stroke') : strokeOk(op.stroke); if (op.part) strokeOk({ color: '#000000', ...o.stroke }); }
      if (op.radius !== undefined) { o.radius = finite(op.radius, 'A corner radius'); if (o.radius < 0) throw new Error('A corner radius cannot be negative.'); }
      if (!['fill', 'stroke', 'radius'].some((k) => k in o)) throw new Error('Nothing to change in the style.');
      if (one) { if (one.type === 'text' && o.fill === null) throw new Error('Text needs a colour.'); if (one.type === 'frame' && o.stroke !== undefined) throw new Error('A frame takes a fill, not a stroke.'); }
      if (!list.some((n) => Object.keys(o).some((k) => takes(n, k, o)))) throw new Error(o.fill && !op.part && list.every(openPath) ? `${list.length === 1 ? `${list[0].name} is open. Close it` : 'These paths are open. Close them'} first, then add a fill.` : 'None of these layers has that to change.');
      return o;
    },
    apply(doc, op) {
      for (const n of styled(pageOf(doc, op.page), op.ids)) {
        if (takes(n, 'fill', op)) { n.fill = op.part ? { ...n.fill, ...op.fill } : op.fill; if (n.type === 'frame' && n.fill === null) delete n.fill; }
        if (takes(n, 'stroke', op)) n.stroke = op.part ? strokeOk({ ...n.stroke, ...(op.stroke.width !== undefined && lineKind(n.stroke) !== 'other' ? { line: lineKind(n.stroke) } : {}), ...op.stroke }) : op.stroke; // dashes keep their look at another width
        if (takes(n, 'radius', op)) { if (op.radius) n.radius = op.radius; else delete n.radius; }
      }
    },
    say(op, doc) {
      const p = [], u = (v) => formatLength(v, doc.units, { withUnit: true }), f = op.fill, st = op.stroke;
      if ('fill' in op) p.push(f ? ['fill', f.color, f.opacity < 1 || (op.part && f.opacity !== undefined) ? `at ${Math.round(f.opacity * 100)}%` : ''].filter(Boolean).join(' ') : 'no fill');
      if ('stroke' in op) p.push(st ? `stroke ${[st.color, st.width !== undefined ? u(st.width) : '', st.line ? `${st.line} line` : ''].filter(Boolean).join(', ') || 'changed'}` : 'no stroke');
      if ('radius' in op) p.push(`corners ${u(op.radius)}`);
      const open = f && !op.part ? styled(pageOf(doc, op.page), op.ids).filter(openPath).length : 0;
      return `${namesOf(pageOf(doc, op.page), op.ids)}: ${p.join(', ')}${open ? `; ${open === 1 ? '1 open path takes' : `${open} open paths take`} no fill` : ''}`;
    },
    targets: (op, doc) => lockedIn(pageOf(doc, op.page), op.ids),
  },
  set_path: {
    clean(op, doc) { const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'path') throw new Error('Only a path has points to change.'); return { op: 'set_path', page: op.page, id: op.id, anchors: anchorsOk(op.anchors), closed: !!op.closed }; }, // rings stay as they are
    apply(doc, op) { const p = pageOf(doc, op.page), n = find(p, op.id).node; newPoints(p, n, () => { n.anchors = op.anchors; n.closed = op.closed; unfilled(n); }); },
    say: (op, doc) => { const n = find(pageOf(doc, op.page), op.id).node; return `${n.name}: points changed${n.closed && n.fill && !op.closed ? '; it is open now, so its fill is gone' : ''}`; },
    targets: (op) => [op.id],
  },
  set_text: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'text') throw new Error('Only a text layer has text to change.');
      const o = { op: 'set_text', page: op.page, id: op.id };
      if (op.text !== undefined) o.text = textOk(op.text); if (op.size !== undefined) o.size = sizeOk(op.size); if (op.font !== undefined) o.font = fontOk(op.font);
      if (op.weight !== undefined) o.weight = op.weight === 700 ? 700 : 400; if (op.align !== undefined) o.align = alignOk(op.align);
      o.w = finite(op.w ?? f.node.w, 'A width'); o.h = finite(op.h ?? f.node.h, 'A height'); if (!(o.w > 0 && o.h > 0)) throw new Error('Text needs a width and a height above zero.');
      if (Object.keys(o).length === 5 && o.w === f.node.w && o.h === f.node.h) throw new Error('Nothing to change in the text.');
      return o;
    },
    apply(doc, op) { const n = find(pageOf(doc, op.page), op.id).node, more = op.w - n.w; n.x -= n.align === 'center' ? more / 2 : n.align === 'right' ? more : 0; for (const k of ['text', 'size', 'font', 'weight', 'align', 'w', 'h']) if (op[k] !== undefined) n[k] = op[k]; }, // centred and right-hand words keep their middle or their right edge
    say: (op, doc) => (op.text !== undefined ? `Text changed to "${op.text.split('\n')[0].slice(0, 40)}"` : `${namesOf(pageOf(doc, op.page), [op.id])}: text style changed`),
    targets: (op) => [op.id],
  },
  combine: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page); if (!HOW.includes(op.how)) throw new Error('Shapes combine by union, subtract, intersect or exclude.');
      const ids = topOnly(p, idsOk(p, op.ids)); if (ids.length < 2) throw new Error('Pick two or more shapes to combine.');
      const found = ids.map((id) => find(p, id)); if (found.some((f) => !['rect', 'ellipse', 'path'].includes(f.node.type))) throw new Error('Only rectangles, ellipses and paths can be combined.');
      const open = found.find((f) => f.node.type === 'path' && !f.node.closed); if (open) throw new Error(`${open.node.name} is open, so it has no area to combine. Lines that meet can be joined into one outline first.`);
      if (new Set(found.map((f) => (f.parent || { id: null }).id)).size !== 1) throw new Error('Only shapes side by side in one list can be combined.');
      const list = found[0].list, order = found.sort((a, b) => a.index - b.index), rings = combine(order.map((f) => f.node), op.how);
      const bottom = order[0].node, over = op.how === 'subtract' && largest(order.slice(1).map((f) => f.node)); if (!rings.length) throw new Error(op.how === 'intersect' ? 'These shapes do not overlap, so nothing is left.' : over ? `Subtract cuts the upper shapes out of the lowest one, and ${over.name} covers ${bottom.name}. Send ${over.name} to the back first.` : 'Nothing is left of these shapes.');
      const words = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' };
      void list;
      return { op: 'combine', page: op.page, ids: order.map((f) => f.node.id), how: op.how, id: ctx.newId('s'), name: freeName(p, words[op.how]), anchors: rings[0], rings: rings.slice(1), fill: bottom.fill || null, stroke: bottom.stroke || null };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), list = find(p, op.ids[0]).list, at = Math.max(...op.ids.map((id) => list.findIndex((x) => x.id === id))), was = { points: {}, lines: {}, circles: {} }; for (const x of list) if (op.ids.includes(x.id)) { const g = geometryOf(x); for (const k of Object.keys(was)) Object.assign(was[k], g[k]); }
      const n = { id: op.id, type: 'path', name: op.name, anchors: op.anchors, closed: true, fill: op.fill, stroke: op.stroke }; if (op.rings.length) n.rings = op.rings;
      if (!n.fill && !n.stroke) n.fill = { ...DEFAULT_FILL };
      list.splice(at + 1, 0, n); for (let i = list.length - 1; i >= 0; i--) if (op.ids.includes(list[i].id)) list.splice(i, 1); dropEmpty(p.nodes);
      if (p.constraints) { followRefs(p, was, [n], { either: true }); resign(p, n.id); }
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} combined (${op.how}) into ${op.name}`,
    targets: (op) => op.ids,
  },
  take_apart: { // what combining made, or a file brought in as one: the outside and every hole as layers of their own, to be sized and moved
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), f = find(p, op.id), n = f && f.node; if (!n || n.type !== 'path' || !n.closed || !n.rings) throw new Error('Only a shape with holes or several outlines can be taken apart.');
      const call = namer(p), list = takeApart(n), dims = (p.constraints || []).filter((c) => c.refs.some((r) => isRound(r) && nodeOfRef(r) === n.id)).map((c) => c.id); return { op: 'take_apart', page: op.page, id: op.id, ...(dims.length ? { dims } : {}), holes: list.filter((q) => q.hole).length, parts: list.map(({ hole, shape }, i) => (i ? { id: ctx.newId('s'), name: call(hole ? 'Hole' : n.name), fill: hole ? null : n.fill || null, stroke: n.stroke || (hole ? { ...DEFAULT_STYLE.ellipse.stroke } : null), ...shape } : shape)) };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), f = find(p, op.id), n = f.node, was = geometryOf(n), [first, ...rest] = JSON.parse(JSON.stringify(op.parts)); for (const k of ['anchors', 'closed', 'rings']) delete n[k];
      Object.assign(n, first); f.list.splice(f.index + 1, 0, ...rest); followRefs(p, was, [n, ...rest]); const geo = op.dims && pageGeometry(p, refsOf(p));
      for (const c of p.constraints || []) if (op.dims?.includes(c.id) && !c.refs.some(isRound) && c.refs.every((r) => kindOfRef(geo, r))) { delete c.driving; c.value = measure(geo, c); const sign = signOf(p, c); if (sign !== undefined) c.sign = sign; } // a circle of its own takes a size again
    },
    say: (op, doc) => { const some = (n, one) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []); return `${namesOf(pageOf(doc, op.page), [op.id])} taken apart: ${[...some(op.parts.length - op.holes, 'outline'), ...some(op.holes, 'hole')].join(' and ')}`; },
    targets: (op) => [op.id],
  },
  join_paths: { // lines and arcs that meet end to end as one path, closed when it comes round to where it began
    clean(op, doc) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), found = ids.map((id) => find(p, id)), no = found.find((f) => f.node.type !== 'path' || f.node.closed); if (no) throw new Error(`${no.node.name} has no open ends to join. Pick lines and open paths.`);
      if (new Set(found.map((f) => (f.parent || { id: null }).id)).size !== 1) throw new Error('Only lines side by side in one list can be joined.');
      const r = joinEnds(found.map((f) => f.node.anchors)); if (r.alone !== undefined) throw new Error(`${found[r.alone].node.name} does not meet the others: its nearest end is ${formatLength(r.gap, doc.units, { withUnit: true })} away.`);
      if (ids.length === 1 && !r.closed) throw new Error(`The two ends of ${found[0].node.name} do not meet, so it cannot be closed.`); return { op: 'join_paths', page: op.page, id: ids[0], ids, ...r };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), n = find(p, op.ids[0]).node, all = op.anchors.length, no = new Map(op.ids.map((id, k) => [id, k])); // the first one picked becomes the outline, with its name and its look
      const to = (r) => { const k = no.get(nodeOfRef(r)); if (k === undefined) return r; const [, sep, i] = r.match(/([:~])(\d+)$/) || []; if (sep === undefined) return r; const a = op.at[k][+i]; if (sep === ':') return `${n.id}:${a}`; const b = op.at[k][+i + 1]; return `${n.id}~${(a + 1) % all === b ? a : b}`; };
      n.anchors = op.anchors; n.closed = op.closed; for (const id of op.ids.slice(1)) { const f = find(p, id); f.list.splice(f.index, 1); } dropEmpty(p.nodes);
      if (!p.constraints) return; const mine = (c) => c.refs.some((r) => no.has(nodeOfRef(r))); p.constraints = p.constraints.map((c) => (mine(c) ? { ...c, refs: c.refs.map(to) } : c)).filter((c) => c.refs.length !== 2 || c.refs[0] !== c.refs[1]); // ends that were held together are one point now
      resign(p, n.id);
    },
    say: (op, doc) => { const p = pageOf(doc, op.page), name = find(p, op.ids[0]).node.name; return op.ids.length === 1 ? `${name} closed` : `${op.ids.length} lines joined into ${name}${op.closed ? ', a closed outline' : ', still open at its ends'}`; },
    targets: (op) => op.ids,
  },
  offset: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || !['rect', 'ellipse', 'path'].includes(f.node.type)) throw new Error('Offset works on rectangles, ellipses and paths.');
      const d = finite(op.by, 'An offset'); if (!d) throw new Error('An offset needs a distance.'); const n = f.node, o = { op: 'offset', page: op.page, id: op.id, by: d, new: ctx.newId('s'), name: freeName(p, 'Offset') };
      if (n.type === 'rect') { const w = n.w + 2 * d, h = n.h + 2 * d; if (!(w > 0 && h > 0)) throw new Error('That shrinks the rectangle to nothing.'); o.rect = { x: n.x - d, y: n.y - d, w, h, radius: Math.max(0, (n.radius || 0) + d) }; return o; } // exact: a rectangle's offset is a rectangle with its corners rounded by the distance
      if (n.type === 'ellipse' && Math.abs(n.w - n.h) < 1e-9) { const w = n.w + 2 * d; if (!(w > 1e-9)) throw new Error('That shrinks the circle to nothing.'); o.ellipse = { x: n.x - d, y: n.y - d, w, h: w }; return o; } // and a circle's is a circle
      if (n.type === 'path' && !n.closed) { const runs = offsetOpen(n.anchors, d); if (!runs.length) throw new Error(`Nothing of ${n.name} is left that far to this side. Try a shorter distance or the other side.`); const call = namer(p); call('Offset'); o.anchors = runs[0]; if (runs.length > 1) o.more = runs.slice(1).map((anchors) => ({ id: ctx.newId('s'), name: call('Offset'), anchors })); return o; }
      const rings = offsetClosed(n, d); if (!rings.length) throw new Error('That shrinks the shape to nothing.'); o.anchors = rings[0]; o.rings = rings.slice(1); return o;
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), f = find(p, op.id), n = f.node, base = { id: op.new, name: op.name, fill: n.fill, stroke: n.stroke };
      const c = op.rect ? { ...base, type: 'rect', ...op.rect } : op.ellipse ? { ...base, type: 'ellipse', ...op.ellipse } : { ...base, type: 'path', anchors: op.anchors, closed: n.closed || !!op.rings }; if (op.rect && !c.radius) delete c.radius; if (op.rings && op.rings.length) c.rings = op.rings;
      f.list.splice(f.index + 1, 0, ...JSON.parse(JSON.stringify([c, ...(op.more || []).map((q) => ({ ...c, ...q }))])));
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} offset ${formatLength(Math.abs(op.by), doc.units, { withUnit: true })} ${op.by > 0 ? 'out' : 'in'} as ${op.name}${op.more ? ` and ${op.more.length} more, as it comes apart there` : ''}`,
  },
  trim: {
    clean(op, doc, ctx) { // `unseen`: layers that are out of sight for now, which cut nothing
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'path') throw new Error('Trim works on lines and paths.');
      const at = [finite(op.at?.[0], 'A point'), finite(op.at?.[1], 'A point')], cutters = [], ends = [], own = boxOf(f.node), unseen = new Set(op.unseen || []), size = Math.hypot(own.x1 - own.x0, own.y1 - own.y0);
      for (const { node, hidden } of indexOf(p).values()) {
        if (openPath(node) && node.id !== op.id && !hidden && !unseen.has(node.id)) ends.push(...[node.anchors[0], node.anchors.at(-1)].map((a) => ({ name: node.name, p: [a.x, a.y] })));
        if (node.id === op.id || hidden || unseen.has(node.id) || !['rect', 'ellipse', 'path'].includes(node.type) || !overlaps(boxOf(node), { x0: own.x0 - MEETS, y0: own.y0 - MEETS, x1: own.x1 + MEETS, y1: own.y1 + MEETS })) continue;
        if (node.type === 'path' && !node.closed) cutters.push(edgesOf(node.anchors, false)); else cutters.push(...ringsOf(node));
      }
      // the outline that was tapped is the one that is cut: the outside of a shape, or the edge of one of its holes
      const n = f.node, outlines = [n.anchors, ...(n.rings || [])], far = outlines.map((a, i) => nearestOn(edgesOf(a, i > 0 || n.closed), at).d), which = far.indexOf(Math.min(...far));
      const pieces = trimAt(outlines[which], which > 0 || n.closed, cutters, at);
      if (pieces === null) { // a line that stops a little short looks as if it crossed
        const line = edgesOf(outlines[which], which > 0 || n.closed), by = ends.map((e) => ({ ...e, d: nearestOn(line, e.p).d })).filter((e) => e.d > MEETS && e.d < size / 20).sort((a, b) => a.d - b.d)[0];
        throw new Error(by ? `Nothing crosses this path there. ${by.name} stops ${formatLength(by.d, doc.units, { withUnit: true })} short of it.` : 'Nothing crosses this path there, so there is nothing to cut it back to.');
      }
      return { op: 'trim', page: op.page, id: op.id, at, which, pieces, ids: pieces.slice(which ? 0 : 1).map(() => ctx.newId('s')), ...(which === 0 && n.rings ? { rest: ctx.newId('s') } : {}) };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), f = find(p, op.id), n = f.node, was = geometryOf(n), rings = n.rings || [], copy = (o) => ({ ...JSON.parse(JSON.stringify({ ...n, rings: undefined })), ...o }); let k = 2;
      if (n.closed) { n.stroke = lineOf(n); n.fill = null; } // an outline that is cut open holds no fill, so what is left is drawn as lines
      const open = (anchors, id) => copy({ id, name: `${n.name} ${k++}`, anchors, closed: false }), extra = [];
      if (op.which) { extra.push(...op.pieces.map((q, i) => open(q, op.ids[i]))); const left = rings.filter((_, i) => i !== op.which - 1); if (left.length) n.rings = left; else delete n.rings; }
      else { extra.push(...op.pieces.slice(1).map((q, i) => open(q, op.ids[i]))); if (op.rest) extra.push(copy({ id: op.rest, name: `${n.name} ${k++}`, anchors: rings[0], closed: true, ...(rings.length > 1 ? { rings: rings.slice(1) } : {}) })); n.anchors = op.pieces[0]; n.closed = false; delete n.rings; }
      for (const x of extra) if (x.rings === undefined) delete x.rings;
      f.list.splice(f.index + 1, 0, ...extra); followRefs(p, was, [n, ...extra]);
    },
    say: (op, doc) => { const p = pageOf(doc, op.page), n = find(p, op.id).node; return `${n.name} trimmed${n.closed && n.fill ? '; it is open now, so its fill is gone and its lines stay' : ''}`; },
    targets: (op) => [op.id],
  },
  fillet: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'path') throw new Error('Round a corner of a path. A rectangle takes its corner radius in its card.');
      const r = finite(op.radius, 'A rounding radius'); if (!Number.isInteger(op.index)) throw new Error('Pick a point of the path first.');
      return { op: 'fillet', page: op.page, id: op.id, index: op.index, radius: r, anchors: filletAt(f.node.anchors, f.node.closed, op.index, r) };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), n = find(p, op.id).node; newPoints(p, n, () => { n.anchors = op.anchors; }); },
    say: (op, doc) => `A corner of ${namesOf(pageOf(doc, op.page), [op.id])} rounded, ${formatLength(op.radius, doc.units, { withUnit: true })}`,
    targets: (op) => [op.id],
  },
  import_nodes: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page); parentOk(p, op.parent);
      if (!Array.isArray(op.nodes) || !op.nodes.length) throw new Error('There is nothing in that file that Draft can draw.');
      let count = 0, at = 0; const named = { ...ctx, name: namer(p) };
      // a file's layers: shapes as add_shape takes them, and frames and groups holding more ({ kind: 'frame' | 'group', name, children, x, y, w, h, fill })
      const one = (n, depth) => {
        if (++count > 50000) throw new Error('That file has more than 50,000 layers, which is more than one drawing should carry.');
        if (depth > 40) throw new Error('That file nests layers more than 40 deep.');
        const i = ++at;
        try {
          if (n && (n.kind === 'group' || n.kind === 'frame')) {
            const kids = Array.isArray(n.children) ? n.children.map((k) => one(k, depth + 1)).filter(Boolean) : [];
            const name = String(n.name ?? '').trim().slice(0, 80) || (n.kind === 'frame' ? 'Frame' : 'Group');
            if (n.kind === 'group') return kids.length ? { id: ctx.newId('gr'), type: 'group', name, ...(layerOk(n.layer) ? { layer: n.layer } : {}), ...(n.hidden ? { hidden: true } : {}), children: kids } : null;
            const w = finite(n.w, 'A frame width'), h = finite(n.h, 'A frame height'); if (!(w > 0 && h > 0)) throw new Error('A frame needs a width and a height above zero.');
            const f = { id: ctx.newId('f'), type: 'frame', name, x: finite(n.x, 'A frame position'), y: finite(n.y, 'A frame position'), w, h, children: kids };
            if (n.fill) f.fill = fillOk(n.fill); return f;
          }
          const c = OPS.defs.add_shape.clean({ ...n, op: 'add_shape', page: op.page, parent: undefined }, doc, named); const { op: _, page, parent, kind, ...rest } = c;
          for (const k of Object.keys(rest)) if (rest[k] === undefined) delete rest[k];
          if (kind === 'path' && Array.isArray(n.rings) && n.rings.length) rest.rings = n.rings.map(anchorsOk); else delete rest.rings;
          return { ...rest, type: kind };
        } catch (e) { if (/^(Layer|That file)/.test(e.message)) throw e; throw new Error(`Layer ${i} in the file${n && n.name ? ` (${String(n.name).slice(0, 40)})` : ''}: ${e.message}`); }
      };
      const shapes = op.nodes.map((n) => one(n, 0)).filter(Boolean); if (!shapes.length) throw new Error('There is nothing in that file that Draft can draw.');
      const name = String(op.name ?? '').trim().slice(0, 80) || 'Imported';
      return { op: 'import_nodes', page: op.page, parent: op.parent, id: ctx.newId('gr'), name, shapes, count, ...(layerOk(op.layer) ? { layer: op.layer } : {}) };
    },
    apply(doc, op) { const p = pageOf(doc, op.page); (op.parent ? find(p, op.parent).node.children : p.nodes).push({ id: op.id, type: 'group', name: op.name, ...(op.layer !== undefined ? { layer: op.layer } : {}), children: JSON.parse(JSON.stringify(op.shapes)) }); },
    say: (op) => { const all = [...walk(op.shapes)].map(({ node }) => node), of = (t) => all.filter((n) => n.type === t).length, frames = of('frame'), groups = op.shapes.filter((n) => n.layer).length, shapes = all.length - frames - of('group'), some = (n, one) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`; return `${op.name} brought in: ${frames ? `${some(frames, 'frame')}${shapes ? ` and ${some(shapes, 'shape')}` : ''}` : some(shapes, 'shape')}${groups && groups === op.shapes.length ? ` on ${some(groups, 'layer')}` : ''}`; },
  },
  set_layout_grids: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'frame') throw new Error('Layout grids belong to a frame.');
      const grids = gridsOk(op.grids);
      return { op: 'set_layout_grids', page: op.page, id: op.id, grids };
    },
    apply(doc, op) { const n = find(pageOf(doc, op.page), op.id).node; if (op.grids.length) n.grids = op.grids; else delete n.grids; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])}: ${op.grids.length ? op.grids.map((g) => (g.kind === 'square' ? `a ${formatLength(g.size, doc.units, { withUnit: true })} grid` : `${g.count} ${g.kind}`)).join(' and ') : 'no layout grid'}`,
    targets: (op) => [op.id],
  },
}, {
  copy: lightCopy, // no step writes into a layer's points, fill or stroke: it puts new ones in their place
  locked: (doc, id) => doc.pages.some((p) => p.guides.some((g) => g.id === id && g.locked) || isLocked(p, id)),
  label: (doc, id) => { for (const p of doc.pages) { const f = find(p, id); if (f) return f.node.name; } try { return guideWords(doc, guideOf(doc, id).guide); } catch (_) { return id; } },
});

/** Apply ops as `actor` ('person' from the UI). Returns { doc, steps, log } or throws an OpError with a plain message; `doc` is untouched. */
// Ops that move layers hold them where the step put them while the rest of the drawing settles round them.
const HOLDS = { move_nodes: (op) => op.ids, set_box: (op) => [op.id], set_boxes: (op) => op.boxes.map((b) => b.id), set_path: (op) => [op.id], set_text: (op) => [op.id], fillet: (op) => [op.id], turn_nodes: (op) => op.ids, mirror_nodes: (op) => op.ids, scale_nodes: (op) => op.ids };
const SIZES = { add_constraint: (op) => (op.value !== undefined ? op.id : null), set_constraint: (op) => (op.value !== undefined ? op.id : null) };
/**
 * After the steps: every page with constraints is solved again. Expressions are read with the current parameters, what the steps moved
 * holds still, and a page that cannot be solved refuses the whole change in words. Constraints on points that are gone are dropped.
 * A dimension that gets a new size grows away from what it was taken from first, so a plate keeps its corner; between a shape and one that
 * lies in it, it is the outer one that stays. Only when the rest of the drawing does not allow that may everything move a little.
 */
function settle(r) {
  const doc = r.doc, holds = new Map(), touched = new Set(), sized = new Set(), added = new Set(), asked = new Set();
  for (const st of r.steps) { const p = st.op.page; if (p) touched.add(p); if (st.op.op === 'set_param' || st.op.op === 'remove_param') for (const pg of doc.pages) touched.add(pg.id); if (st.op.op === 'add_constraint' && DIM_TYPES.includes(st.op.type) && !st.op.given && st.op.driving !== false) asked.add(st.op.id); if (st.op.op === 'add_constraint' && !DIM_TYPES.includes(st.op.type) && st.op.type !== 'fixed') added.add(st.op.id); for (const id of st.op.op === 'take_apart' ? st.op.dims || [] : []) asked.add(id); if (SIZES[st.op.op]) sized.add(SIZES[st.op.op](st.op)); const h = HOLDS[st.op.op]; if (h && p) { const set = holds.get(p) || new Set(); const pg = doc.pages.find((q) => q.id === p); for (const d of deep(pg, h(st.op))) set.add(d); holds.set(p, set); } }
  const dropped = [], said = []; // sizes that changed because the dimensions left no other way: never without a word
  for (const pg of doc.pages) {
    if (pg.constraints && !pg.constraints.length) delete pg.constraints; if (!touched.has(pg.id) || !pg.constraints) continue;
    const values = {};
    for (const c of pg.constraints) if (c.expr) { try { values[c.id] = exprValue(doc, c.type, c.expr, c.value); if (Math.abs(values[c.id] - c.value) > 1e-9) sized.add(c.id); c.value = values[c.id]; } catch (e) { throw new OpError(`${cap(constraintWords(pg, c, fmtOf(doc)))}: ${e.message}`, { index: r.steps.length - 1 }); } }
    const hold = holds.get(pg.id) || new Set(), pin = new Map(), geo = pageGeometry(pg, refsOf(pg));
    for (const c of pg.constraints) if (sized.has(c.id) && c.driving !== false && c.type === 'distance' && c.refs.every((x) => kindOfRef(geo, x))) { const [a, b] = c.refs.map((x) => boxOf(geo.owner[x])), r = c.refs[inside(a, b) && !inside(b, a) ? 1 : 0], q = geo.lines[r] ? geo.lines[r][0] : r, id = nodeOfRef(q); if (!hold.has(id) && !pin.has(id)) pin.set(id, q); }
    for (const c of pg.constraints) if (added.has(c.id)) for (const x of c.refs) { const n = geo.owner[x]; if (geo.lines[x] && n.type === 'path' && n.anchors.length > 2 && !hold.has(n.id) && !pin.has(n.id)) pin.set(n.id, geo.lines[x][0]); } // a side of an outline is set straight about its own first point, and the rest stays
    for (const c of pg.constraints) if (sized.has(c.id) && c.driving !== false && c.type === 'angle' && c.refs.every((x) => kindOfRef(geo, x))) { const [a, b] = c.refs.map((x) => geo.lines[x]), ends = a.flatMap((i) => b.map((j) => [i, j])).find(([i, j]) => Math.hypot(geo.points[i][0] - geo.points[j][0], geo.points[i][1] - geo.points[j][1]) < 1e-6); for (const q of ends || []) if (!hold.has(nodeOfRef(q)) && !pin.has(nodeOfRef(q))) pin.set(nodeOfRef(q), q); } // sides that meet turn about the corner they share
    const s = solvePage(pg, { hold, sizes: r.steps.some((st) => ['set_box', 'set_boxes', 'scale_nodes'].includes(st.op.op)), pin: new Set(pin.values()), values, fmt: fmtOf(doc) }); const turned = s.stale.filter((c) => c.turned); dropped.push(...s.stale.filter((c) => !c.turned)); said.push(...turnedWords(pg, turned, fmtOf(doc)), ...s.said);
    if (!s.ok) throw new OpError(`${s.words}${holds.get(pg.id) ? ' Change or delete the constraint first.' : ''}`, { index: r.steps.length - 1 });
    const over = asked.size ? pg.constraints.filter((c) => asked.has(c.id)).map((c) => c.id) : []; if (over.length) for (const id of settledBy(pg, over, values)) { const c = pg.constraints.find((k) => k.id === id); c.driving = false; said.push(`${cap(constraintWords(pg, c, fmtOf(doc)))} follows from the others, so it is reference only`); }
    const now = pageGeometry(pg, refsOf(pg)); for (const c of pg.constraints) if (c.driving === false && DIM_TYPES.includes(c.type) && c.refs.every((x) => kindOfRef(now, x))) c.value = measure(now, c); // what only shows a size shows the one there is now
    if (!pg.constraints.length) delete pg.constraints;
  }
  if (doc.exprUnits && !hasExpr(doc)) delete doc.exprUnits;
  if (dropped.length) { const one = dropped.length === 1, dims = dropped.filter((c) => DIM_TYPES.includes(c.type)).length; said.push(`${dropped.length} ${dims === dropped.length ? 'dimension' : 'constraint'}${one ? '' : 's'} on points that are gone ${one ? 'was' : 'were'} taken off`); }
  r.said = said; r.log.push(...said);
  return r;
}
/** Every layer, guide and page that did not change is the very same object afterwards, so that undo steps share them and what was worked out for a layer still holds. */
export const act = (doc, ops, actor = 'person') => { const r = settle(applyOps(OPS, doc, ops, { actor })); r.doc = reshare(doc, r.doc); return r; };
export function tryAct(doc, ops, actor = 'person') {
  try { return { ok: true, ...act(doc, ops, actor) }; }
  catch (e) { if (!(e instanceof OpError)) throw e; return { ok: false, doc, error: e.message, index: e.index, op: e.op }; }
}

/** The drawing as a file: stable key order, one guide per line. Layers are written once and remembered, as no step writes into one: saving a large drawing costs what changed. */
const written = new WeakMap();
export const toFile = (doc) => stringify(doc, { lines: ['guides', 'nodes'], memo: written }) + '\n';

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const nameOk = (v, base) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80) || base;
/**
 * Layers that did not come from this app's own steps (a file, the clipboard), checked in place: what a layer cannot be without is refused
 * in words, and anything else that is not what Draft writes is put right or left out, so that nothing odd reaches the screen or an export.
 */
export function cleanLayers(list, seen = new Set(), depth = 0) {
  if (depth > 60) throw new Error('layers are nested more than 60 deep');
  for (const node of list) {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string' || !['frame', 'group', ...KINDS].includes(node.type)) throw new Error(`layer ${String((node && node.id) ?? '?').slice(0, 40)} is not a frame, a group or a shape`);
    const bare = node.name === undefined || String(node.name).trim() === ''; node.name = nameOk(node.name, { frame: 'Frame', group: 'Group' }[node.type] || KIND_NAME[node.type]); const called = bare ? node.id.slice(0, 40) : node.name, bad = (what) => { throw new Error(what); };
    if (!/^[\w.-]{1,120}$/.test(node.id) || seen.has(node.id)) node.id = newId(node.type === 'group' ? 'gr' : node.type === 'frame' ? 'f' : 's'); seen.add(node.id);
    for (const k of ['hidden', 'locked']) { if (node[k]) node[k] = true; else delete node[k]; } if (node.tag !== undefined && !TAGS.includes(node.tag)) delete node.tag; if (node.layer !== undefined && !(node.type === 'group' && layerOk(node.layer))) delete node.layer;
    if (['frame', 'rect', 'ellipse', 'text'].includes(node.type) && !([node.x, node.y, node.w, node.h].every(Number.isFinite) && node.w > 0 && node.h > 0)) bad(`${node.type === 'frame' ? 'frame' : 'shape'} ${called} has no size`);
    if (node.type === 'path') { try { node.anchors = anchorsOk(node.anchors); if (node.rings !== undefined) { if (!Array.isArray(node.rings)) throw new Error(); node.rings = node.rings.map(anchorsOk); if (!node.rings.length) delete node.rings; } } catch (_) { bad(`path ${called} has no points`); } node.closed = !!node.closed; }
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || !(node.size >= 0.1 && node.size <= 2000)) bad(`text ${called} has no words or size`);
      if (!own(FONTS, node.font)) node.font = 'sans'; node.weight = node.weight === 700 ? 700 : 400; if (!['left', 'center', 'right'].includes(node.align)) node.align = 'left';
    }
    if (node.radius !== undefined && !(node.type === 'rect' && node.radius > 0 && Number.isFinite(node.radius))) delete node.radius;
    try {
      if (KINDS.includes(node.type)) { node.fill = node.fill == null ? null : fillOk(node.fill); node.stroke = node.stroke == null ? null : strokeOk(node.stroke); unfilled(node); }
      else if (node.type === 'frame') { if (node.fill == null) delete node.fill; else node.fill = fillOk(node.fill); delete node.stroke; }
      if (node.grids !== undefined) { if (node.type !== 'frame' || !Array.isArray(node.grids) || !node.grids.length) delete node.grids; else node.grids = gridsOk(node.grids); }
    } catch (e) { bad(`${called}: ${e.message}`); }
    if (node.preset !== undefined && !own(PRESET, node.preset)) delete node.preset;
    if (node.type === 'frame' || node.type === 'group') node.children = cleanLayers(Array.isArray(node.children) ? node.children : [], seen, depth + 1);
    else if (node.children !== undefined) bad(`shape ${called} has layers inside it`);
  }
  return list;
}
function cleanConstraints(list) {
  if (!Array.isArray(list) || !list.every((c) => c && typeof c.id === 'string' && CON_TYPES.includes(c.type) && Array.isArray(c.refs) && c.refs.every((r) => typeof r === 'string') && (!DIM_TYPES.includes(c.type) || Number.isFinite(c.value)))) throw new Error('the constraints cannot be read');
  return list.map((c) => { const o = { ...c }; if (o.expr !== undefined && typeof o.expr !== 'string') delete o.expr; if (o.refs.some(isRound) && DIM_TYPES.includes(o.type)) { o.driving = false; delete o.expr; } if (o.axis !== undefined && o.axis !== 'x' && o.axis !== 'y') delete o.axis; if (o.rays !== undefined && !(o.type === 'angle' && raysOk(o.rays))) delete o.rays; if (o.dim !== undefined) { if (o.dim && Number.isFinite(o.dim.off)) o.dim = { off: o.dim.off }; else delete o.dim; } return o; });
}

/** A drawing from a file, or an Error with a plain sentence. Missing pieces of an older or hand-made file are filled in. */
export function fromFile(text) {
  const d = readFile(text, FILE), bad = (what) => { throw new Error(stop(`This drawing is damaged: ${what}`)); }, sound = (f) => { try { return f(); } catch (e) { return bad(e.message); } };
  if (!Array.isArray(d.pages) || !d.pages.length) bad('it has no pages');
  if (!isUnit(d.units)) bad(`"${String(d.units).slice(0, 20)}" is not a unit`);
  d.name = nameOk(d.name, 'Untitled'); const seen = new Set();
  for (const p of d.pages) {
    if (!p || typeof p.id !== 'string') bad('a page has no id');
    p.name = nameOk(p.name, 'Page'); p.guides = Array.isArray(p.guides) ? p.guides : []; if (p.nodes !== undefined && !Array.isArray(p.nodes)) bad(`the layers on ${p.name} cannot be read`); p.nodes = sound(() => cleanLayers(p.nodes || [], seen));
    const all = indexOf(p); for (const g of p.guides) { if (!g || typeof g.id !== 'string' || (g.axis !== 'x' && g.axis !== 'y') || !Number.isFinite(g.pos)) bad(`guide ${String((g && g.id) ?? '?').slice(0, 40)} is not a guide`); if (g.frame !== undefined && !(all.get(g.frame) && all.get(g.frame).node.type === 'frame')) delete g.frame; }
    if (p.constraints !== undefined) { try { p.constraints = cleanConstraints(p.constraints); } catch (_) { bad(`the constraints on ${p.name} cannot be read`); } p.constraints = p.constraints.filter((c) => c.refs.every((r) => all.has(nodeOfRef(r)))); if (!p.constraints.length) delete p.constraints; }
  }
  const g = d.grid && typeof d.grid === 'object' ? d.grid : {}; d.grid = { ...GRID_DEFAULT };
  if (g.size >= 0.001 && g.size <= LIMIT) d.grid.size = g.size; if (Number.isInteger(g.every) && g.every >= 1 && g.every <= 100) d.grid.every = g.every; for (const k of ['show', 'snap']) if (typeof g[k] === 'boolean') d.grid[k] = g[k];
  if (d.params !== undefined && (!Array.isArray(d.params) || !d.params.every((q) => q && typeof q.name === 'string' && /^[A-Za-z_]\w{0,39}$/.test(q.name) && typeof q.expr === 'string'))) bad('its parameters are not a list of names and values');
  if (d.exprUnits !== undefined && (!isUnit(d.exprUnits) || d.exprUnits === d.units || !hasExpr(d))) delete d.exprUnits;
  if (d.exprUnits === undefined) { const u = writtenIn(d); if (u && u !== d.units) d.exprUnits = u; }
  return d;
}
/** A drawing from before `exprUnits` was kept may have changed its unit since its expressions were written. The sizes they came to say which unit it was. */
function writtenIn(d) {
  const fits = (c) => (u) => { try { return Math.abs(scopeOf({ units: u, params: d.params }).ev(c.expr) * UNITS[u] - c.value) < 1e-6 * Math.max(1, Math.abs(c.value)); } catch (_) { return false; } };
  for (const p of d.pages) for (const c of p.constraints || []) if (c.expr && c.type !== 'angle') { const ok = fits(c); if (ok(d.units)) return d.units; const u = Object.keys(UNITS).find(ok); if (u) return u; }
  return null;
}

/** What a reader found, without the layers Draft could not hold (no size, letters too small to draw): { nodes, left }, so that one bad item does not refuse a whole file. */
export function usable(nodes) {
  const doc = newDoc(), page = doc.pages[0].id, ctx = { newId: () => 'x', name: (base) => base }; let left = 0;
  const keep = (list) => list.map((n) => {
    if (n.kind === 'group' || n.kind === 'frame') { const children = keep(n.children || []); if (n.kind === 'group') return children.length ? { ...n, children } : null; if ([n.x, n.y, n.w, n.h].every((v) => Number.isFinite(v) && Math.abs(v) <= LIMIT) && n.w > 0 && n.h > 0) return { ...n, children }; left++; return children.length ? { kind: 'group', name: n.name, children } : null; }
    try { OPS.defs.add_shape.clean({ ...n, op: 'add_shape', page, parent: undefined }, doc, ctx); (n.rings || []).forEach(anchorsOk); return n; } catch (_) { left++; return null; }
  }).filter(Boolean);
  return { nodes: keep(nodes), left };
}
