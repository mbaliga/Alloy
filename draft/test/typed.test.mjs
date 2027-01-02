// Sizes typed for holes and for several shapes, words that can be read at any scale and in any script, dimensions that stand outside the part, the
// keys for files while typing, and copies that do not lie on what was copied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, makeStores } from './page.mjs';
import { newDoc, act } from '../src/doc.js';
import { toDXF } from '../src/dxf.js';
import { toPDF, toPDFPages } from '../src/pdf.js';
import { runLength } from '../src/ink.js';
import { exampleDrawing } from '../src/example.js';
import { exportSet } from '../src/files.js';
import { clearOf, roundly } from '../src/geom.js';
import { pageGeometry, geometryOf, dimLayout } from '../src/constraints.js';
import { applyPlan, fitPlan } from '../src/ai.js';
import { createDraftTools } from '../src/mcp-tools.mjs';
import { PT } from '../src/shapes.js';

const near = (a, b, d = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= d, `${m} ${a} is not ${b}`), ink = { color: '#000000', width: 0.35 };
async function at(o = {}) { const p = await openPage(o); p.S.cam = { x: -20, y: -20, z: o.z || 4 }; p.app.change([{ op: 'set_grid', snap: false }], { quiet: true }); return p; }
const add = (p, o) => p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'rect', stroke: ink, ...o }], { quiet: true }).steps[0].op.id, hole = (p, x, y, d) => add(p, { kind: 'ellipse', x: x - d / 2, y: y - d / 2, w: d, h: d });
const card = (p, ...ids) => { p.doc.activeElement.blur(); p.S.sel = new Set(ids); p.app.runAction('size'); }, clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); }, box = (n) => [n.x, n.y, n.w, n.h].map((v) => Math.round(v * 1e6) / 1e6), get = (p, id) => p.nodes().find((n) => n.id === id);
const type = (p, q, text) => { const f = p.$(q); f.focus(); f.value = text; p.key('Enter'); p.fire(f, 'change'); }, words = (p) => (p.$('#note').hidden ? '' : p.text('#note').replace(/Undo$/, ''));
const say = (p, at, text) => { p.app.setTool('text'); p.tap(at); p.$('#ted').value = text; p.fire(p.$('#ted'), 'input'); p.key('Escape'); return p.nodes().at(-1); };
/** What the File sheet saves, caught on its way out. */
const exported = async (p, kind) => { let got = null; p.g.showSaveFilePicker = undefined; const was = p.g.URL.createObjectURL; p.g.URL.createObjectURL = (b) => { got = b; return 'blob:x'; }; if (p.$('#files').hidden) p.click('#pn'); p.click(`[data-act=x-${kind}]`); await p.sleep(80); p.g.URL.createObjectURL = was; return got && Buffer.from(await got.arrayBuffer()).toString('latin1'); };

test('a circle has one size, its diameter, and stays a circle about its centre', async () => {
  const p = await at(), id = hole(p, 20, 20, 6); card(p, id); assert.equal(p.text('#bx-wf span'), 'Diameter'); assert.equal(p.$('#bx-w').getAttribute('aria-label'), 'Diameter'); assert.equal(p.$('#bx-hf').hidden, true);
  type(p, '#bx-w', '6.5'); assert.deepEqual(box(get(p, id)), [16.75, 16.75, 6.5, 6.5]); assert.match(toDXF(p.nodes()), /\nCIRCLE\n/); assert.ok(p.app.runAction('dimension'), 'and can be dimensioned');
  card(p, id); type(p, '#bx-w', '8'); assert.deepEqual(box(get(p, id)), [16, 16, 8, 8], 'through its dimension too'); near(p.page().constraints[0].value, 8);
  // an oval by its handle has a width and a height, and is a circle again when they are alike
  const o = hole(p, 60, 20, 10); p.S.sel = new Set([o]); p.drag([65, 20], [70, 20]); assert.deepEqual(box(get(p, o)), [55, 15, 15, 10]); card(p, o); assert.deepEqual([p.text('#bx-wf span'), p.$('#bx-hf').hidden], ['W', false]); p.$('#bx-h').focus(); p.$('#bx-h').value = '15'; p.key('Enter'); assert.deepEqual(box(get(p, o)), [55, 12.5, 15, 15]); assert.equal(p.$('#bx-hf').hidden, true); assert.equal(p.doc.activeElement.id, 'bx-w', 'the keyboard goes along'); clean(p);
});
test('a size typed for several layers goes to each, about its own centre', async () => {
  const p = await at(), at4 = [[15, 15], [85, 15], [15, 45], [85, 45]], hs = at4.map(([x, y]) => hole(p, x, y, 10)); card(p, ...hs); assert.deepEqual([p.text('#bx-wf span'), p.$('#bx-w').value, p.$('#bx-hf').hidden], ['Diameter each', '10', true]);
  type(p, '#bx-w', '8'); assert.deepEqual(hs.map((h) => box(get(p, h))), at4.map(([x, y]) => [x - 4, y - 4, 8, 8])); p.app.undo(); assert.ok(hs.every((h) => get(p, h).w === 10), 'in one step');
  // one of them has a dimension, and one follows a formula
  p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'radius', refs: [hs[0]], diameter: true }], { quiet: true }); card(p, ...hs); type(p, '#bx-w', '9'); assert.ok(hs.every((h) => get(p, h).w === 9 && get(p, h).h === 9)); near(p.page().constraints[0].value, 9);
  p.app.change([{ op: 'set_param', name: 'd', expr: '9' }, { op: 'set_constraint', page: p.S.page, id: p.page().constraints[0].id, expr: 'd' }], { quiet: true }); card(p, ...hs); type(p, '#bx-w', '5'); assert.ok(hs.every((h) => get(p, h).w === 9)); assert.match(words(p), /The size of Ellipse 1 follows d, so it is changed there/);
  const r = add(p, { x: 0, y: 60, w: 40, h: 20, radius: 3 }), l = add(p, { kind: 'path', closed: false, anchors: [{ x: 0, y: 90 }, { x: 30, y: 90 }] }), t = add(p, { kind: 'text', x: 60, y: 60, w: 20, h: 5, size: 4, text: 'Hi', stroke: null, fill: { color: '#000000', opacity: 1 } }); card(p, r, l, t, hs[1]); assert.deepEqual([p.text('#bx-wf span'), p.text('#bx-hf span'), p.$('#bx-w').value, p.$('#bx-w').placeholder], ['W each', 'H each', '', 'Mixed']);
  type(p, '#bx-h', '10'); assert.deepEqual([r, t, hs[1]].map((i) => box(get(p, i))), [[0, 65, 40, 10], [50, 57.5, 40, 10], [80, 10, 10, 10]], 'words grow with their box, a circle both ways'); assert.deepEqual([get(p, r).radius, get(p, t).size, get(p, l).anchors[0].y], [3, 8, 90], 'a level line has no height to take'); card(p, l); type(p, '#bx-h', '10'); assert.match(words(p), /level/); clean(p);
});
test('round holes that a size makes oval are said', async () => {
  const p = await at(), a = add(p, { x: 0, y: 0, w: 100, h: 60 }), b = hole(p, 20, 20, 10), c = hole(p, 60, 20, 10); p.S.sel = new Set([a, b, c]); p.app.runAction('subtract'); const plate = p.nodes()[0].id; card(p, plate); type(p, '#bx-w', '120'); assert.match(words(p), /^2 circles are ovals now, as width and height did not change alike\.$/); type(p, '#bx-h', '72'); assert.doesNotMatch(words(p), /oval/, 'and round again'); p.key('Escape');
  const g = [hole(p, 20, 90, 10), hole(p, 60, 90, 10)]; p.S.sel = new Set(g); p.drag([65, 90], [85, 90]); assert.match(words(p), /2 circles are ovals/, 'by a handle of several as well'); clean(p);
});

test('new words can be read at the zoom in hand, and keep the size of the drawing, not of the device', async () => {
  const stores = makeStores(), p = await at({ stores, z: 0.11 }), px = (n) => n.size * p.S.cam.z, room = say(p, [1500, 1500], 'Bedroom'); assert.ok(px(room) >= 11 && px(room) <= 17, `${px(room)} px`); near(Math.round(room.size / PT), room.size / PT, 1e-6, 'a round number of points');
  card(p, room.id); type(p, '#bx-tsize', '200mm'); p.key('Escape'); near(say(p, [3000, 1500], 'Bath').size, 200, 1e-6, 'the next ones are as large'); p.S.cam = { ...p.S.cam, z: 4 }; near(say(p, [10, 10], 'Detail').size, 10 * PT, 1e-6, 'but not where one letter would fill the view');
  await p.sleep(600); p.click('[data-act=f-new]'); await p.sleep(150); p.S.cam = { x: -20, y: -20, z: 4 }; near(say(p, [10, 10], 'M4').size, 10 * PT, 1e-6, 'another drawing starts afresh'); p.S.cam = { x: -20, y: -20, z: 1.7 }; near(say(p, [10, 40], 'M5').size, 10 * PT, 1e-6, 'smaller, yet plain to read: the same size'); clean(p);
});
test('a tap places a shape that can be seen', async () => {
  const p = await at({ z: 0.1 }); p.app.setTool('rect'); p.tap([500, 500]); assert.deepEqual([p.nodes()[0].w, p.nodes()[0].h], [1000, 1000]); p.S.cam = { x: 0, y: 0, z: 4 }; p.app.setTool('ellipse'); p.tap([10, 10]); assert.equal(p.nodes()[1].w, 40); clean(p);
});
test('round numbers, and a way clear of what is there', () => {
  assert.deepEqual([13.9, 10.5, 0.37, 345, 96].map((v) => roundly(v)), [15, 10, 0.4, 300, 100]); assert.deepEqual([1, 1.1, 8.7, 21].map((v) => roundly(v, true)), [1, 2, 10, 50]);
  const b = { x0: 0, y0: 0, x1: 10, y1: 10 }; assert.equal(clearOf(b, [], 2), 0); assert.equal(clearOf(b, [b, { x0: 12, y0: 5, x1: 22, y1: 8 }, { x0: 0, y0: 50, x1: 900, y1: 60 }], 2), 24);
});

test('a PDF has words in any script as their ink, with the words themselves behind it', async () => {
  let d = newDoc(); const page = d.pages[0].id, one = (y, text, o = {}) => ({ op: 'add_shape', page, kind: 'text', x: 0, y, w: 40, h: 5, size: 4, text, fill: { color: '#1e2328', opacity: 1 }, ...o }); d = act(d, [one(0, 'Plain ⌀5'), one(10, 'Łożysko\nśruby', { align: 'right' })]).doc;
  const asked = [], r = toPDF(d.pages[0].nodes, { ink: (line, n) => { asked.push([line, n.size]); return { px: 100, w: 320, h: 140, x: 10, base: 100, adv: 300, bits: new Uint8Array(40 * 140).fill(1) }; } }), s = Buffer.from(r.bytes).toString('latin1');
  assert.deepEqual(asked, [['Łożysko', 4], ['śruby', 4]], 'line by line, and only what the fonts cannot say'); assert.equal(s.match(/\/ImageMask true/g).length, 2); assert.match(s, /\(Plain \xd85\) Tj/); assert.match(s, /\/ActualText <FEFF0141006F017C00790073006B006F>/); assert.deepEqual(r.notes, ['"Łożysko" is drawn as a picture, as the PDF\'s own fonts lack some of its letters']);
  const [, w, , , h, x] = s.match(/q\n([\d.]+) (0) (0) ([\d.]+) ([\d.-]+) [\d.-]+ cm\n\/I0 Do/); near(Number(w), 3.2 * 4 * 72 / 25.4, 0.01); near(Number(h), 1.4 * 4 * 72 / 25.4, 0.01); near(Number(x), (40 - 12 - 0.4) * 72 / 25.4, 0.01, 'right-hand words end at their right edge');
  const xref = Number(s.match(/startxref\n(\d+)/)[1]); [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
  assert.match(toPDF(d.pages[0].nodes, { ink: () => null }).notes[0], /^3 × letters[\s\S]*An SVG keeps them/, 'where nothing can draw them it is said'); assert.match(toPDFPages([{ nodes: [d.pages[0].nodes[1]] }, { nodes: [d.pages[0].nodes[1]] }], { ink: () => ({ px: 100, w: 8, h: 1, x: 0, base: 1, adv: 8, bits: new Uint8Array(1) }) }).notes[0], /"Łożysko" and 1 more text are drawn as pictures/);
  const p = await at(); say(p, [10, 10], 'Фланец ≥ 5'); const out = await exported(p, 'pdf'); assert.match(out, /\/ImageMask true/); assert.match(words(p), /"Фланец ≥ 5" is drawn as a picture/); clean(p);
});
test('run lengths read back as what went in', () => {
  const back = (s) => { const out = []; for (let i = 0; i < s.length;) { const n = s.charCodeAt(i++); if (n === 128) break; if (n < 128) { for (let k = 0; k <= n; k++) out.push(s.charCodeAt(i++)); } else { const v = s.charCodeAt(i++); for (let k = 0; k < 257 - n; k++) out.push(v); } } return out; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; for (let t = 0; t < 300; t++) { const a = []; while (a.length < t * 3) { const v = Math.floor(rnd() * 256), n = rnd() < 0.5 ? 1 : Math.floor(rnd() * 300); for (let k = 0; k < n; k++) a.push(v); } assert.deepEqual(back(runLength(Uint8Array.from(a))), a); } assert.ok(runLength(new Uint8Array(12800)).length < 250);
});

test('a dimension stands where the second tap was, or else on the side away from the shape', async () => {
  const p = await at(), line = () => dimLayout(pageGeometry(p.page()), p.page().constraints.at(-1)), dim = (a, b) => { p.app.setTool('dim'); p.tap(a); p.tap(b); const l = line(); for (let i = 0; i < 3; i++) p.key('Escape'); return l; }; add(p, { x: 0, y: 0, w: 80, h: 50 });
  near(dim([40, 0], [40, -15]).a2[1], -15); near(dim([80, 25], [95, 25]).a2[0], 95); near(dim([40, 50], [40, 65]).a2[1], 65); near(dim([0, 25], [-15, 25]).a2[0], -15); near(dim([0, 25], [-2, 25]).a2[0], -3, 1e-6, 'never too near to be read');
  near(dim([0, 0], [0, 50]).a2[0], -6, 1e-6, 'two corners at the left'); near(dim([0, 50], [80, 50]).a2[1], 56, 1e-6, 'and at the bottom'); hole(p, 40, 25, 10); const c = dim([45, 25], [70, 40]); near(Math.atan2(c.e[1] - 25, c.e[0] - 40), Math.atan2(15, 30), 1e-6, 'a diameter points there');
  const l = add(p, { kind: 'path', closed: true, anchors: [[100, 0], [140, 0], [140, 30], [100, 30]].map(([x, y]) => ({ x, y })) }); p.S.sel = new Set([l]); p.app.runAction('edit'); p.tap([120, 30]); p.app.runAction('dimension'); near(line().a2[1], 36, 1e-6, 'a side of an outline as well'); clean(p);
});
test('a dimension that a step takes off is said, whatever the step', async () => {
  const p = await at(), l = add(p, { kind: 'path', closed: false, anchors: [{ x: 0, y: 60 }, { x: 100, y: 60 }] }), on = (r, more = {}) => p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'distance', refs: r, ...more }], { quiet: true }); on([`${l}:0`, `${l}:1`]); add(p, { kind: 'path', closed: false, anchors: [{ x: 50, y: 50 }, { x: 50, y: 70 }] }); p.app.setTool('trim'); p.tap([75, 60]); assert.match(words(p), /^1 dimension on points that are gone was taken off\.$/); p.key('Escape');
  const o = add(p, { kind: 'path', closed: true, anchors: [[0, 80], [60, 80], [60, 90], [0, 90]].map(([x, y]) => ({ x, y })) }); on([`${o}:0`, `${o}:1`]); p.S.sel = new Set([o]); p.app.runAction('edit'); p.tap([60, 80]); p.key('Delete'); assert.match(words(p), /1 dimension on points that are gone/);
  p.key('Escape'); const a = add(p, { x: 0, y: 100, w: 20, h: 10 }), b = add(p, { x: 40, y: 100, w: 20, h: 10 }); on([`${a}:ne`, `${b}:nw`], { axis: 'x' }); p.S.sel = new Set([a]); p.fire(p.doc.body, 'cut', { clipboardData: { setData() {} } }); assert.match(words(p), /^Cut\. 1 dimension on points that are gone was taken off\. Paste/);
  const r = add(p, { x: 80, y: 100, w: 20, h: 10, radius: 3 }); on([`${r}:nw`, `${r}:ne`], { axis: 'x' }); p.S.sel = new Set([r]); p.app.runAction('to-path'); assert.match(words(p), /turned into a path\. 1 dimension/); clean(p);
});

test('the keys for files count while typing: what is typed is taken first', async () => {
  const p = await at(), id = add(p, { x: 0, y: 0, w: 100, h: 50 }), ctrl = { ctrlKey: true }; card(p, id); const f = p.$('#bx-w'); f.focus(); f.value = '80'; assert.ok(p.key('s', ctrl).defaultPrevented); assert.equal(get(p, id).w, 80); await p.sleep(80); assert.match(words(p), /Saved on this device/); assert.equal(p.doc.activeElement, f);
  f.value = 'abc'; assert.ok(p.key('s', ctrl).defaultPrevented); await p.sleep(80); assert.match(words(p), /"abc" is not a length/, 'what cannot be taken is said, and nothing else is done'); f.value = '80'; p.key('Enter'); assert.equal(p.key('s', { ctrlKey: true, altKey: true }).defaultPrevented, false, 'AltGr types a letter');
  p.app.runAction('dimension'); const v = p.$('#dp-val'); v.focus(); v.value = '70'; assert.ok(p.key('s', ctrl).defaultPrevented); assert.equal(get(p, id).w, 70, 'in the card of a dimension as well'); p.key('Escape'); card(p, id); const off = p.$('#bx-offby'); off.focus(); off.value = '3'; p.key('s', ctrl); assert.equal(p.nodes().length, 1, 'an offset copy is made only when it is asked for'); p.key('Escape'); p.key('Escape');
  let picked = 0; p.$('#fpick').click = () => { picked++; }; p.app.setTool('text'); p.tap([10, 70]); p.$('#ted').value = 'Steel'; assert.ok(p.key('o', ctrl).defaultPrevented); assert.equal(picked, 1); assert.equal(p.nodes().at(-1).text, 'Steel'); clean(p);
});
test('Ctrl+P leads to a PDF at true size', async () => {
  const p = await at(); add(p, { x: 0, y: 0, w: 100, h: 50 }); assert.ok(p.key('p', { ctrlKey: true }).defaultPrevented); assert.equal(p.$('#files').hidden, false); assert.match(words(p), /print that at 100%/); assert.ok(p.button('Save a PDF', '#note')); clean(p);
});

test('words that a model writes have the room they take, and keep their middle', () => {
  const d = newDoc(), page = d.pages[0].id, actor = { kind: 'model', name: 'x', request: 'r' }, wide = (n) => (l) => l.length * n.size * 0.5, plan = (from, ops) => fitPlan(from, applyPlan(from, ops, { page, actor }), wide, actor), one = (o) => ({ op: 'add_shape', kind: 'text', x: 10, y: 20, w: 20, h: 6, size: 6, text: 'MOUNTING PLATE, STEEL', fill: { color: '#000000', opacity: 1 }, ...o });
  const r = plan(d, [one({ align: 'center', as: 't' }), { op: 'duplicate_nodes', ids: ['$t'], dx: 0, dy: 20 }, one({ text: 'Locked', as: 'k' }), { op: 'lock_nodes', ids: ['$k'] }]), [a, b, k] = r.doc.pages[0].nodes; for (const n of [a, b]) { near(n.w, 63); near(n.h, 7.5); near(n.x + n.w / 2, 20); } assert.equal(k.w, 20, 'a locked one is left'); assert.equal(r.steps.length, 4);
  const before = r.doc.pages[0].nodes[0], s = plan(r.doc, [{ op: 'rename_drawing', name: 'X' }]); assert.equal(s.doc.pages[0].nodes[0], before, 'what it did not touch is left alone');
});
test('an agent\'s words have room too', async () => {
  const t = createDraftTools(); assert.ok((await t.call('apply_ops', { ops: [{ op: 'add_shape', kind: 'text', x: 0, y: 0, w: 5, h: 5, size: 6, text: 'MOUNTING PLATE', fill: { color: '#000000', opacity: 1 } }] })).ok); assert.ok(t.doc.pages[0].nodes[0].w > 40);
});

test('a copied frame goes beside the last one; other copies land where they can be seen', async () => {
  const p = await at({ z: 2 }), f = p.app.change([{ op: 'add_frame', page: p.S.page, x: 0, y: 0, w: 210, h: 297 }], { quiet: true }).steps[0].op.id, xs = () => [...p.nodes()].map((n) => [n.x, n.y]), cd = { d: {}, setData(t, v) { this.d[t] = v; }, getData(t) { return this.d[t] || ''; }, files: [] }; p.S.sel = new Set([f]); p.app.runAction('duplicate'); assert.deepEqual(xs(), [[0, 0], [240, 0]]);
  p.S.sel = new Set([f]); p.app.runAction('duplicate'); assert.deepEqual(xs().map((q) => q[0]).sort((a, b) => a - b), [0, 240, 480], 'past the one that is there'); p.S.sel = new Set([f]); p.S.cam = { x: -10, y: 0, z: 2 }; p.fire(p.doc.body, 'copy', { clipboardData: cd }); p.fire(p.doc.body, 'paste', { clipboardData: cd }); assert.equal(p.nodes().at(-1).x, 720); assert.equal(p.nodes().at(-1).y, 0, 'pasted as well'); clean(p);
  const q = await at({ z: 0.1 }), r = add(q, { x: 0, y: 0, w: 4000, h: 3000 }); q.S.sel = new Set([r]); q.app.runAction('duplicate'); assert.equal(q.nodes()[1].x, 100, 'ten pixels on the screen, in steps of the grid'); clean(q);
});
test('the slot of the example stays in the middle of the plate', () => {
  let d = exampleDrawing(newDoc()); const of = (name) => d.pages[0].nodes.find((n) => n.name === name); for (const w of [100, 160, 90]) { d = act(d, [{ op: 'set_param', name: 'width', expr: String(w) }]).doc; near(of('Plate').w, w); near(of('Slot').w, 40); near(of('Slot').x + 20, of('Plate').x + w / 2); } assert.ok(exportSet(d.pages[0].nodes, null));
});

test('a dimension on a page of thousands of shapes looks only at the shapes it is on', async () => {
  const p = await at(), nodes = Array.from({ length: 6000 }, (_, i) => ({ kind: 'ellipse', x: (i % 100) * 12, y: Math.floor(i / 100) * 12, w: 6, h: 6, stroke: ink })); p.app.change([{ op: 'import_nodes', page: p.S.page, nodes, name: 'Holes' }], { quiet: true }); const all = p.nodes()[0].children, cpu = (f) => { const t = process.cpuUsage(); f(); const u = process.cpuUsage(t); return (u.user + u.system) / 1000; };
  const few = pageGeometry(p.page(), [all[7].id]); assert.deepEqual(Object.keys(few.circles), [all[7].id]); const first = geometryOf(all[7]); assert.equal(geometryOf(all[7]), first, 'worked out once'); assert.notEqual(geometryOf({ ...all[7], x: 1 }), first);
  const step = cpu(() => { for (let i = 0; i < 10; i++) p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'radius', diameter: true, refs: [all[i].id], dim: { off: -45 } }], { quiet: true }); }); assert.ok(step < 1200, `ten dimensions take ${Math.round(step)} ms`); p.app.setTool('dim'); const move = cpu(() => { for (let i = 0; i < 20; i++) p.press('move', [all[9].x + i / 40, all[9].y + 3]); }); assert.ok(move < 400, `twenty moves take ${Math.round(move)} ms`); assert.equal(p.S.dimHover.ref, all[9].id); clean(p);
});
