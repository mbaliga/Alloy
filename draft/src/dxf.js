// DXF in and out, for drafting and CAD tools (AutoCAD, LibreCAD, laser and CNC software). Out: ASCII DXF R12, the version every reader
// takes, in millimetres with y pointing up as DXF expects; lines, polylines, circles and text, with curves cut into short pieces. In:
// LINE, LWPOLYLINE and POLYLINE (bulges become true arcs), CIRCLE, ARC, ELLIPSE, TEXT, MTEXT and SPLINE through its points; whatever
// else is in the file is counted in the notes. No DOM.
import { flatten, outlinesOf } from './shapes.js';
import { walk } from './scene.js';
import { arcToCubics } from './svg.js';

const f6 = (v) => (Math.round(v * 1e6) / 1e6).toString();
const pair = (code, v) => `${code}\n${v}\n`;

/** Draft layers as DXF R12 text. Frames become their outline on a layer named after the frame; y is flipped (DXF y points up). */
export function toDXF(nodes, { name = 'Alloy Draft' } = {}) {
  let e = '';
  const layerOf = (n, frame) => (frame ? frame.name : '0').replace(/[<>/\\":;?*|=,\s]+/g, '_').slice(0, 31) || '0';
  const poly = (pts, closed, layer) => { e += pair(0, 'POLYLINE') + pair(8, layer) + pair(66, 1) + pair(10, 0) + pair(20, 0) + pair(30, 0) + pair(70, closed ? 1 : 0); for (const [x, y] of pts) e += pair(0, 'VERTEX') + pair(8, layer) + pair(10, f6(x)) + pair(20, f6(-y)) + pair(30, 0); e += pair(0, 'SEQEND') + pair(8, layer); };
  const go = (list, frame) => {
    for (const n of list) {
      if (n.hidden) continue; const layer = layerOf(n, frame);
      if (n.type === 'group') { go(n.children || [], frame); continue; }
      if (n.type === 'frame') { const fl = layerOf(n, n); poly([[n.x, n.y], [n.x + n.w, n.y], [n.x + n.w, n.y + n.h], [n.x, n.y + n.h]], true, fl); go(n.children || [], n); continue; }
      if (n.type === 'ellipse' && Math.abs(n.w - n.h) < 1e-9) { e += pair(0, 'CIRCLE') + pair(8, layer) + pair(10, f6(n.x + n.w / 2)) + pair(20, f6(-(n.y + n.h / 2))) + pair(30, 0) + pair(40, f6(n.w / 2)); continue; }
      if (n.type === 'rect' || n.type === 'ellipse') { for (const r of outlinesOf(n, 48)) poly(r, true, layer); continue; }
      if (n.type === 'path') { poly(flatten(n.anchors, n.closed, 16).slice(0, n.closed ? -1 : undefined), n.closed, layer); for (const r of n.rings || []) poly(flatten(r, true, 16).slice(0, -1), true, layer); continue; }
      if (n.type === 'text') { String(n.text).split('\n').forEach((line, i) => { e += pair(0, 'TEXT') + pair(8, layer) + pair(10, f6(n.x)) + pair(20, f6(-(n.y + (i + 0.8) * n.size * 1.25))) + pair(30, 0) + pair(40, f6(n.size * 0.7)) + pair(1, line.replace(/[\r\n]/g, ' ')); }); }
    }
  };
  go(nodes, null);
  const head = pair(0, 'SECTION') + pair(2, 'HEADER') + pair(9, '$ACADVER') + pair(1, 'AC1009') + pair(9, '$INSUNITS') + pair(70, 4) + pair(9, '$MEASUREMENT') + pair(70, 1) + pair(0, 'ENDSEC');
  return `999\n${name.replace(/\n/g, ' ')}\n` + head + pair(0, 'SECTION') + pair(2, 'ENTITIES') + e + pair(0, 'ENDSEC') + pair(0, 'EOF');
}

/** Group-code pairs [[code, value], ...] from DXF text. */
function pairs(text) { const l = String(text).replace(/\r/g, '').split('\n'), out = []; for (let i = 0; i + 1 < l.length; i += 2) out.push([parseInt(l[i].trim(), 10), l[i + 1].trim()]); return out; }
const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 0: 1 };
/** A polyline vertex list with bulges [{ x, y, b }] (y already flipped) as anchors: a bulge is a circular arc between two points. */
function bulgePath(v, closed) {
  const out = [{ x: v[0].x, y: v[0].y }], n = v.length, last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = v[i], b = v[(i + 1) % n], bulge = a.b || 0;
    if (Math.abs(bulge) < 1e-12) { if (i + 1 < n) out.push({ x: b.x, y: b.y }); continue; }
    const theta = 4 * Math.atan(Math.abs(bulge)), chord = Math.hypot(b.x - a.x, b.y - a.y), r = chord / (2 * Math.sin(theta / 2));
    const cubics = arcToCubics(a.x, a.y, r, r, 0, theta > Math.PI ? 1 : 0, bulge > 0 ? 1 : 0, b.x, b.y); // y is flipped, so a counterclockwise DXF bulge sweeps the other way here
    for (const c of cubics) { const p = out.at(-1); p.ox = c[0]; p.oy = c[1]; out.push({ x: c[4], y: c[5], ix: c[2], iy: c[3] }); }
    if (closed && i === n - 1) { const z = out.pop(); out[0].ix = z.ix; out[0].iy = z.iy; }
  }
  return out;
}

/** Shapes from DXF text: { nodes, notes }, as add_shape inputs in millimetres, y down. */
export function fromDXF(text) {
  const P = pairs(text), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1), nodes = [];
  let scale = 1; for (let i = 0; i < P.length; i++) if (P[i][0] === 9 && P[i][1] === '$INSUNITS' && P[i + 1]) scale = UNIT_MM[parseInt(P[i + 1][1], 10)] ?? 1;
  const ink = { color: '#1e2328', width: 0.25, opacity: 1, cap: 'round', join: 'round' };
  let i = P.findIndex((p, k) => p[0] === 2 && p[1] === 'ENTITIES' && P[k - 1] && P[k - 1][1] === 'SECTION'); if (i < 0) throw new Error('This DXF file has no drawing in it (no ENTITIES section).');
  i++;
  const read = () => { const e = { type: P[i][1], g: [] }; i++; while (i < P.length && P[i][0] !== 0) { e.g.push(P[i]); i++; } return e; };
  const get = (e, c, d) => { const p = e.g.find((q) => q[0] === c); return p ? p[1] : d; }, num = (e, c, d = 0) => parseFloat(get(e, c, d)) || 0, X = (v) => v * scale, Y = (v) => 0 - v * scale || 0;
  while (i < P.length) {
    if (P[i][0] !== 0) { i++; continue; }
    if (P[i][1] === 'ENDSEC') break;
    const e = read(), t = e.type;
    if (t === 'LINE') nodes.push({ kind: 'path', anchors: [{ x: X(num(e, 10)), y: Y(num(e, 20)) }, { x: X(num(e, 11)), y: Y(num(e, 21)) }], closed: false, stroke: ink });
    else if (t === 'LWPOLYLINE') {
      const v = []; for (const [c, val] of e.g) { if (c === 10) v.push({ x: X(parseFloat(val)), y: 0, b: 0 }); else if (c === 20 && v.length) v.at(-1).y = Y(parseFloat(val)); else if (c === 42 && v.length) v.at(-1).b = -parseFloat(val); }
      const closed = (parseInt(get(e, 70, 0), 10) & 1) === 1; if (v.length >= 2) nodes.push({ kind: 'path', anchors: bulgePath(v, closed), closed, stroke: ink });
    } else if (t === 'POLYLINE') {
      const closed = (parseInt(get(e, 70, 0), 10) & 1) === 1, v = [];
      while (i < P.length && P[i][1] === 'VERTEX') { const q = read(); v.push({ x: X(num(q, 10)), y: Y(num(q, 20)), b: -num(q, 42) }); }
      if (i < P.length && P[i][1] === 'SEQEND') read();
      if (v.length >= 2) nodes.push({ kind: 'path', anchors: bulgePath(v, closed), closed, stroke: ink });
    } else if (t === 'CIRCLE') { const r = X(num(e, 40)), cx = X(num(e, 10)), cy = Y(num(e, 20)); if (r > 0) nodes.push({ kind: 'ellipse', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, stroke: ink }); }
    else if (t === 'ARC') {
      const r = X(num(e, 40)), cx = X(num(e, 10)), cy = Y(num(e, 20)); let a0 = (num(e, 50) * Math.PI) / 180, a1 = (num(e, 51) * Math.PI) / 180; if (a1 <= a0) a1 += 2 * Math.PI;
      const p0 = [cx + r * Math.cos(a0), cy - r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cy - r * Math.sin(a1)], anchors = [{ x: p0[0], y: p0[1] }];
      for (const c of arcToCubics(p0[0], p0[1], r, r, 0, a1 - a0 > Math.PI ? 1 : 0, 0, p1[0], p1[1])) { const p = anchors.at(-1); p.ox = c[0]; p.oy = c[1]; anchors.push({ x: c[4], y: c[5], ix: c[2], iy: c[3] }); }
      if (r > 0) nodes.push({ kind: 'path', anchors, closed: false, stroke: ink });
    } else if (t === 'ELLIPSE') {
      const cx = X(num(e, 10)), cy = Y(num(e, 20)), mx = X(num(e, 11)), my = Y(num(e, 21)), ratio = num(e, 40, 1), t0 = num(e, 41, 0), t1 = num(e, 42, 2 * Math.PI), a = Math.hypot(mx, my), b = a * ratio, rot = Math.atan2(my, mx), full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-6;
      const pts = []; const end = t1 > t0 ? t1 : t1 + 2 * Math.PI, k = 48; for (let j = 0; j <= k; j++) { const tt = t0 + ((end - t0) * j) / k; const ex = a * Math.cos(tt), ey = -b * Math.sin(tt); pts.push({ x: cx + ex * Math.cos(rot) - ey * Math.sin(rot), y: cy + ex * Math.sin(rot) + ey * Math.cos(rot) }); }
      if (full) pts.pop(); nodes.push({ kind: 'path', anchors: pts, closed: full, stroke: ink }); note('ellipses, kept as fine straight pieces');
    } else if (t === 'TEXT' || t === 'MTEXT') {
      const raw = t === 'MTEXT' ? e.g.filter((q) => q[0] === 3 || q[0] === 1).map((q) => q[1]).join('') : get(e, 1, '');
      const words = String(raw).replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;]*;/g, '').replace(/[{}]/g, '').trim(); if (!words) continue;
      const h = X(num(e, 40, 2.5)), size = h / 0.7, lines = words.split('\n');
      nodes.push({ kind: 'text', x: X(num(e, 10)), y: Y(num(e, 20)) - 0.8 * size * 1.25, w: Math.max(...lines.map((l) => l.length)) * size * 0.55, h: lines.length * size * 1.25, size, font: 'sans', text: words, fill: { color: '#1e2328', opacity: 1 } });
    } else if (t === 'SPLINE') {
      const fit = [], ctl = []; for (let j = 0; j < e.g.length; j++) { const [c, v] = e.g[j]; if (c === 11) fit.push({ x: X(parseFloat(v)), y: 0 }); else if (c === 21 && fit.length) fit.at(-1).y = Y(parseFloat(v)); else if (c === 10) ctl.push({ x: X(parseFloat(v)), y: 0 }); else if (c === 20 && ctl.length) ctl.at(-1).y = Y(parseFloat(v)); }
      const pts = fit.length >= 2 ? fit : ctl; if (pts.length >= 2) { nodes.push({ kind: 'path', anchors: pts, closed: (parseInt(get(e, 70, 0), 10) & 1) === 1, stroke: ink }); note(fit.length >= 2 ? 'splines, drawn through their fit points' : 'splines, drawn through their control points'); }
    } else if (t === 'POINT' || t === 'VIEWPORT' || t === 'ATTRIB' || t === 'ATTDEF') { /* nothing to draw */ }
    else note(`${t} entities`);
  }
  for (const n of nodes) if (n.kind === 'path') n.anchors = n.anchors.map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'b')));
  return { nodes, notes: [...notes].map(([what, n]) => `${n} × ${what}`) };
}
