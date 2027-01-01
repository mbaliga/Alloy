// SVG in and out. Out: a page, a frame or the picked layers as an SVG measured in millimetres, so it prints and imports at true size.
// In: rectangles, circles, ellipses, lines, polylines, polygons, paths (every command, arcs included) and plain text, with groups and
// transforms; whatever Draft cannot carry (images, gradients, patterns, filters, symbols) is listed in the notes, never dropped
// silently. A small XML reader is used, so this works without a browser. No DOM.
import { segments, LINE_HEIGHT, FONTS } from './shapes.js';
import { boxOf, walk, isEmpty } from './scene.js';
import { UNITS } from './units.js';

const n6 = (v) => String(Math.round(v * 1e4) / 1e4);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ───────── out
/** Half the widest stroke that can reach past the shapes' box; a frame clips what is inside it, so it adds none. */
export const strokePad = (nodes) => Math.max(0, ...nodes.filter((n) => n.type !== 'frame').flatMap((n) => [...walk([n])].map(({ node }) => (node.stroke && !node.hidden ? node.stroke.width / 2 : 0))));
function styleAttrs(n) {
  const a = [];
  if (n.fill) { a.push(`fill="${n.fill.color}"`); if (n.fill.opacity < 1) a.push(`fill-opacity="${n6(n.fill.opacity)}"`); } else a.push('fill="none"');
  if (n.stroke) {
    const s = n.stroke; a.push(`stroke="${s.color}"`, `stroke-width="${n6(s.width)}"`, `stroke-linecap="${s.cap}"`, `stroke-linejoin="${s.join}"`);
    if (s.opacity < 1) a.push(`stroke-opacity="${n6(s.opacity)}"`); if (s.dash) a.push(`stroke-dasharray="${s.dash.map(n6).join(' ')}"`);
  }
  return a.join(' ');
}
/** A path's outlines as SVG path data. */
export function pathData(n) {
  const parts = [];
  for (const [a, shut] of [[n.anchors, n.closed], ...(n.rings || []).map((r) => [r, true])]) {
    if (!a.length) continue; let d = `M${n6(a[0].x)} ${n6(a[0].y)}`;
    for (const [p0, c1, c2, q] of segments(a, shut)) d += c1[0] === p0[0] && c1[1] === p0[1] && c2[0] === q[0] && c2[1] === q[1] ? `L${n6(q[0])} ${n6(q[1])}` : `C${n6(c1[0])} ${n6(c1[1])} ${n6(c2[0])} ${n6(c2[1])} ${n6(q[0])} ${n6(q[1])}`;
    parts.push(shut ? d + 'Z' : d);
  }
  return parts.join('');
}
function nodeSVG(n, defs, ind) {
  if (n.hidden) return '';
  const id = ` id="${esc(n.id)}"`, kids = (list) => list.map((k) => nodeSVG(k, defs, ind + '  ')).join('');
  if (n.type === 'group') return `${ind}<g${id} data-name="${esc(n.name)}">\n${kids(n.children || [])}${ind}</g>\n`;
  if (n.type === 'frame') {
    const clip = `clip-${defs.length}`; defs.push(`<clipPath id="${clip}"><rect x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}"/></clipPath>`);
    return `${ind}<g${id} data-name="${esc(n.name)}" clip-path="url(#${clip})">\n${ind}  <rect x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}" fill="${n.fill ? n.fill.color : '#ffffff'}"${n.fill && n.fill.opacity < 1 ? ` fill-opacity="${n6(n.fill.opacity)}"` : ''}/>\n${kids(n.children || [])}${ind}</g>\n`;
  }
  if (n.type === 'rect') return `${ind}<rect${id} x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}"${n.radius ? ` rx="${n6(n.radius)}"` : ''} ${styleAttrs(n)}/>\n`;
  if (n.type === 'ellipse') return `${ind}<ellipse${id} cx="${n6(n.x + n.w / 2)}" cy="${n6(n.y + n.h / 2)}" rx="${n6(n.w / 2)}" ry="${n6(n.h / 2)}" ${styleAttrs(n)}/>\n`;
  if (n.type === 'path') return `${ind}<path${id} d="${pathData(n)}"${n.rings ? ' fill-rule="evenodd"' : ''} ${styleAttrs(n)}/>\n`;
  if (n.type === 'text') {
    const anchor = { left: 'start', center: 'middle', right: 'end' }[n.align], x = n.align === 'center' ? n.x + n.w / 2 : n.align === 'right' ? n.x + n.w : n.x;
    const lines = String(n.text).split('\n').map((l, i) => `<tspan x="${n6(x)}" y="${n6(n.y + (i * LINE_HEIGHT + 0.5 * (LINE_HEIGHT - 1) + 0.8) * n.size)}">${esc(l)}</tspan>`).join('');
    return `${ind}<text${id} font-family="${esc(FONTS[n.font] || FONTS.sans)}" font-size="${n6(n.size)}" font-weight="${n.weight}" text-anchor="${anchor}" fill="${n.fill.color}"${n.fill.opacity < 1 ? ` fill-opacity="${n6(n.fill.opacity)}"` : ''} xml:space="preserve">${lines}</text>\n`;
  }
  return '';
}
/**
 * The SVG of `nodes` (a page's list, a frame or the picked layers), cropped to `box` (their box when not given), sized in millimetres.
 * Returns '' when there is nothing to draw.
 */
export function toSVG(nodes, { box = null, title = 'Alloy Draft' } = {}) {
  const shown = nodes.filter((n) => !n.hidden), b = box || shown.reduce((acc, n) => { const q = boxOf(n); return isEmpty(q) ? acc : { x0: Math.min(acc.x0, q.x0), y0: Math.min(acc.y0, q.y0), x1: Math.max(acc.x1, q.x1), y1: Math.max(acc.y1, q.y1) }; }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  if (!shown.length || isEmpty(b)) return '';
  const pad = strokePad(shown); // keep half a stroke on the outside
  const x = b.x0 - (box ? 0 : pad), y = b.y0 - (box ? 0 : pad), w = Math.max(b.x1 - b.x0 + (box ? 0 : 2 * pad), 1e-3), h = Math.max(b.y1 - b.y0 + (box ? 0 : 2 * pad), 1e-3), defs = [];
  const body = shown.map((n) => nodeSVG(n, defs, '  ')).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${n6(w)}mm" height="${n6(h)}mm" viewBox="${n6(x)} ${n6(y)} ${n6(w)} ${n6(h)}">\n  <title>${esc(title)}</title>\n${defs.length ? `  <defs>${defs.join('')}</defs>\n` : ''}${body}</svg>\n`;
}

// ───────── in: a small XML reader
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));
/** Elements as { name, attrs, kids, text } from XML text; comments, doctypes and processing instructions are skipped. */
export function readXML(text) {
  const root = { name: '#root', attrs: {}, kids: [], text: '' }, stack = [root], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([\w:.-]+)\s*>|<\s*([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack.at(-1);
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { while (stack.length > 1 && stack.pop().name !== m[2]); }
    else if (m[3]) {
      const attrs = {}; for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unesc(a[2] ?? a[3]);
      const el = { name: m[3].replace(/^svg:/, ''), attrs, kids: [], text: '' }; top.kids.push(el); if (!m[5]) stack.push(el);
    } else if (m[6]) top.text += unesc(m[6]);
  }
  return root;
}

// ───────── in: transforms, colours, units
const I = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const nums = (s) => (String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
export function parseTransform(s) {
  let m = I;
  for (const [, f, args] of String(s || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = nums(args), r = ((a[0] || 0) * Math.PI) / 180;
    const t = f === 'matrix' && a.length === 6 ? a : f === 'translate' ? [1, 0, 0, 1, a[0] || 0, a[1] || 0] : f === 'scale' ? [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]
      : f === 'rotate' ? mul(mul([1, 0, 0, 1, a[1] || 0, a[2] || 0], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -(a[1] || 0), -(a[2] || 0)])
        : f === 'skewX' ? [1, 0, Math.tan(r), 1, 0, 0] : f === 'skewY' ? [1, Math.tan(r), 0, 1, 0, 0] : I;
    m = mul(m, t);
  }
  return m;
}
const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', navy: '#000080', purple: '#800080', teal: '#008080', orange: '#ffa500', pink: '#ffc0cb', brown: '#a52a2a', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3', lightgrey: '#d3d3d3' };
/** A colour as #rrggbb, 'none', or { url } for a gradient or pattern; null when not set. */
function colour(v) {
  if (v === undefined || v === null || v === '' || v === 'inherit') return null; const s = String(v).trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return 'none'; if (s === 'currentcolor') return '#000000';
  if (s.startsWith('url(')) return { url: s };
  let m = s.match(/^#([0-9a-f]{3})$/); if (m) return '#' + [...m[1]].map((c) => c + c).join('');
  m = s.match(/^#([0-9a-f]{6})/); if (m) return '#' + m[1];
  m = s.match(/^rgba?\(([^)]*)\)/); if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map((x) => (x.endsWith('%') ? (parseFloat(x) * 255) / 100 : parseFloat(x))); return '#' + p.map((x) => Math.max(0, Math.min(255, Math.round(x || 0))).toString(16).padStart(2, '0')).join(''); }
  return NAMED[s] || '#000000';
}
const STYLE_KEYS = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'display', 'visibility', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'font-size', 'font-family', 'font-weight', 'text-anchor'];
function ownStyle(el) {
  const s = {}; for (const k of STYLE_KEYS) if (el.attrs[k] !== undefined) s[k] = el.attrs[k];
  for (const part of String(el.attrs.style || '').split(';')) { const [k, ...v] = part.split(':'); const key = (k || '').trim(); if (STYLE_KEYS.includes(key)) s[key] = v.join(':').trim(); }
  return s;
}
/** A length in user units from an attribute such as 10, 10px, 2mm or 1in. */
const userLen = (v, def = 0) => { if (v === undefined) return def; const n = parseFloat(v); if (!Number.isFinite(n)) return def; const u = String(v).trim().replace(/^[-+\d.e]+/i, ''); return u in UNITS && u !== 'px' ? (n * UNITS[u]) / UNITS.px : n; };

// ───────── in: path data
/** Path data as subpaths of { x, y, ix?, iy?, ox?, oy? } anchors with a `closed` flag, in the path's own units. */
export function parsePathData(d) {
  const toks = String(d || '').match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [], subs = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null, lastC = null, lastQ = null;
  const num = () => Number(toks[i++]), more = () => i < toks.length && !/^[a-df-z]$/i.test(toks[i]);
  const start = (px, py) => { cur = { anchors: [{ x: px, y: py }], closed: false }; subs.push(cur); sx = px; sy = py; };
  const line = (px, py) => { if (!cur) start(x, y); cur.anchors.push({ x: px, y: py }); };
  const cubic = (c1x, c1y, c2x, c2y, px, py) => { if (!cur) start(x, y); const a = cur.anchors.at(-1); a.ox = c1x; a.oy = c1y; cur.anchors.push({ x: px, y: py, ix: c2x, iy: c2y }); };
  while (i < toks.length) {
    if (/^[a-df-z]$/i.test(toks[i])) cmd = toks[i++]; else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { const a = cur.anchors[0], z = cur.anchors.at(-1); if (cur.anchors.length > 1 && Math.abs(a.x - z.x) < 1e-9 && Math.abs(a.y - z.y) < 1e-9) { if (z.ix !== undefined) { a.ix = z.ix; a.iy = z.iy; } cur.anchors.pop(); } cur.closed = true; } x = sx; y = sy; cur = null; lastC = lastQ = null; continue; }
    if (!more()) { i++; continue; }
    if (C === 'M') { x = ox + num(); y = oy + num(); start(x, y); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
    if (C === 'L') { x = ox + num(); y = oy + num(); line(x, y); lastC = lastQ = null; }
    else if (C === 'H') { x = ox + num(); line(x, y); lastC = lastQ = null; }
    else if (C === 'V') { y = oy + num(); line(x, y); lastC = lastQ = null; }
    else if (C === 'C') { const a = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()]; cubic(...a); lastC = [a[2], a[3]]; x = a[4]; y = a[5]; lastQ = null; }
    else if (C === 'S') { const c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y], a = [ox + num(), oy + num(), ox + num(), oy + num()]; cubic(c1[0], c1[1], a[0], a[1], a[2], a[3]); lastC = [a[0], a[1]]; x = a[2]; y = a[3]; lastQ = null; }
    else if (C === 'Q' || C === 'T') {
      const q = C === 'Q' ? [ox + num(), oy + num()] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y], p = [ox + num(), oy + num()];
      cubic(x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y), p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1]), p[0], p[1]); lastQ = q; lastC = null; x = p[0]; y = p[1];
    } else if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), large = num(), sweep = num(), px = ox + num(), py = oy + num();
      for (const c of arcToCubics(x, y, rx, ry, rot, large, sweep, px, py)) cubic(...c); x = px; y = py; lastC = lastQ = null;
    } else { i++; }
  }
  return subs;
}
/** An SVG elliptical arc as cubic curves [c1x, c1y, c2x, c2y, x, y] (the endpoint method of the SVG spec, appendix B). */
export function arcToCubics(x1, y1, rx, ry, rotDeg, large, sweep, x2, y2) {
  if (x1 === x2 && y1 === y2) return []; rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry); if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = (large ? 1 : 0) === (sweep ? 1 : 0) ? -1 : 1, num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, co = sign * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx, cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  let t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry), dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), step = dt / n, k = (4 / 3) * Math.tan(step / 4), out = [];
  const pt = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const der = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let j = 0; j < n; j++) { const a = t1 + j * step, b = a + step, p0 = pt(a), p1 = pt(b), d0 = der(a), d1 = der(b); out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], p1[0], p1[1]]); }
  return out;
}

// ───────── in: elements to shapes
const SKIP = new Set(['defs', 'title', 'desc', 'metadata', 'style', 'script', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'symbol', 'marker']);
const mapAnchor = (m, a) => { const o = {}; [o.x, o.y] = ap(m, a.x, a.y); if (a.ix !== undefined) [o.ix, o.iy] = ap(m, a.ix, a.iy); if (a.ox !== undefined) [o.ox, o.oy] = ap(m, a.ox, a.oy); return o; };
const ellipseSubpath = (cx, cy, rx, ry) => { const k = 0.5522847498, a = [[cx + rx, cy], [cx, cy + ry], [cx - rx, cy], [cx, cy - ry]]; return { closed: true, anchors: a.map(([x, y], i) => { const t = [[0, 1], [-1, 0], [0, -1], [1, 0]][i]; return { x, y, ix: x - t[0] * k * rx, iy: y - t[1] * k * ry, ox: x + t[0] * k * rx, oy: y + t[1] * k * ry }; }) }; };

/**
 * Shapes from SVG text: { nodes, notes }. Nodes are add_shape inputs ({ kind, x, y, w, h | anchors, closed, rings, fill, stroke,
 * text... }) in millimetres. Notes say, in words, what could not be brought in or was changed.
 */
export function fromSVG(text) {
  const root = readXML(text), svg = root.kids.find((k) => k.name === 'svg'), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1), out = [];
  if (!svg) throw new Error('This is not an SVG file: it has no <svg> element.');
  const vb = nums(svg.attrs.viewBox), wAttr = svg.attrs.width, hAttr = svg.attrs.height;
  // millimetres per user unit: from the width and the viewBox when both are there, else 96 user units to the inch
  const mmW = wAttr && !String(wAttr).endsWith('%') ? userLen(wAttr) * UNITS.px : null;
  const k = vb.length === 4 && mmW ? mmW / vb[2] : UNITS.px;
  const base = [k, 0, 0, k, vb.length === 4 && mmW ? -vb[0] * k : 0, vb.length === 4 && mmW ? -vb[1] * k : 0];
  const walkEl = (el, m, st) => {
    if (SKIP.has(el.name)) return; const s = { ...st, ...ownStyle(el) };
    if (s.display === 'none' || s.visibility === 'hidden') return;
    const mt = el.attrs.transform ? mul(m, parseTransform(el.attrs.transform)) : m, A = el.attrs;
    if (el.name === 'g' || el.name === 'svg' || el.name === 'a' || el.name === 'switch') { for (const c of el.kids) walkEl(c, mt, s); return; }
    if (['image', 'use', 'foreignObject'].includes(el.name)) { note(el.name === 'image' ? 'pictures' : el.name === 'use' ? 'reused symbols (<use>)' : 'embedded HTML'); return; }
    const op = s.opacity !== undefined ? Math.max(0, Math.min(1, parseFloat(s.opacity))) : 1;
    let fillC = colour(s.fill ?? '#000000'), strokeC = colour(s.stroke ?? 'none');
    if (fillC && fillC.url) { note('gradient or pattern fills, drawn as flat grey'); fillC = '#9aa3ad'; } if (strokeC && strokeC.url) { note('gradient or pattern strokes, drawn as flat grey'); strokeC = '#9aa3ad'; }
    const scale = Math.sqrt(Math.abs(mt[0] * mt[3] - mt[1] * mt[2])) || 1;
    const fill = fillC && fillC !== 'none' ? { color: fillC, opacity: Math.round(op * (s['fill-opacity'] !== undefined ? parseFloat(s['fill-opacity']) : 1) * 1000) / 1000 } : null;
    const dash = s['stroke-dasharray'] && s['stroke-dasharray'] !== 'none' ? nums(s['stroke-dasharray']).map((v) => v * scale) : null;
    const stroke = strokeC && strokeC !== 'none' ? { color: strokeC, width: Math.max(userLen(s['stroke-width'], 1) * scale, 0.001), opacity: Math.round(op * (s['stroke-opacity'] !== undefined ? parseFloat(s['stroke-opacity']) : 1) * 1000) / 1000, cap: ['butt', 'round', 'square'].includes(s['stroke-linecap']) ? s['stroke-linecap'] : 'butt', join: ['miter', 'round', 'bevel'].includes(s['stroke-linejoin']) ? s['stroke-linejoin'] : 'miter', ...(dash && dash.some((v) => v > 0) ? { dash: dash.slice(0, 8) } : {}) } : null;
    const style = { fill, stroke }, axis = Math.abs(mt[1]) < 1e-12 && Math.abs(mt[2]) < 1e-12 && mt[0] > 0 && mt[3] > 0;
    const pushPath = (subs, name) => {
      const keep = subs.filter((p) => p.anchors.length >= 2); if (!keep.length) return;
      const closed = keep.filter((p) => p.closed), open = keep.filter((p) => !p.closed), mapped = (p) => p.anchors.map((a) => mapAnchor(mt, a));
      if (closed.length) out.push({ kind: 'path', anchors: mapped(closed[0]), closed: true, rings: closed.slice(1).map(mapped), ...style, name });
      for (const p of open) out.push({ kind: 'path', anchors: mapped(p), closed: false, ...style, fill: null, stroke: stroke || (fill ? { color: fill.color, width: 0.25, opacity: fill.opacity, cap: 'butt', join: 'miter' } : null), name });
      if (open.length && fill) note('filled open paths, kept as lines');
    };
    const name = A.id || undefined;
    if (!fill && !stroke && el.name !== 'text') { note('shapes with no fill and no stroke'); return; }
    if (el.name === 'rect') {
      const x = userLen(A.x), y = userLen(A.y), w = userLen(A.width), h = userLen(A.height); if (!(w > 0 && h > 0)) return;
      const rx = userLen(A.rx ?? A.ry), ry = userLen(A.ry ?? A.rx);
      if (axis && Math.abs(rx - ry) < 1e-9) { const [x0, y0] = ap(mt, x, y), [x1, y1] = ap(mt, x + w, y + h); out.push({ kind: 'rect', x: x0, y: y0, w: x1 - x0, h: y1 - y0, ...(rx > 0 ? { radius: Math.min(rx * mt[0], (x1 - x0) / 2) } : {}), ...style, name }); return; }
      const r = Math.min(rx, w / 2), q = Math.min(ry, h / 2), kk = 0.5522847498;
      const anchors = r > 0 ? [{ x: x + r, y, ix: x + r - r * kk, iy: y }, { x: x + w - r, y, ox: x + w - r + r * kk, oy: y }, { x: x + w, y: y + q, ix: x + w, iy: y + q - q * kk }, { x: x + w, y: y + h - q, ox: x + w, oy: y + h - q + q * kk }, { x: x + w - r, y: y + h, ix: x + w - r + r * kk, iy: y + h }, { x: x + r, y: y + h, ox: x + r - r * kk, oy: y + h }, { x, y: y + h - q, ix: x, iy: y + h - q + q * kk }, { x, y: y + q, ox: x, oy: y + q - q * kk }] : [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
      pushPath([{ anchors, closed: true }], name); return;
    }
    if (el.name === 'circle' || el.name === 'ellipse') {
      const cx = userLen(A.cx), cy = userLen(A.cy), rx = userLen(el.name === 'circle' ? A.r : A.rx), ry = userLen(el.name === 'circle' ? A.r : A.ry); if (!(rx > 0 && ry > 0)) return;
      if (axis) { const [x0, y0] = ap(mt, cx - rx, cy - ry), [x1, y1] = ap(mt, cx + rx, cy + ry); out.push({ kind: 'ellipse', x: x0, y: y0, w: x1 - x0, h: y1 - y0, ...style, name }); return; }
      pushPath([ellipseSubpath(cx, cy, rx, ry)], name); return;
    }
    if (el.name === 'line') { pushPath([{ anchors: [{ x: userLen(A.x1), y: userLen(A.y1) }, { x: userLen(A.x2), y: userLen(A.y2) }], closed: false }], name); return; }
    if (el.name === 'polyline' || el.name === 'polygon') { const p = nums(A.points), anchors = []; for (let j = 0; j + 1 < p.length; j += 2) anchors.push({ x: p[j], y: p[j + 1] }); pushPath([{ anchors, closed: el.name === 'polygon' }], name); return; }
    if (el.name === 'path') { pushPath(parsePathData(A.d), name); return; }
    if (el.name === 'text') {
      const lines = el.kids.length ? el.kids.filter((c) => c.name === 'tspan').map((c) => c.text.trim()).filter(Boolean) : []; const words = lines.length ? lines : [el.text.trim()].filter(Boolean); if (!words.length) return;
      const size = userLen(s['font-size'], 16) * scale, fam = String(s['font-family'] || '').toLowerCase(), font = /mono|courier|consol/.test(fam) ? 'mono' : /serif|times|georgia/.test(fam) && !/sans/.test(fam) ? 'serif' : 'sans';
      const first = el.kids.find((c) => c.name === 'tspan') || { attrs: {} }, [x, y] = ap(mt, userLen(nums(A.x ?? first.attrs.x)[0]), userLen(nums(A.y ?? first.attrs.y)[0])); if (!axis) note('turned or slanted text, set straight');
      out.push({ kind: 'text', x, y: y - 0.925 * size, w: Math.max(...words.map((l) => l.length)) * size * 0.55, h: words.length * size * LINE_HEIGHT, size, font, weight: /bold|[6-9]00/.test(String(s['font-weight'] || '')) ? 700 : 400, align: { middle: 'center', end: 'right' }[s['text-anchor']] || 'left', text: words.join('\n'), fill: fill || { color: '#000000', opacity: 1 }, name }); // y is the baseline: the box starts above it
      return;
    }
    if (el.kids.length) for (const c of el.kids) walkEl(c, mt, s); else note(`<${el.name}> elements`);
  };
  walkEl(svg, base, {});
  return { nodes: out, notes: [...notes].map(([what, n]) => `${n} × ${what}`) };
}
