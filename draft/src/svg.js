// SVG in and out. Out: a page, a frame or the picked layers as an SVG measured in millimetres, so it prints and imports at true size.
// In: rectangles, circles, ellipses, lines, polylines, polygons, paths (every command, arcs included) and plain text, with groups and
// transforms, and colours from attributes, style attributes and <style> rules for a class, a tag or an id; whatever Draft cannot carry
// (images, gradients, patterns, clipping, filters, symbols) is listed in the notes, never dropped silently. A small XML reader is used, so
// this works without a browser. No DOM.
import { segments, asPath, LINE_HEIGHT, FONTS } from './shapes.js';
import { readColour, alphaOf } from './colours.js';
import { walk, isEmpty, lapping } from './scene.js';
import { inkBoxes, wordsWidth } from './words.js';
import { evenOdd } from './regions.js';
import { UNITS } from './units.js';

const n6 = (v) => String(Math.round(v * 1e4) / 1e4);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ───────── out
/** Half the widest stroke that can reach past the shapes' box; a frame clips what is inside it, so it adds none. */
export const strokePad = (nodes) => Math.max(0, ...nodes.filter((n) => n.type !== 'frame').flatMap((n) => [...walk([n])].map(({ node }) => (node.stroke && !node.hidden ? node.stroke.width / 2 : 0))));
/** Only a closed path has an inside to fill; an open one is a line, as it is on the page and in a PDF. */
function styleAttrs(n) {
  const a = [];
  if (n.fill && (n.type !== 'path' || n.closed)) { a.push(`fill="${n.fill.color}"`); if (n.fill.opacity < 1) a.push(`fill-opacity="${n6(n.fill.opacity)}"`); } else a.push('fill="none"');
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
  const id = ` id="${esc(n.id)}"`, named = n.name && n.type !== 'text' ? ` data-name="${esc(n.name)}"` : '', kids = (list) => list.map((k) => nodeSVG(k, defs, ind + '  ')).join('');
  if (n.type === 'group') return `${ind}<g${id} data-name="${esc(n.name)}">\n${kids(n.children || [])}${ind}</g>\n`;
  if (n.type === 'frame') { // a frame without a fill is clear, as it is on the canvas
    const clip = `clip-${defs.length}`; defs.push(`<clipPath id="${clip}"><rect x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}"/></clipPath>`);
    return `${ind}<g${id} data-name="${esc(n.name)}" clip-path="url(#${clip})">\n${n.fill ? `${ind}  <rect x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}" fill="${n.fill.color}"${n.fill.opacity < 1 ? ` fill-opacity="${n6(n.fill.opacity)}"` : ''}/>\n` : ''}${kids(n.children || [])}${ind}</g>\n`;
  }
  if (n.type === 'rect') return `${ind}<rect${id} x="${n6(n.x)}" y="${n6(n.y)}" width="${n6(n.w)}" height="${n6(n.h)}"${n.radius ? ` rx="${n6(Math.min(n.radius, n.w / 2, n.h / 2))}"` : ''} ${styleAttrs(n)}${named}/>\n`;
  if (n.type === 'ellipse') return `${ind}<ellipse${id} cx="${n6(n.x + n.w / 2)}" cy="${n6(n.y + n.h / 2)}" rx="${n6(n.w / 2)}" ry="${n6(n.h / 2)}" ${styleAttrs(n)}${named}/>\n`;
  if (n.type === 'path') return `${ind}<path${id} d="${pathData(n)}"${n.rings || n.fill && n.closed && n.anchors.length > 3 ? ' fill-rule="evenodd"' : ''} ${styleAttrs(n)}${named}/>\n`;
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
  const shown = nodes.filter((n) => !n.hidden), b = box || inkBoxes(shown);
  if (!shown.length || isEmpty(b)) return '';
  const pad = strokePad(shown); // keep half a stroke on the outside
  const x = b.x0 - (box ? 0 : pad), y = b.y0 - (box ? 0 : pad), w = Math.max(b.x1 - b.x0 + (box ? 0 : 2 * pad), 1e-3), h = Math.max(b.y1 - b.y0 + (box ? 0 : 2 * pad), 1e-3), defs = [];
  const body = shown.map((n) => nodeSVG(n, defs, '  ')).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${n6(w)}mm" height="${n6(h)}mm" viewBox="${n6(x)} ${n6(y)} ${n6(w)} ${n6(h)}">\n  <title>${esc(title)}</title>\n${defs.length ? `  <defs>${defs.join('')}</defs>\n` : ''}${body}</svg>\n`;
}

// ───────── in: a small XML reader
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s, own = null) => s.replace(/&(#x[0-9a-f]+|#\d+|[\w.-]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? (own && own.get(e)) ?? m));
/** Elements as { name, attrs, kids, text, parts } from XML text (parts: the text and the elements in the order they were written); comments, doctypes and processing instructions are skipped. */
export function readXML(text) {
  const root = { name: '#root', attrs: {}, kids: [], parts: [], text: '' }, stack = [root], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([\w:.-]+)\s*>|<\s*([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const own = new Map(); for (const d of text.matchAll(/<!ENTITY\s+([\w.-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) own.set(d[1], unesc(d[2] ?? d[3])); // names a file gives to texts it repeats, as older drawing programs do with their styles
  let m;
  while ((m = re.exec(text))) {
    const top = stack.at(-1);
    if (m[1] !== undefined) { top.text += m[1]; top.parts.push(m[1]); }
    else if (m[2]) { while (stack.length > 1 && stack.pop().name !== m[2]); }
    else if (m[3]) {
      const attrs = {}; for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unesc(a[2] ?? a[3], own);
      const el = { name: m[3].replace(/^svg:/, ''), attrs, kids: [], parts: [], text: '' }; top.kids.push(el); top.parts.push(el); if (!m[5]) stack.push(el);
    } else if (m[6]) { const t = unesc(m[6], own); top.text += t; top.parts.push(t); }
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
    const a = nums(args), unit = /^(?:rotate|skew)/.test(f) && (args.match(/rad|grad|turn/) || [])[0], r = (a[0] || 0) * (unit ? { rad: 1, grad: Math.PI / 200, turn: 2 * Math.PI }[unit] : Math.PI / 180);
    const t = f === 'translateX' ? [1, 0, 0, 1, a[0] || 0, 0] : f === 'translateY' ? [1, 0, 0, 1, 0, a[0] || 0] : f === 'scaleX' ? [a[0] ?? 1, 0, 0, 1, 0, 0] : f === 'scaleY' ? [1, 0, 0, a[0] ?? 1, 0, 0] : f === 'matrix' && a.length === 6 ? a : f === 'translate' ? [1, 0, 0, 1, a[0] || 0, a[1] || 0] : f === 'scale' ? [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]
      : f === 'rotate' ? mul(mul([1, 0, 0, 1, a[1] || 0, a[2] || 0], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -(a[1] || 0), -(a[2] || 0)])
        : f === 'skewX' ? [1, 0, Math.tan(r), 1, 0, 0] : f === 'skewY' ? [1, Math.tan(r), 0, 1, 0, 0] : I;
    m = mul(m, t);
  }
  return m;
}
/** A paint: { color, opacity }, 'none', { url } for a gradient or pattern, null when not set; `lost` is told of a colour this does not know. */
function paint(v, current, lost) {
  if (v === undefined || v === null || v === '' || v === 'inherit') return null; const s = String(v).trim().replace(/\s*!important$/, ''), l = s.toLowerCase();
  if (l === 'none' || l === 'transparent') return 'none'; if (l === 'currentcolor') return paint(current || '#000000', null, lost); if (l.startsWith('url(')) return { url: s };
  const c = readColour(l); if (!c) lost(); return c || { color: '#000000', opacity: 1 };
}
const STYLE_KEYS = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'display', 'visibility', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'font-size', 'font-family', 'font-weight', 'font-style', 'letter-spacing', 'mix-blend-mode', 'text-anchor', 'color', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end', 'marker', 'vector-effect', 'transform', 'transform-origin', 'dominant-baseline', 'alignment-baseline', 'stroke-dashoffset'];
const declared = (text, s = {}) => { for (const part of String(text || '').split(';')) { const [k, ...v] = part.split(':'), key = (k || '').trim().toLowerCase(); if (STYLE_KEYS.includes(key) && v.length) s[key] = v.join(':').replace(/!important/i, '').trim(); } return s; };
/** The rules of every <style> in the file that name a tag, a class or an id, in the order they win: [{ tag, id, classes, set }]. */
export function readStyles(root, note = () => {}) {
  const text = [], rules = []; const look = (el) => { if (el.name === 'style') text.push(el.text); el.kids.forEach(look); }; look(root);
  const css = text.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:import|charset|namespace)[^;]*;/g, '').replace(/@[\w-]+[^{};]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, (m) => { if (!/^@font-face/.test(m)) note('style rules Draft does not follow'); return ''; });
  let order = 0;
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const set = declared(body); if (!Object.keys(set).length) continue;
    for (const one of sel.split(',').map((x) => x.trim()).filter(Boolean)) {
      const m = one.match(/^([a-z][\w-]*|\*)?((?:[.#][\w-]+)*)$/i); if (!m) { note('style rules Draft does not follow'); continue; }
      const marks = m[2].match(/[.#][\w-]+/g) || [], classes = marks.filter((x) => x[0] === '.').map((x) => x.slice(1)), id = (marks.find((x) => x[0] === '#') || '').slice(1), tag = m[1] && m[1] !== '*' ? m[1] : '';
      rules.push({ tag, id, classes, set, weight: (id ? 100 : 0) + classes.length * 10 + (tag ? 1 : 0), order: order++ });
    }
  }
  return rules.sort((a, b) => a.weight - b.weight || a.order - b.order);
}
/** An element's own style: its attributes, then the rules that name it, then its style attribute. */
function ownStyle(el, rules) {
  const s = {}; for (const k of STYLE_KEYS) if (el.attrs[k] !== undefined) s[k] = el.attrs[k];
  if (rules.length) { const cls = String(el.attrs.class || '').split(/\s+/); for (const r of rules) if ((!r.tag || r.tag === el.name) && (!r.id || r.id === el.attrs.id) && r.classes.every((c) => cls.includes(c))) Object.assign(s, r.set); }
  return declared(el.attrs.style, s);
}
/** A length in user units from an attribute such as 10, 10px, 2mm, 1in or, of `whole`, 50%. */
const userLen = (v, def = 0, whole = 100) => { if (v === undefined) return def; const n = parseFloat(v); if (!Number.isFinite(n)) return def; const u = String(v).trim().replace(/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i, ''); return u === '%' ? (n / 100) * whole : u in UNITS && u !== 'px' ? (n * UNITS[u]) / UNITS.px : n; };

// ───────── in: path data
const SHORT = new Error('the path data ends too soon');
/** Path data as subpaths of { x, y, ix?, iy?, ox?, oy? } anchors with a `closed` flag, in the path's own units. */
export function parsePathData(d) {
  const src = String(d || ''), subs = [], NUM = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy, FLAG = /[\s,]*([01])/y, CMD = /[\s,]*([a-df-z])/iy;
  const take = (re) => { re.lastIndex = i; const m = re.exec(src); if (!m) return null; i = re.lastIndex; return m[1]; };
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null, lastC = null, lastQ = null;
  const num = () => { const v = take(NUM); if (v === null) throw SHORT; return Number(v); }, flag = () => { const v = take(FLAG); if (v === null) throw SHORT; return Number(v); }; // the two flags of an arc are one digit each and may stand against the next number ("a2 2 0 00-2 2")
  const more = () => { NUM.lastIndex = i; return NUM.test(src); };
  const start = (px, py) => { cur = { anchors: [{ x: px, y: py }], closed: false }; subs.push(cur); sx = px; sy = py; };
  const line = (px, py) => { if (!cur) start(x, y); cur.anchors.push({ x: px, y: py }); };
  const cubic = (c1x, c1y, c2x, c2y, px, py) => { if (!cur) start(x, y); const a = cur.anchors.at(-1); a.ox = c1x; a.oy = c1y; cur.anchors.push({ x: px, y: py, ix: c2x, iy: c2y }); };
  try { for (;;) {
    const next = take(CMD); if (next) cmd = next; else if (!cmd || !more()) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { const a = cur.anchors[0], z = cur.anchors.at(-1); if (cur.anchors.length > 1 && Math.abs(a.x - z.x) < 1e-9 && Math.abs(a.y - z.y) < 1e-9) { if (z.ix !== undefined) { a.ix = z.ix; a.iy = z.iy; } cur.anchors.pop(); } cur.closed = true; } x = sx; y = sy; cur = null; cmd = ''; lastC = lastQ = null; continue; }
    if (!more()) { cmd = ''; continue; }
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
      const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), px = ox + num(), py = oy + num();
      for (const c of arcToCubics(x, y, rx, ry, rot, large, sweep, px, py)) cubic(...c); x = px; y = py; lastC = lastQ = null;
    } else break;
  } } catch (e) { if (e !== SHORT) throw e; } // data that stops in the middle of a command draws what came before it, as browsers do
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
/** A view box fitted into a width and a height, as a map: whole and in the middle unless preserveAspectRatio says otherwise. */
function viewOf([x, y, w, h], W, H, how) {
  const [, px = 'Mid', py = 'Mid'] = /x(Min|Mid|Max)Y(Min|Mid|Max)/.exec(how || '') || [], part = { Min: 0, Mid: 0.5, Max: 1 }; let kx = W / w, ky = H / h; if (!/none/.test(how || '')) kx = ky = /slice/.test(how || '') ? Math.max(kx, ky) : Math.min(kx, ky);
  return [kx, 0, 0, ky, (W - w * kx) * part[px] - x * kx, (H - h * ky) * part[py] - y * ky];
}
/** An open outline whose last point lies on its first, as a closed one. */
function shut(p, near) {
  const a = p.anchors[0], z = p.anchors.at(-1); if (p.closed || p.anchors.length < 4 && !p.anchors.some((q) => q.ix !== undefined) || p.anchors.length < 3 || Math.hypot(a.x - z.x, a.y - z.y) > near) return p;
  return { ...p, closed: true, anchors: p.anchors.slice(0, -1).map((q, i) => (i || z.ix === undefined ? q : { ...q, ix: z.ix, iy: z.iy })) };
}
const HOLDERS = new Set(['g', 'svg', 'a', 'switch']);
/** A transform about its own origin, when the file names one in units; about a share of the shape (50%, center) it is told. */
function aboutOrigin(t, origin, odd) {
  if (!origin || (Math.abs(t[0] - 1) < 1e-12 && Math.abs(t[3] - 1) < 1e-12 && !t[1] && !t[2])) return t; if (!/^[-+\d.\s]+(?:px)?(?:\s+[-+\d.]+(?:px)?)*$/i.test(origin.trim())) { if (!/^(?:0%?|left|top)(?:\s+(?:0%?|left|top))?$/i.test(origin.trim())) odd(); return t; }
  const [x, y = 0] = nums(origin); return mul(mul([1, 0, 0, 1, x, y], t), [1, 0, 0, 1, -x, -y]);
}
/** How far below the line it stands on a text is moved, in sizes, for where the file says that line runs. */
const LINE_AT = { middle: 0.26, central: 0.35, hanging: 0.72, mathematical: 0.45, 'text-before-edge': 0.9, 'text-top': 0.9, 'before-edge': 0.9, 'text-after-edge': -0.21, 'text-bottom': -0.21, 'after-edge': -0.21, ideographic: -0.21 };
const SKIP = new Set(['defs', 'title', 'desc', 'metadata', 'style', 'script', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'symbol', 'marker']);
const mapAnchor = (m, a) => { const o = {}; [o.x, o.y] = ap(m, a.x, a.y); if (a.ix !== undefined) [o.ix, o.iy] = ap(m, a.ix, a.iy); if (a.ox !== undefined) [o.ox, o.oy] = ap(m, a.ox, a.oy); return o; };
const spaces = (t) => String(t).replace(/\s+/g, ' ');
/**
 * The lines of a <text>, in the order they are read: words in and between inline <tspan>s run on, a <tspan> with a place of its own (x, or a
 * step down) starts a line. { lines, at } where `at` is the element that holds the first place; `mixed` is called when parts differ in style.
 */
function textLines(el, mixed) {
  const lines = ['']; let at = null, began = false;
  const go = (e, top) => { for (const p of e.parts) {
    if (typeof p === 'string') { lines[lines.length - 1] += spaces(p); continue; } if (!['tspan', 'a', 'textPath'].includes(p.name)) continue;
    const A = p.attrs, placed = top && (A.x !== undefined || (A.dy !== undefined && parseFloat(A.dy) !== 0) || (A.y !== undefined && A.x === undefined));
    if (placed) { if (began || lines[0].trim()) lines.push(''); began = true; at = at || p; }
    if (['fill', 'font-weight', 'font-size', 'font-family', 'font-style', 'style', 'class'].some((k) => A[k] !== undefined) && (!placed || e.parts.filter((q) => typeof q !== 'string').length > 1 && e.parts.some((q) => typeof q !== 'string' && ['fill', 'font-weight', 'font-size', 'class', 'style'].some((k) => q.attrs[k] !== A[k])))) mixed();
    go(p, false);
  } };
  go(el, true); while (lines.length > 1 && !lines.at(-1).trim()) lines.pop(); return { lines: lines.map((l) => l.trim()), at };
}

/**
 * Shapes from SVG text: { nodes, notes }. Nodes are add_shape inputs ({ kind, x, y, w, h | anchors, closed, rings, fill, stroke,
 * text... }) in millimetres. Notes say, in words, what could not be brought in or was changed. A file that gives no size is read at `ppi` user
 * units to the inch, and `sizeless` says so.
 */
export function fromSVG(text, { ppi = 96 } = {}) {
  const root = readXML(text), svg = root.kids.find((k) => k.name === 'svg'), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1), out = [];
  if (!svg) throw new Error('This is not an SVG file: it has no <svg> element.');
  const rules = readStyles(root, note), vb = nums(svg.attrs.viewBox), wAttr = svg.attrs.width, hAttr = svg.attrs.height;
  const sizeOf = (v) => (v && !String(v).endsWith('%') && parseFloat(v) > 0 ? userLen(v) : null), W = sizeOf(wAttr), H = sizeOf(hAttr), box = vb.length === 4 && vb[2] > 0 && vb[3] > 0, sizeless = W === null && H === null;
  let VW = box ? vb[2] : W ?? 300, VH = box ? vb[3] : H ?? 150, VD = Math.hypot(VW, VH) / Math.SQRT2;
  const base = sizeless ? [25.4 / ppi, 0, 0, 25.4 / ppi, 0, 0] : mul([UNITS.px, 0, 0, UNITS.px, 0, 0], box ? viewOf(vb, W ?? (H * vb[2]) / vb[3], H ?? (W * vb[3]) / vb[2], svg.attrs.preserveAspectRatio) : [1, 0, 0, 1, 0, 0]);
  const lost = () => note('colours Draft does not know, drawn black');
  const called = (A) => { const own = A['inkscape:label'] || A['data-name'], id = A.id; return own || (id && !/^(?:[a-z]+[-_]?\d[\d-]*|(?:s|gr|f)_[a-z0-9]{8,}|svg|path|rect)$/i.test(id) ? id : undefined); }; // an id a program made up is no name
  let into = out; // the list shapes go to: the file's own, or that of the group they are in
  const walkEl = (el, m, st, seen = false) => {
    if (SKIP.has(el.name) || el.name.includes(':')) return; // what has a prefix is some program's own setting, nothing to draw
    const own = ownStyle(el, rules), { 'clip-path': clip, mask, filter, 'mix-blend-mode': blend, 'marker-start': ms, 'marker-mid': mm, 'marker-end': me, marker, opacity, 'vector-effect': effect, display, transform, 'transform-origin': origin, 'alignment-baseline': aligned, ...rest } = own, s = { ...st, ...rest };
    if (display === 'none' && !seen && el.name !== 'g') { note('hidden shapes, left out'); return; }
    if (display === 'none' && !seen) { // switched off in the file: it comes in switched off
      const was = into, got = []; into = got; walkEl(el, m, st, true); into = was; if (got.length) { note('hidden layers, brought in hidden'); into.push(got.length === 1 && got[0].kind === 'group' ? { ...got[0], hidden: true } : { kind: 'group', name: called(el.attrs) || 'Hidden', hidden: true, children: got }); } return;
    }
    if ((s.visibility === 'hidden' || s.visibility === 'collapse') && !HOLDERS.has(el.name)) { note('hidden shapes, left out'); return; } const set = (v) => v !== undefined && v !== 'none';
    if (set(clip)) note('clipped areas, shown whole'); if (set(mask)) note('masks, left off'); if (set(filter)) note('filters such as shadows and blurs'); if (set(blend) && blend !== 'normal') note('blend modes, drawn plainly'); if ([ms, mm, me, marker].some(set)) note('arrowheads and other markers');
    const op = alphaOf(opacity) * (st.op ?? 1); s.op = op;
    const mt = transform && transform !== 'none' ? mul(m, aboutOrigin(parseTransform(transform), origin, () => note('shapes turned or scaled about a point of their own, which may lie elsewhere'))) : m, A = el.attrs, len = (v, def, whole) => userLen(v, def, whole);
    if (el.name === 'svg' && el !== svg) { // a drawing inside the drawing, with a place, a size and units of its own
      const v = nums(A.viewBox), x = len(A.x, 0, VW), y = len(A.y, 0, VH), w = len(A.width, VW, VW), h = len(A.height, VH, VH), own = v.length === 4 && v[2] > 0 && v[3] > 0, was = [VW, VH, VD]; if (!(w > 0 && h > 0)) return;
      [VW, VH] = own ? [v[2], v[3]] : [w, h]; VD = Math.hypot(VW, VH) / Math.SQRT2; const inner = mul(mt, mul([1, 0, 0, 1, x, y], own ? viewOf(v, w, h, A.preserveAspectRatio) : [1, 0, 0, 1, 0, 0])); for (const c of el.kids) walkEl(c, inner, s); [VW, VH, VD] = was; return;
    }
    if (el.name === 'g' || el.name === 'svg' || el.name === 'a' || el.name === 'switch') {
      const was = into, got = []; if (el.name === 'g') into = got; for (const c of el.kids) walkEl(c, mt, s); into = was; if (!got.length) return; if (alphaOf(opacity) < 1 && lapping(got)) note('see-through groups, whose overlapping shapes show through each other'); // groups stay groups, and the layers of a drawing program keep their names; a group round one thing that says nothing of it goes
      const name = called(A), layer = A['inkscape:groupmode'] === 'layer' ? name || A.id : undefined; if (got.length === 1 && !name && !layer) into.push(got[0]); else into.push({ kind: 'group', ...(name ? { name } : {}), ...(layer ? { layer } : {}), children: got }); return;
    }
    if (['image', 'use', 'foreignObject'].includes(el.name)) { note(el.name === 'image' ? 'pictures' : el.name === 'use' ? 'reused symbols' : 'embedded HTML'); return; }
    const inked = (v, what) => { const c = paint(v, s.color, lost); if (c && c.url) { note(`gradient or pattern ${what}, drawn as flat grey`); return { color: '#9aa3ad', opacity: 1 }; } return c && c !== 'none' ? c : null; }, r3 = (v) => Math.round(v * 1000) / 1000;
    const fc = inked(s.fill ?? '#000000', 'fills'), sc = inked(s.stroke ?? 'none', 'strokes'), scale = Math.sqrt(Math.abs(mt[0] * mt[3] - mt[1] * mt[2])) || 1;
    const fill = fc ? { color: fc.color, opacity: r3(op * fc.opacity * alphaOf(s['fill-opacity'])) } : null;
    const per = effect === 'non-scaling-stroke' ? (sizeless ? 25.4 / ppi : UNITS.px) : scale; // such a line has the width it says on the page, however the shape is scaled
    const dash = s['stroke-dasharray'] && s['stroke-dasharray'] !== 'none' ? nums(s['stroke-dasharray']).map((v) => v * per) : null, sw = userLen(s['stroke-width'], 1, VD) * per;
    const stroke = sc && sw > 0 ? { color: sc.color, width: Math.max(sw, 0.001), opacity: r3(op * sc.opacity * alphaOf(s['stroke-opacity'])), cap: ['butt', 'round', 'square'].includes(s['stroke-linecap']) ? s['stroke-linecap'] : 'butt', join: ['miter', 'round', 'bevel'].includes(s['stroke-linejoin']) ? s['stroke-linejoin'] : 'miter', ...(dash && dash.some((v) => v > 0) ? { dash: dash.slice(0, 8) } : {}) } : null;
    if (stroke && dash && userLen(s['stroke-dashoffset'], 0, VD)) note('dashes that start part of the way, drawn from their start');
    if (stroke && el.name !== 'text' && effect !== 'non-scaling-stroke') { const a = Math.hypot(mt[0], mt[1]), b = Math.hypot(mt[2], mt[3]); if (Math.abs(a - b) > 0.01 * Math.max(a, b) || Math.abs(mt[0] * mt[2] + mt[1] * mt[3]) > 0.01 * a * b) note('lines stretched or slanted by the file, drawn in one width'); }
    const style = { fill, stroke }, axis = Math.abs(mt[1]) < 1e-12 && Math.abs(mt[2]) < 1e-12 && mt[0] > 0 && mt[3] > 0;
    const pushPath = (subs, name) => {
      const keep = subs.filter((p) => p.anchors.length >= 2).map((p) => shut(p, 1e-3 / scale)); if (!keep.length) return; const mapped = (p) => p.anchors.map((a) => mapAnchor(mt, a)), put = (rings, o) => { if (rings.length) into.push({ kind: 'path', anchors: rings[0], closed: true, rings: rings.slice(1), ...o, name }); };
      // Draft fills even-odd; SVG fills everything an outline goes round unless it says otherwise, so an outline over itself is redrawn to fill the same
      const many = (list, o) => {
        if (!list.length) return; const rings = list.map(mapped), same = !o.fill || s['fill-rule'] === 'evenodd' ? null : evenOdd(rings); if (same === undefined) note('outlines over each other, left empty where they overlap');
        if (!same) put(rings, o); else { put(same, { fill: o.fill, stroke: null }); if (o.stroke) put(rings, { fill: null, stroke: o.stroke }); }
      };
      const open = keep.filter((p) => !p.closed), closed = keep.filter((p) => p.closed), area = keep.filter((p) => p.closed || p.anchors.length > 2 || p.anchors.some((a) => a.ox !== undefined));
      if (!open.length) { many(closed, style); return; }
      if (fill) many(area, { fill, stroke: null }); // a fill closes an outline that was left open, its stroke does not
      if (stroke) { many(closed, { fill: null, stroke }); for (const p of open) into.push({ kind: 'path', anchors: mapped(p), closed: false, fill: null, stroke, name }); } else if (!area.length) note('shapes with no fill and no stroke');
    };
    const name = called(A);
    if (!fill && !stroke && el.name !== 'text') { note('shapes with no fill and no stroke'); return; }
    if (el.name === 'rect') {
      const x = len(A.x, 0, VW), y = len(A.y, 0, VH), w = len(A.width, 0, VW), h = len(A.height, 0, VH); if (!(w > 0 && h > 0)) return;
      const rx = Math.min(len(A.rx ?? A.ry, 0, VW), w / 2), ry = Math.min(len(A.ry ?? A.rx, 0, VH), h / 2);
      if (axis && Math.abs(rx - ry) < 1e-9 && Math.abs(mt[0] - mt[3]) < 1e-9 * mt[0] || axis && !(rx > 0 && ry > 0)) { const [x0, y0] = ap(mt, x, y), [x1, y1] = ap(mt, x + w, y + h); into.push({ kind: 'rect', x: x0, y: y0, w: x1 - x0, h: y1 - y0, ...(rx > 0 && ry > 0 ? { radius: rx * mt[0] } : {}), ...style, name }); return; }
      if (!(rx > 0 && ry > 0) || Math.abs(rx - ry) < 1e-9) { pushPath([asPath({ type: 'rect', x, y, w, h, radius: ry > 0 ? rx : 0 })], name); return; }
      const q = asPath({ type: 'rect', x: x / rx, y: y / ry, w: w / rx, h: h / ry, radius: 1 }); pushPath([{ closed: true, anchors: q.anchors.map((a) => mapAnchor([rx, 0, 0, ry, 0, 0], a)) }], name); return;
    }
    if (el.name === 'circle' || el.name === 'ellipse') {
      const cx = len(A.cx, 0, VW), cy = len(A.cy, 0, VH), rx = el.name === 'circle' ? len(A.r, 0, VD) : len(A.rx, 0, VW), ry = el.name === 'circle' ? rx : len(A.ry, 0, VH); if (!(rx > 0 && ry > 0)) return;
      if (axis) { const [x0, y0] = ap(mt, cx - rx, cy - ry), [x1, y1] = ap(mt, cx + rx, cy + ry); into.push({ kind: 'ellipse', x: x0, y: y0, w: x1 - x0, h: y1 - y0, ...style, name }); return; }
      pushPath([asPath({ type: 'ellipse', x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry })], name); return;
    }
    if (el.name === 'line') { pushPath([{ anchors: [{ x: len(A.x1, 0, VW), y: len(A.y1, 0, VH) }, { x: len(A.x2, 0, VW), y: len(A.y2, 0, VH) }], closed: false }], name); return; }
    if (el.name === 'polyline' || el.name === 'polygon') { const p = nums(A.points), anchors = []; for (let j = 0; j + 1 < p.length; j += 2) anchors.push({ x: p[j], y: p[j + 1] }); pushPath([{ anchors, closed: el.name === 'polygon' }], name); return; }
    if (el.name === 'path') { pushPath(parsePathData(A.d), name); return; }
    if (el.name === 'text') {
      let several = false; const { lines: words, at } = textLines(el, () => { several = true; }); if (!words.some(Boolean)) return; if (several) note('text in more than one style, given one'); if (/italic|oblique/.test(s['font-style'] || '')) note('slanted letters, set upright'); if (parseFloat(s['letter-spacing'])) note('letters set wide or close, set plainly');
      const size = userLen(s['font-size'], 16) * scale, fam = String(s['font-family'] || '').toLowerCase(), font = /mono|courier|consol/.test(fam) ? 'mono' : /serif|times|georgia/.test(fam) && !/sans/.test(fam) ? 'serif' : 'sans', first = (v, whole) => userLen(String(v ?? '').trim().split(/[\s,]+/)[0] || undefined, 0, whole);
      const own1 = at ? at.attrs : {}, em = userLen(s['font-size'], 16), step = (v) => (/em\s*$/.test(String(v ?? '')) ? parseFloat(v) * em : first(v, VH)) || 0, base = own1['dominant-baseline'] || aligned || s['dominant-baseline'], [x, y] = ap(mt, first(A.x ?? own1.x, VW) + step(A.dx) + step(own1.dx), first(A.y ?? own1.y, VH) + step(A.dy) + step(own1.dy) + (LINE_AT[base] || 0) * em); if (!axis) note('turned or slanted text, set straight');
      const align = { middle: 'center', end: 'right' }[s['text-anchor']] || 'left', weight = /bold|[6-9]00/.test(String(s['font-weight'] || '')) ? 700 : 400, w = wordsWidth({ text: words.join('\n'), size, font, weight });
      into.push({ kind: 'text', x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: y - 0.925 * size, w, h: words.length * size * LINE_HEIGHT, size, font, weight, align, text: words.join('\n'), fill: fill || { color: '#000000', opacity: 1 }, name }); // y is the baseline: the box starts above it
      return;
    }
    if (el.kids.length) for (const c of el.kids) walkEl(c, mt, s); else note(`"${el.name}" items`);
  };
  walkEl(svg, base, {});
  return { nodes: out, notes: [...notes].map(([what, n]) => `${n} × ${what}`), ...(sizeless ? { sizeless: true } : {}) };
}
