// PDF out: a page, a frame or the picked layers as a vector PDF at true size (1 mm on screen is 1 mm on paper). Fills, strokes,
// dashes, opacity, holes and clipping by frames are kept; text uses the PDF's own Helvetica, Times or Courier, set left, centred or right
// by their own widths, so letters outside Western European ones print as "?" (the notes say so). No DOM, no library.
import { segments, asPath, LINE_HEIGHT } from './shapes.js';
import { winAnsi, textWidth } from './pdf-fonts.js';
import { isEmpty } from './scene.js';
import { inkBoxes, pdfFont } from './words.js';
import { strokePad } from './svg.js';

/** The longest side a page may have, in its own units. A longer one is written in larger units (UserUnit, PDF 1.6). */
const LONGEST = 14400;
const PT = 72 / 25.4, f3 = (v) => (Math.round(v * 1000) / 1000).toString();
const rgb = (hex) => [1, 3, 5].map((i) => f3(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
/** Text in a PDF string, in the WinAnsi encoding the fonts are set to; a letter they do not have becomes "?". */
const pdfText = (s, miss) => '(' + [...String(s)].map((c) => { if (c === '\t') return ' '; const k = winAnsi(c); if (!k) { if (c.codePointAt(0) < 32) return ' '; miss.n++; return '?'; } const t = String.fromCharCode(k); return t === '(' || t === ')' || t === '\\' ? '\\' + t : t; }).join('') + ')';
/** Text outside a page (the title), in any script: UTF-16 as hex. */
const pdfUnicode = (s) => '<FEFF' + Array.from({ length: String(s).length }, (_, i) => String(s).charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('') + '>';
const latin1 = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 255));

/** A PDF of `nodes` cropped to `box` (their box when not given). Returns { bytes: Uint8Array, notes }. */
export const toPDF = (nodes, { box = null, title = 'Alloy Draft' } = {}) => toPDFPages([{ nodes, box }], { title });
/** A PDF with a page for each of `sheets` ({ nodes, box? }), each its own size; sheets with nothing to draw are left out. Returns { bytes, notes }. */
export function toPDFPages(sheets, { title = 'Alloy Draft' } = {}) {
  const alphas = new Map(), fonts = new Map(), miss = { n: 0 }, leaves = sheets.map((s) => leaf(s, { alphas, fonts, miss })).filter(Boolean);
  if (!leaves.length) throw new Error('There is nothing to put in the PDF.');
  const objs = [], add = (s) => { objs.push(s); return objs.length; }, catalog = add(''), pages = add('');
  const streams = leaves.map((l) => add(`<< /Length ${latin1(l.content).length} >>\nstream\n${l.content}endstream`));
  const fontRefs = [...fonts].map(([name, key]) => `/${key} ${add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`)} 0 R`).join(' ');
  const gsRefs = [...alphas].map(([a, key]) => `/${key} ${add(`<< /Type /ExtGState /ca ${a} /CA ${a} >>`)} 0 R`).join(' ');
  const kids = leaves.map((l, i) => add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${f3(l.W / l.unit)} ${f3(l.H / l.unit)}]${l.unit > 1 ? ` /UserUnit ${l.unit}` : ''} /Contents ${streams[i]} 0 R /Resources << /Font << ${fontRefs} >> /ExtGState << ${gsRefs} >> >> >>`));
  const info = add(`<< /Title ${pdfUnicode(title)} /Producer (Alloy Draft) >>`);
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`; objs[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const large = leaves.some((l) => l.unit > 1), parts = [`%PDF-${large ? '1.6' : '1.4'}\n%\xe2\xe3\xcf\xd3\n`], offs = []; let at = parts[0].length; // every character here is one byte
  objs.forEach((o, k) => { const t = `${k + 1} 0 obj\n${o}\nendobj\n`; offs.push(at); parts.push(t); at += t.length; });
  parts.push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${at}\n%%EOF\n`);
  return { bytes: latin1(parts.join('')), notes: [...(miss.n ? [`${miss.n} × letters the PDF's built-in fonts do not have, printed as "?"`] : []), ...(large ? ['a page over 5 m long is true size in Acrobat, but some PDF readers show it smaller'] : [])] };
}
/** One sheet as { content, W, H } in points, or null when there is nothing on it. */
function leaf({ nodes, box = null }, { alphas, fonts, miss }) {
  const shown = nodes.filter((n) => !n.hidden), b = box || inkBoxes(shown); if (!shown.length || isEmpty(b)) return null;
  const pad = box ? 0 : strokePad(shown);
  const X = (x) => f3((x - b.x0 + pad) * PT), W = Math.max(0.01, (b.x1 - b.x0 + 2 * pad) * PT), H = Math.max(0.01, (b.y1 - b.y0 + 2 * pad) * PT), Y = (y) => f3(H - (y - b.y0 + pad) * PT);
  const gs = (a) => { if (a >= 1) return ''; const k = f3(a); if (!alphas.has(k)) alphas.set(k, `GA${alphas.size}`); return `/${alphas.get(k)} gs\n`; };
  const pathOps = (n) => {
    if (n.type === 'rect' && !n.radius || n.type === 'frame') return `${X(n.x)} ${Y(n.y + n.h)} ${f3(n.w * PT)} ${f3(n.h * PT)} re\n`;
    const a = asPath(n);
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
    if (n.type === 'frame') return `${n.fill ? `q\n${gs(n.fill.opacity)}${rgb(n.fill.color)} rg\n${pathOps(n)}f\nQ\n` : ''}q\n${pathOps(n)}W n\n${(n.children || []).map(draw).join('')}Q\n`; // the fill keeps its opacity to itself: what is in the frame has its own
    if (n.type === 'text') {
      const name = pdfFont(n); if (!fonts.has(name)) fonts.set(name, `F${fonts.size}`);
      const size = n.size * PT * 0.95; let o = `q\n${gs(n.fill.opacity)}${rgb(n.fill.color)} rg\nBT\n/${fonts.get(name)} ${f3(size)} Tf\n`;
      String(n.text).split('\n').forEach((l, i) => { const room = n.w - (textWidth(l, name) * size) / PT, at = n.x + (n.align === 'center' ? room / 2 : n.align === 'right' ? room : 0); o += `1 0 0 1 ${X(at)} ${Y(n.y + (i * LINE_HEIGHT + 0.5 * (LINE_HEIGHT - 1) + 0.8) * n.size)} Tm ${pdfText(l, miss)} Tj\n`; });
      return o + 'ET\nQ\n';
    }
    const path = pathOps(n); if (!path) return ''; let o = '';
    const fill = n.fill && (n.type !== 'path' || n.closed), st = n.stroke;
    if (fill) o += `q\n${gs(n.fill.opacity)}${rgb(n.fill.color)} rg\n${path}f*\nQ\n`; // fill and stroke each in a state of its own, so one's opacity never reaches the other
    if (st) o += `q\n${gs(st.opacity)}${rgb(st.color)} RG\n${f3(st.width * PT)} w\n${{ butt: 0, round: 1, square: 2 }[st.cap]} J\n${{ miter: 0, round: 1, bevel: 2 }[st.join]} j\n[${(st.dash || []).map((v) => f3(v * PT)).join(' ')}] 0 d\n${path}S\nQ\n`;
    return o;
  };
  const unit = Math.ceil(Math.max(W, H) / LONGEST), drawn = shown.map(draw).join(''); return { content: unit > 1 ? `${(1 / unit).toFixed(9)} 0 0 ${(1 / unit).toFixed(9)} 0 0 cm\n${drawn}` : drawn, W, H, unit };
}
