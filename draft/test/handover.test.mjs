// A drawing that is handed over: what is drawn is seen, in the page and in every file; dimensions can be read at the size of the paper; a hole
// can be measured and taken out again; and a file that comes in is followed, or it is said what was not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './page.mjs';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { DEFAULT_STYLE } from '../src/shapes.js';
import { hitTest, boxOf } from '../src/scene.js';
import { toSVG, fromSVG } from '../src/svg.js';
import { toPDF } from '../src/pdf.js';
import { fromDXF, toDXF } from '../src/dxf.js';
import { toForgeSketch } from '../src/forge-sketch.js';
import { dimensionGroup } from '../src/dims.js';
import { withDimensions } from '../src/files.js';
import { edgesOf, circleIn } from '../src/curves.js';
import { filletAt, takeApart, runsOf } from '../src/edit.js';
import { evenOdd } from '../src/regions.js';
import { pageGeometry } from '../src/constraints.js';

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`), ink = { color: '#000000', width: 0.35, opacity: 1 }, grey = { color: '#888888', opacity: 1 };
/** A new drawing with these shapes: rect [x, y, w, h], circle [x, y, r]. */
function with_(shapes, style = { fill: null, stroke: ink }) { let d = newDoc(); const page = d.pages[0].id; d = act(d, shapes.map((s) => ({ op: 'add_shape', page, ...(s.length === 4 ? { kind: 'rect', x: s[0], y: s[1], w: s[2], h: s[3] } : { kind: 'ellipse', x: s[0] - s[2], y: s[1] - s[2], w: 2 * s[2], h: 2 * s[2] }), ...style }))).doc; return { d, page, ids: d.pages[0].nodes.map((n) => n.id) }; }
/** A plate with a square hole and a round one, made by subtracting them. */
function cutPlate(style) { const { d, page, ids } = with_([[0, 0, 120, 60], [20, 20, 16, 16], [80, 30, 6]], style), r = act(d, [{ op: 'combine', page, ids, how: 'subtract' }]); return { d: r.doc, page, n: r.doc.pages[0].nodes[0] }; }
const dxf = (...e) => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', ...e, '0', 'EOF'].join('\n'), count = (text, t) => text.split(`\n0\n${t}\n`).length - 1;
async function at(o = {}) { const p = await openPage(o); p.S.cam = { x: 0, y: 0, z: o.z || 4 }; p.app.change([{ op: 'set_grid', snap: false }], { quiet: true }); return p; }
const clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); }, type = (p, q, v) => { const f = p.$(q); f.focus(); f.value = v; p.fire(f, 'change'); f.blur(); };
const plate = (p) => { p.app.setTool('rect'); p.drag([20, 20], [140, 80]); for (const [x, y] of [[30, 30], [120, 30], [30, 60], [120, 60]]) { p.app.setTool('ellipse'); p.drag([x, y], [x + 10, y + 10]); } };

test('a hole drawn on a plate is seen: new shapes are a thin black line without a fill', async () => {
  const p = await at(); plate(p); const nodes = p.nodes(); assert.ok(nodes.every((n) => !n.fill && n.stroke.width > 0.2 && n.stroke.width <= 0.5 && n.stroke.color === '#000000')); const svg = toSVG(nodes); assert.equal(svg.match(/fill="none" stroke="#000000"/g).length, 5);
  const body = Buffer.from(toPDF(nodes).bytes).toString('latin1'); assert.match(body, /%PDF/); for (const kind of ['rect', 'ellipse']) { const over = with_([[0, 0, 40, 40], [20, 20, 5]], DEFAULT_STYLE[kind]).d.pages[0].nodes; assert.notEqual(toSVG(over), toSVG(over.slice(0, 1))); }
  p.app.runAction('size'); p.click('#bx-fillon'); assert.equal(p.nodes()[4].fill.color, '#c9ced4', 'a fill can be added'); p.app.setTool('ellipse'); p.drag([60, 30], [70, 40]); assert.ok(p.nodes()[5].fill, 'and is remembered'); clean(p);
});
test('a tap inside an outline picks it, the smallest one round the place; a drag there draws round what is in it until it is picked', async () => {
  const { d, ids } = with_([[0, 0, 100, 100], [50, 50, 20], [45, 45, 10, 10]]), pg = d.pages[0], on = (x, y, within = true) => hitTest(pg, [x, y], { within })?.id; assert.equal(on(10, 90), ids[0]); assert.equal(on(50, 62), ids[1]); assert.equal(on(50, 50), ids[2]); assert.equal(on(50, 50, false), undefined); assert.equal(on(120, 50), undefined);
  const q = act(d, [{ op: 'add_shape', page: pg.id, kind: 'rect', x: 0, y: 0, w: 5, h: 5, fill: grey }]).doc.pages[0]; assert.equal(hitTest(q, [2, 2], { within: true }).id, q.nodes[3].id, 'a fill under the pointer comes first');
  for (const o of [{}, { pointerType: 'touch' }]) { const p = await at(); plate(p); p.key('Escape'); p.tap([80, 50], o); assert.deepEqual([...p.S.sel], [p.nodes()[0].id]); p.tap([35, 35], o); assert.deepEqual([...p.S.sel], [p.nodes()[1].id]); p.drag([35, 35], [45, 35], o); near(p.nodes()[1].x, 40); p.tap([200, 120], o); assert.equal(p.S.sel.size, 0); clean(p); }
  const p = await at(); plate(p); p.key('Escape'); p.drag([25, 25], [45, 75]); assert.equal(p.S.sel.size, 3, 'the plate is touched as well'); assert.equal(p.nodes()[0].x, 20, 'and nothing was moved'); p.key('Escape'); p.tap([35, 35], { shiftKey: true }); p.tap([125, 35], { shiftKey: true }); assert.equal(p.S.sel.size, 2); clean(p);
});
test('an outline in a frame is picked by a tap inside it, and the frame is moved by a drag there', async () => {
  const p = await at(); p.app.change([{ op: 'add_frame', page: p.S.page, x: 20, y: 20, w: 100, h: 80 }], { quiet: true }); p.app.setTool('rect'); p.drag([40, 40], [90, 80]); p.key('Escape'); const f = () => p.nodes()[0]; assert.equal(f().children.length, 1); p.tap([60, 60]); assert.deepEqual([...p.S.sel], [f().children[0].id]); p.key('Escape'); p.drag([60, 60], [70, 60]); near(f().x, 30); near(f().children[0].x, 50); clean(p);
});

test('dimensions that stand clear on the page stand clear in the file, whatever the size of the part', () => {
  const meet = (a, b) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6, P = (i, c) => `${i}:${c}`;
  for (const w of [20, 40, 80, 300]) for (const first of [12, 24, 40]) for (const side of [1, -1]) {
    const h = w / 2, px = w / 1100, off = (v) => side * v * px, { d, page, ids } = with_([[0, 0, w, h], [w / 4, h / 2, w / 20], [(3 * w) / 4, h / 2, w / 20]]), con = (o) => ({ op: 'add_constraint', page, type: 'distance', ...o }), a = side > 0 ? ['nw', 'ne'] : ['sw', 'se'], v = side > 0 ? ['ne', 'se'] : ['nw', 'sw'];
    const r = act(d, [con({ axis: 'x', refs: [P(ids[0], a[0]), P(ids[1], 'c')], dim: { off: off(first + 24) } }), con({ axis: 'x', refs: [P(ids[1], 'c'), P(ids[2], 'c')], dim: { off: off(first) + side * (h / 2) } }), con({ axis: 'x', refs: a.map((c) => P(ids[0], c)), dim: { off: off(first + 30) } }), con({ axis: 'y', refs: [P(ids[0], v[0]), P(ids[1], 'c')], dim: { off: off(first) } }), con({ axis: 'y', refs: v.map((c) => P(ids[0], c)), dim: { off: off(first + 30) } }), ...[1, 2].map((i) => con({ type: 'radius', diameter: true, refs: [ids[i]], dim: { off: -45 } }))]).doc.pages[0];
    const g = dimensionGroup(r, r.nodes, 'mm'), words = g.children.filter((k) => k.type === 'text').map((k) => ({ of: k.of, x0: k.x, y0: k.y + k.h * 0.15, x1: k.x + k.w, y1: k.y + k.h * 0.85 })), lines = g.children.filter((k) => k.type === 'path').map((k) => ({ of: k.of, a: k.anchors })); assert.equal(words.length, 7);
    words.forEach((a, i) => { for (const b of words.slice(i + 1)) assert.ok(!meet(a, b), `${w} mm, ${first} px, ${side}: two sets of words`); for (const { of, a: [p, q] } of lines) { const long = Math.hypot(q.x - p.x, q.y - p.y); if (of === a.of || long < 1) continue; for (let t = 0; t <= 200; t++) { const x = p.x + ((q.x - p.x) * t) / 200, y = p.y + ((q.y - p.y) * t) / 200; if (x > a.x0 && x < a.x1 && y > a.y0 && y < a.y1 && !r.constraints.find((c) => c.id === of).axis) assert.fail(`${w} mm: a leader through words`); if (x > a.x0 && x < a.x1 && y > a.y0 && y < a.y1 && along(r, of, p, q)) assert.fail(`${w} mm, ${first} px, ${side}: a dimension line through words`); } } });
  }
  function along(pg, id, p, q) { const c = pg.constraints.find((k) => k.id === id); return c.axis === 'x' ? Math.abs(p.y - q.y) < 1e-9 : Math.abs(p.x - q.x) < 1e-9; } // the line of the dimension itself, not the two that lead to it
});
test('a chain of dimensions stays one row, and a row that is far enough out stays where it was put', () => {
  const { d, page, ids } = with_([[0, 0, 100, 50], [30, 25, 5]]), at = (refs, off) => ({ op: 'add_constraint', page, type: 'distance', axis: 'x', refs, dim: { off } }), pg = act(d, [at([`${ids[0]}:nw`, `${ids[1]}:c`], 1), at([`${ids[1]}:c`, `${ids[0]}:ne`], 1), at([`${ids[0]}:nw`, `${ids[0]}:ne`], 20)]).doc.pages[0];
  const level = dimensionGroup(pg, pg.nodes, 'mm').children.filter((k) => k.type === 'path' && k.anchors[0].y === k.anchors[1].y && Math.abs(k.anchors[0].x - k.anchors[1].x) > 5).map((k) => k.anchors[0].y); near(level[0], level[1]); assert.ok(level[0] < -2, 'off the edge of the part'); near(level[2], -20);
});

test('a rounded corner is a true arc at any angle, in the page, the DXF and the Forge sketch', () => {
  for (const deg of [170, 120, 90, 60, 45, 30, 10]) for (const r of [2, 10, 20]) for (const way of [1, -1]) {
    const t = (deg * Math.PI) / 180, L = 40 * r, out = filletAt([{ x: L, y: 0 }, { x: 0, y: 0 }, { x: L * Math.cos(t), y: way * L * Math.sin(t) }], false, 1, r), E = edgesOf(out, false).filter((e) => e.k !== 'l'); assert.ok(E.every((e) => e.k === 'a')); near(E.reduce((a, e) => a + Math.abs(e.s), 0), Math.PI - t, 1e-4); for (const e of E) near(e.r, r, 1e-3 * r / 10 + 1e-4, `${deg} degrees`);
    for (const e of edgesOf(out, false)) for (const q of [e.p, e.q]) assert.ok(Math.hypot(...q) >= r / Math.sin(t / 2) - r - 1e-3, 'on the inside of the corner');
  }
  let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'add_shape', page, kind: 'path', closed: true, stroke: ink, anchors: [{ x: 0, y: 60 }, { x: 100, y: 60 }, { x: 0, y: 0 }] }]).doc; d = act(d, [{ op: 'fillet', page, id: d.pages[0].nodes[0].id, index: 1, radius: 20 }]).doc; const nodes = d.pages[0].nodes, text = toDXF(nodes);
  const bulges = [...text.matchAll(/\n42\n(\S+)/g)]; assert.ok(bulges.length >= 2 && bulges.length < 8); assert.ok(count(text, 'VERTEX') < 12, 'no run of short sides'); assert.ok(toForgeSketch(nodes).sketches[0].pts.length < 12);
});

test('what a CAD file hides is left out, and it is said', () => {
  const line = (x, more = []) => ['0', 'LINE', '8', '0', ...more, '10', '0', '20', '0', '11', String(x), '21', '0'], r = fromDXF(dxf('0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'DOOR', '10', '0', '20', '0', ...line(800), ...line(900, ['60', '1']), ...line(1000, ['60', '1']), '0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'INSERT', '2', 'DOOR', '8', '0', '10', '0', '20', '0', '0', 'INSERT', '2', 'DOOR', '8', '0', '60', '1', '10', '0', '20', '0', ...line(50, ['60', '0']), ...line(60, ['60', '1']), '0', 'ENDSEC'));
  assert.deepEqual(r.nodes.map((n) => n.anchors[1].x), [800, 50]); assert.ok(r.notes.includes('3 × hidden shapes, left out')); assert.ok(r.notes.includes('1 × hidden blocks, left out'));
});

test('a round hole in a combined shape is measured; what it shows follows the shape, and it takes no size by itself', () => {
  let { d, page, n } = cutPlate(); const geo = pageGeometry(d.pages[0]), [ref] = Object.keys(geo.circles); assert.deepEqual([Object.keys(geo.circles).length, geo.circles[ref].r], [1, 6]); const c = geo.circles[ref].c; assert.deepEqual(geo.points[c], [80, 30]);
  d = act(d, [{ op: 'add_constraint', page, type: 'radius', diameter: true, refs: [ref], dim: { off: -45 } }, { op: 'add_constraint', page, type: 'distance', axis: 'x', refs: [`${n.id}:0`, c], dim: { off: 5 } }]).doc; const cons = () => d.pages[0].constraints, [dia] = cons(); assert.ok(cons().every((k) => k.driving === false)); near(dia.value, 12);
  for (const o of [{ value: 8 }, { expr: '8' }, { driving: true }]) assert.match(tryAct(d, [{ op: 'set_constraint', page, id: dia.id, ...o }]).error, /part of Subtract 1[\s\S]*Take the shape apart/); assert.match(tryAct(d, [{ op: 'add_constraint', page, type: 'fixed', refs: [ref] }]).error, /measured, not held/);
  d = act(d, [{ op: 'move_nodes', page, ids: [n.id], dx: 7, dy: 3 }]).doc; near(cons()[0].value, 12); assert.ok(withDimensions({ nodes: d.pages[0].nodes }, d.pages[0], 'mm').nodes.at(-1).children.some((k) => k.text === '(⌀12 mm)')); d = act(d, [{ op: 'scale_nodes', page, ids: [n.id], by: 2 }]).doc; near(cons()[0].value, 24); d = act(d, [{ op: 'turn_nodes', page, ids: [n.id], by: 30 }]).doc; near(cons()[0].value, 24, 1e-5);
  assert.equal(toFile(fromFile(toFile(d))), toFile(d)); const b = boxOf(d.pages[0].nodes[0]); const gone = act(d, [{ op: 'set_box', page, id: n.id, x: b.x0, y: b.y0, w: (b.x1 - b.x0) * 2, h: b.y1 - b.y0 }]); assert.ok(!(gone.doc.pages[0].constraints || []).some((k) => k.type === 'radius'), 'a stretched hole is not round'); assert.match(gone.log.join(), /taken off/);
});
test('a shape is taken apart into its outline and its holes, and dimensions on a hole take a size again', () => {
  for (const style of [undefined, { fill: grey, stroke: null }]) {
    let { d, page, n } = cutPlate(style); const ref = Object.keys(pageGeometry(d.pages[0]).circles)[0]; d = act(d, [{ op: 'add_constraint', page, type: 'radius', diameter: true, refs: [ref], dim: { off: -45 } }]).doc; const r = act(d, [{ op: 'take_apart', page, id: n.id }]), nodes = r.doc.pages[0].nodes; assert.match(r.log[0], /Subtract 1 taken apart: 1 outline and 2 holes/);
    assert.deepEqual(nodes.map((q) => [q.type, q.w, q.h]).sort((a, b) => b[1] - a[1]), [['rect', 120, 60], ['rect', 16, 16], ['ellipse', 12, 12]]); assert.equal(nodes[0].id, n.id); assert.ok(nodes.slice(1).every((q) => !q.fill && q.stroke), 'a hole is a line, so that it is seen'); assert.deepEqual(nodes[0].fill, n.fill);
    const [k] = r.doc.pages[0].constraints, hole = nodes.find((q) => q.type === 'ellipse'); assert.deepEqual([k.refs, k.driving], [[hole.id], undefined]); d = act(r.doc, [{ op: 'set_constraint', page, id: k.id, value: 8 }]).doc; near(d.pages[0].nodes.find((q) => q.id === hole.id).w, 8); near(d.pages[0].nodes.find((q) => q.id === hole.id).x + 4, 80); assert.equal(toFile(fromFile(toFile(d))), toFile(d));
    const again = act(d, [{ op: 'combine', page, ids: d.pages[0].nodes.map((q) => q.id), how: 'subtract' }]).doc.pages[0].nodes[0]; assert.equal(again.rings.length, 2);
  }
  const inner = takeApart({ type: 'path', anchors: [[0, 0], [90, 0], [90, 90], [0, 90]].map(([x, y]) => ({ x, y })), rings: [[10, 10, 80, 40], [20, 15, 30, 25], [100, 0, 130, 40]].map(([a, t, b, u]) => [[a, t], [b, t], [b, u], [a, u]].map(([x, y]) => ({ x, y }))) }); assert.deepEqual(inner.map((q) => q.hole), [false, true, false, false], 'a piece in a hole or beside the shape is an outline too');
  const { d, page, ids } = with_([[0, 0, 10, 10]]); assert.match(tryAct(d, [{ op: 'take_apart', page, id: ids[0] }]).error, /holes/); const c = cutPlate(); const held = act(c.d, [{ op: 'lock_nodes', page: c.page, ids: [c.n.id] }]).doc; assert.match(tryAct(held, [{ op: 'take_apart', page: c.page, id: c.n.id }]).error, /locked/);
});
test('round holes go out as circles, whatever shape they are part of', () => {
  const { d } = cutPlate(), nodes = d.pages[0].nodes, text = toDXF(nodes); assert.equal(count(text, 'CIRCLE'), 1); assert.equal(count(text, 'POLYLINE'), 2); assert.match(text, /CIRCLE[\s\S]*?\n10\n80\n20\n-30\n[\s\S]*?40\n6\n/); const s = toForgeSketch(nodes).sketches.filter((q) => q.shape === 'circle'); assert.deepEqual([s.length, s[0].w, s[0].cx, s[0].cy], [1, '12', '80', '30']);
  assert.equal(circleIn(edgesOf([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], true)), null);
});
test('on the page a tap on a hole measures it, or offers to take the shape apart', async () => {
  const p = await at(); p.app.setTool('rect'); p.drag([20, 20], [140, 80]); p.app.setTool('rect'); p.drag([40, 40], [56, 56]); p.app.setTool('ellipse'); p.drag([100, 40], [112, 52]); p.app.runAction('select-all'); p.app.runAction('subtract'); assert.equal(p.nodes().length, 1); p.app.setTool('dim'); p.tap([112, 46]); p.tap([170, 120]); const [k] = p.page().constraints; near(k.value, 12); assert.equal(k.driving, false); assert.equal(p.$('#dp-ref').hidden, true);
  type(p, '#dp-val', '8'); p.click('[data-act=dp-set]'); assert.match(p.text('#note'), /Take the shape apart/); const go = p.button('Take apart', '#note'); assert.ok(go); p.click(go); assert.equal(p.nodes().length, 3); assert.equal(p.S.sel.size, 3); p.app.undo(); assert.equal(p.nodes().length, 1);
  p.key('Escape'); p.app.setTool('dim'); p.tap([48, 40]); assert.match(p.text('#note'), /This hole is part of Subtract 1/); p.key('Escape'); p.tap([30, 30]); p.app.runAction('edit'); p.tap([48, 40]); assert.ok(p.button('Take apart', '#note'), 'and so does one on its edge while the points are edited'); p.key('Escape'); p.tap([30, 30]); assert.ok(p.app.runAction('apart')); assert.equal(p.nodes().length, 3); clean(p);
});

test('the note of a DXF names its unit and the layers that are not the part', async () => {
  const p = await at(); p.saved = []; p.g.URL = { createObjectURL: () => 'blob:0', revokeObjectURL() {} }; const make = p.doc.createElement; p.doc.createElement = (t) => { const e = make(t); if (t === 'a') e.click = () => {}; return e; };
  p.app.change([{ op: 'set_units', units: 'in' }], { quiet: true }); p.app.setTool('rect'); p.drag([20, 20], [147, 80]); p.app.runAction('dimension'); p.click('#pn'); p.click('[data-act=x-dxf]'); await p.sleep(80); assert.match(p.text('#note'), /^Saved Untitled\.dxf, in millimetres\. Dimensions are on the layer DIMENSIONS\./);
  const notes = []; let d = newDoc(); d = act(d, [{ op: 'add_frame', page: d.pages[0].id, x: 0, y: 0, w: 50, h: 50 }]).doc; toDXF(d.pages[0].nodes, { notes }); assert.match(notes.join(), /Frame outlines are on the layer FRAME/); const none = []; toDXF(with_([[0, 0, 5, 5]]).d.pages[0].nodes, { notes: none }); assert.deepEqual(none, []); clean(p);
});
test('a size typed larger than the view brings the whole shape into view; one that fits moves nothing', async () => {
  const sees = (p) => { const b = boxOf(p.nodes()[0]), c = p.S.cam, v = p.S.view; return b.x0 >= c.x && b.y0 >= c.y && b.x1 <= c.x + v.w / c.z && b.y1 <= c.y + v.h / c.z; };
  for (const o of [{}, { coarse: true, w: 390, h: 844, z: 2 }]) { const p = await at(o); p.app.setTool('rect'); p.drag([40, 60], [80, 90]); p.app.runAction('size'); const cam = p.S.cam; type(p, '#bx-w', '42'); assert.equal(p.S.cam, cam); type(p, '#bx-w', '6000'); assert.ok(sees(p)); type(p, '#bx-h', '4000'); assert.ok(sees(p)); type(p, '#bx-x', '90000'); assert.ok(sees(p)); clean(p); }
  const p = await at(); p.app.setTool('rect'); p.drag([40, 60], [80, 90]); p.app.runAction('dimension'); type(p, '#dp-val', '5000'); p.click('[data-act=dp-set]'); near(p.nodes()[0].w, 5000); assert.ok(sees(p), 'through a dimension'); p.key('Escape'); p.app.setTool('line'); p.drag([60, 60], [65, 60]); clean(p);
});
test('a circle keeps its centre when its width or height is typed', async () => {
  const p = await at(); p.app.setTool('ellipse'); p.drag([40, 40], [60, 60]); p.app.runAction('size'); type(p, '#bx-w', '8'); type(p, '#bx-h', '8'); const n = p.nodes()[0]; near(n.x + n.w / 2, 50); near(n.y + n.h / 2, 50); type(p, '#bx-x', '10'); near(p.nodes()[0].x, 10); clean(p);
});
test('Join takes every run of lines by itself and leaves circles and lone lines as they are', async () => {
  const l = (...q) => q.map(([x, y]) => ({ x, y })), box = (x) => [l([x, 0], [x + 10, 0]), l([x + 10, 10], [x + 10, 0]), l([x + 10, 10], [x, 10]), l([x, 0], [x, 10])], r = runsOf([...box(0), ...box(50), l([100, 0], [110, 0])]); assert.deepEqual([r.runs.map((q) => q.length), r.alone], [[4, 4], [8]]);
  assert.deepEqual(runsOf([l([0, 0], [10, 0]), l([10, 0], [20, 0]), l([10, 0], [10, 9])]).runs.map((q) => q.length), [2], 'three that meet: one way is taken'); assert.deepEqual(runsOf([l([0, 0], [5, 0], [5, 5], [0, 0])]).runs, [[0]]);
  const p = await at(); p.app.change([...box(20), ...box(60), l([100, 20], [110, 20])].map((anchors) => ({ op: 'add_shape', page: p.S.page, kind: 'path', anchors, closed: false, stroke: ink })).concat({ op: 'add_shape', page: p.S.page, kind: 'ellipse', x: 62, y: 2, w: 4, h: 4, stroke: ink }), { quiet: true }); p.key('a', { ctrlKey: true }); p.key('j', { ctrlKey: true });
  assert.deepEqual([...p.nodes()].map((n) => [n.type, n.closed, (n.anchors || []).length]), [['path', true, 4], ['path', true, 4], ['path', false, 2], ['ellipse', undefined, 0]]); assert.match(p.text('#note'), /8 lines joined into 2 outlines\. 1 line meets no other, so it stays as it is\./); p.app.undo(); assert.equal(p.nodes().length, 10, 'one step'); clean(p);
});
test('thousands of outlines apart from each other are read quickly and without a warning', () => {
  const sq = (i, s = 2) => { const x = (i % 60) * 5, y = Math.floor(i / 60) * 5; return [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => ({ x: a, y: b })); }, many = Array.from({ length: 3000 }, (_, i) => sq(i)), t = performance.now(); assert.equal(evenOdd(many), null); assert.ok(performance.now() - t < 1500);
  const over = evenOdd([...many.slice(0, 3), sq(0, 2).map((p) => ({ x: p.x + 1, y: p.y + 1 }))]); assert.equal(over.length, 3, 'two that overlap become one');
  const d = many.map((r) => `M${r.map((q) => `${q.x} ${q.y}`).join('L')}Z`).join(''), r = fromSVG(`<svg xmlns="http://www.w3.org/2000/svg" width="300mm" height="300mm" viewBox="0 0 300 300"><path d="${d}"/></svg>`); assert.deepEqual(r.notes, []); assert.equal(r.nodes[0].rings.length, 2999);
});
test('a choice to export the picked layers does not outlast the next shape', async () => {
  const p = await at(), w = p.$('#xwhat'); plate(p); p.click('#pn'); w.value = 'sel'; p.fire(w, 'change'); p.click('#pn'); p.app.setTool('rect'); p.drag([60, 40], [70, 50]); p.click('#pn'); assert.equal(w.value, 'page'); clean(p);
});

test('an SVG is followed in its style attribute, its names for styles and where its words stand, and the rest is said', () => {
  const svg = (more, head = '') => fromSVG(`<?xml version="1.0"?>${head}<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${more}</svg>`), box = (r) => { const n = r.nodes[0]; return [n.x, n.y, n.w, n.h].map((v) => Math.round(v * 1e6) / 1e6); };
  assert.deepEqual(box(svg('<rect style="transform:translate(10px,20px) scale(2)" width="5" height="5"/>')), [10, 20, 10, 10]); assert.deepEqual(box(svg('<g style="transform: translateX(10px)"><rect width="5" height="5"/></g>')), [10, 0, 5, 5], 'once, not for each shape in it'); assert.deepEqual(box(svg('<rect style="transform:scale(2);transform-origin:10px 10px" x="10" y="10" width="5" height="5"/>')), [10, 10, 10, 10]); assert.match(svg('<rect style="transform:scale(2);transform-origin:center" width="5" height="5"/>').notes.join(), /point of their own/);
  const turned = svg('<rect style="transform:rotate(0.25turn)" x="10" width="5" height="2"/>').nodes[0], b = boxOf({ ...turned, type: turned.kind }); near(b.y0, 10); near(b.x0, -2);
  const old = svg('<rect style="&st0;" width="5" height="5"/>', '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x" [ <!ENTITY st0 "fill:#ff0000;stroke:none;"> ]>'); assert.equal(old.nodes[0].fill.color, '#ff0000');
  const y = (more) => svg(`<text x="10" y="50" font-size="10" ${more}>A</text>`).nodes[0].y, plain = y(''); near(y('dominant-baseline="central"') - plain, 3.5); near(y('style="dominant-baseline:hanging"') - plain, 7.2); near(y('dy=".35em"') - plain, 3.5); near(y('dy="4"') - plain, 4);
  assert.match(svg('<path d="M0 0H50" stroke="#000" stroke-dasharray="4 2" stroke-dashoffset="3"/>').notes.join(), /start part of the way/); assert.deepEqual(svg('<path d="M0 0H50" stroke="#000" stroke-dasharray="4 2"/>').notes, []);
  const hid = svg('<g visibility="hidden"><rect width="5" height="5"/><rect visibility="visible" x="9" width="5" height="5"/></g>'); assert.equal(hid.nodes.length, 1); assert.deepEqual(box(hid), [9, 0, 5, 5]); assert.match(hid.notes.join(), /1 × hidden shapes/);
  assert.match(svg('<path transform="skewX(30)" d="M0 0V50" stroke="#000"/>').notes.join(), /drawn in one width/); assert.deepEqual(svg('<path transform="rotate(30) scale(2)" d="M0 0V50" stroke="#000"/>').notes, []);
});
