// Small files like the ones people bring: a laser part with its layers, a site plan in map coordinates made of blocks, a drawing with the
// letters of an older CAD program, and a logo. The files are in test/files; nobody's real drawing is among them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { newDoc, act } from '../src/doc.js';
import { walk } from '../src/scene.js';
import { readFile, readAny, inputsBox, exportSet, fileName, partName } from '../src/files.js';
import { readText } from '../src/decode.js';
import { fromDXF, toDXF } from '../src/dxf.js';
import { toSVG, fromSVG } from '../src/svg.js';
import { toPDF, toPDFPages } from '../src/pdf.js';
import { toForgeSketch } from '../src/forge-sketch.js';
import { textWidth } from '../src/pdf-fonts.js';
import { hitShape } from '../src/shapes.js';
import { inkBox, wordsWidth } from '../src/words.js';

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`), bytes = (f) => new Uint8Array(fs.readFileSync(new URL(`./files/${f}`, import.meta.url)));
const grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 0.25, opacity: 1 };
/** A file brought into a new drawing, as the page does it. */
async function into(f) { const r = await readFile(f, bytes(f)); let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'import_nodes', page, nodes: r.nodes, name: f, ...(r.layer ? { layer: r.layer } : {}) }]).doc; return { r, d, page, nodes: d.pages[0].nodes }; }
/** The lines of a DXF as [type, { code: value }]. */
const entities = (text) => { const q = text.split(/\r?\n/), out = []; for (let i = 0; i + 1 < q.length; i += 2) { const c = Number(q[i]); if (c === 0) out.push([q[i + 1].trim(), {}]); else if (out.length && !(c in out.at(-1)[1])) out.at(-1)[1][c] = q[i + 1].trim(); } return out; };

test('a laser part keeps its layers and their colours on the way in and out', async () => {
  const { nodes } = await into('laser-part.dxf'), notes = [], out = toDXF(nodes, { name: 'part', notes }), es = entities(out).filter(([t, e]) => ['POLYLINE', 'CIRCLE', 'LINE', 'TEXT'].includes(t) && e[8]), on = (l) => es.filter(([, e]) => e[8] === l);
  assert.deepEqual([...new Set(es.map(([, e]) => e[8]))].sort(), ['CUT', 'ENGRAVE', 'FOLD']); assert.equal(on('CUT').length, 3); assert.ok(on('CUT').every(([, e]) => e[62] === '1'), 'red'); assert.equal(on('ENGRAVE').find(([t]) => t === 'TEXT')[1][62], '5', 'blue'); assert.equal(on('ENGRAVE').find(([t]) => t !== 'TEXT')[1][62], '30', 'a line with a colour of its own keeps it'); assert.equal(on('FOLD')[0][1][6], 'DASHED');
  const again = fromDXF(out); assert.deepEqual(again.nodes.map((n) => n.layer).sort(), ['CUT', 'ENGRAVE', 'FOLD']); assert.deepEqual([...new Set(again.nodes.find((n) => n.layer === 'CUT').children.map((n) => n.stroke.color))], ['#ff0000']); assert.ok(again.nodes.find((n) => n.layer === 'FOLD').children[0].stroke.dash.length);
  const filled = []; toDXF([{ id: 'a', type: 'rect', name: 'A', x: 0, y: 0, w: 5, h: 5, fill: grey, stroke: null }], { notes: filled }); assert.match(filled.join(), /fills and line widths are left out/);
});
test('groups and frames give their names to the layers of a DXF', () => {
  let d = newDoc(); const page = d.pages[0].id, box = (x, o = {}) => ({ op: 'add_shape', page, kind: 'rect', x, y: 0, w: 5, h: 5, stroke: { ...ink, color: '#0000ff' }, ...o }); d = act(d, [box(0), box(10), box(30)]).doc; const [a, b] = d.pages[0].nodes.map((n) => n.id); d = act(d, [{ op: 'group_nodes', page, ids: [a, b], name: 'Cut outside' }]).doc;
  const es = entities(toDXF(d.pages[0].nodes)).filter(([t, e]) => t === 'POLYLINE' && e[8]); assert.deepEqual(es.map(([, e]) => e[8]).sort(), ['0', 'Cut_outside', 'Cut_outside']); assert.ok(es.every(([, e]) => e[62] === '5'));
});
test('a site plan in map coordinates comes in whole, its blocks opened', async () => {
  const { r, nodes } = await into('site-plan.dxf'); assert.equal(r.moved, true); assert.deepEqual(r.notes, []); const b = inputsBox(r.nodes); near(b.x1 - b.x0, 12000, 1e-3); near(b.y1 - b.y0, 9050, 1e-3, '8 m of walls, and posts 1 m off, 100 mm wide'); assert.ok(Math.abs(b.x0) < 2e4);
  const g = (l) => nodes[0].children.find((n) => n.name === l); assert.equal(g('POSTS').children.length, 5, 'a row of five'); near(g('POSTS').children[1].x - g('POSTS').children[0].x, 2500, 1e-3); assert.equal(g('DOORS').children.length, 4, 'two doors of a leaf and a swing');
  const walls = inputsBox([r.nodes.find((n) => n.name === 'WALLS')]), leaf = g('DOORS').children[2].anchors; near(leaf[0].x, walls.x1, 1e-3); near(Math.hypot(leaf[1].x - leaf[0].x, leaf[1].y - leaf[0].y), 900, 1e-3, 'mirrored and turned, still 0.9 m'); assert.ok(leaf.every((q) => Math.abs(q.x - walls.x1) < 1e-3), 'and it lies along the wall it is in');
  const plain = readAny('near.dxf', '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n5\n20\n0\n11\n9\n21\n0\n0\nENDSEC\n0\nEOF\n'); assert.equal(plain.moved, undefined, 'what is near stays where it was drawn');
});
test('letters of an older CAD program are read by the page the file names', async () => {
  const { nodes } = await into('old-letters.dxf'); assert.equal([...walk(nodes)].find(({ node }) => node.type === 'text').node.text, 'Dia Ø10 ±0.1 90° für');
  const say = (s, e) => Buffer.from(s, e); assert.equal(readText(say('\uFEFFüber', 'utf8')), 'über'); assert.equal(readText(say('ü 90°', 'latin1')), 'ü 90°', 'with no word on it, Western European'); assert.equal(readText(new Uint8Array([0xff, 0xfe, 0x41, 0, 0x42, 0])), 'AB');
  assert.equal(readText(Buffer.concat([say('9\r\n$DWGCODEPAGE\r\n  3\r\nANSI_1251\r\n1\r\n', 'latin1'), Buffer.from([0xcf, 0xeb, 0xe0, 0xed])])).slice(-4), 'План');
});
test('a logo fills as it does in a browser, and its letters arrive', async () => {
  const { nodes } = await into('logo.svg'), by = (n) => [...walk(nodes)].find(({ node }) => node.name === n).node, star = by('star'), seal = by('seal'), ring = by('ring');
  assert.ok(hitShape(star, [25, 25]), 'the middle of the star'); assert.ok(hitShape(star, [25, 8]) && !hitShape(star, [12, 10])); assert.ok(hitShape(seal, [65, 25]), 'where the two squares lie over each other'); assert.ok(!hitShape(ring, [100, 25]), 'a hole that was asked for stays'); assert.ok(hitShape(ring, [89, 25])); assert.equal(by('name').text, 'Café München');
  const back = fromSVG(toSVG(nodes)).nodes.flatMap((n) => n.children || [n]).find((n) => n.name === star.id || n.name === 'star' || n.anchors?.length === star.anchors.length); assert.ok(hitShape({ ...back, type: 'path' }, [back.anchors.reduce((a, q) => a + q.x, 0) / back.anchors.length, back.anchors.reduce((a, q) => a + q.y, 0) / back.anchors.length]));
  const both = fromSVG('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40mm"><path d="M0 0h20v20h-20z M10 10h20v20h-20z" fill="#f00" stroke="#000"/></svg>').nodes; assert.equal(both.length, 2, 'the line still shows every outline'); assert.equal(both[1].rings.length, 1); assert.equal(both[1].fill, null);
});

test('words fit the box they are given, and an export holds the whole of them', async () => {
  const { nodes } = await into('laser-part.dxf'), t = [...walk(nodes)].find(({ node }) => node.type === 'text').node, room = textWidth(t.text, 'Helvetica') * t.size; assert.ok(t.w >= room - 1e-6, `${t.w} holds ${room}`); const page = Buffer.from(toPDF([t]).bytes).toString('latin1').match(/MediaBox \[0 0 ([\d.]+)/)[1]; assert.ok(Number(page) >= room * 72 / 25.4 - 0.01);
  let d = newDoc(); const p = d.pages[0].id, txt = (align) => ({ op: 'add_shape', page: p, kind: 'text', x: 0, y: 0, w: 33.6, h: 5, size: 4, text: 'MOUNTING PLATE', align, fill: grey }); d = act(d, [txt('left')]).doc; const id = d.pages[0].nodes[0].id, n = act(d, [{ op: 'set_box', page: p, id, x: 0, y: 0, w: 33.6, h: 20 }]).doc.pages[0].nodes[0]; near(n.size, 16); near(n.w, 33.6 * 4, 1e-6, 'the box grows with the letters');
  for (const align of ['left', 'center', 'right']) { const q = { ...n, align, w: 10 }, b = inkBox(q), w = wordsWidth(q); near(b.x1 - b.x0, w); near(align === 'left' ? b.x0 : align === 'right' ? b.x1 - 10 : (b.x0 + b.x1) / 2 - 5, q.x, 1e-9, align); assert.ok(Number(toSVG([q]).match(/width="([\d.]+)mm"/)[1]) >= w - 1e-3); }
  assert.ok(toSVG([n]).includes('MOUNTING PLATE'));
});
test('a frame shows only what is in it, and so do a DXF and a Forge sketch', () => {
  const r = (x, o = {}) => ({ id: 'r' + x, type: 'rect', name: 'Bar', x, y: 10, w: 100, h: 20, fill: null, stroke: ink, ...o }), sheet = { id: 'f', type: 'frame', name: 'Sheet', x: 0, y: 0, w: 100, h: 100, fill: null, children: [r(80), { id: 'c', type: 'ellipse', name: 'Disc', x: 90, y: 50, w: 20, h: 20, fill: grey, stroke: ink }, r(300)] }, gone = { ...sheet.children[0], hidden: true };
  const all = fromDXF(toDXF([sheet])).nodes, b = inputsBox(all); near(b.x1, 100, 1e-3); near(b.x0, 0, 1e-3); const bar = all.find((n) => n.name === 'SHEET' || n.name === 'Sheet'); assert.ok(bar, all.map((n) => n.name).join());
  const s = toForgeSketch([sheet, { id: 'g', type: 'group', name: 'G', hidden: false, children: [gone] }], { box: { x0: 0, y0: 0, x1: 100, y1: 100 } }).sketches; assert.deepEqual(s.map((q) => q.name), ['Bar', 'Disc'], 'hidden layers and what lies outside stay out'); assert.ok(s.every((q) => q.pts.every((p) => Number(p[0]) <= 100.0001))); const xs = s[0].pts.map((p) => Number(p[0])); near(Math.min(...xs), 80, 1e-3); near(Math.max(...xs), 100, 1e-3); assert.ok(s[1].pts.some((p) => p[2]), 'the arc of a cut disc is still an arc');
  const whole = toForgeSketch([{ ...sheet, children: [{ ...r(20), w: 30 }] }]).sketches[0]; assert.equal(whole.shape, 'rect', 'a shape that fits stays what it is');
});
test('a large curve reaches Forge within a hundredth of a millimetre', () => {
  const C = [[0, 0], [300, 400], [700, 400], [1000, 0]], on = (t) => [0, 1].map((k) => (1 - t) ** 3 * C[0][k] + 3 * (1 - t) ** 2 * t * C[1][k] + 3 * (1 - t) * t * t * C[2][k] + t ** 3 * C[3][k]), q = toForgeSketch([{ type: 'path', id: 'w', name: 'Wave', closed: false, anchors: [{ x: 0, y: 0, ox: 300, oy: 400 }, { x: 1000, y: 0, ix: 700, iy: 400 }] }]).sketches[0].pts.map(([x, y]) => [Number(x), Number(y)]);
  let far = 0; for (let i = 0; i <= 2000; i++) { const p = on(i / 2000), d = Math.min(...q.slice(1).map((b, j) => { const a = q[j], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (q[0][1] - p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - (q[0][1] - p[1])); })); far = Math.max(far, d); } assert.ok(far < 0.011, `${far}`);
});

test('every page can go out in one PDF, and a file is named after its page when there are several', () => {
  let d = newDoc({ name: 'Bracket' }); const a = d.pages[0].id, rect = (page, w) => ({ op: 'add_shape', page, kind: 'rect', x: 0, y: 0, w, h: 10, fill: grey }); d = act(d, [rect(a, 100), { op: 'add_page', name: 'Side' }]).doc; d = act(d, [rect(d.pages[1].id, 50)]).doc;
  const pdf = Buffer.from(toPDFPages(d.pages.map((p) => exportSet(p.nodes, null)), { title: 'Bracket' }).bytes).toString('latin1'); assert.match(pdf, /\/Count 2/); const size = [...pdf.matchAll(/MediaBox \[0 0 ([\d.]+) /g)].map((m) => Number(m[1]) * 25.4 / 72); near(size[0], 100, 1e-3); near(size[1], 50, 1e-3);
  for (const m of pdf.matchAll(/(\d{10}) 00000 n/g)) assert.match(pdf.slice(Number(m[1]), Number(m[1]) + 12), /^\d+ 0 obj/, 'the index points at the objects'); assert.equal(pdf.slice(Number(pdf.match(/startxref\n(\d+)/)[1])).slice(0, 4), 'xref');
  assert.equal(fileName(d.name, partName(d, d.pages[1], 'page'), 'svg'), 'Bracket - Side.svg'); assert.equal(fileName(d.name, partName(d, d.pages[0], 'Plate'), 'svg'), `Bracket - ${d.pages[0].name} - Plate.svg`); assert.equal(fileName(d.name, partName({ ...d, pages: [d.pages[0]] }, d.pages[0], 'page'), 'svg'), 'Bracket.svg');
});
/** A DXF with these items in it, in millimetres unless `unit` says otherwise. */
const dxf = (items, { unit = 4, blocks = [] } = {}) => { const put = (l) => l.map(([c, v]) => `${c}\n${v}\n`).join(''); return put([[0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, unit], [0, 'ENDSEC'], ...(blocks.length ? [[0, 'SECTION'], [2, 'BLOCKS'], ...blocks, [0, 'ENDSEC']] : []), [0, 'SECTION'], [2, 'ENTITIES'], ...items, [0, 'ENDSEC'], [0, 'EOF']]); };
test('fractions and tolerances stacked in the words of a DXF stand apart from the number before them', () => {
  const says = (t) => fromDXF(dxf([[0, 'MTEXT'], [8, '0'], [10, 0], [20, 0], [40, 2.5], [1, t]])).nodes[0].text;
  for (const [t, want] of [['\\A1;2\\S1/4;"', '2 1/4"'], ['\\A1;2{\\H0.7x;\\S1/4;}"', '2 1/4"'], ['{\\fArial|b0;2\\H0.7x;\\S1#4;}"', '2 1/4"'], ['2 {\\S3/8;}', '2 3/8'], ['\\S3/8; PLY', '3/8 PLY'], ['10{\\H0.5x;\\S+0.1^-0.2;}', '10 +0.1 / -0.2'], ['10\\S+0.1^ 0;', '10 +0.1 / 0'], ['Plate', 'Plate']]) assert.equal(says(t), want, t);
});
test('layers of a DXF stay apart when their names are long or in another script, and the new names are said', () => {
  const line = { kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 9, y: 9 }], closed: false, stroke: ink }, out = (...names) => { let d = newDoc(); d = act(d, [{ op: 'import_nodes', page: d.pages[0].id, name: 'x', nodes: names.map((l) => ({ kind: 'group', name: l, layer: l, children: [line] })) }]).doc; const notes = [], t = toDXF(d.pages[0].nodes, { notes }); return { layers: fromDXF(t).nodes.map((n) => n.layer), notes }; };
  let r = out('切割', '折线'); assert.deepEqual(r.layers, ['LAYER', 'LAYER-2']); assert.deepEqual(r.notes, ['layer names that DXF cannot hold: 切割 is LAYER, 折线 is LAYER-2']); r = out('ARCHITECTURAL-WALLS-GROUND-FLOOR-NEW', 'ARCHITECTURAL-WALLS-GROUND-FLOOR-OLD'); assert.equal(new Set(r.layers).size, 2); assert.ok(r.layers.every((l) => l.length <= 31)); assert.equal(r.notes.length, 1);
  r = out('Cut', 'CUT'); assert.equal(new Set(r.layers.map((l) => l.toUpperCase())).size, 2, 'CAD reads no difference between large and small letters'); assert.deepEqual(out('Cut', 'Fold line').notes, [], 'a space that becomes a dash is no news');
});
test('a DXF outline that ends where it starts is closed, a wide line keeps its width, mirrored words stay off the part', () => {
  const poly = (pts, more = []) => [[0, 'LWPOLYLINE'], [8, '0'], [90, pts.length], [70, 0], ...more, ...pts.flatMap(([x, y]) => [[10, x], [20, y]])], one = (items, o) => fromDXF(dxf(items, o)).nodes;
  const [n] = one(poly([[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]])); assert.equal(n.closed, true); assert.equal(n.anchors.length, 4); assert.equal(one(poly([[0, 0], [40, 0], [40, 30]]))[0].closed, false);
  const [w] = one(poly([[0, 0], [10, 0]], [[43, 3]])); assert.deepEqual([w.stroke.width, w.stroke.cap], [3, 'butt']); assert.match(fromDXF(dxf([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [10, 0], [20, 0], [40, 1], [41, 4], [10, 9], [20, 0], [40, 4], [41, 0]])).notes.join(), /width changes/);
  const block = [[0, 'BLOCK'], [8, '0'], [2, 'B'], [70, 0], [10, 0], [20, 0], [0, 'TEXT'], [8, '0'], [10, 1], [20, 1], [40, 2], [1, 'AB'], [0, 'ENDBLK']], put = (sx) => one([[0, 'INSERT'], [8, 'X'], [2, 'B'], [10, 0], [20, 0], [41, sx]], { blocks: block })[0], a = put(1), b = put(-1); near(a.x, 1, 1e-6); near(b.x + b.w, -1, 1e-6, 'it ends where it starts in the block'); assert.equal(b.align, 'right'); near(b.y, a.y, 1e-9);
});
test('an SVG without a size says so and can be read at 72 to the inch; viewports are followed as browsers do', () => {
  const svg = (at, inner) => `<svg xmlns="http://www.w3.org/2000/svg" ${at}>${inner}</svg>`, size = (r) => { const b = inputsBox(r.nodes); return [b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0]; }, is = (r, want) => size(r).forEach((v, i) => near(v, want[i], 1e-3)), bare = svg('viewBox="0 0 283.465 141.732"', '<rect width="283.465" height="141.732"/>');
  assert.equal(readAny('a.svg', bare).sizeless, true); near(size(readAny('a.svg', bare))[2], 75, 0.01); near(size(readAny('a.svg', bare, { ppi: 72 }))[2], 100, 0.01); assert.equal(readAny('a.svg', bare.replace('viewBox', 'width="100%" viewBox')).sizeless, true); assert.equal(readAny('a.svg', bare.replace('viewBox', 'width="100mm" viewBox')).sizeless, undefined);
  const sq = '<rect width="100" height="100"/>'; is(fromSVG(svg('width="200mm" height="100mm" viewBox="0 0 100 100"', sq)), [50, 0, 100, 100]); is(fromSVG(svg('width="200mm" height="100mm" viewBox="0 0 100 100" preserveAspectRatio="none"', sq)), [0, 0, 200, 100]); is(fromSVG(svg('width="200mm" height="100mm" viewBox="0 0 100 100" preserveAspectRatio="xMaxYMid meet"', sq)), [100, 0, 100, 100]); is(fromSVG(svg('height="50mm" viewBox="0 0 100 100"', sq)), [0, 0, 50, 50]);
  is(fromSVG(svg('width="100mm" height="100mm" viewBox="0 0 100 100"', '<svg x="10" y="10" width="50" height="50" viewBox="0 0 5 5"><rect width="5" height="5"/></svg>')), [10, 10, 50, 50]); is(fromSVG(svg('width="100mm" height="100mm" viewBox="0 0 100 100"', '<svg x="10" y="20"><rect width="50%" height="5"/></svg>')), [10, 20, 50, 5]);
  const p = fromSVG(svg('width="9mm" height="9mm" viewBox="0 0 9 9"', '<path fill="none" stroke="#000" d="M0 0H5V5H0L0 0"/>')).nodes[0]; assert.equal(p.closed, true); assert.equal(p.anchors.length, 4);
});
test('a PDF page over the format\'s limit is written in larger units, and it is said', () => {
  const room = { id: 'a', type: 'rect', name: 'Room', x: 0, y: 0, w: 6000, h: 4000, fill: null, stroke: { ...ink, width: 5 } }, r = toPDF([room]), t = new TextDecoder('latin1').decode(r.bytes), [, w, h] = t.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/), u = Number(t.match(/UserUnit (\d+)/)[1]); assert.ok(w <= 14400 && h <= 14400); near((w * u * 25.4) / 72, 6005, 0.01); assert.match(t, /^%PDF-1\.6/); assert.match(r.notes.join(), /over 5 m/);
  assert.doesNotMatch(new TextDecoder('latin1').decode(toPDF([{ ...room, w: 600, h: 400 }]).bytes), /UserUnit/);
});
