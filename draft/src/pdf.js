// PDF out: a page, a frame or the picked layers as a vector PDF at true size (1 mm on screen is 1 mm on paper). Fills, strokes,
// dashes, opacity, holes and clipping by frames are kept; text uses the PDF's own Helvetica, Times or Courier, so letters outside
// Western European ones print as "?" (the notes say so). No DOM, no library.
import { segments, LINE_HEIGHT } from './shapes.js';
import { boxOf, isEmpty } from './scene.js';
import { strokePad } from './svg.js';

const PT = 72 / 25.4, f3 = (v) => (Math.round(v * 1000) / 1000).toString();
const rgb = (hex) => [1, 3, 5].map((i) => f3(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const BASE = { sans: ['Helvetica', 'Helvetica-Bold'], serif: ['Times-Roman', 'Times-Bold'], mono: ['Courier', 'Courier-Bold'] };
/** Text in a PDF string, Latin-1 only (WinAnsi); anything else becomes "?". */
const pdfText = (s, miss) => '(' + [...String(s)].map((c) => { const k = c.codePointAt(0); if (k > 255) { miss.n++; return '?'; } return c === '(' || c === ')' || c === '\\' ? '\\' + c : k < 32 ? ' ' : c; }).join('') + ')';
const latin1 = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 255));

/** A PDF of `nodes` cropped to `box` (their box when not given). Returns { bytes: Uint8Array, notes }. */
export function toPDF(nodes, { box = null, title = 'Alloy Draft' } = {}) {
  const shown = nodes.filter((n) => !n.hidden), b = box || shown.reduce((acc, n) => { const q = boxOf(n); return isEmpty(q) ? acc : { x0: Math.min(acc.x0, q.x0), y0: Math.min(acc.y0, q.y0), x1: Math.max(acc.x1, q.x1), y1: Math.max(acc.y1, q.y1) }; }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  if (!shown.length || isEmpty(b)) throw new Error('There is nothing to put in the PDF.');
  const pad = box ? 0 : strokePad(shown);
  const X = (x) => f3((x - b.x0 + pad) * PT), H = (b.y1 - b.y0 + 2 * pad) * PT, Y = (y) => f3(H - (y - b.y0 + pad) * PT), W = (b.x1 - b.x0 + 2 * pad) * PT;
  const alphas = new Map(), fonts = new Map(), miss = { n: 0 };
  const gs = (a) => { if (a >= 1) return ''; const k = f3(a); if (!alphas.has(k)) alphas.set(k, `GA${alphas.size}`); return `/${alphas.get(k)} gs\n`; };
  const pathOps = (n) => {
    if (n.type === 'rect' && !n.radius || n.type === 'frame') return `${X(n.x)} ${Y(n.y + n.h)} ${f3(n.w * PT)} ${f3(n.h * PT)} re\n`;
    let a; if (n.type === 'rect') { const r = Math.min(n.radius, n.w / 2, n.h / 2), k = 0.5522847498 * r, x = n.x, y = n.y, w = n.w, h = n.h; a = { anchors: [{ x: x + r, y, ix: x + r - k, iy: y }, { x: x + w - r, y, ox: x + w - r + k, oy: y }, { x: x + w, y: y + r, ix: x + w, iy: y + r - k }, { x: x + w, y: y + h - r, ox: x + w, oy: y + h - r + k }, { x: x + w - r, y: y + h, ix: x + w - r + k, iy: y + h }, { x: x + r, y: y + h, ox: x + r - k, oy: y + h }, { x, y: y + h - r, ix: x, iy: y + h - r + k }, { x, y: y + r, ox: x, oy: y + r - k }], closed: true }; }
    else if (n.type === 'ellipse') { const cx = n.x + n.w / 2, cy = n.y + n.h / 2, rx = n.w / 2, ry = n.h / 2, k = 0.5522847498; a = { closed: true, anchors: [[cx + rx, cy, 0, 1], [cx, cy + ry, -1, 0], [cx - rx, cy, 0, -1], [cx, cy - ry, 1, 0]].map(([x, y, tx, ty]) => ({ x, y, ix: x - tx * k * rx, iy: y - ty * k * ry, ox: x + tx * k * rx, oy: y + ty * k * ry })) }; }
    else a = n;
    let o = '';
    for (const [list, shut] of [[a.anchors, a.closed], ...(a.rings || []).map((r) => [r, true])]) {
      if (!list.length) continue; o += `${X(list[0].x)} ${Y(list[0].y)} m\n`;
      for (const [, c1, c2, q] of segments(list, shut)) o += `${X(c1[0])} ${Y(c1[1])} ${X(c2[0])} ${Y(c2[1])} ${X(q[0])} ${Y(q[1])} c\n`;
      if (shut) o += 'h\n';
    }
    return o;
  };
  const draw = (n) => {
    if (n.hidden) return '';
    if (n.type === 'group') return (n.children || []).map(draw).join('');
    if (n.type === 'frame') return `q\n${gs(n.fill ? n.fill.opacity : 1)}${rgb(n.fill ? n.fill.color : '#ffffff')} rg\n${pathOps(n)}f\n${pathOps(n)}W n\n${(n.children || []).map(draw).join('')}Q\n`;
    if (n.type === 'text') {
      const [reg, bold] = BASE[n.font] || BASE.sans, name = n.weight === 700 ? bold : reg; if (!fonts.has(name)) fonts.set(name, `F${fonts.size}`);
      const size = n.size * PT * 0.95; let o = `q\n${gs(n.fill.opacity)}${rgb(n.fill.color)} rg\nBT\n/${fonts.get(name)} ${f3(size)} Tf\n`;
      String(n.text).split('\n').forEach((l, i) => { o += `1 0 0 1 ${X(n.x)} ${Y(n.y + (i * LINE_HEIGHT + 0.5 * (LINE_HEIGHT - 1) + 0.8) * n.size)} Tm ${pdfText(l, miss)} Tj\n`; });
      return o + 'ET\nQ\n';
    }
    const path = pathOps(n); if (!path) return ''; let o = 'q\n';
    const fill = n.fill && (n.type !== 'path' || n.closed), st = n.stroke;
    if (fill) o += `${gs(n.fill.opacity)}${rgb(n.fill.color)} rg\n${path}f*\n`;
    if (st) o += `${gs(st.opacity)}${rgb(st.color)} RG\n${f3(st.width * PT)} w\n${{ butt: 0, round: 1, square: 2 }[st.cap]} J\n${{ miter: 0, round: 1, bevel: 2 }[st.join]} j\n[${(st.dash || []).map((v) => f3(v * PT)).join(' ')}] 0 d\n${path}S\n`;
    return o + 'Q\n';
  };
  const content = shown.map(draw).join('');
  const objs = [], add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(''), pages = add(''), stream = add(`<< /Length ${latin1(content).length} >>\nstream\n${content}endstream`);
  const fontRefs = [...fonts].map(([name, key]) => `/${key} ${add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`)} 0 R`).join(' ');
  const gsRefs = [...alphas].map(([a, key]) => `/${key} ${add(`<< /Type /ExtGState /ca ${a} /CA ${a} >>`)} 0 R`).join(' ');
  const page = add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${f3(W)} ${f3(H)}] /Contents ${stream} 0 R /Resources << /Font << ${fontRefs} >> /ExtGState << ${gsRefs} >> >> >>`);
  const info = add(`<< /Title ${pdfText(title, { n: 0 })} /Producer (Alloy Draft) >>`);
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`; objs[pages - 1] = `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`;
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offs = [];
  objs.forEach((o, k) => { offs.push(latin1(out).length); out += `${k + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = latin1(out).length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { bytes: latin1(out), notes: miss.n ? [`${miss.n} × letters the PDF's built-in fonts do not have, printed as "?"`] : [] };
}
