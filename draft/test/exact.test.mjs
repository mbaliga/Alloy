// Sizes a person would trust: offsets, curves that stay curves, numbers as they are typed, guides before the grid, and a history that stays small.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, scopeOf, toFile, fromFile } from '../src/doc.js';
import { combineShapes, evenOdd, grow } from '../src/regions.js';
import { edgesOf, pointsOf } from '../src/curves.js';
import { trimAt } from '../src/edit.js';
import { resizeTo, resizeOnGrid, snapPoint } from '../src/geom.js';
import { flattenTo, hitShape, lineKind, area2 } from '../src/shapes.js';
import { parseLength, parseNumber, readAs } from '../src/units.js';
import { costOf, pageChanged } from '../src/sharing.js';
import { createHistory } from '../../packages/doc/src/index.js';
import { boxOf } from '../src/scene.js';

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`), grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 0.25, opacity: 1, cap: 'round', join: 'round' };
const make = (...shapes) => { let d = newDoc(); const page = d.pages[0].id; d = act(d, shapes.map((s) => ({ op: 'add_shape', page, fill: grey, ...s }))).doc; return { d, page, ids: d.pages[0].nodes.map((n) => n.id) }; }, last = (d) => d.pages[0].nodes.at(-1);
const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

test('a circle offset is a circle, at every size', () => {
  for (const [R, by] of [[50, 0.1], [150, 0.1], [50, 5], [5, -4.9], [0.5, 0.05]]) { const { d, page, ids } = make({ kind: 'ellipse', x: 0, y: 0, w: 2 * R, h: 2 * R }), n = last(act(d, [{ op: 'offset', page, id: ids[0], by }]).doc); assert.equal(n.type, 'ellipse'); near(n.w, 2 * (R + by)); near(n.h, n.w); near(n.x + n.w / 2, R); }
  const { d, page, ids } = make({ kind: 'ellipse', x: 0, y: 0, w: 20, h: 20 }); assert.equal(tryAct(d, [{ op: 'offset', page, id: ids[0], by: -10 }]).ok, false, 'nothing is left of it');
});
test('an offset of anything else stays within a hundredth of a millimetre of where it should be', () => {
  const C = 4 / 3 * Math.tan(Math.PI / 8), R = 150, k = C * R, disc = { type: 'path', closed: true, anchors: [{ x: R, y: 0, iy: -k, ix: R, ox: R, oy: k }, { x: 0, y: R, ix: k, iy: R, ox: -k, oy: R }, { x: -R, y: 0, ix: -R, iy: k, ox: -R, oy: -k }, { x: 0, y: -R, ix: -k, iy: -R, ox: k, oy: -R }] };
  for (const by of [0.1, 5, -5]) for (const e of grow(disc, by)) for (const [x, y] of pointsOf(e, 0.001)) near(Math.hypot(x, y), R + by, 0.06, `${by}`); // a path of four curves is itself up to 0.04 mm from a true circle
  const oval = { type: 'ellipse', x: -30, y: -20, w: 60, h: 40 }; for (const [x, y] of pointsOf(grow(oval, 3)[0], 0.001)) { let far = Infinity; for (let i = 0; i < 7200; i++) { const t = i * Math.PI / 3600; far = Math.min(far, Math.hypot(x - 30 * Math.cos(t), y - 20 * Math.sin(t))); } near(far, 3, 0.01); }
});
test('combining and trimming keep curves as curves', () => {
  const r = combineShapes([{ type: 'ellipse', x: -250, y: -250, w: 500, h: 500 }, { type: 'rect', x: 0, y: -300, w: 400, h: 600 }], 'subtract'); assert.equal(r.length, 1); let off = 0; for (const [x, y] of flattenTo(r[0], true, 0.001)) if (x < -0.01) off = Math.max(off, Math.abs(Math.hypot(x, y) - 250)); assert.ok(off < 0.01, `${off} mm from the circle`); near(Math.abs(area2(flattenTo(r[0], true, 0.0005))) / 2, Math.PI * 250 * 250 / 2, 2);
  const C = 4 / 3 * Math.tan(Math.PI / 8) * 100, kept = trimAt([{ x: 100, y: 0, ox: 100, oy: C }, { x: 0, y: 100, ix: C, iy: 100 }], false, [edgesOf([{ x: 0, y: 0 }, { x: 200, y: 200 }], false)], [100 * Math.cos(0.2), 100 * Math.sin(0.2)]); assert.equal(kept.length, 1); const a = kept[0]; assert.ok(a.length <= 3, `${a.length} points, not a row of short sides`); for (const [x, y] of flattenTo(a, false, 0.001)) near(Math.hypot(x, y), 100, 0.03);
});
test('an outline over itself fills as it did where it was drawn', () => {
  const star = [0, 2, 4, 1, 3].map((i) => ({ x: 20 * Math.sin(i * 2 * Math.PI / 5), y: -20 * Math.cos(i * 2 * Math.PI / 5) })), r = evenOdd([star]), n = { type: 'path', closed: true, fill: grey, anchors: r[0], rings: r.slice(1) }; assert.ok(hitShape(n, [0, 0])); assert.ok(hitShape(n, [0, -15])); assert.ok(!hitShape(n, [0, 19])); assert.equal(evenOdd([star.toSorted((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))]), null, 'an outline that crosses nothing stays as it is');
});

test('a lone comma is a decimal comma, and a number that could be read two ways says how it was read', () => {
  for (const [t, u, mm] of [['0,125', 'mm', 0.125], ['0,375', 'in', 9.525], ['2,125', 'in', 53.975], ['0,5', 'mm', 0.5], ['1,250,000', 'mm', 1250000], ['1,250.5', 'mm', 1250.5], ['12,5 + 1', 'mm', 13.5]]) near(parseLength(t, u).mm ?? NaN, mm, 1e-9, t);
  assert.match(readAs('1,500'), /1\.5.*1500/); for (const t of ['0,125', '12,5', '1,250.5', '1500', '40']) assert.equal(readAs(t), '', t); assert.equal(parseNumber('45°'), 45); assert.equal(parseNumber('−12,5'), -12.5); assert.ok(Number.isNaN(parseNumber('abc')));
});
test('a plain number in a dimension is in the unit the drawing shows, whatever unit the parameters are in', () => {
  let { d, page, ids: [id] } = make({ kind: 'rect', x: 0, y: 0, w: 40, h: 20 }); d = act(d, [{ op: 'set_param', name: 'w', expr: '100' }, { op: 'add_constraint', page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x' }, { op: 'set_units', units: 'in' }]).doc; const c = d.pages[0].constraints[0].id, set = (expr) => act(d, [{ op: 'set_constraint', page, id: c, expr }]).doc.pages[0].nodes[0].w;
  near(set('40'), 1016); near(set('w - 1'), 100 - 25.4, 1e-6); near(set('w / 2'), 50); near(set('w + 5mm'), 105); near(set('40mm'), 40); near(scopeOf(d).get('w'), 100);
});

test('guides come first, then points, then the grid, while drawing and while sizing', () => {
  const guides = [{ axis: 'x', pos: 53.7 }, { axis: 'y', pos: 61.3 }], o = { tol: 1, guides, points: [[50.2, 20.1], [53.9, 61]], grid: 5 }; let s = snapPoint([53.5, 61], o); assert.deepEqual(s.at, [53.7, 61.3]); assert.equal(s.mark, true);
  s = snapPoint([50, 20], o); assert.deepEqual(s.at, [50.2, 20.1]); s = snapPoint([53.5, 33], o); assert.deepEqual(s.at, [53.7, 35]); assert.deepEqual(s.lines, [{ axis: 'x', at: 53.7 }]); assert.deepEqual(snapPoint([22, 33], o).at, [20, 35]); assert.deepEqual(snapPoint([22, 33], { ...o, grid: 0 }).at, [22, 33]);
  const b = { x0: 10, y0: 10, x1: 30, y1: 20 }, r = resizeTo(b, 'e', [53.2, 15], { grid: 5, tol: 1, guides }); near(r.box.x1, 53.7); assert.equal(r.lines.length, 1); near(resizeTo(b, 'e', [39.6, 15], { grid: 5, tol: 1, others: [{ x0: 39.9, y0: 0, x1: 50, y1: 9 }] }).box.x1, 39.9); near(resizeTo(b, 'se', [53.4, 90], { grid: 5, tol: 1, guides, ratio: true }).box.x1 - 10, 2 * (resizeTo(b, 'se', [53.4, 90], { grid: 5, tol: 1, guides, ratio: true }).box.y1 - 10)); assert.deepEqual(resizeOnGrid(b, 'e', [53.2, 15], { grid: 5 }), { ...b, x1: 55 });
});

test('a style goes to many layers, into groups, and changes only what is named', () => {
  let { d, page, ids } = make({ kind: 'rect', x: 0, y: 0, w: 5, h: 5, stroke: ink }, { kind: 'rect', x: 9, y: 0, w: 5, h: 5, fill: null, stroke: { ...ink, color: '#ff0000', width: 1 } }, { kind: 'text', x: 0, y: 9, w: 9, h: 4, text: 'A', size: 3 }); d = act(d, [{ op: 'group_nodes', page, ids }]).doc; const g = d.pages[0].nodes[0].id, kids = (q) => q.pages[0].nodes[0].children;
  let k = kids(act(d, [{ op: 'set_style', page, ids: [g], part: true, stroke: { width: 0.5 } }]).doc); assert.deepEqual(k.map((n) => n.stroke && [n.stroke.color, n.stroke.width]), [['#000000', 0.5], ['#ff0000', 0.5], undefined].map((q, i) => (i === 2 ? k[2].stroke && [1] || k[2].stroke : q)));
  k = kids(act(d, [{ op: 'set_style', page, ids: [g], part: true, fill: { color: '#00ff00' } }]).doc); assert.equal(k[0].fill.color, '#00ff00'); assert.equal(k[1].fill, null, 'what had no fill gets none'); assert.equal(k[2].fill.color, '#00ff00');
  d = act(d, [{ op: 'set_style', page, ids: [g], part: true, stroke: { line: 'centre' } }]).doc; assert.ok(kids(d).slice(0, 2).every((n) => lineKind(n.stroke) === 'centre')); d = act(d, [{ op: 'set_style', page, ids: [g], part: true, stroke: { width: 2 } }]).doc; assert.ok(kids(d).slice(0, 2).every((n) => lineKind(n.stroke) === 'centre' && n.stroke.width === 2), 'the dashes keep their look'); assert.equal(lineKind(kids(act(d, [{ op: 'set_style', page, ids: [g], part: true, stroke: { line: 'solid' } }]).doc)[0].stroke), 'solid');
});
test('a rectangle can become a path, be trimmed, and comes back level after a turn', () => {
  const { d, page, ids: [a, b] } = make({ kind: 'rect', x: 0, y: 0, w: 40, h: 20, radius: 3, stroke: ink }, { kind: 'path', anchors: [{ x: 20, y: -10 }, { x: 20, y: 30 }], closed: false, fill: null, stroke: ink });
  const p = act(d, [{ op: 'to_path', page, ids: [a] }]).doc.pages[0].nodes[0]; assert.equal(p.type, 'path'); assert.equal(p.id, a); assert.deepEqual(boxOf(p), { x0: 0, y0: 0, x1: 40, y1: 20 }); const t = act(d, [{ op: 'to_path', page, ids: [a] }, { op: 'trim', page, id: a, at: [30, 0] }]).doc.pages[0].nodes[0]; assert.equal(t.closed, false, 'the half beyond the line is cut away'); near(boxOf(t).x1, 20, 1e-3); assert.ok(b);
  const back = act(act(d, [{ op: 'turn_nodes', page, ids: [a], by: 45 }]).doc, [{ op: 'turn_nodes', page, ids: [a], by: -45 }]).doc.pages[0].nodes[0]; assert.equal(back.type, 'rect'); near(back.w, 40); near(back.radius, 3); near(back.x, 0);
});

test('no step writes into the drawing it was given', () => {
  let { d, page, ids: [r, e, l, t] } = make({ kind: 'rect', x: 0, y: 0, w: 40, h: 20, stroke: ink }, { kind: 'ellipse', x: 50, y: 0, w: 20, h: 20, stroke: ink }, { kind: 'path', anchors: [{ x: 0, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 70 }], closed: false, fill: null, stroke: ink }, { kind: 'text', x: 0, y: 90, w: 30, h: 5, size: 4, text: 'Plate' });
  d = act(d, [{ op: 'add_frame', page, x: 100, y: 0, w: 80, h: 80, name: 'Sheet' }, { op: 'add_guide', page, axis: 'x', pos: 12 }, { op: 'set_param', name: 'w', expr: '40' }, { op: 'add_constraint', page, type: 'distance', refs: [`${r}:nw`, `${r}:ne`], axis: 'x', dim: { off: 5 } }]).doc; const f = d.pages[0].nodes.at(-1).id, g = d.pages[0].guides[0].id, c = d.pages[0].constraints[0].id, was = toFile(d); freeze(d);
  const steps = [{ op: 'move_nodes', page, ids: [r, f], dx: 3, dy: 1 }, { op: 'set_box', page, id: t, x: 0, y: 90, w: 60, h: 10 }, { op: 'set_boxes', page, boxes: [{ id: e, x: 0, y: 0, w: 5, h: 5 }, { id: l, x: 0, y: 0, w: 5, h: 5 }] }, { op: 'set_style', page, ids: [r, e], part: true, stroke: { width: 1 } }, { op: 'set_style', page, ids: [f], fill: grey }, { op: 'turn_nodes', page, ids: [l, t, r], by: 30 }, { op: 'turn_nodes', page, ids: [e, l], by: 90 }, { op: 'mirror_nodes', page, ids: [l, e], axis: 'x' }, { op: 'combine', page, ids: [r, e], how: 'union' }, { op: 'offset', page, id: l, by: 2 }, { op: 'fillet', page, id: l, index: 1, radius: 4 }, { op: 'to_path', page, ids: [r, e] }, { op: 'duplicate_nodes', page, ids: [r, f], dx: 5, dy: 5 }, { op: 'group_nodes', page, ids: [e, l] }, { op: 'remove_nodes', page, ids: [r] }, { op: 'lock_nodes', page, ids: [r] }, { op: 'show_nodes', page, ids: [r], hidden: true }, { op: 'tag_nodes', page, ids: [r], tag: 'red' }, { op: 'rename_node', page, id: f, name: 'B' }, { op: 'reorder_node', page, id: e, parent: f, index: 0 }, { op: 'set_path', page, id: l, anchors: [{ x: 0, y: 0 }, { x: 9, y: 9 }], closed: false }, { op: 'set_text', page, id: t, text: 'B', w: 4, h: 5 }, { op: 'move_guide', id: g, pos: 20 }, { op: 'lock_guide', id: g }, { op: 'remove_guide', id: g }, { op: 'set_param', name: 'w', expr: '50' }, { op: 'set_constraint', page, id: c, expr: 'w + 1' }, { op: 'set_constraint', page, id: c, value: 44 }, { op: 'remove_constraints', page, ids: [c] }, { op: 'set_units', units: 'in' }, { op: 'set_grid', size: 2 }, { op: 'add_page' }, { op: 'set_layout_grids', page, id: f, grids: [{ kind: 'columns', count: 4, gutter: 2, margin: 5 }] }];
  for (const st of steps) { const q = tryAct(d, [st]); assert.ok(q.ok, `${st.op}: ${q.error && q.error.message}`); assert.equal(toFile(d), was, st.op); assert.equal(toFile(fromFile(toFile(q.doc))), toFile(q.doc), `${st.op} can be saved`); }
});
test('undo keeps what changed, not the whole drawing each time, and stays within its share of the memory', () => {
  let d = newDoc(); const page = d.pages[0].id, nodes = Array.from({ length: 5000 }, (_, i) => ({ kind: 'path', closed: false, stroke: ink, anchors: Array.from({ length: 8 }, (_, k) => ({ x: (i % 70) * 4 + k, y: Math.floor(i / 70) * 4 })) })); d = act(d, [{ op: 'import_nodes', page, nodes, name: 'x' }, ]).doc; d = act(d, [{ op: 'ungroup', page, id: d.pages[0].nodes[0].id }]).doc; const p = d.pages[0], one = act(d, [{ op: 'move_nodes', page, ids: [p.nodes[3].id], dx: 1, dy: 0 }]).doc;
  assert.equal(one.pages[0].nodes[4], p.nodes[4], 'the layers that were left alone are the same ones'); assert.notEqual(one.pages[0].nodes[3], p.nodes[3]); const all = act(d, [{ op: 'move_nodes', page, ids: p.nodes.map((n) => n.id), dx: 1, dy: 0 }]).doc; assert.ok(costOf(d, one) < costOf(d, all) / 10, `${costOf(d, one)} beside ${costOf(d, all)}`);
  const H = createHistory({ cap: 200, most: costOf(d, all) * 5 }); for (let i = 0; i < 50; i++) H.record(d, 'moved', { size: costOf(d, all) }); let n = 0; while (H.undo(d)) n++; assert.ok(n >= 1 && n <= 5, `${n} steps are kept`);
  const t = performance.now(); for (let i = 0; i < 10; i++) act(d, [{ op: 'set_boxes', page, boxes: p.nodes.slice(0, 500).map((q) => { const b = boxOf(q); return { id: q.id, x: b.x0, y: b.y0, w: 8, h: 0 }; }) }]); assert.ok(performance.now() - t < 1500, `${Math.round(performance.now() - t)} ms for ten steps`);
});
test('an undo says which page it worked on', () => {
  let d = newDoc(); const a = d.pages[0].id, one = act(d, [{ op: 'add_page' }]).doc, b = one.pages[1].id, two = act(one, [{ op: 'add_shape', page: a, kind: 'rect', x: 0, y: 0, w: 5, h: 5, fill: grey }]).doc; assert.equal(pageChanged(two, one, b), a); assert.equal(pageChanged(two, one, a), null); const gone = act(two, [{ op: 'remove_page', id: a }]).doc; assert.equal(pageChanged(gone, two, b), a, 'a page that comes back'); assert.equal(pageChanged(one, one, b), null);
});
test('a second large file comes in as quickly as the first, and its shapes have names of their own', () => {
  const line = (i) => ({ kind: 'path', anchors: [{ x: i, y: 0 }, { x: i, y: 5 }], closed: false, stroke: ink }), nodes = Array.from({ length: 6000 }, (_, i) => line(i % 900)); let d = newDoc(); const page = d.pages[0].id, go = (name) => { const t = performance.now(); d = act(d, [{ op: 'import_nodes', page, nodes, name }]).doc; return performance.now() - t; }; go('one'); const ms = go('two'); assert.ok(ms < 1500, `${Math.round(ms)} ms`);
  const names = d.pages[0].nodes.flatMap((g) => g.children.map((n) => n.name)); assert.equal(new Set(names).size, 12000); assert.match(names[0], /^Line \d+$/);
});
test('the grid follows the unit to a round step, unless it was set by hand', () => {
  let d = newDoc(); d = act(d, [{ op: 'set_units', units: 'in' }]).doc; assert.deepEqual([d.grid.size, d.grid.every], [6.35, 4]); assert.deepEqual(act(d, [{ op: 'set_units', units: 'mm' }]).doc.grid, newDoc().grid); assert.deepEqual(newDoc({ units: 'in' }).grid, d.grid);
  const own = act(newDoc(), [{ op: 'set_grid', size: 2 }, { op: 'set_units', units: 'in' }]); assert.equal(own.doc.grid.size, 2); assert.equal(own.log[1], 'Units set to inches'); const px = act(d, [{ op: 'set_units', units: 'px' }]); near(px.doc.grid.size, 10 * 25.4 / 96); assert.match(px.log[0], /the grid to 10 px/);
});
test('a file is told by its shapes and its layers, not by its groups', () => {
  const k = (x) => ({ kind: 'rect', x, y: 0, w: 5, h: 5, fill: grey }), d = newDoc(), page = d.pages[0].id, say = (nodes) => act(d, [{ op: 'import_nodes', page, name: 'a.dxf', nodes }]).log[0]; assert.equal(say([{ kind: 'group', name: 'A', layer: 'A', children: [k(0), k(9)] }, { kind: 'group', name: 'B', layer: 'B', children: [k(20)] }]), 'a.dxf brought in: 3 shapes on 2 layers'); assert.equal(say([k(0)]), 'a.dxf brought in: 1 shape'); assert.equal(say([{ kind: 'frame', name: 'F', x: 0, y: 0, w: 50, h: 50, children: [k(0), k(9)] }]), 'a.dxf brought in: 1 frame and 2 shapes');
});
test('saving a large drawing again writes out only what changed, and the file is the same', () => {
  let d = newDoc(); const page = d.pages[0].id, kids = Array.from({ length: 6000 }, (_, i) => ({ kind: 'path', closed: false, stroke: ink, anchors: Array.from({ length: 10 }, (_, k) => ({ x: i + k / 3, y: k / 7 })) })); d = act(d, [{ op: 'import_nodes', page, nodes: kids, name: 'x' }]).doc; const time = (q) => { const t = performance.now(), f = toFile(q); return [performance.now() - t, f]; }; time(d);
  const one = act(d, [{ op: 'move_nodes', page, ids: [d.pages[0].nodes[0].children[7].id], dx: 1, dy: 0 }]).doc, [ms, f] = time(one); assert.ok(ms < 150, `${Math.round(ms)} ms`); assert.equal(f, toFile(JSON.parse(JSON.stringify(one)))); assert.notEqual(f, toFile(d)); const t = performance.now(), cut = act(one, [{ op: 'add_shape', page, kind: 'path', anchors: [{ x: -5, y: 0.5 }, { x: 7000, y: 0.5 }], stroke: ink }]).doc; act(cut, [{ op: 'trim', page, id: last(cut).id, at: [-2, 0.5] }]); assert.ok(performance.now() - t < 4000, `${Math.round(performance.now() - t)} ms to trim a line that 6,000 others cross`);
});
test('fractions in a sum are read as in every other field, and a refusal gives back what was typed', () => {
  for (const [units, one] of [['mm', 1], ['in', 25.4]]) {
    let { d, page, ids: [id] } = make({ kind: 'rect', x: 0, y: 0, w: 40, h: 20 }); d = act(d, [{ op: 'set_units', units }, { op: 'set_param', name: 'width', expr: '100' }, { op: 'add_constraint', page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x' }]).doc; const c = d.pages[0].constraints[0].id, set = (expr) => act(d, [{ op: 'set_constraint', page, id: c, expr }]).doc.pages[0].nodes[0].w, W = 100 * one;
    for (const [t, mm] of [['width - 1/2in', W - 12.7], ['width + 1/4in', W + 6.35], ['width - 1 1/2in', W - 38.1], ['width - 1/2"', W - 12.7], ['width - 1 1/2', W - 1.5 * one], ['width/2 + 3/4in', W / 2 + 19.05], ['width - 1/2', W - one / 2], ['width / 4', W / 4], ['min(width, 3 1/2in)', Math.min(W, 88.9)]]) near(set(t), mm, 1e-6, `${t} in ${units}`);
    for (const [t, v] of [['3 1/2', 3.5], ['1/2in', 12.7 / one], ['3/4"', 19.05 / one], ['1 1/2 in', 38.1 / one], ['5"', 127 / one]]) near(scopeOf(act(d, [{ op: 'set_param', name: 'a', expr: t }]).doc).get('a'), v, 1e-9, `${t} in ${units}`);
    const no = tryAct(d, [{ op: 'set_constraint', page, id: c, expr: 'width - 1 1/2in q' }]).error; assert.match(no, /^"width - 1 1\/2in q": "q" does not belong there\. Try/); assert.doesNotMatch(tryAct(d, [{ op: 'set_param', name: 'a', expr: '1/2in 3' }]).error, /12\.7|50\.8/);
  }
  let { d, page, ids: [id] } = make({ kind: 'rect', x: 0, y: 0, w: 40, h: 20 }); d = act(d, [{ op: 'set_param', name: 'w', expr: '100' }, { op: 'add_constraint', page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x' }, { op: 'set_units', units: 'in' }]).doc; near(act(d, [{ op: 'set_constraint', page, id: d.pages[0].constraints[0].id, expr: 'w - 1 1/2' }]).doc.pages[0].nodes[0].w, 100 - 38.1, 1e-6, 'in the unit the drawing shows');
});
