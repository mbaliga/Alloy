// Display lists to files: SVG, PDF and DXF (R12), and the A-size sheets. Every mark is a vector.
import { fmtLen, pickScale, drawingList, draw, scalesOf, scaleNear, scaleWords, wideOf, cutTo } from './drawings.js';
import { MATERIALS } from './doc.js';
import { missing } from './resolve.js';

const INK = '#1b2328', esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]), F = (v) => String(Math.round(v * 1000) / 1000);
const tint = (m) => { const h = (MATERIALS[m] || MATERIALS.plaster).color, k = 0.45, c = [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k + 255 * (1 - k))); return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''); };
const METRIC = { A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] }, US = { Letter: [279.4, 215.9], Tabloid: [431.8, 279.4], 'Arch C': [609.6, 457.2], 'Arch D': [914.4, 609.6], 'Arch E': [1219.2, 914.4] };
export const SIZES = { ...METRIC, ...US };
/** The papers a building of these units is usually drawn on, small to large, and the one to start with. */
export const papersOf = (units) => Object.keys(units === 'ft' ? US : METRIC), paperOf = (units) => (units === 'ft' ? 'Arch C' : 'A2');

/** A drawing placed on paper: its items in paper millimetres, y up. */
const place = (d, x, y) => { const p = (v) => [(v[0] - d.box.min[0]) / d.scale + x, (v[1] - d.box.min[1]) / d.scale + y]; return d.items.map((i) => (i.k === 'fill' ? { ...i, loops: i.loops.map((l) => l.map(p)) } : i.k === 'text' ? { ...i, at: p(i.at) } : { ...i, pts: i.pts.map(p) })); };

export function svgMarks(items, H) {
  const Y = (y) => F(H - y);
  return items.map((i) => {
    if (i.k === 'fill') return `<path d="${i.loops.map((l) => 'M' + l.map((p) => F(p[0]) + ' ' + Y(p[1])).join('L') + 'Z').join('')}" fill="${i.color || tint(i.mat)}" fill-rule="evenodd"/>`;
    if (i.k === 'text') return `<text x="${F(i.at[0])}" y="${Y(i.at[1])}" font-size="${F(i.size)}" text-anchor="${i.align || 'start'}"${i.bold ? ' font-weight="600"' : ''}${i.rot ? ` transform="rotate(${F(-i.rot)} ${F(i.at[0])} ${Y(i.at[1])})"` : ''}>${esc(i.s)}</text>`;
    return `<path d="M${i.pts.map((p) => F(p[0]) + ' ' + Y(p[1])).join('L')}${i.closed ? 'Z' : ''}" fill="none" stroke="${INK}" stroke-width="${i.w}"${i.dash ? ` stroke-dasharray="${i.dash.join(' ')}"` : ''}${i.tone === 'hatch' ? ' stroke-opacity=".55"' : ''}/>`;
  }).join('\n');
}
const svgDoc = (W, H, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${F(W)}mm" height="${F(H)}mm" viewBox="0 0 ${F(W)} ${F(H)}" font-family="Helvetica, Arial, sans-serif" fill="${INK}" stroke-linecap="round" stroke-linejoin="round"><rect width="100%" height="100%" fill="#ffffff"/>\n${body}\n</svg>`;
/** A long line in pieces that fit a width, in mm. */
const wrap = (s, W, size) => { const out = []; for (const w of s ? s.split(' ') : []) { const l = out.at(-1); if (l != null && (l.length + 1 + w.length) * size * 0.52 <= W) out[out.length - 1] = l + ' ' + w; else out.push(w); } return out; };
/** One drawing on its own paper, to its scale. */
export function drawingPage(d, m = 10) { const w = Math.max(d.note ? 90 : 0, (d.box.max[0] - d.box.min[0]) / d.scale) + 2 * m, N = wrap(d.note, w - 2 * m, 2.2), n = N.length * 3.4, h = (d.box.max[1] - d.box.min[1]) / d.scale + 2 * m + 8 + n; return { size: [w, h], items: [...place(d, m, m + 8 + n), ...N.map((s, i) => ({ k: 'text', at: [m, m + n - 3.4 * (i + 1)], s, size: 2.2, align: 'start' })), { k: 'text', at: [m, m + n], s: `${d.title}   ${scaleWords(d.scale, d.units)}`, size: 3, align: 'start', bold: true }] }; }
export const pageSvg = (pg) => svgDoc(...pg.size, svgMarks(pg.items, pg.size[1]));

/** The sheet set: plans, then elevations, then sections with the room schedule, which runs on to sheets of its own when it is long, and starts there when the sections would be a scale smaller beside it. The sections stay together beside it down to 1:100; below that each gets more room. All drawings on a sheet share one scale. */
export const sheets = (...a) => [...eachSheet(...a)].filter(Boolean);
/** The same, a step at a time, so a page can stay alive while a large set is drawn: null after each drawing, then the finished sheet. */
export function* eachSheet(model, bodies, wasm, { size = paperOf(model.doc.units), rows = null, date = '' } = {}) {
  const units = model.doc.units, LIST = scalesOf(units), USUAL = scaleNear(100, units), LARGE = scaleNear(50, units), [W, H] = SIZES[size], m = 12, N = wrap(missing(model), W - 2 * m, 2.2), foot = 16 + N.length * 3.4, list = drawingList(model), set = [['Site', list.filter((x) => x.id === 'site')], ['Plans', list.filter((x) => x.id.startsWith('plan'))], ['Elevations', list.filter((x) => x.id.startsWith('elev'))], ['Sections', list.filter((x) => x.id.startsWith('sect'))]].filter(([, l]) => l.length); let count = 0, more = [];
  const block = (title) => { const free = W / 2 - m - wideOf(title, 3.4) / 2 - 6, small = [5, 4.2, 3.4].find((z) => wideOf(model.doc.name, z) * 1.07 <= free) || 3.4; return [{ k: 'line', pts: [[m, m + foot - 4], [W - m, m + foot - 4]], w: 0.25 }, ...N.map((s, i) => ({ k: 'text', at: [m, m + foot - 7.2 - 3.4 * i], s, size: 2.2 })), { k: 'text', at: [m, m + 3], s: cutTo(model.doc.name, free / 1.07, small), size: small, bold: true }, { k: 'text', at: [W / 2, m + 3], s: title, size: 3.4, align: 'middle' }, { k: 'text', at: [W - m, m + 3], s: [`Sheet ${++count}`, size, date].filter(Boolean).join('  /  '), size: 3.4, align: 'end' }]; }; // a long name is set smaller, then cut, before it runs into the title
  const table = (list, x, y, title, most) => [{ k: 'text', at: [x, y], s: title, size: 3.4, bold: true }, ...list.flatMap((r, j) => r.map((c, i) => ({ k: 'text', at: [x + [0, 48, 78][i], y - 7 - 4.6 * j], s: cutTo(c, [46, 28, most - 78][i], 2.8), size: 2.8 })))];
  const seen = new Map(), at1 = function* (l, s) { const out = []; for (const x of l) { const k = `${x.id} ${s}`; if (!seen.has(k)) { seen.set(k, draw(model, bodies, wasm, x.id, { scale: s })); yield null; } out.push(seen.get(k)); } return out; }; // each drawing once at each scale
  const wide = (d) => (d.box.max[0] - d.box.min[0]) / d.scale, high = (d) => (d.box.max[1] - d.box.min[1]) / d.scale;
  /** Sizes and names take the same room on paper at every scale, so what fits is known only once it is drawn: smaller until it fits, then larger while it does. */
  const largest = function* (l, cw, ch) { const fit = (ds) => Math.max(...ds.map((d) => pickScale(wide(d) * d.scale, high(d) * d.scale, cw, ch, LIST))); let ds = yield* at1(l, USUAL); for (let k = 0; k < 4 && fit(ds) > ds[0].scale; k++) ds = yield* at1(l, fit(ds)); for (let i = LIST.indexOf(ds[0].scale) - 1; i >= 0; i--) { const big = yield* at1(l, LIST[i]); if (fit(big) > LIST[i]) break; ds = big; } return ds; };
  const AH = H - 2 * m - foot, lowOf = (title) => (title === 'Site' || title === 'Plans' ? 22 : 12); // the strip under a drawing for its name and its north
  /** How the drawings of a kind lie on their sheets: as many on one as there is a use for, fewer only when most of the sheet stays white and they can be larger, up to 1:50. side: the column kept free for the rooms. */
  const laid = function* (title, all, counts, side) {
    const AW = W - 2 * m - side; let best = null; for (const per of new Set(counts.map((n) => Math.min(n, all.length)))) {
      let here = null; for (const cols of per === 1 ? [1] : per === 2 ? [2, 1] : [2]) { const cw = AW / cols, ch = AH / Math.ceil(per / cols), ds = yield* largest(all, cw - 10, ch - lowOf(title) - 4); if (!here || ds[0].scale < here.scale) here = { per, cols, cw, ch, ds, side, scale: ds[0].scale }; }
      if (!best || (here.scale < best.scale && here.scale >= LARGE)) best = here; if (best.ds.slice(0, best.per).reduce((s, d) => s + wide(d) * high(d), 0) > 0.4 * AW * AH) break;
    } return best;
  };
  let begun = false; for (const [title, all] of set) {
    const listed = title === 'Sections' && rows?.length, set1 = function* (side) { const one = listed && (yield* laid(title, all, [4], side)); return one && one.scale <= USUAL ? one : yield* laid(title, all, [4, 2, 1], side); }; let best = yield* set1(0); if (listed) { const beside = yield* set1(110); if (beside.scale <= Math.max(best.scale, LARGE)) best = beside; else more = rows; }
    const low = lowOf(title), list2 = best.side;
    const { per, cols, cw, ch, ds, scale } = best; for (let at = 0; at < all.length; at += per) {
      const l = ds.slice(at, at + per), items = [], name = all.length <= per ? title : per === 1 ? l[0].title : `${title} ${at / per + 1}`;
      l.forEach((d, i) => { const c = i % cols, r = Math.floor(i / cols), x0 = m + c * cw, y0 = H - m - (r + 1) * ch; items.push(...place(d, x0 + (cw - wide(d)) / 2, y0 + low + (ch - low - high(d)) / 2), { k: 'text', at: [x0 + 4, y0 + 8], s: d.title, size: 4.2, bold: true }, { k: 'text', at: [x0 + 4, y0 + 3], s: scaleWords(d.scale, units), size: 3.4 }); if (d.kind === 'plan') items.push(...northMark([x0 + cw - 12, y0 + 8.5], d.north)); });
      if (list2 && !at) { const fits = Math.min(40, Math.floor((AH - 20) / 4.6)); begun = true; more = rows.slice(fits); items.push(...table(rows.slice(0, fits), W - m - list2 + 6, H - m - 10, more.length ? 'Rooms, continued on the next sheet' : 'Rooms', list2 - 8)); }
      items.push(...block(name)); yield { title: name, size: [W, H], scale, items };
    }
  }
  const cols = Math.floor((W - 2 * m) / 125), deep = Math.floor((H - 2 * m - foot - 20) / 4.6); // the rooms that did not fit beside the sections
  for (let at = 0; at < more.length; at += cols * deep) { const items = []; for (let c = 0; c < cols; c++) { const part = more.slice(at + c * deep, Math.min(more.length, at + (c + 1) * deep)); if (part.length) items.push(...table(part, m + 6 + c * (W - 2 * m) / cols, H - m - 10, c ? '' : begun || at ? 'Rooms, continued' : 'Rooms', (W - 2 * m) / cols - 8)); } yield { title: 'Rooms', size: [W, H], scale: null, items: [...items.filter((i) => i.s !== ''), ...block('Rooms')] }; }
}
/** North: a ring with a solid arrow through it, and its letter at the tip. */
function northMark(c, north) { const r = -north * Math.PI / 180, q = (x, y) => [c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)], ring = Array.from({ length: 48 }, (_, i) => q(5 * Math.cos(i * Math.PI / 24), 5 * Math.sin(i * Math.PI / 24))), n = q(0, 7.6); return [{ k: 'line', pts: ring, closed: true, w: 0.25 }, { k: 'fill', loops: [[q(0, 5), q(3, -4), q(0, -2), q(-3, -4)]], color: INK }, { k: 'text', at: [n[0], n[1] - 1.3], s: 'N', size: 3.6, align: 'middle', bold: true }]; }

const WIN = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const inHelvetica = (c) => { const x = c.codePointAt(0); return (x > 31 && x < 127) || (x >= 160 && x < 256) || c in WIN; };
/** Bytes packed the way PDF's RunLengthDecode reads them, as a string of characters 0 to 255. */
function runs(b) {
  let s = ''; for (let i = 0; i < b.length;) { let n = 1; while (n < 128 && b[i + n] === b[i]) n++; if (n > 1) { s += String.fromCharCode(257 - n, b[i]); i += n; continue; } let j = i + 1; while (j < b.length && j - i < 128 && b[j] !== b[j + 1]) j++; s += String.fromCharCode(j - i - 1, ...b.subarray(i, j)); i = j; } return s + '\x80';
}
/**
 * A PDF of pages (each { size, items }): vectors, and Helvetica for Latin text. Any other script needs `ink` (ink.js), which draws the words with the
 * browser's own fonts: they go in as sharp one-colour pictures that can still be searched and copied. Without it such letters are shown as "?".
 */
export function pdf(pages, title = '', { ink = null } = {}) {
  const K = 72 / 25.4, n = (v) => (Math.round(v * K * 1000) / 1000).toString(), obj = [], put = (s) => { obj.push(s); return obj.length; };
  const lat = (s) => [...String(s)].map((c) => { const x = c.codePointAt(0); return c === '(' || c === ')' || c === '\\' ? '\\' + c : x < 127 && x > 31 ? c : inHelvetica(c) ? '\\' + (WIN[c] || x).toString(8).padStart(3, '0') : '?'; }).join(''), wideHex = (s) => '<FEFF' + [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('') + '>', plain = (s) => [...s].every(inHelvetica);
  const rgb = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  put('<< /Type /Catalog /Pages 2 0 R >>'); put(''); put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [], pics = new Map(), picture = (s, bold) => { // each piece of writing once
    const k = (bold ? 'b' : '') + s; if (!pics.has(k)) { const p = ink?.(s, bold), data = p && runs(p.bits); pics.set(k, p ? { ...p, bits: null, name: 'I' + pics.size, id: put(`<< /Type /XObject /Subtype /Image /ImageMask true /Width ${p.w} /Height ${p.h} /BitsPerComponent 1 /Decode [1 0] /Filter /RunLengthDecode /Length ${data.length} >>\nstream\n${data}\nendstream`) } : null); } return pics.get(k); };
  for (const pg of pages) {
    const has = new Map();
    const s = [`1 J 1 j ${rgb(INK)} RG`]; let pen = null, dash = '';
    for (const i of pg.items) {
      if (i.k === 'fill') { s.push(`${rgb(i.color || tint(i.mat))} rg`); for (const l of i.loops) s.push(l.map((p, j) => `${n(p[0])} ${n(p[1])} ${j ? 'l' : 'm'}`).join(' ') + ' h'); s.push('f*'); } else if (i.k === 'text') {
        const T = String(i.s), pic = plain(T) ? null : picture(T, i.bold), w = pic ? pic.adv / pic.px * i.size : wideOf(T, i.size), dx = i.align === 'middle' ? -w / 2 : i.align === 'end' ? -w : 0, a = (i.rot || 0) * Math.PI / 180, c = Math.cos(a), t = Math.sin(a);
        if (pic) { const k = i.size / pic.px, u = dx - pic.x * k, v = -(pic.h - pic.base) * k, W = pic.w * k, H = pic.h * k; has.set(pic.name, pic.id); s.push(`/Span << /ActualText ${wideHex(T)} >> BDC q ${rgb(INK)} rg ${n(W * c)} ${n(W * t)} ${n(-H * t)} ${n(H * c)} ${n(i.at[0] + u * c - v * t)} ${n(i.at[1] + u * t + v * c)} cm /${pic.name} Do Q EMC`); continue; }
        s.push(`BT ${rgb(INK)} rg /${i.bold ? 'B' : 'F'} ${n(i.size)} Tf ${c.toFixed(5)} ${t.toFixed(5)} ${(-t).toFixed(5)} ${c.toFixed(5)} ${n(i.at[0] + dx * c)} ${n(i.at[1] + dx * t)} Tm (${lat(T)}) Tj ET`);
      } else { if (i.w !== pen) { pen = i.w; s.push(`${n(pen)} w`); } const D = i.dash ? `[${i.dash.map(n).join(' ')}] 0 d` : '[] 0 d'; if (D !== dash) { dash = D; s.push(D); } s.push(i.pts.map((p, j) => `${n(p[0])} ${n(p[1])} ${j ? 'l' : 'm'}`).join(' ') + (i.closed ? ' s' : ' S')); }
    }
    const body = s.join('\n'), c = put(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`); kids.push(put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pg.size[0])} ${n(pg.size[1])}] /Contents ${c} 0 R /Resources << /Font << /F 3 0 R /B 4 0 R >>${has.size ? ` /XObject << ${[...has].map(([k, v]) => `/${k} ${v} 0 R`).join(' ')} >>` : ''} >> >>`));
  }
  obj[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] >>`; const info = put(`<< /Title ${plain(title) ? `(${lat(title)})` : wideHex(title)} /Producer (Alloy Build) >>`);
  let out = '%PDF-1.4\n'; const off = obj.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; }), x = out.length;
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${x}\n%%EOF\n`; return out;
}

const ACI = { WALL: 7, FLOOR: 8, ROOF: 30, STAIR: 4, COLUMN: 7, VOLUME: 9, WINDOW: 5, GLASS: 151, DOOR: 3, HATCH: 8, DIM: 1, ROOM: 6, TEXT: 6, LEVEL: 1, GROUND: 7, MARK: 2, SECTION: 1, PLOT: 1, SETBACK: 1, CONTOUR: 32, NEIGHBOUR: 8 };
/** Drawings as DXF R12, full size, in millimetres or, for a building in feet, in inches, side by side, one layer per kind of thing. Letters outside ASCII are written as \\U+ codes, in a text style with a real font. */
export function dxf(drawings) {
  const o = [], g = (c, v) => o.push(c, v), all = drawings.flatMap((d) => d.items), layers = [...new Set(['TEXT', ...all.map((i) => i.layer || 'TEXT')])], ft = drawings[0]?.units === 'ft', U = ft ? 25.4 : 1, N = (v) => (Math.round(v / U * 1000) / 1000).toFixed(3), txt = (s) => String(s).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/[^\x20-\x7e]/g, (c) => ({ '×': 'x', '°': '%%d' })[c] ?? '\\U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, ft ? 1 : 4); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2); g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid'); g(72, 65); g(73, 0); g(40, '0.0'); g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, 'Dashed'); g(72, 65); g(73, 2); g(40, N(350)); g(49, N(200)); g(49, N(-150)); g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length + 1); for (const l of ['0', ...layers]) { g(0, 'LAYER'); g(2, l); g(70, 0); g(62, ACI[l] || 7); g(6, 'CONTINUOUS'); } g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 2); for (const [k, f] of [['STANDARD', 'txt'], ['WORDS', 'arial.ttf']]) { g(0, 'STYLE'); g(2, k); g(70, 0); g(40, '0.0'); g(41, '1.0'); g(50, '0.0'); g(71, 0); g(42, '2.5'); g(3, f); g(4, ''); } g(0, 'ENDTAB'); g(0, 'ENDSEC'); g(0, 'SECTION'); g(2, 'ENTITIES');
  let x = 0;
  for (const d of drawings) {
    const dx = x - d.box.min[0], P = (p) => [p[0] + dx, p[1]], text = (at, s, h, a, r, layer) => { g(0, 'TEXT'); g(8, layer); g(10, N(at[0])); g(20, N(at[1])); g(30, '0.0'); g(40, N(h)); g(1, txt(s)); if (/[^\x20-\x7e°×]/.test(s)) g(7, 'WORDS'); if (r) g(50, N(r * U)); if (a) { g(72, a); g(11, N(at[0])); g(21, N(at[1])); g(31, '0.0'); } };
    for (const i of d.items) {
      if (i.k === 'fill') continue; const layer = i.layer || 'TEXT';
      if (i.k === 'text') { text(P(i.at), i.s, i.size * d.scale, { middle: 1, end: 2 }[i.align] || 0, i.rot, layer); continue; }
      if (i.pts.length === 2) { const [a, b] = i.pts.map(P); g(0, 'LINE'); g(8, layer); if (i.dash) g(6, 'DASHED'); g(10, N(a[0])); g(20, N(a[1])); g(30, '0.0'); g(11, N(b[0])); g(21, N(b[1])); g(31, '0.0'); continue; }
      g(0, 'POLYLINE'); g(8, layer); if (i.dash) g(6, 'DASHED'); g(66, 1); g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, i.closed ? 1 : 0); for (const q of i.pts.map(P)) { g(0, 'VERTEX'); g(8, layer); g(10, N(q[0])); g(20, N(q[1])); g(30, '0.0'); } g(0, 'SEQEND'); g(8, layer);
    }
    text([x, d.box.min[1] - 8 * d.scale], d.title, 3.4 * d.scale, 0, 0, 'TEXT'); if (d.note) text([x, d.box.min[1] - 13 * d.scale], d.note, 2.4 * d.scale, 0, 0, 'TEXT'); x += d.box.max[0] - d.box.min[0] + 30 * d.scale;
  }
  g(0, 'ENDSEC'); g(0, 'EOF'); return o.map(String).join('\r\n') + '\r\n';
}
