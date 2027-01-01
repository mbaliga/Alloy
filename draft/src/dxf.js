// DXF in and out, for drafting and CAD tools (AutoCAD, LibreCAD, laser and CNC software). Out: ASCII DXF R12, the version every reader
// takes, in millimetres with y pointing up as DXF expects; lines, polylines whose arcs stay true arcs, circles and text, any other curve cut
// into straight pieces that stay within 0.01 mm of it. A frame's contents are on a layer named after it, its outline on FRAME and
// dimensions on DIMENSIONS, so each can be switched off on its own. In: LINE, LWPOLYLINE and POLYLINE (bulges become true arcs), CIRCLE,
// ARC, ELLIPSE, SPLINE, TEXT and MTEXT, in any unit, mirrored parts included, with a group for each layer; whatever else is in the file is
// counted in the notes. No DOM.
import { flattenTo, segments, asPath, arcBulge, smoothStroke } from './shapes.js';
import { arcToCubics } from './svg.js';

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
function vertices(anchors, closed) {
  const out = [], up = ([x, y]) => [x, -y];
  for (const [p0, c1, c2, p1] of segments(anchors, closed)) {
    const straight = c1[0] === p0[0] && c1[1] === p0[1] && c2[0] === p1[0] && c2[1] === p1[1], bulge = straight ? 0 : arcBulge(up(p0), up(c1), up(c2), up(p1));
    if (bulge !== null) { out.push([...up(p0), bulge]); continue; }
    for (const q of flattenTo([{ x: p0[0], y: p0[1], ox: c1[0], oy: c1[1] }, { x: p1[0], y: p1[1], ix: c2[0], iy: c2[1] }], false, CURVE_TOLERANCE).slice(0, -1)) out.push([...up(q), 0]);
  }
  if (!closed && anchors.length) out.push([anchors.at(-1).x, -anchors.at(-1).y, 0]); return out;
}
/** Text as R12 writes it: %%d, %%c and %%p for the degree, diameter and plus-minus signs, and \U+ for any other letter outside ASCII. */
const dxfText = (s) => String(s).replace(/%%/g, '%%37%%37').replace(/[\r\n\t]/g, ' ').replace(/°/g, '%%d').replace(/[⌀∅]/g, '%%c').replace(/±/g, '%%p').replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

/** Draft layers as DXF R12 text; y is flipped (DXF y points up). */
export function toDXF(nodes, { name = 'Alloy Draft' } = {}) {
  let e = ''; const layers = new Set(['0']);
  const on = (raw) => { const l = String(raw).replace(/[<>/\\":;?*|=,\s]+/g, '_').replace(/[^\x21-\x7e]/g, '_').slice(0, 31) || '0'; layers.add(l); return l; };
  const poly = (v, closed, layer) => { if (v.length < 2) return; e += pair(0, 'POLYLINE') + pair(8, layer) + pair(66, 1) + pair(10, 0) + pair(20, 0) + pair(30, 0) + pair(70, closed ? 1 : 0); for (const [x, y, b] of v) e += pair(0, 'VERTEX') + pair(8, layer) + pair(10, f6(x)) + pair(20, f6(y)) + pair(30, 0) + (b ? pair(42, f6(b)) : ''); e += pair(0, 'SEQEND') + pair(8, layer); };
  const go = (list, layer) => {
    for (const n of list) {
      if (n.hidden) continue;
      if (n.type === 'group') { go(n.children || [], n.layer ? on(n.layer) : layer); continue; }
      if (n.type === 'frame') { poly(vertices(asPath({ ...n, radius: 0 }).anchors, true), true, on(FRAME_LAYER)); go(n.children || [], on(n.name)); continue; }
      if (n.type === 'ellipse' && Math.abs(n.w - n.h) < 1e-9) { e += pair(0, 'CIRCLE') + pair(8, layer) + pair(10, f6(n.x + n.w / 2)) + pair(20, f6(-(n.y + n.h / 2))) + pair(30, 0) + pair(40, f6(n.w / 2)); continue; }
      if (n.type === 'text') {
        const how = { left: 0, center: 1, right: 2 }[n.align] || 0, x = how === 1 ? n.x + n.w / 2 : how === 2 ? n.x + n.w : n.x;
        String(n.text).split('\n').forEach((line, i) => { if (!line.trim()) return; const y = f6(-(n.y + (i * 1.25 + BASE) * n.size)); e += pair(0, 'TEXT') + pair(8, layer) + pair(10, f6(x)) + pair(20, y) + pair(30, 0) + pair(40, f6(n.size * CAP)) + pair(1, dxfText(line)) + (how ? pair(72, how) + pair(11, f6(x)) + pair(21, y) + pair(31, 0) : ''); });
        continue;
      }
      const p = asPath(n); poly(vertices(p.anchors, p.closed), p.closed, layer); for (const r of p.rings || []) poly(vertices(r, true), true, layer);
    }
  };
  go(nodes, '0');
  const head = pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1009') + pair(9, '$INSUNITS') + pair(70, 4) + pair(9, '$MEASUREMENT') + pair(70, 1) + pair(0, 'ENDSEC');
  const tables = pair(0, 'SECTION') + pair(2, 'TABLES') + pair(0, 'TABLE') + pair(2, 'LTYPE') + pair(70, 1) + pair(0, 'LTYPE') + pair(2, 'CONTINUOUS') + pair(70, 0) + pair(3, 'Solid line') + pair(72, 65) + pair(73, 0) + pair(40, 0) + pair(0, 'ENDTAB')
    + pair(0, 'TABLE') + pair(2, 'LAYER') + pair(70, layers.size) + [...layers].map((l) => pair(0, 'LAYER') + pair(2, l) + pair(70, 0) + pair(62, 7) + pair(6, 'CONTINUOUS')).join('') + pair(0, 'ENDTAB') + pair(0, 'ENDSEC');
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
/** What a TEXT or MTEXT says, without its codes. */
function wordsOf(raw, rich) {
  let t = String(raw).replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  if (rich) t = t.replace(/\\\\/g, '\u0001').replace(/\\([{}])/g, (_, b) => (b === '{' ? '\u0002' : '\u0003')).replace(/\\[PX]/g, '\n').replace(/\\~/g, ' ').replace(/\\S([^;]*);/g, (_, s) => s.replace(/[#^]/g, '/')).replace(/\\[LlOoKk]/g, '').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
  return t.replace(/%%37/g, '\u0001').replace(/%%([dcpuok])/gi, (_, c) => ({ d: '°', c: '⌀', p: '±' }[c.toLowerCase()] || '')).replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(Number(n))).replace(/%%%/g, '%').replace(/\u0001/g, '%').trim();
}

/** Shapes from DXF text: { nodes, notes }, as add_shape inputs in millimetres, y down; a file with more than one layer gives a group for each. */
export function fromDXF(text) {
  const P = pairs(text), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1), found = [], head = (name) => { const k = P.findIndex((p) => p[0] === 9 && p[1] === name); return k >= 0 && P[k + 1] ? parseInt(P[k + 1][1], 10) : NaN; }, plain = [];
  let i = P.findIndex((p, k) => p[0] === 2 && p[1] === 'ENTITIES' && P[k - 1] && P[k - 1][1] === 'SECTION'); if (i < 0) throw new Error('This DXF file has no drawing in it (no ENTITIES section).');
  const code = head('$INSUNITS'), scale = UNIT_MM[code] ?? 1; if (!(code in UNIT_MM) && head('$MEASUREMENT') !== 1) plain.push('the file names no unit, so its numbers were read as millimetres');
  const layers = new Map(); for (let k = 0; k < i; k++) if (P[k][0] === 0 && P[k][1] === 'LAYER') { const l = { colour: 7, off: false }; let name = '0'; for (let j = k + 1; j < i && P[j][0] !== 0; j++) { const [c, v] = P[j]; if (c === 2) name = v; else if (c === 62) { l.colour = Math.abs(parseInt(v, 10)) || 7; if (parseInt(v, 10) < 0) l.off = true; } else if (c === 70 && parseInt(v, 10) & 1) l.off = true; } layers.set(name, l); }
  i++;
  const read = () => { const e = { type: P[i][1], g: [] }; i++; while (i < P.length && P[i][0] !== 0) { e.g.push(P[i]); i++; } return e; };
  const get = (e, c, d) => { const p = e.g.find((q) => q[0] === c); return p ? p[1] : d; }, num = (e, c, d = 0) => { const v = parseFloat(get(e, c, d)); return Number.isFinite(v) ? v : 0; }, flag = (e, bit) => (parseInt(get(e, 70, 0), 10) & bit) !== 0;
  while (i < P.length) {
    if (P[i][0] !== 0) { i++; continue; }
    if (P[i][1] === 'ENDSEC') break;
    const e = read(), t = e.type, layer = get(e, 8, '0') || '0', nz = num(e, 230, 1), flat = Math.abs(num(e, 210)) < 1e-6 && Math.abs(num(e, 220)) < 1e-6;
    // flat shapes are written in their own plane: one that faces down (a mirrored part) has its x the other way round and its arcs reversed
    const back = flat && nz < 0, sx = back && ['CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'TEXT'].includes(t) ? -1 : 1, X = (v) => sx * v * scale + 0, Y = (v) => 0 - v * scale + 0;
    const ci = parseInt(get(e, 62, 256), 10), rgb = get(e, 420), colour = rgb !== undefined ? '#' + (parseInt(rgb, 10) & 0xffffff).toString(16).padStart(6, '0') : indexColour(ci === 256 || ci === 0 ? (layers.get(layer) || { colour: 7 }).colour : Math.abs(ci)) || INK;
    const put = (n) => found.push({ layer, n: n.kind === 'text' ? n : { ...n, stroke: { color: colour, width: 0.25, opacity: 1, cap: 'round', join: 'round' } } });
    if (!flat && ['CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'TEXT', 'ELLIPSE'].includes(t)) { note('shapes that do not lie flat, left out'); while (t === 'POLYLINE' && i < P.length && ['VERTEX', 'SEQEND'].includes(P[i][1])) read(); continue; }
    if (t === 'LINE') put({ kind: 'path', anchors: [{ x: X(num(e, 10)), y: Y(num(e, 20)) }, { x: X(num(e, 11)), y: Y(num(e, 21)) }], closed: false });
    else if (t === 'LWPOLYLINE') {
      const v = []; for (const [c, val] of e.g) { if (c === 10) v.push({ x: X(parseFloat(val)), y: 0, b: 0 }); else if (c === 20 && v.length) v.at(-1).y = Y(parseFloat(val)); else if (c === 42 && v.length) v.at(-1).b = -sx * parseFloat(val); }
      if (v.length >= 2) put({ kind: 'path', anchors: bulgePath(v, flag(e, 1)), closed: flag(e, 1) });
    } else if (t === 'POLYLINE') {
      const v = [], mesh = flag(e, 16) || flag(e, 64);
      while (i < P.length && P[i][1] === 'VERTEX') { const q = read(); if (!flag(q, 16)) v.push({ x: X(num(q, 10)), y: Y(num(q, 20)), b: -sx * num(q, 42) }); }
      if (i < P.length && P[i][1] === 'SEQEND') read();
      if (mesh) note('3D meshes'); else if (v.length >= 2) put({ kind: 'path', anchors: bulgePath(v, flag(e, 1)), closed: flag(e, 1) });
    } else if (t === 'CIRCLE') { const r = num(e, 40) * scale, cx = X(num(e, 10)), cy = Y(num(e, 20)); if (r > 0) put({ kind: 'ellipse', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r }); }
    else if (t === 'ARC') {
      const r = num(e, 40) * scale, c = [X(num(e, 10)), Y(num(e, 20))]; let a0 = (num(e, 50) * Math.PI) / 180, a1 = (num(e, 51) * Math.PI) / 180; if (a1 <= a0) a1 += 2 * Math.PI;
      if (r > 0) put({ kind: 'path', anchors: joined(ellipsePieces(c, [sx * r, 0], [0, -r], a0, a1), false), closed: false });
    } else if (t === 'ELLIPSE') {
      const c = [X(num(e, 10)), Y(num(e, 20))], M = [num(e, 11) * scale, -num(e, 21) * scale], ratio = num(e, 40, 1), N = (back ? [-1, -1] : [1, 1]).map((s, k) => s * ratio * (k ? -M[0] : M[1])), t0 = num(e, 41, 0); let t1 = num(e, 42, 2 * Math.PI); while (t1 <= t0 + 1e-12) t1 += 2 * Math.PI;
      const full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-6, level = Math.abs(M[1]) < 1e-9, upright = Math.abs(M[0]) < 1e-9; if (!(Math.hypot(...M) > 0 && ratio > 0)) continue;
      if (full && (level || upright)) { const rx = level ? Math.abs(M[0]) : Math.abs(N[0]), ry = level ? Math.abs(N[1]) : Math.abs(M[1]); put({ kind: 'ellipse', x: c[0] - rx, y: c[1] - ry, w: 2 * rx, h: 2 * ry }); } else put({ kind: 'path', anchors: joined(ellipsePieces(c, M, N, t0, t1), full), closed: full });
    } else if (t === 'SPLINE') {
      const list = (cx, cy) => { const o = []; for (const [c, v] of e.g) { if (c === cx) o.push([X(parseFloat(v)), 0]); else if (c === cy && o.length) o.at(-1)[1] = Y(parseFloat(v)); } return o; }, nums = (c) => e.g.filter((q) => q[0] === c).map((q) => parseFloat(q[1]));
      const ctl = list(10, 20), fit = list(11, 21), w = nums(41), pieces = ctl.length ? splinePieces(parseInt(get(e, 71, 3), 10), nums(40), ctl, w.length === ctl.length ? w : null) : null;
      if (pieces) { const a = pieces[0][0], z = pieces.at(-1)[3], shut = pieces.length > 1 && Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-6 * Math.max(1, Math.abs(a[0]), Math.abs(a[1])); put({ kind: 'path', anchors: joined(pieces, shut), closed: shut }); }
      else if (fit.length >= 2) { put({ kind: 'path', anchors: fit.length > 2 ? smoothStroke(fit, 0, { closed: flag(e, 1) }) : fit.map(([x, y]) => ({ x, y })), closed: flag(e, 1) && fit.length > 2 }); note('splines that hold only the points they pass, drawn smoothly through them'); }
      else note('splines that could not be read');
    } else if (t === 'TEXT' || t === 'MTEXT') {
      const rich = t === 'MTEXT', words = wordsOf(rich ? e.g.filter((q) => q[0] === 3 || q[0] === 1).map((q) => q[1]).join('') : get(e, 1, ''), rich); if (!words) continue;
      const cap = num(e, 40, 2.5) * scale, size = cap / CAP, lines = words.split('\n'), w = Math.max(...lines.map((l) => l.length)) * size * 0.55, h = lines.length * size * 1.25; if (Math.abs(num(e, 50) % 360) > 0.01) note('turned text, set straight');
      let align, x, y;
      if (rich) { const at = Math.min(9, Math.max(1, parseInt(get(e, 71, 1), 10) || 1)) - 1; align = ['left', 'center', 'right'][at % 3]; x = X(num(e, 10)); y = Y(num(e, 20)) - [0, h / 2, h][Math.floor(at / 3)]; }
      else { const a = parseInt(get(e, 72, 0), 10) || 0, b = parseInt(get(e, 73, 0), 10) || 0, second = (a === 1 || a === 2 || a === 4 || (b && !a)) && get(e, 11) !== undefined; align = a === 1 || a === 4 ? 'center' : a === 2 ? 'right' : 'left'; x = X(num(e, second ? 11 : 10)); const base = Y(num(e, second ? 21 : 20)) + (a === 4 || b === 2 ? cap / 2 : b === 3 ? cap : 0); y = base - BASE * size; }
      put({ kind: 'text', x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y, w, h, size, font: 'sans', align, text: words, fill: { color: colour, opacity: 1 } });
    } else if (['POINT', 'VIEWPORT', 'ATTRIB', 'ATTDEF', 'SEQEND', 'VERTEX'].includes(t)) { /* nothing to draw */ }
    else note(`${t} entities`);
  }
  const names = [...new Set(found.map((f) => f.layer))], off = (l) => !!(layers.get(l) || {}).off; for (const l of names) if (off(l)) note('layers that were switched off, brought in hidden');
  const nodes = names.length > 1 || names.some(off) ? names.map((l) => ({ kind: 'group', name: l === '0' ? 'Layer 0' : l, ...(off(l) ? { hidden: true } : {}), children: found.filter((f) => f.layer === l).map((f) => f.n) })) : found.map((f) => f.n);
  return { nodes, notes: [...[...notes].map(([what, n]) => `${n} × ${what}`), ...(nodes.length ? plain : [])] };
}
