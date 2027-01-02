// DXF in and out, for drafting and CAD tools (AutoCAD, LibreCAD, laser and CNC software). Out: ASCII DXF R12, the version every reader
// takes, in millimetres with y pointing up as DXF expects; lines, polylines whose arcs stay true arcs, circles and text, any other curve cut
// into straight pieces that stay within 0.01 mm of it. Groups that came from a layer go back to it, other named groups are layers of their own, a
// frame's contents are on a layer named after it, its outline on FRAME and dimensions on DIMENSIONS, so each can be switched off on its own.
// Colours are the nearest of CAD's 255, dashes are line types, and what a frame cuts off is cut off. In: LINE, LWPOLYLINE and POLYLINE
// (bulges become true arcs), CIRCLE, ARC, ELLIPSE, SPLINE, SOLID, TEXT and MTEXT, blocks wherever they are placed, in any unit, mirrored
// parts included, with a group for each layer; whatever else is in the file is counted in the notes. No DOM.
import { smoothStroke, asPath, dashOf, lineKind } from './shapes.js';
import { edgesOf, ringsOf, breaks, at, within, circleIn } from './curves.js';
import { textWidth } from './pdf-fonts.js';
import { walk } from './scene.js';
import { arcToCubics } from './svg.js';
import { DIM_LAYER } from './dims.js';

const f6 = (v) => (Math.round(v * 1e6) / 1e6 + 0).toString();
const pair = (code, v) => `${code}\n${v}\n`;
/** How far a curve cut into straight pieces may stray, in mm. */
export const CURVE_TOLERANCE = 0.01;
const FRAME_LAYER = 'FRAME';
/** Where the first baseline sits below the top of a text box, and the height of a capital, both in sizes. */
const BASE = 0.925, CAP = 0.7;
const INK = '#1e2328';

// ───────── out
/** An outline as vertices [x, y, bulge], y up: straight sides and circular arcs as they are, any other curve in short pieces. */
function vertices(edges, closed) {
  const out = [], put = (p, b = 0) => out.push([p[0], -p[1], b]);
  for (const e of edges) { if (e.k === 'l') put(e.p); else if (e.k === 'a') put(e.p, -Math.tan(e.s / 4)); else for (const t of breaks(e, CURVE_TOLERANCE).slice(0, -1)) put(at(e, t)); }
  if (!closed && edges.length) put(edges.at(-1).q); return out;
}
/** The number in CAD's index of colours nearest to a colour; near-black and white are 7, which is black on paper and white on a dark screen. */
const nearest = new Map();
export function colourIndex(hex) {
  const key = String(hex).toLowerCase(); if (nearest.has(key)) return nearest.get(key); const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), [r, g, b] = rgb(key); let best = 7, d = Math.max(r, g, b) < 64 && Math.max(r, g, b) - Math.min(r, g, b) < 24 ? 0 : Infinity;
  if (d && Math.min(r, g, b) > 250) d = 0; for (let i = 1; i < 255 && d; i++) { const c = indexColour(i); if (!c) continue; const [x, y, z] = rgb(c), e = 2 * (x - r) ** 2 + 4 * (y - g) ** 2 + 3 * (z - b) ** 2; if (e < d) { d = e; best = i; } } nearest.set(key, best); return best;
}
/** Text as R12 writes it: %%d, %%c and %%p for the degree, diameter and plus-minus signs, and \U+ for any other letter outside ASCII. */
const dxfText = (s) => String(s).replace(/%%/g, '%%37%%37').replace(/[\r\n\t]/g, ' ').replace(/°/g, '%%d').replace(/[⌀∅]/g, '%%c').replace(/±/g, '%%p').replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

/** Draft layers as DXF R12 text; y is flipped (DXF y points up). What a DXF cannot hold is said in words, pushed onto `notes`. */
export function toDXF(nodes, { name = 'Alloy Draft', notes = [] } = {}) {
  let e = '', past = 0, fills = 0; const layers = new Map([['0', new Map()]]), types = new Map();
  const names = new Map([['0', '0']]), other = [], on = (raw) => { // R12 takes 31 plain letters for a layer: two names that would come out the same are told apart
    const was = String(raw); if (names.has(was)) return names.get(was); const plain = was.replace(/[<>/\\":;?*|=,\s]+/g, '_'), base = plain.replace(/[^\x21-\x7e]/g, '_'), word = /[a-z0-9]/i.test(base) ? base : 'LAYER', taken = new Set([...layers.keys()].map((k) => k.toUpperCase())); let l = word.slice(0, 31), n = 2;
    while (taken.has(l.toUpperCase())) { const end = `-${n++}`; l = word.slice(0, 31 - end.length) + end; } if (l !== plain) other.push(`${was} is ${l}`); names.set(was, l); layers.set(l, new Map()); return l;
  };
  const ink = (layer, hex) => { const c = colourIndex(hex), m = layers.get(layer); m.set(c, (m.get(c) || 0) + 1); return pair(62, c); };
  /** The line type of a stroke, named once for each pattern. */
  const typed = (st) => { const kind = lineKind(st); if (kind === 'solid') return ''; const key = st.dash.map(f6).join(); if (!types.has(key)) { const base = { dashed: 'DASHED', centre: 'CENTER' }[kind] || 'DASH', used = [...types.values()].map((t) => t.name); let n = 1; while (used.includes(n > 1 ? `${base}${n}` : base)) n++; types.set(key, { name: n > 1 ? `${base}${n}` : base, dash: st.dash.length % 2 ? [...st.dash, ...st.dash] : st.dash }); } return pair(6, types.get(key).name); };
  const poly = (edges, closed, layer, look) => { const v = vertices(edges, closed); if (v.length < 2) return; e += pair(0, 'POLYLINE') + pair(8, layer) + look + pair(66, 1) + pair(10, 0) + pair(20, 0) + pair(30, 0) + pair(70, (closed ? 1 : 0) + (look.startsWith('6\n') ? 128 : 0)); for (const [x, y, b] of v) e += pair(0, 'VERTEX') + pair(8, layer) + pair(10, f6(x)) + pair(20, f6(y)) + pair(30, 0) + (b ? pair(42, f6(b)) : ''); e += pair(0, 'SEQEND') + pair(8, layer); };
  const shape = (n, layer, clip) => {
    const look = (n.stroke ? typed(n.stroke) : '') + ink(layer, n.stroke ? n.stroke.color : n.fill ? n.fill.color : INK), closed = n.type !== 'path' || n.closed, rings = n.type === 'path' && !n.closed ? [edgesOf(n.anchors, false)] : ringsOf(n); if (n.fill && closed) fills++;
    const parts = rings.map((r) => (clip ? within(r, closed, clip) : null)); // a frame shows only what is inside it, and so does the file
    rings.forEach((r, i) => { const o = parts[i] === null && closed && circleIn(r); if (o) e += pair(0, 'CIRCLE') + pair(8, layer) + look + pair(10, f6(o.c[0])) + pair(20, f6(-o.c[1])) + pair(30, 0) + pair(40, f6(o.r)); else if (parts[i] === null) poly(r, closed, layer, look); else for (const run of parts[i]) poly(run, false, layer, look); });
  };
  const go = (list, layer, clip, top) => {
    for (const n of list) {
      if (n.hidden) continue;
      if (n.type === 'group') { go(n.children || [], n.layer ? on(n.layer) : top && ![...walk(n.children)].some(({ node }) => node.layer) ? on(n.name) : layer, clip, false); continue; }
      if (n.type === 'frame') { const own = { x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h }, l = on(FRAME_LAYER); shape({ ...n, type: 'frame', stroke: null, fill: null }, l, clip); go(n.children || [], on(n.name), clip ? { x0: Math.max(clip.x0, own.x0), y0: Math.max(clip.y0, own.y0), x1: Math.min(clip.x1, own.x1), y1: Math.min(clip.y1, own.y1) } : own, top); continue; }
      if (n.type !== 'text') { shape(n, layer, clip); continue; }
      const how = { left: 0, center: 1, right: 2 }[n.align] || 0, x = how === 1 ? n.x + n.w / 2 : how === 2 ? n.x + n.w : n.x;
      if (clip) { if (n.x > clip.x1 || n.x + n.w < clip.x0 || n.y > clip.y1 || n.y + n.h < clip.y0) continue; if (n.x < clip.x0 - 0.01 || n.x + n.w > clip.x1 + 0.01 || n.y < clip.y0 - 0.01 || n.y + n.h > clip.y1 + 0.01) past++; }
      String(n.text).split('\n').forEach((line, i) => { if (!line.trim()) return; const y = f6(-(n.y + (i * 1.25 + BASE) * n.size)); e += pair(0, 'TEXT') + pair(8, layer) + ink(layer, n.fill ? n.fill.color : INK) + pair(10, f6(x)) + pair(20, y) + pair(30, 0) + pair(40, f6(n.size * CAP)) + pair(1, dxfText(line)) + (how ? pair(72, how) + pair(11, f6(x)) + pair(21, y) + pair(31, 0) : ''); });
    }
  };
  go(nodes, '0', null, true); if (other.length) notes.push(`layer names that DXF cannot hold: ${other.slice(0, 4).join(', ')}${other.length > 4 ? ` and ${other.length - 4} more` : ''}`); if (past) notes.push(`${past} × words that reach past their frame, written whole`); if (fills) notes.push('A DXF holds lines: fills and line widths are left out');
  const aside = [layers.has(DIM_LAYER) && `dimensions are on the layer ${DIM_LAYER}`, layers.has(FRAME_LAYER) && `frame outlines are on the layer ${FRAME_LAYER}`].filter(Boolean); if (aside.length) notes.push(aside.join(' and ').replace(/^./, (c) => c.toUpperCase()));
  const most = (m) => [...m].reduce((a, c) => (c[1] > a[1] ? c : a), [7, 0])[0], head = pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1009') + pair(9, '$INSUNITS') + pair(70, 4) + pair(9, '$MEASUREMENT') + pair(70, 1) + pair(0, 'ENDSEC');
  const ltype = ({ name: t, dash }) => pair(0, 'LTYPE') + pair(2, t) + pair(70, 0) + pair(3, t[0] + t.slice(1).toLowerCase()) + pair(72, 65) + pair(73, dash.length) + pair(40, f6(dash.reduce((a, b) => a + b, 0))) + dash.map((v, i) => pair(49, f6(i % 2 ? -v : v))).join('');
  const tables = pair(0, 'SECTION') + pair(2, 'TABLES') + pair(0, 'TABLE') + pair(2, 'LTYPE') + pair(70, 1 + types.size) + pair(0, 'LTYPE') + pair(2, 'CONTINUOUS') + pair(70, 0) + pair(3, 'Solid line') + pair(72, 65) + pair(73, 0) + pair(40, 0) + [...types.values()].map(ltype).join('') + pair(0, 'ENDTAB')
    + pair(0, 'TABLE') + pair(2, 'LAYER') + pair(70, layers.size) + [...layers].map(([l, m]) => pair(0, 'LAYER') + pair(2, l) + pair(70, 0) + pair(62, most(m)) + pair(6, 'CONTINUOUS')).join('') + pair(0, 'ENDTAB') + pair(0, 'ENDSEC');
  return `999\n${name.replace(/[\r\n]/g, ' ')}\n` + head + tables + pair(0, 'SECTION') + pair(2, 'ENTITIES') + e + pair(0, 'ENDSEC') + pair(0, 'EOF');
}

// ───────── in
/** Group-code pairs [[code, value], ...] from DXF text. */
function pairs(text) { const l = String(text).replace(/\r\n?/g, '\n').split('\n'), out = []; for (let i = 0; i + 1 < l.length; i += 2) out.push([parseInt(l[i].trim(), 10), l[i + 1].trim()]); return out; }
/** Millimetres in one drawing unit, by the number DXF gives the unit ($INSUNITS). */
const UNIT_MM = { 1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 7: 1e6, 8: 25.4e-6, 9: 0.0254, 10: 914.4, 11: 1e-7, 12: 1e-6, 13: 1e-3, 14: 100, 15: 1e4, 16: 1e5, 21: 1200000 / 3937, 22: 100000 / 3937, 23: 3600000 / 3937, 24: (5280 * 1200000) / 3937 };
/** A colour by its number in AutoCAD's index, or null for the ones that follow the paper (black on white, white on black). */
function indexColour(n) {
  if (n >= 1 && n <= 6) return ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff'][n - 1]; if (n === 8) return '#808080'; if (n === 9) return '#c0c0c0'; const two = (v) => Math.round(v).toString(16).padStart(2, '0');
  if (n >= 250 && n <= 255) { const v = two([51, 91, 132, 173, 214, 255][n - 250]); return n === 255 ? null : `#${v}${v}${v}`; } if (!(n >= 10 && n < 250)) return null;
  const h = (Math.floor(n / 10) - 1) / 4, top = [255, 165, 127, 76, 38][Math.floor((n % 10) / 2)], low = n % 2 ? top / 2 : 0, f = (k) => { const t = (k + h) % 6, u = t < 1 ? t : t < 3 ? 1 : t < 4 ? 4 - t : 0; return two(low + (top - low) * u); }; return '#' + f(2) + f(0) + f(4);
}
/** A polyline vertex list with bulges [{ x, y, b }] (y already flipped) as anchors: a bulge is a circular arc between two points. */
function bulgePath(v, closed) {
  const out = [{ x: v[0].x, y: v[0].y }], n = v.length, last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = v[i], b = v[(i + 1) % n], bulge = a.b || 0;
    if (Math.abs(bulge) < 1e-12 || (a.x === b.x && a.y === b.y)) { if (i + 1 < n) out.push({ x: b.x, y: b.y }); continue; }
    const theta = 4 * Math.atan(Math.abs(bulge)), chord = Math.hypot(b.x - a.x, b.y - a.y), r = chord / (2 * Math.sin(theta / 2));
    const cubics = arcToCubics(a.x, a.y, r, r, 0, theta > Math.PI ? 1 : 0, bulge > 0 ? 1 : 0, b.x, b.y); // y is flipped, so a counterclockwise DXF bulge sweeps the other way here
    for (const c of cubics) { const p = out.at(-1); p.ox = c[0]; p.oy = c[1]; out.push({ x: c[4], y: c[5], ix: c[2], iy: c[3] }); }
    if (closed && i === n - 1) { const z = out.pop(); out[0].ix = z.ix; out[0].iy = z.iy; }
  }
  return out;
}
/** Cubic pieces [[p0, c1, c2, p1], ...] joined into anchors; `closed` folds the last point onto the first. */
function joined(pieces, closed) {
  const out = [{ x: pieces[0][0][0], y: pieces[0][0][1] }];
  for (const [, c1, c2, p] of pieces) { const a = out.at(-1); a.ox = c1[0]; a.oy = c1[1]; out.push({ x: p[0], y: p[1], ix: c2[0], iy: c2[1] }); }
  if (closed && out.length > 2) { const z = out.pop(); out[0].ix = z.ix; out[0].iy = z.iy; } return out;
}
/** Part of an ellipse with centre c and the two half axes M and N, from angle t0 to t1, in pieces of a quarter turn at most. */
function ellipsePieces(c, M, N, t0, t1) {
  const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-9)), dt = (t1 - t0) / n, k = (4 / 3) * Math.tan(dt / 4), at = (t) => [c[0] + M[0] * Math.cos(t) + N[0] * Math.sin(t), c[1] + M[1] * Math.cos(t) + N[1] * Math.sin(t)], d = (t) => [-M[0] * Math.sin(t) + N[0] * Math.cos(t), -M[1] * Math.sin(t) + N[1] * Math.cos(t)];
  return Array.from({ length: n }, (_, i) => { const a = t0 + i * dt, b = a + dt, p = at(a), q = at(b), da = d(a), db = d(b); return [p, [p[0] + k * da[0], p[1] + k * da[1]], [q[0] - k * db[0], q[1] - k * db[1]], q]; });
}
/**
 * A B-spline as cubic pieces. Knots are inserted until every stretch stands on its own control points; stretches of degree 3 or less without
 * weights are then cubics as they are, any other is cut finely and passed through smoothly. Null when the numbers do not make a spline.
 */
export function splinePieces(degree, knots, control, weights = null) {
  const p = degree; let U = [...knots], P = control.map(([x, y], i) => { const w = weights && weights[i] > 0 ? weights[i] : 1; return [x * w, y * w, w]; });
  if (!(p >= 1 && p <= 10) || P.length <= p || U.length !== P.length + p + 1 || U.some((v, i) => !Number.isFinite(v) || (i && v < U[i - 1]))) return null;
  const lo = U[p], hi = U[P.length]; if (!(hi > lo)) return null;
  const insert = (u) => { let k = U.findLastIndex((v) => v <= u); if (u === hi) k = U.findIndex((v) => v >= hi) - 1; const Q = []; for (let i = 0; i <= P.length; i++) { if (i <= k - p) Q.push(P[i]); else if (i > k) Q.push(P[i - 1]); else { const d = U[i + p] - U[i], a = d > 0 ? (u - U[i]) / d : 0; Q.push(P[i].map((v, j) => a * v + (1 - a) * P[i - 1][j])); } } P = Q; U = [...U.slice(0, k + 1), u, ...U.slice(k + 1)]; };
  for (const u of new Set(U.filter((v) => v >= lo && v <= hi))) for (let m = U.filter((v) => v === u).length; m < p; m++) insert(u);
  const flat = P.every((q) => Math.abs(q[2] - P[0][2]) < 1e-12), at = ([x, y, w]) => [x / w, y / w], lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), out = [];
  for (let k = p; k + 1 < U.length; k++) {
    if (!(U[k + 1] > U[k]) || U[k] < lo || U[k + 1] > hi) continue; const B = P.slice(k - p, k + 1); if (B.length !== p + 1) continue;
    if (flat && p <= 3) { const b = B.map(at); out.push(p === 3 ? b : p === 2 ? [b[0], lerp(b[0], b[1], 2 / 3), lerp(b[2], b[1], 2 / 3), b[2]] : [b[0], b[0], b[1], b[1]]); continue; }
    const point = (t) => { let q = B; while (q.length > 1) q = q.slice(1).map((v, i) => lerp(q[i], v, t)); return at(q[0]); }, m = 16, pts = Array.from({ length: m + 1 }, (_, i) => point(i / m)), h = 1e-4, slope = (t) => { const a = point(Math.max(0, t - h)), b = point(Math.min(1, t + h)), d = Math.min(1, t + h) - Math.max(0, t - h); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
    for (let i = 0; i < m; i++) { const a = slope(i / m), b = slope((i + 1) / m), s = 1 / (3 * m); out.push([pts[i], [pts[i][0] + a[0] * s, pts[i][1] + a[1] * s], [pts[i + 1][0] - b[0] * s, pts[i + 1][1] - b[1] * s], pts[i + 1]]); }
  }
  return out.length ? out : null;
}
/** One number over another in a line of words: 1/4, or + 0.1 / - 0.2 for a tolerance. Right after a digit it stands apart, so that 2 and 1/4 are not read as 21/4. */
function stacked(s, close) {
  const [a, b] = s.split('^').map((v) => v.trim()); if (b === undefined) return (close ? ' ' : '') + s.replace(/#/g, '/').trim();
  return a && b ? `${close ? ' ' : ''}${a} / ${b}` : (close ? (a ? '^' : ' ') : '') + (a || b);
}
/** What a TEXT or MTEXT says, without its codes. */
function wordsOf(raw, rich) {
  let t = String(raw).replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  if (rich) t = t.replace(/\\\\/g, '\u0001').replace(/\\([{}])/g, (_, b) => (b === '{' ? '\u0002' : '\u0003')).replace(/\\[PX]/g, '\n').replace(/\\~/g, ' ').replace(/\\S([^;]*);/g, (_, s) => `\u0004${s.replace(/[\u0001-\u0003]/g, '')}\u0005`).replace(/\\[LlOoKk]/g, '').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/(\d?)([ \n]?)\u0004([^\u0005]*)\u0005/g, (_, d, gap, s) => d + gap + stacked(s, d && !gap)).replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
  return t.replace(/%%37/g, '\u0001').replace(/%%([dcpuok])/gi, (_, c) => ({ d: '°', c: '⌀', p: '±' }[c.toLowerCase()] || '')).replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(Number(n))).replace(/%%%/g, '%').replace(/\u0001/g, '%').trim();
}

// A block is placed by a map of the plane, [a, b, c, d, e, f], x' = a x + c y + e and y' = b x + d y + f
const MORE = { 'HATCH': 'hatched areas', 'LEADER': 'leaders', 'MULTILEADER': 'leaders', 'MLEADER': 'leaders', '3DSOLID': '3D bodies', 'BODY': '3D bodies', 'REGION': '3D bodies', '3DFACE': '3D faces', 'MESH': '3D meshes', 'IMAGE': 'pictures', 'WIPEOUT': 'blanked areas', 'XLINE': 'endless construction lines', 'RAY': 'endless construction lines', 'OLE2FRAME': 'embedded documents', 'ACAD_TABLE': 'tables', 'MLINE': 'double lines', 'TOLERANCE': 'tolerance frames', 'SHAPE': 'shapes from a font' };
const QUIET = new Set(['POINT', 'VIEWPORT', 'ATTDEF', 'SEQEND', 'VERTEX', 'ENDBLK', 'BLOCK']), MOST = 50000;
/** What a line type of a CAD file draws: a kind of line Draft has, or a solid one. */
const lineOf = (v) => (/^(hidden|dash(ed)?\d*$|dash|iso02|jis_02|acad_iso02|acad_iso03)/i.test(v) && !/dashdot|divide/i.test(v) ? 'dashed' : /cent(er|re)|dashdot|chain|phantom|divide|iso04|iso10|iso08/i.test(v) ? 'centre' : 'solid');

/**
 * Shapes from DXF text: { nodes, notes, layer?, unitless? }, as add_shape inputs in millimetres, y down; a file with more than one layer gives a group for
 * each, a file with one says which it is. Blocks are opened where they are placed, however deep, and dimensions are drawn as the file pictures them.
 * A file that names no unit is read in `unit`, or else in inches when it says it is drawn for inch paper, and in millimetres when it says nothing; `unitless` is the one it was.
 */
export function fromDXF(text, { unit = null } = {}) {
  const P = pairs(text), notes = new Map(), note = (s, n = 1) => notes.set(s, (notes.get(s) || 0) + n), found = [], head = (name) => { const k = P.findIndex((p) => p[0] === 9 && p[1] === name); return k >= 0 && P[k + 1] ? parseInt(P[k + 1][1], 10) : NaN; }, plain = [];
  const section = (name) => P.findIndex((p, k) => p[0] === 2 && p[1] === name && P[k - 1] && P[k - 1][1] === 'SECTION'), first = section('ENTITIES'); if (first < 0) throw new Error('This DXF file has no drawing in it (no ENTITIES section).');
  const code = head('$INSUNITS'), bare = !(code in UNIT_MM) && head('$MEASUREMENT') !== 1, as = bare ? unit || (head('$MEASUREMENT') === 0 ? 'in' : 'mm') : null, scale = bare ? (as === 'in' ? 25.4 : 1) : UNIT_MM[code] ?? 1; if (bare) plain.push(`the file names no unit, so its numbers were read as ${as === 'in' ? 'inches' : 'millimetres'}`);
  const layers = new Map(); for (let k = 0; k < P.length; k++) if (P[k][0] === 0 && P[k][1] === 'LAYER') { const l = { colour: 7, off: false, line: 'solid', width: 0 }; let name = '0'; for (let j = k + 1; j < P.length && P[j][0] !== 0; j++) { const [c, v] = P[j]; if (c === 2) name = v; else if (c === 62) { l.colour = Math.abs(parseInt(v, 10)) || 7; if (parseInt(v, 10) < 0) l.off = true; } else if (c === 70 && parseInt(v, 10) & 1) l.off = true; else if (c === 6) l.line = lineOf(v); else if (c === 370) l.width = parseInt(v, 10) / 100; } layers.set(name, l); }
  const get = (e, c, d) => { const p = e.g.find((q) => q[0] === c); return p ? p[1] : d; }, num = (e, c, d = 0) => { const v = parseFloat(get(e, c, d)); return Number.isFinite(v) ? v : 0; }, flag = (e, bit) => (parseInt(get(e, 70, 0), 10) & bit) !== 0;
  /** The items from place i to the end of their section or block, each with the vertices or the texts that belong to it; and the place after them. */
  const items = (i, end) => {
    const out = []; while (i < P.length) { if (P[i][0] !== 0) { i++; continue; } const type = P[i][1]; if (type === end || type === 'ENDSEC') break; const e = { type, g: [], own: [] }; i++; while (i < P.length && P[i][0] !== 0) e.g.push(P[i++]);
      const last = out.at(-1); if (last && ((last.type === 'POLYLINE' && type === 'VERTEX') || (last.type === 'INSERT' && type === 'ATTRIB'))) last.own.push(e); else out.push(e); } return [out, i];
  };
  const blocks = new Map(), from = section('BLOCKS'); if (from >= 0) for (let i = from + 1; i < P.length && P[i][1] !== 'ENDSEC';) { if (P[i][0] !== 0 || P[i][1] !== 'BLOCK') { i++; continue; } const b = { g: [] }; i++; while (i < P.length && P[i][0] !== 0) b.g.push(P[i++]); const [list, next] = items(i, 'ENDBLK'); i = next + 1; blocks.set(get(b, 2, ''), { at: [num(b, 10) * scale, -num(b, 20) * scale], list }); }

  /** One item, placed by `M` (null when it stands where it says), with what the block it is in passes on: { layer, colour, line, width, paper }. */
  const draw = (e, M, by, depth) => {
    if (parseInt(get(e, 60, 0), 10) === 1) { note(e.type === 'INSERT' ? 'hidden blocks, left out' : 'hidden shapes, left out'); return; } // the other states of a block that has several are in the file too, each on top of the last
    const t = e.type, named = get(e, 8, '0') || '0', layer = named === '0' && by.layer ? by.layer : named, own = layers.get(layer) || { colour: 7, line: 'solid', width: 0 }, nz = num(e, 230, 1), flat = Math.abs(num(e, 210)) < 1e-6 && Math.abs(num(e, 220)) < 1e-6, paper = by.paper || get(e, 67) === '1';
    // flat shapes are written in their own plane: one that faces down (a mirrored part) has its x the other way round and its arcs reversed
    const back = flat && nz < 0, sx = back && ['CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'TEXT', 'ATTRIB', 'INSERT', 'SOLID', 'TRACE'].includes(t) ? -1 : 1, X = (v) => sx * v * scale + 0, Y = (v) => 0 - v * scale + 0;
    const ci = parseInt(get(e, 62, 256), 10), rgb = get(e, 420), colour = rgb !== undefined ? '#' + (parseInt(rgb, 10) & 0xffffff).toString(16).padStart(6, '0') : ci === 0 ? by.colour || INK : indexColour(ci === 256 ? own.colour : Math.abs(ci)) || INK;
    const lt = get(e, 6, 'BYLAYER'), kind = /^bylayer$/i.test(lt) ? own.line : /^byblock$/i.test(lt) ? by.line || 'solid' : lineOf(lt), lw = parseInt(get(e, 370, -1), 10), width = lw > 0 ? lw / 100 : lw === -2 && by.width ? by.width : own.width > 0 ? own.width : 0.25, dash = dashOf(kind, width);
    const put = (n, wide = 0) => { if (found.length >= MOST) throw new Error(`That file draws more than ${MOST.toLocaleString('en')} shapes once its blocks are opened, which is more than one drawing should carry.`); found.push({ layer, paper, n: placed(n.kind === 'text' || n.fill ? n : { ...n, stroke: wide > 0 ? { color: colour, width: Math.min(1000, wide * (M ? Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) : 1)), opacity: 1, cap: 'butt', join: 'miter' } : { color: colour, width, opacity: 1, cap: 'round', join: 'round', ...(dash ? { dash } : {}) } }, M, note) }); };
    /** A line through vertices; one that ends where it starts is a closed outline, whether or not the file says so. */
    const outline = (v, closed, widths) => {
      const a = v[0], z = v.at(-1); if (v.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-3) { closed = true; v.pop(); } if (v.length < 2) return;
      const wide = widths.every((w) => Math.abs(w - widths[0]) < 1e-9) ? (widths[0] || 0) * scale : 0; if (!wide && widths.some((w) => w > 0)) note('lines whose width changes, drawn thin'); put({ kind: 'path', anchors: bulgePath(v, closed), closed }, wide);
    };
    if (!flat && ['CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'TEXT', 'ELLIPSE', 'INSERT', 'SOLID', 'TRACE'].includes(t)) { note('shapes that do not lie flat, left out'); return; }
    if (t === 'INSERT' || t === 'DIMENSION') {
      const b = blocks.get(get(e, 2, '')); if (!b) { note(t === 'INSERT' ? 'blocks that are kept in another file' : 'dimensions without a picture in the file'); return; } if (depth > 16) { note('blocks nested too deep'); return; }
      const pass = { layer, colour, line: kind, width, paper }; if (t === 'DIMENSION') { for (const k of b.list) draw(k, M, pass, depth + 1); return; }
      const a = (-num(e, 50) * Math.PI) / 180, [kx, ky] = [num(e, 41, 1) || 1, num(e, 42, 1) || 1], cos = Math.cos(a), sin = Math.sin(a), cols = Math.max(1, parseInt(get(e, 70, 1), 10) || 1), rows = Math.max(1, parseInt(get(e, 71, 1), 10) || 1), gx = num(e, 44) * scale, gy = num(e, 45) * scale; if (cols * rows > MOST) { note('blocks repeated too often'); return; }
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const ox = c * gx, oy = -r * gy, px = num(e, 10) * scale + cos * ox - sin * oy, py = Y(num(e, 20)) + sin * ox + cos * oy, m = mul([cos * kx, sin * kx, -sin * ky, cos * ky, px, py], [1, 0, 0, 1, -b.at[0], -b.at[1]]), mine = sx < 0 ? mul([-1, 0, 0, 1, 0, 0], m) : m; for (const k of b.list) draw(k, M ? mul(M, mine) : mine, pass, depth + 1); }
      for (const k of e.own) if (!flag(k, 1)) draw(k, M, pass, depth + 1);
    } else if (t === 'LINE') put({ kind: 'path', anchors: [{ x: X(num(e, 10)), y: Y(num(e, 20)) }, { x: X(num(e, 11)), y: Y(num(e, 21)) }], closed: false });
    else if (t === 'LWPOLYLINE') {
      const v = []; for (const [c, val] of e.g) { if (c === 10) v.push({ x: X(parseFloat(val)), y: 0, b: 0 }); else if (c === 20 && v.length) v.at(-1).y = Y(parseFloat(val)); else if (c === 42 && v.length) v.at(-1).b = -sx * parseFloat(val); }
      const w = e.g.filter((q) => q[0] === 40 || q[0] === 41).map((q) => parseFloat(q[1])); outline(v, flag(e, 1), w.length ? w : [num(e, 43)]);
    } else if (t === 'POLYLINE') {
      const v = e.own.filter((q) => !flag(q, 16)).map((q) => ({ x: X(num(q, 10)), y: Y(num(q, 20)), b: -sx * num(q, 42) }));
      if (flag(e, 16) || flag(e, 64)) note('3D meshes'); else { const w = e.own.flatMap((q) => [num(q, 40, num(e, 40)), num(q, 41, num(e, 41))]); outline(v, flag(e, 1), w); }
    } else if (t === 'SOLID' || t === 'TRACE') { const v = [[10, 20], [11, 21], [13, 23], [12, 22]].filter(([c]) => get(e, c) !== undefined).map(([c, d]) => ({ x: X(num(e, c)), y: Y(num(e, d)) })).filter((p, i, l) => !l.slice(0, i).some((q) => q.x === p.x && q.y === p.y)); if (v.length > 2) put({ kind: 'path', anchors: v, closed: true, fill: { color: colour, opacity: 1 }, stroke: null }); }
    else if (t === 'CIRCLE') { const r = num(e, 40) * scale, cx = X(num(e, 10)), cy = Y(num(e, 20)); if (r > 0) put({ kind: 'ellipse', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r }); }
    else if (t === 'ARC') {
      const r = num(e, 40) * scale, c = [X(num(e, 10)), Y(num(e, 20))]; let a0 = (num(e, 50) * Math.PI) / 180, a1 = (num(e, 51) * Math.PI) / 180; if (a1 <= a0) a1 += 2 * Math.PI;
      if (r > 0) put({ kind: 'path', anchors: joined(ellipsePieces(c, [sx * r, 0], [0, -r], a0, a1), false), closed: false });
    } else if (t === 'ELLIPSE') {
      const c = [X(num(e, 10)), Y(num(e, 20))], A = [num(e, 11) * scale, -num(e, 21) * scale], ratio = num(e, 40, 1), N = (back ? [-1, -1] : [1, 1]).map((s, k) => s * ratio * (k ? -A[0] : A[1])), t0 = num(e, 41, 0); let t1 = num(e, 42, 2 * Math.PI); while (t1 <= t0 + 1e-12) t1 += 2 * Math.PI;
      const full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-6, level = Math.abs(A[1]) < 1e-9, upright = Math.abs(A[0]) < 1e-9; if (!(Math.hypot(...A) > 0 && ratio > 0)) return;
      if (full && (level || upright)) { const rx = level ? Math.abs(A[0]) : Math.abs(N[0]), ry = level ? Math.abs(N[1]) : Math.abs(A[1]); put({ kind: 'ellipse', x: c[0] - rx, y: c[1] - ry, w: 2 * rx, h: 2 * ry }); } else put({ kind: 'path', anchors: joined(ellipsePieces(c, A, N, t0, t1), full), closed: full });
    } else if (t === 'SPLINE') {
      const list = (cx, cy) => { const o = []; for (const [c, v] of e.g) { if (c === cx) o.push([X(parseFloat(v)), 0]); else if (c === cy && o.length) o.at(-1)[1] = Y(parseFloat(v)); } return o; }, nums = (c) => e.g.filter((q) => q[0] === c).map((q) => parseFloat(q[1]));
      const ctl = list(10, 20), fit = list(11, 21), w = nums(41), pieces = ctl.length ? splinePieces(parseInt(get(e, 71, 3), 10), nums(40), ctl, w.length === ctl.length ? w : null) : null;
      if (pieces) { const a = pieces[0][0], z = pieces.at(-1)[3], shut = pieces.length > 1 && Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-6 * Math.max(1, Math.abs(a[0]), Math.abs(a[1])); put({ kind: 'path', anchors: joined(pieces, shut), closed: shut }); }
      else if (fit.length >= 2) { put({ kind: 'path', anchors: fit.length > 2 ? smoothStroke(fit, 0, { closed: flag(e, 1) }) : fit.map(([x, y]) => ({ x, y })), closed: flag(e, 1) && fit.length > 2 }); note('splines that hold only the points they pass, drawn smoothly through them'); }
      else note('splines that could not be read');
    } else if (t === 'TEXT' || t === 'MTEXT' || t === 'ATTRIB') {
      const rich = t === 'MTEXT', words = wordsOf(rich ? e.g.filter((q) => q[0] === 3 || q[0] === 1).map((q) => q[1]).join('') : get(e, 1, ''), rich); if (!words) return;
      const cap = num(e, 40, 2.5) * scale, size = cap / CAP, lines = words.split('\n'), w = Math.max(...lines.map((l) => textWidth(l, 'Helvetica'))) * size, h = lines.length * size * 1.25; if (Math.abs(num(e, 50) % 360) > 0.01) note('turned text, set straight');
      let align, x, y;
      if (rich) { const at9 = Math.min(9, Math.max(1, parseInt(get(e, 71, 1), 10) || 1)) - 1; align = ['left', 'center', 'right'][at9 % 3]; x = X(num(e, 10)); y = Y(num(e, 20)) - [0, h / 2, h][Math.floor(at9 / 3)]; }
      else { const a = parseInt(get(e, 72, 0), 10) || 0, b = parseInt(get(e, t === 'ATTRIB' ? 74 : 73, 0), 10) || 0, second = (a === 1 || a === 2 || a === 4 || (b && !a)) && get(e, 11) !== undefined; align = a === 1 || a === 4 ? 'center' : a === 2 ? 'right' : 'left'; x = X(num(e, second ? 11 : 10)); const base = Y(num(e, second ? 21 : 20)) + (a === 4 || b === 2 ? cap / 2 : b === 3 ? cap : 0); y = base - BASE * size; }
      if (size > 0) put({ kind: 'text', x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y, w, h, size, font: 'sans', align, text: words, fill: { color: colour, opacity: 1 } });
    } else if (!QUIET.has(t)) note(MORE[t] || 'items of other kinds');
  };
  for (const e of items(first + 1, 'ENDSEC')[0]) draw(e, null, {}, 0);
  const model = found.some((f) => !f.paper), all = model ? found.filter((f) => !f.paper) : found; if (all.length < found.length) note('items on the sheets of its layouts, left out', found.length - all.length);
  const names = [...new Set(all.map((f) => f.layer))], off = (l) => !!(layers.get(l) || {}).off; for (const l of names) if (off(l)) note('layers that were switched off, brought in hidden'); const split = names.length > 1 || names.some(off), by = new Map(names.map((l) => [l, []])); for (const f of all) by.get(f.layer).push(f.n);
  const nodes = split ? names.map((l) => ({ kind: 'group', name: l === '0' ? 'Layer 0' : l, layer: l, ...(off(l) ? { hidden: true } : {}), children: by.get(l) })) : all.map((f) => f.n);
  return { nodes, notes: [...[...notes].map(([what, n]) => `${n} × ${what}`), ...(nodes.length ? plain : [])], ...(!split && names.length ? { layer: names[0] } : {}), ...(as ? { unitless: as } : {}) };
}
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
/** An add_shape input put through a block's map: circles stay circles and level ellipses stay ellipses, words stay level. */
function placed(n, M, note) {
  if (!M) return n; const [a, b, c, d] = M, f = (x, y) => [a * x + c * y + M[4], b * x + d * y + M[5]], lx = Math.hypot(a, b), ly = Math.hypot(c, d), level = Math.abs(b) < 1e-9 * lx && Math.abs(c) < 1e-9 * ly;
  const path = (p) => ({ ...p, anchors: p.anchors.map((q) => { const o = {}; [o.x, o.y] = f(q.x, q.y); if (q.ix !== undefined) [o.ix, o.iy] = f(q.ix, q.iy); if (q.ox !== undefined) [o.ox, o.oy] = f(q.ox, q.oy); return o; }) });
  if (n.kind === 'path') return path(n);
  if (n.kind === 'ellipse') { const [cx, cy] = f(n.x + n.w / 2, n.y + n.h / 2), round = Math.abs(n.w - n.h) < 1e-9 && Math.abs(lx - ly) < 1e-9 * lx && Math.abs(a * c + b * d) < 1e-9 * lx * ly; if (round || level) return { ...n, x: cx - (n.w * lx) / 2, y: cy - (n.h * ly) / 2, w: n.w * lx, h: n.h * (round ? lx : ly) }; const { x, y, w, h, ...rest } = n; return path({ ...rest, kind: 'path', ...asPath({ type: 'ellipse', x, y, w, h }) }); }
  if (!level || a < 0 || d < 0) note('turned text, set straight'); const side = n.align === 'center' ? n.w / 2 : n.align === 'right' ? n.w : 0, [x, y] = f(n.x + side, n.y + BASE * n.size), swap = level && a < 0, up = level && d < 0; return { ...n, ...(swap && n.align !== 'center' ? { align: n.align === 'right' ? 'left' : 'right' } : {}), x: x - (swap ? n.w - side : side) * ly, y: up ? f(0, n.y + n.h)[1] : y - BASE * n.size * ly, w: n.w * ly, h: n.h * ly, size: n.size * ly };
}
