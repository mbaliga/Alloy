// What is on the screen is what is worked on and what goes out: one layer shown by itself, lines that end on the side of a shape, fills of open
// paths, the sheet and what lies beside it, and words for what a step did or could not do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './page.mjs';
import { snapPoint, gridGuides, bandsOf } from '../src/geom.js';
import { leftOut, inSightOf } from '../src/scene.js';
import { edgesOf, ringsOf } from '../src/curves.js';
import { trimAt } from '../src/edit.js';
import { toSVG } from '../src/svg.js';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { exportSet, onlySheet } from '../src/files.js';

const near = (a, b, d = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= d, `${m} ${a} is not ${b}`), ink = { color: '#000000', width: 0.35 }, grey = { color: '#c9ced4', opacity: 1 };
async function at(o = {}) { const p = await openPage(o); p.S.cam = { x: -20, y: -20, z: 4 }; return p; }
const add = (p, o) => p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'rect', stroke: ink, ...o }], { quiet: true }).steps[0].op.id, rect = (p, x, y, w, h, o = {}) => add(p, { x, y, w, h, ...o }), line = (p, ...pts) => add(p, { kind: 'path', closed: false, anchors: pts.map(([x, y]) => ({ x, y })) });
const all = (l) => l.flatMap((n) => [n, ...all(n.children || [])]), get = (p, id) => all(p.nodes()).find((n) => n.id === id), pick = (p, ...ids) => { p.S.sel = new Set(ids); }, words = (p) => (p.$('#note').hidden ? '' : p.text('#note')), clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); };
const only = (p, id) => { if (p.$('#layers').hidden) p.click('#layersb'); p.click(p.$(`#ltree [data-id="${id}"] [data-l=solo]`)); }, hush = (p) => { p.$('#note').hidden = true; }, drawn = (p, tool, a, b) => { p.app.setTool(tool); p.drag(a, b); return [...p.S.sel][0]; };
const type = (p, q, v) => { const f = p.$(q); f.focus(); f.value = v; p.fire(f, 'change'); p.key('Enter'); f.blur(); };
/** The page with its downloads kept: saved[i] = { name, blob }. */
async function saving(o) { const p = await at(o), blobs = new Map(), make = p.doc.createElement; p.saved = []; p.g.URL = Object.assign(function U() {}, { createObjectURL: (b) => { const u = `blob:${blobs.size}`; blobs.set(u, b); return u; }, revokeObjectURL() {} }); p.doc.createElement = (t) => { const e = make(t); if (t === 'a') e.click = () => { p.saved.push({ name: e.download, blob: blobs.get(e.href) }); }; return e; }; p.out = async (k) => { if (p.$('#files').hidden) p.click('#pn'); p.click(`[data-act=x-${k}]`); await p.sleep(80); return p.saved.at(-1); }; return p; }

test('one layer shown by itself: what is out of sight is not tapped, dragged over, picked with all or deleted', async () => {
  const p = await at(), a = rect(p, 0, 0, 50, 50), b = rect(p, 60, 0, 30, 50); pick(p, b); only(p, a); assert.equal(p.S.sel.size, 0, 'what goes out of sight is let go of'); assert.equal(p.$('#scope').hidden, false); assert.match(p.text('#scope'), /Only.*Rectangle 1Show all/);
  p.tap([75, 0]); assert.equal(p.S.sel.size, 0); p.drag([60, 25], [60, 90]); assert.equal(get(p, b).y, 0); p.drag([-10, -10], [100, 60]); assert.deepEqual([...p.S.sel], [a], 'a marquee takes what is seen'); p.key('Escape');
  p.key('a', { ctrlKey: true }); assert.deepEqual([...p.S.sel], [a]); p.key('Delete'); assert.deepEqual([...p.nodes()].map((n) => n.id), [b]); assert.match(words(p), /^Rectangle 1 deleted/); assert.equal(p.S.solo, null, 'with the layer gone, all is shown'); clean(p);
});
test('what is drawn meanwhile is in sight and can be worked on; Esc or Show all ends it', async () => {
  const p = await at(), a = rect(p, 0, 0, 50, 50), b = rect(p, 60, 0, 30, 50); only(p, a); const c = drawn(p, 'rect', [10, 10], [30, 30]); assert.ok(!p.S.solo.out.has(c)); p.key('Escape'); assert.ok(p.S.solo, 'the first Esc lets go of what is picked'); p.tap([10, 20]); assert.deepEqual([...p.S.sel], [c]); p.app.undo(); p.app.redo(); assert.ok(!p.S.solo.out.has(c), 'and it is in sight again after Undo and Redo');
  p.key('Escape'); p.key('Escape'); assert.equal(p.S.solo, null); assert.equal(p.$('#scope').hidden, true); p.tap([60, 25]); assert.deepEqual([...p.S.sel], [b]); only(p, a); p.click('#scope button'); assert.equal(p.S.solo, null); only(p, a); only(p, a); assert.equal(p.S.solo, null, 'the same dot again'); clean(p);
});
test('a layer inside a group or a frame by itself: the rest of them does not move, go or take anything in', async () => {
  const p = await at(), P = p.S.page, [a, b, c] = [rect(p, 0, 0, 20, 20), rect(p, 30, 0, 20, 20), rect(p, 100, 0, 20, 20)]; pick(p, a, b); p.app.runAction('group'); const g = p.nodes().find((n) => n.type === 'group').id; only(p, a); p.key('a', { ctrlKey: true }); assert.deepEqual([...p.S.sel], [a]); p.drag([0, 5], [0, 45]); assert.deepEqual([get(p, a).y, get(p, b).y], [40, 0]); p.key('Delete'); assert.ok(get(p, b) && get(p, g) && get(p, c));
  const f = p.app.change([{ op: 'add_frame', page: P, x: 0, y: 60, w: 100, h: 60 }], { quiet: true }).steps[0].op.id; only(p, c); const d = drawn(p, 'rect', [10, 70], [40, 100]); assert.ok(p.nodes().some((n) => n.id === d), 'not into a frame that cannot be seen'); p.key('Escape'); p.drag([100, 10], [60, 80]); assert.ok(p.nodes().some((n) => n.id === c)); assert.equal(get(p, f).children.length, 0); clean(p);
  const doc = { nodes: [{ id: 'f', type: 'frame', children: [{ id: 'x', type: 'rect' }, { id: 'y', type: 'group', children: [{ id: 'z', type: 'rect' }] }] }, { id: 'o', type: 'rect' }] }, out = leftOut(doc, 'x'); assert.deepEqual([...out].sort(), ['o', 'y', 'z']); assert.deepEqual(inSightOf(doc, out).nodes.map((n) => n.id), ['x']);
});
test('nothing out of sight is snapped to or cuts a line, and an export that holds it says so', async () => {
  const p = await saving(), l = line(p, [0, 20], [100, 20]), b = rect(p, 43, 0, 20, 53); only(p, l); const d = drawn(p, 'line', [0, 50], [43.5, 50]); assert.equal(get(p, d).anchors[1].x, 40, 'the grid, not the unseen side'); p.app.runAction('delete'); hush(p); p.app.setTool('trim'); p.tap([50, 20]); assert.match(words(p), /^Nothing crosses/); assert.equal(get(p, l).anchors.length, 2); p.app.setTool('select');
  const s = await p.out('svg'); assert.match(await s.blob.text(), /<rect/); assert.match(words(p), /out of sight now are in it too/); for (const k of ['dxf', 'pdf', 'forge']) { await p.out(k); assert.match(words(p), /out of sight now are in it too/, k); } p.key('Escape'); p.key('Escape'); p.key('Escape'); assert.equal(p.S.solo, null); await p.out('svg'); assert.doesNotMatch(words(p), /out of sight/); assert.ok(get(p, b)); clean(p);
});

test('a line ends on a side that is off the grid, and keeps to the grid along it', async () => {
  const p = await at(); rect(p, 0, 0, 83, 47); const end = (a, b) => { const n = get(p, drawn(p, 'line', a, b)), z = n.anchors[1]; p.key('Escape'); return [z.x, z.y]; };
  assert.deepEqual(end([40, 20], [83.2, 20.3]), [83, 20]); assert.deepEqual(end([30, 20], [29, 46.4]), [30, 47]); assert.deepEqual(end([50, 20], [80.3, 20]), [80, 20], 'the grid, where that is nearer and can be aimed at'); p.app.setTool('line'); p.drag([40, 30], [83.2, 30.3], { altKey: true }); near(get(p, [...p.S.sel][0]).anchors[1].x, 83.2, 1e-6, 'Alt lets go of all of it'); clean(p);
  const q = await at(); rect(q, 0, 0, 4235, 3615); q.app.zoomFit(); const w = get(q, drawn(q, 'line', [2000, 0], [2000, 3615])); assert.deepEqual(w.anchors.map((a) => [a.x, a.y]), [[2000, 0], [2000, 3615]]); q.key('Escape'); q.app.setTool('trim'); q.tap([3000, 3615]); assert.ok(q.nodes().every((n) => n.type === 'path'), 'and trim finds the wall it ends on'); clean(q);
});
test('crossings, slanted sides and curves are places to land on, after corners and before a lone guide or the grid', () => {
  const X = [...edgesOf([{ x: 0, y: 0 }, { x: 100, y: 37 }], false), ...edgesOf([{ x: 0, y: 37 }, { x: 100, y: 0 }], false)], o = { tol: 2, sides: X, grid: 10 }; let s = snapPoint([50.6, 18], o); near(s.at[0], 50); near(s.at[1], 18.5); assert.equal(s.mark, true);
  s = snapPoint([27, 9.6], o); near(s.at[1], s.at[0] * 0.37); assert.equal(s.mark, true); const c = ringsOf({ type: 'ellipse', x: 0, y: 0, w: 47, h: 47 }).flat(); s = snapPoint([40.6, 40], { tol: 2, sides: c, grid: 10 }); near(Math.hypot(s.at[0] - 23.5, s.at[1] - 23.5), 23.5); assert.deepEqual(snapPoint([39.9, 40], { tol: 2, sides: c, grid: 10 }).at, [40, 40]);
  const flat = edgesOf([{ x: 0, y: 47 }, { x: 83, y: 47 }], false); s = snapPoint([33, 46], { tol: 2, sides: flat, guides: [{ axis: 'x', pos: 33.3 }], grid: 10 }); assert.deepEqual([s.at, s.lines], [[33.3, 47], [{ axis: 'x', at: 33.3 }]]); assert.deepEqual(snapPoint([82.6, 46], { tol: 2, sides: flat, points: [[83, 47]], grid: 10 }).at, [83, 47]); assert.deepEqual(snapPoint([79, 46], { tol: 2, sides: edgesOf([{ x: 71, y: 47 }, { x: 79.5, y: 47 }], false), grid: 10 }).at, [79, 47], 'not past the end of a side');
});
test('trim takes a line that ends on the outline, a few hundredths short too, and names one that stops short of it', () => {
  const wall = [{ x: 0, y: 0 }, { x: 100, y: 37 }], on = { x: 50, y: 18.5 }; for (const gap of [0, 1e-6, 0.009]) { const r = trimAt(wall, false, [edgesOf([{ x: 50, y: 60 }, { x: on.x, y: on.y + gap }], false)], [80, 30]); assert.equal(r.length, 1, `${gap}`); near(r[0].at(-1).x, 50, 0.02); }
  const d = newDoc(), page = d.pages[0].id, path = (...pts) => ({ op: 'add_shape', page, kind: 'path', closed: false, stroke: ink, anchors: pts.map(([x, y]) => ({ x, y })) }), e = act(d, [path([0, 0], [100, 0]), path([50, 40], [50, 2])]).doc, r = tryAct(e, [{ op: 'trim', page, id: e.pages[0].nodes[0].id, at: [80, 0] }]); assert.equal(r.ok, false); assert.equal(r.error, 'Nothing crosses this path there. Line 2 stops 2 mm short of it.');
});

test('an open path has no fill anywhere: not in a file, not in the card, and a mixed pick says so', async () => {
  const p = await saving(), l = line(p, [0, 0], [100, 0], [100, 60], [40, 60]), r = rect(p, 20, 20, 30, 20); pick(p, l, r); p.app.runAction('style'); p.click('#bx-fillon'); assert.match(words(p), /^1 open path takes no fill\./); assert.equal(get(p, l).fill, null); assert.ok(get(p, r).fill); const svg = await (await p.out('svg')).blob.text(); assert.match(svg.match(/<path[^>]*>/)[0], /fill="none"/); assert.match(svg.match(/<rect[^>]*>/)[0], /fill="#/);
  p.key('Escape'); pick(p, l); p.app.runAction('size'); assert.equal(p.$('#bx-fillrow').hidden, true); pick(p, r); p.app.runAction('size'); assert.equal(p.$('#bx-fillrow').hidden, false); clean(p);
  assert.match(toSVG([{ id: 'a', type: 'path', closed: false, anchors: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], fill: grey, stroke: ink }]), /fill="none"/);
});
test('a shape that is opened keeps its lines and says that its fill is gone; files and steps give an open path none', async () => {
  const p = await at(), r = rect(p, 0, 0, 100, 50, { fill: grey, stroke: undefined }); line(p, [40, -10], [40, 20]); line(p, [60, -10], [60, 20]); p.app.setTool('trim'); p.tap([50, 0]); assert.match(words(p), /^Rectangle 1 is open now, so its fill is gone\./); assert.equal(get(p, r).fill, null); assert.equal(get(p, r).stroke.color, grey.color); clean(p);
  const d = newDoc(), page = d.pages[0].id, pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 9 }], a = act(d, [{ op: 'add_shape', page, kind: 'path', closed: true, anchors: pts, fill: grey }, { op: 'add_shape', page, kind: 'path', closed: false, anchors: pts, fill: grey }]), [x, y] = a.doc.pages[0].nodes; assert.deepEqual([y.fill, y.stroke.color], [null, grey.color]);
  const b = act(a.doc, [{ op: 'set_path', page, id: x.id, anchors: pts.slice(1), closed: false }]), n = b.doc.pages[0].nodes[0]; assert.deepEqual([n.fill, n.stroke.color], [null, grey.color], 'a triangle that loses a point can still be seen'); assert.match(b.log[0], /its fill is gone/); assert.match(tryAct(b.doc, [{ op: 'set_style', page, ids: [x.id], fill: grey }]).error, /is open\. Close it first/);
  const old = JSON.parse(toFile(a.doc)); Object.assign(old.pages[0].nodes[0], { closed: false }); const back = fromFile(JSON.stringify(old)).pages[0].nodes[0]; assert.deepEqual([back.fill, back.stroke.color], [null, grey.color]);
});

test('several layers go to the front or the back in their order, and several groups come apart', async () => {
  const p = await at(), [a, b, c, d] = [0, 20, 40, 60].map((x) => rect(p, x, 0, 10, 10)), order = () => [...p.nodes()].map((n) => n.id); pick(p, c, a); p.key(']', { ctrlKey: true }); assert.deepEqual(order(), [b, d, a, c]); p.key('[', { ctrlKey: true }); assert.deepEqual(order(), [a, c, b, d]); p.app.undo(); p.app.undo(); assert.deepEqual(order(), [a, b, c, d]);
  pick(p, a, b); p.app.runAction('group'); pick(p, c, d); p.app.runAction('group'); p.key('a', { ctrlKey: true }); p.key('G', { ctrlKey: true, shiftKey: true, code: 'KeyG' }); assert.deepEqual(order(), [a, b, c, d]); assert.equal(p.S.sel.size, 4); clean(p);
});
test('two holes take the distance between their centres; other picks are told what to do', async () => {
  const p = await at(), hole = (x, y) => add(p, { kind: 'ellipse', x, y, w: 10, h: 10 }), a = hole(0, 0), b = hole(40, 0), c = hole(40, 30), r = rect(p, 0, 50, 20, 20), D = () => p.key('D', { shiftKey: true, code: 'KeyD' }), cons = () => p.page().constraints || []; pick(p, a, b); D(); assert.deepEqual([cons()[0].type, cons()[0].axis, cons()[0].value], ['distance', 'x', 40]); p.key('Escape'); pick(p, a, c); D(); near(cons()[1].value, 50); p.key('Escape');
  pick(p, r, a); hush(p); D(); assert.match(words(p), /Dimension tool/); hush(p); p.key('H', { shiftKey: true, code: 'KeyH' }); assert.match(words(p), /Pick lines/); assert.equal(cons().length, 2); clean(p);
});
test('a turned line is no longer held level, in those words; a dimension that ran across says so', () => {
  const d = newDoc(), page = d.pages[0].id, a = act(d, [{ op: 'add_shape', page, kind: 'path', closed: false, stroke: ink, anchors: [{ x: 0, y: 0 }, { x: 60, y: 0 }] }]).doc, id = a.pages[0].nodes[0].id, turn = (o) => act(act(a, [{ op: 'add_constraint', page, ...o }]).doc, [{ op: 'turn_nodes', page, ids: [id], by: 30 }]);
  const r = turn({ type: 'horizontal', refs: [`${id}~0`] }); assert.deepEqual(r.said, ['Line 1 is no longer held level']); assert.equal(r.doc.pages[0].constraints, undefined); assert.equal(act(act(a, [{ op: 'add_constraint', page, type: 'horizontal', refs: [`${id}~0`] }]).doc, [{ op: 'turn_nodes', page, ids: [id], by: 90 }]).doc.pages[0].constraints[0].type, 'vertical');
});
test('the same size written another way changes nothing and is no fault', async () => {
  const p = await at(); p.app.change([{ op: 'set_units', units: 'in' }], { quiet: true }); const r = rect(p, 12.7, 12.7, 25.4, 25.4); pick(p, r); p.app.runAction('size'); const was = p.app.toFile(); for (const [q, v] of [['#bx-x', '1/2'], ['#bx-w', '25.4mm'], ['#bx-h', '2/2']]) { type(p, q, v); assert.equal(p.$('#note').classList.contains('bad') && !p.$('#note').hidden, false, `${q}: ${words(p)}`); } assert.equal(p.app.toFile(), was); assert.equal(p.$('#bx-x').value, '0.5'); type(p, '#bx-x', '3/4'); near(get(p, r).x, 19.05); clean(p);
});
test('with layers past the edge of the only sheet, the PDF says that it is larger and offers the sheet alone', async () => {
  const p = await saving(), P = p.S.page; p.app.change([{ op: 'add_frame', page: P, x: 0, y: 0, w: 210, h: 297, preset: 'a4' }], { quiet: true }); rect(p, 20, 20, 50, 50, { parent: p.nodes()[0].id }); const size = async (s) => (await s.blob.text()).match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number); let s = await p.out('pdf'); near((await size(s))[0], 595.276, 0.01); assert.doesNotMatch(words(p), /larger/);
  line(p, [220, 10], [230, 10]); s = await p.out('pdf'); assert.ok((await size(s))[0] > 640); assert.match(words(p), /The page is larger than A4: 1 layer reaches past it\.Only A4/); p.click(p.$('#note').querySelectorAll('.link').at(-1)); await p.sleep(80); s = p.saved.at(-1); near((await size(s))[0], 595.276, 0.01); near((await size(s))[1], 841.89, 0.01); assert.match(s.name, /A4\.pdf$/); await p.out('dxf'); assert.doesNotMatch(words(p), /larger/); clean(p);
  const f = { id: 'f', type: 'frame', name: 'A4', x: 0, y: 0, w: 210, h: 297, children: [] }, q = (x) => ({ id: `q${x}`, type: 'rect', x, y: 10, w: 20, h: 20, stroke: ink }); assert.equal(exportSet([f, q(30)], null).beside, undefined); const set = exportSet([f, q(30), q(200)], null); assert.equal(set.beside.n, 1); assert.deepEqual(onlySheet(set).box, { x0: 0, y0: 0, x1: 210, y1: 297 }); assert.equal(exportSet([f, { ...f, id: 'g', x: 300 }, q(200)], null).beside, undefined, 'two sheets are no one sheet');
});
test('the columns, rows and squares of a layout grid hold what is drawn and what is moved', async () => {
  const p = await at(), P = p.S.page, f = p.app.change([{ op: 'add_frame', page: P, x: 0, y: 0, w: 100, h: 80 }], { quiet: true }).steps[0].op.id, grids = (g) => p.app.change([{ op: 'set_layout_grids', page: P, id: f, grids: g }], { quiet: true }); grids([{ kind: 'columns', count: 3, gutter: 4, margin: 7 }]); const cell = (100 - 14 - 8) / 3, [l, r] = [7 + cell + 4, 7 + 2 * cell + 4]; assert.deepEqual(bandsOf({ w: 100, h: 80 }, { kind: 'columns', count: 3, gutter: 4, margin: 7 })[1].map((v) => Math.round(v * 1e6) / 1e6), [l, r]);
  const id = drawn(p, 'rect', [l + 0.6, 10], [r - 0.7, 30]); near(get(p, id).x, l); near(get(p, id).w, cell); p.drag([l, 20], [7.5, 20]); near(get(p, id).x, 7, 1e-6, 'moved to the first column'); p.key('Escape'); p.app.setTool('line'); p.drag([150, 20], [160 + 0.6, 20]); assert.equal(get(p, [...p.S.sel][0]).anchors[1].x, 160, 'beside the frame they hold nothing'); clean(p);
  assert.deepEqual(gridGuides({ x: 3, y: 0, w: 40, h: 40, grids: [{ kind: 'square', size: 8 }] }, { x: [12.2], y: [90] }), [{ axis: 'x', pos: 11 }]); assert.deepEqual(gridGuides({ x: 0, y: 5, w: 40, h: 40, grids: [{ kind: 'rows', count: 1, gutter: 0, margin: 10 }] }, { x: [], y: [] }), [{ axis: 'y', pos: 15 }, { axis: 'y', pos: 35 }]);
});
test('pasted into a drawing without their parameter, sizes say that they are plain there', async () => {
  const d = newDoc(), page = d.pages[0].id, a = act(d, [{ op: 'set_param', name: 'W', expr: '90' }, { op: 'add_shape', page, kind: 'rect', x: 0, y: 0, w: 80, h: 50, stroke: ink }]).doc, id = a.pages[0].nodes[0].id, b = act(a, [{ op: 'add_constraint', page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x', expr: 'W' }]).doc, { nodes, constraints } = b.pages[0], to = newDoc(), paste = (doc) => act(doc, [{ op: 'paste_nodes', page: doc.pages[0].id, nodes, constraints }]);
  const r = paste(to); assert.equal(r.log[0], 'Rectangle 1 pasted; W is a plain size here'); assert.equal(r.doc.pages[0].constraints[0].expr, undefined); assert.equal(r.doc.pages[0].nodes[0].w, 90); assert.doesNotMatch(paste(b).log[0], /plain/);
});
