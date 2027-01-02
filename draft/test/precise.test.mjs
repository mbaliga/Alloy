// Lengths as typed, sizes on a grid, offset corners, layers that change frames, and work over thousands of layers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLength } from '../src/units.js';
import { resize, resizeOnGrid } from '../src/geom.js';
import { offsetOpen } from '../src/edit.js';
import { segmentDistance, flattenTo } from '../src/shapes.js';
import { indexOf, settleInto, hitTest } from '../src/scene.js';
import { newDoc, act } from '../src/doc.js';
import { rowsOf, dropTarget, iconOf } from '../src/ui/layers.js';
import { keyOf, keyWords, makeActions } from '../src/ui/actions.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), grey = { color: '#888888', opacity: 1 };
test('a length can be a sum, a mixed fraction or several units; anything unclear is refused', () => {
  for (const [t, mm] of [['12', 12], ['1 1/2 in', 38.1], ['3/4in', 19.05], ['1.5/2in', 19.05], ['1in 3mm', 28.4], ['5mm + 1cm', 15], ['2*(3+4)', 14], ['10 - 2.5', 7.5], ['-3', -3], ['(1in + 2) / 2', 13.7], ['1,5', 1.5], ['1,500', 1.5], ['1,250,000', 1250000], ['1,250.5', 1250.5], ['1.250,5', 1250.5]]) near(parseLength(t, 'mm').mm ?? NaN, mm, 1e-9);
  for (const t of ['1.2.3', '10 20', '2mm*3mm', '5+', '(3', '4)', '3 mm mm', '1e9']) assert.ok(parseLength(t, 'mm').error, `${t} → ${parseLength(t, 'mm').mm}`);
});
test('a side that is not dragged keeps its place, however thin the box; the proportions hold on a grid', () => {
  const flat = { x0: 0, y0: 10, x1: 40, y1: 10 }; assert.deepEqual(resize(flat, 'e', [60, 30], { min: 1 }), { x0: 0, y0: 10, x1: 60, y1: 10 }); const b = { x0: 0, y0: 0, x1: 40, y1: 20 };
  for (const h of ['se', 'ne', 'sw', 'nw', 'e', 's']) { const r = resizeOnGrid(b, h, [63, 47], { grid: 5, ratio: true }); near((r.x1 - r.x0) / (r.y1 - r.y0), 2); near(((r.x1 - r.x0) / 5) % 1, 0, 1e-9); } const r = resizeOnGrid(b, 'se', [63, 47], { grid: 5 }); assert.deepEqual(r, { x0: 0, y0: 0, x1: 65, y1: 45 });
});
test('an offset line is never nearer than the distance, however sharp the corner', () => {
  const line = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 6 }]; for (const d of [2, -2]) { const runs = offsetOpen(line, d); assert.equal(runs.length, 1); const o = flattenTo(runs[0], false).map(([x, y]) => ({ x, y })); let low = Infinity; for (let i = 1; i < o.length; i++) for (let t = 0; t <= 1; t += 0.05) { const q = [o[i - 1].x + (o[i].x - o[i - 1].x) * t, o[i - 1].y + (o[i].y - o[i - 1].y) * t]; low = Math.min(low, segmentDistance(q, [0, 0], [40, 0]), segmentDistance(q, [40, 0], [0, 6])); } assert.ok(low >= 2 - 0.02, `${d}: ${low}`); assert.ok(Math.max(...o.map((q) => q.x)) < 44, 'and the corner does not shoot out'); }
});
test('a dropped layer goes into the frame under it; a nudged one leaves a frame only when it is out of it', () => {
  let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'add_frame', page, x: 0, y: 0, w: 100, h: 100, name: 'A' }, { op: 'add_frame', page, x: 200, y: 0, w: 100, h: 100, name: 'B' }, { op: 'add_shape', page, kind: 'rect', x: 120, y: 10, w: 20, h: 20, fill: grey }]).doc; const [a, b, r] = d.pages[0].nodes.map((n) => n.id), p = d.pages[0];
  assert.deepEqual(settleInto(p, [r], { dx: 100, dy: 0, pt: [230, 20] }), [{ op: 'reorder_node', id: r, parent: b, index: 0 }]); assert.deepEqual(settleInto(p, [r], { dx: -5, dy: 0 }), [], 'typing a place does not put a layer in a frame it only touches'); assert.deepEqual(settleInto(p, [a], { dx: 200, dy: 0, pt: [250, 50] }), [], 'a frame goes only into a larger one');
  const q = act(d, [{ op: 'move_nodes', page, ids: [r], dx: 100, dy: 0 }, { op: 'reorder_node', page, id: r, parent: b, index: 0 }]).doc.pages[0]; assert.deepEqual(settleInto(q, [r], { dx: 70, dy: 0 }), []); assert.equal(settleInto(q, [r], { dx: 90, dy: 0 })[0].parent, null); const k = act(d, [{ op: 'lock_nodes', page, ids: [b] }]).doc.pages[0]; assert.deepEqual(settleInto(k, [r], { dx: 100, dy: 0, pt: [230, 20] }), [], 'a locked frame takes nothing in');
});
test('thousands of layers are moved, looked up and tapped without reading the page for each', () => {
  let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'import_nodes', page, name: 'x', nodes: Array.from({ length: 5000 }, (_, i) => ({ kind: 'rect', x: (i % 70) * 4, y: Math.floor(i / 70) * 4, w: 3, h: 3, fill: grey })) }]).doc; d = act(d, [{ op: 'ungroup', page, id: d.pages[0].nodes[0].id }]).doc; const p = d.pages[0], ids = p.nodes.map((n) => n.id), t = performance.now();
  assert.equal(act(d, [{ op: 'move_nodes', page, ids, dx: 1, dy: 1 }]).doc.pages[0].nodes[9].x, p.nodes[9].x + 1); act(d, [{ op: 'lock_nodes', page, ids }]); act(d, [{ op: 'duplicate_nodes', page, ids, dx: 1, dy: 1 }]); assert.equal(indexOf(p).size, 5000); for (let i = 0; i < 50; i++) assert.ok(hitTest(p, [1, 1])); settleInto(p, ids, { dx: 1, dy: 0, pt: [0, 0] }); assert.ok(performance.now() - t < 3000, `${Math.round(performance.now() - t)} ms`);
});

test('the layers panel: a sign for each kind of shape, folded groups, and where a dragged row lands', () => {
  let d = newDoc(); const page = d.pages[0].id, line = { color: '#000000', width: 1, opacity: 1 }; d = act(d, [{ op: 'add_shape', page, kind: 'rect', x: 0, y: 0, w: 5, h: 5, fill: grey }, { op: 'add_shape', page, kind: 'ellipse', x: 0, y: 0, w: 5, h: 5, fill: grey }, { op: 'add_shape', page, kind: 'path', closed: false, anchors: [{ x: 0, y: 0 }, { x: 5, y: 5 }], stroke: line }, { op: 'add_shape', page, kind: 'path', closed: false, anchors: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 9, y: 0 }], stroke: line }]).doc; const ids = d.pages[0].nodes.map((n) => n.id);
  assert.deepEqual(d.pages[0].nodes.map(iconOf), ['rect', 'ellipse', 'line', 'path']); d = act(d, [{ op: 'group_nodes', page, ids: ids.slice(0, 2) }]).doc; const g = d.pages[0].nodes.find((n) => n.type === 'group'); assert.equal(rowsOf(d.pages[0]).length, 5); assert.equal(rowsOf(d.pages[0], (n) => n.id === g.id).length, 3); const rows = rowsOf(d.pages[0]), over = rows.find((r) => r.node.id === g.id);
  assert.deepEqual(dropTarget(d.pages[0], ids[2], over, 0.5), { parent: g.id, index: 2 }); assert.equal(dropTarget(d.pages[0], g.id, rows.find((r) => r.parent === g), 0.5), null);
});
test('every key has one meaning, and a Mac sees its own signs', () => {
  const all = makeActions(), keys = all.map((a) => a.key); assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), ['Ctrl+Shift+L'], 'lock and unlock take turns'); assert.ok(['Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Ctrl+S', 'Ctrl+D'].every((k) => keys.includes(k))); assert.equal(keyWords('Ctrl+Shift+S', true), '⌘⇧S'); assert.equal(keyWords('Ctrl+S', false), 'Ctrl+S'); assert.equal(keyOf({ key: 's', code: 'KeyS', metaKey: true }), 'Ctrl+S'); assert.ok(all.every((a) => a.group && a.label && typeof a.when === 'function'));
});
