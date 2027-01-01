// Item 4: combining shapes, lining them up and spacing them, and the points a pointer snaps to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { boxOf, hitTest } from '../src/scene.js';
import { alignMoves, distributeMoves } from '../src/geom.js';
import { area2, snapPointsOf, nearestPoint, outlinesOf, flatten } from '../src/shapes.js';
import { clipReady } from '../src/clip.js';

await clipReady; // the library that combines shapes is fetched on its own

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const grey = { color: '#888888', opacity: 1 };
const areaOf = (n) => [n.anchors, ...(n.rings || [])].reduce((s, r) => s + Math.abs(area2(r.map((a) => [a.x, a.y]))) / 2 * (r === n.anchors ? 1 : 1), 0);
function two(kind = 'rect', b = { x: 5, y: 5, w: 10, h: 10 }) {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'rect', x: 0, y: 0, w: 10, h: 10, fill: grey }, { op: 'add_shape', page: pg, kind, ...b, fill: { color: '#ff0000', opacity: 1 } }]).doc;
  return { d, pg, ids: d.pages[0].nodes.map((n) => n.id) };
}

test('union, subtract, intersect and exclude give the right areas and keep the bottom shape\'s style', () => {
  const { d, pg, ids } = two(), go = (how) => act(d, [{ op: 'combine', page: pg, ids, how }]).doc.pages[0].nodes;
  let n = go('union'); assert.equal(n.length, 1); assert.equal(n[0].name, 'Union 1'); assert.equal(n[0].fill.color, '#888888'); near(areaOf(n[0]), 175);
  n = go('subtract'); near(Math.abs(area2(n[0].anchors.map((a) => [a.x, a.y]))) / 2, 75); assert.deepEqual(boxOf(n[0]), { x0: 0, y0: 0, x1: 10, y1: 10 });
  n = go('intersect'); near(areaOf(n[0]), 25); assert.deepEqual(boxOf(n[0]), { x0: 5, y0: 5, x1: 10, y1: 10 });
  n = go('exclude'); assert.equal(1 + (n[0].rings || []).length, 2, 'two L-shaped pieces'); near(areaOf(n[0]), 150);
});

test('a hole cut through the middle stays a hole: the fill, the tap and the file all know it', () => {
  const { d, pg, ids } = two('ellipse', { x: 3, y: 3, w: 4, h: 4 }), r = act(d, [{ op: 'combine', page: pg, ids, how: 'subtract' }]), n = r.doc.pages[0].nodes[0];
  assert.equal(n.rings.length, 1); near(areaOf(n) - 2 * Math.abs(area2(n.rings[0].map((a) => [a.x, a.y]))) / 2, 100 - Math.PI * 4, 0.05);
  assert.equal(hitTest(r.doc.pages[0], [5, 5]), null, 'a tap in the hole misses'); assert.equal(hitTest(r.doc.pages[0], [1, 1]).id, n.id);
  assert.deepEqual(fromFile(toFile(r.doc)), r.doc); assert.equal(r.log[0], 'Rectangle 1 and Ellipse 1 combined (subtract) into Subtract 1');
  const m = act(r.doc, [{ op: 'move_nodes', page: pg, ids: [n.id], dx: 10, dy: 0 }]).doc.pages[0].nodes[0]; near(Math.min(...m.rings[0].map((a) => a.x)), 13, 1e-3, 'the hole moves with it');
});

test('combining refuses text, frames, a single shape, shapes in different lists and shapes that do not meet', () => {
  let { d, pg, ids } = two('rect', { x: 50, y: 50, w: 5, h: 5 });
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids, how: 'intersect' }]).error, /do not overlap/);
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids: [ids[0]], how: 'union' }]).error, /two or more/);
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids, how: 'melt' }]).error, /union, subtract/);
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'text', x: 0, y: 0, w: 5, h: 5, text: 'A', fill: grey }]).doc;
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids: [ids[0], d.pages[0].nodes[2].id], how: 'union' }]).error, /Only rectangles, ellipses and paths/);
  d = act(d, [{ op: 'add_frame', page: pg, x: 100, y: 0, w: 50, h: 50 }]).doc; const f = d.pages[0].nodes[3].id;
  d = act(d, [{ op: 'add_shape', page: pg, parent: f, kind: 'rect', x: 100, y: 0, w: 5, h: 5, fill: grey }]).doc;
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids: [ids[0], d.pages[0].nodes[3].children[0].id], how: 'union' }]).error, /side by side/);
});

test('round corners and ellipses are cut finely enough to stay true', () => {
  const [ring] = outlinesOf({ type: 'ellipse', x: 0, y: 0, w: 20, h: 20 }); near(Math.abs(area2(ring)) / 2, Math.PI * 100, Math.PI * 100 * 0.01);
  const [rr] = outlinesOf({ type: 'rect', x: 0, y: 0, w: 20, h: 20, radius: 5 }); near(Math.abs(area2(rr)) / 2, 400 - (4 - Math.PI) * 25, 1);
  const p = flatten([{ x: 0, y: 0, ox: 0, oy: -10 }, { x: 10, y: 0, ix: 10, iy: -10 }], true); assert.ok(p.length > 10);
});

test('align lines boxes up against the selection or a frame; distribute makes the gaps equal and keeps the ends', () => {
  const b = [{ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 20, y0: 5, x1: 25, y1: 30 }], ref = { x0: 0, y0: 0, x1: 25, y1: 30 };
  assert.deepEqual(alignMoves(b, 'left', ref), [{ dx: 0, dy: 0 }, { dx: -20, dy: 0 }]); assert.deepEqual(alignMoves(b, 'bottom', ref), [{ dx: 0, dy: 20 }, { dx: 0, dy: 0 }]);
  assert.deepEqual(alignMoves(b, 'hcenter', ref).map((m) => m.dx), [7.5, -10]);
  const row = [{ x0: 0, y0: 0, x1: 10, y1: 5 }, { x0: 12, y0: 0, x1: 22, y1: 5 }, { x0: 60, y0: 0, x1: 70, y1: 5 }];
  const m = distributeMoves(row, 'x'); assert.deepEqual(m.map((q) => q.dx), [0, 18, 0], 'gaps of 20 mm'); assert.deepEqual(distributeMoves(row.slice(0, 2), 'x').map((q) => q.dx), [0, 0], 'two boxes have nothing to spread');
});

test('a pointer snaps to corners, middles and centres, and to a path\'s points', () => {
  const pts = snapPointsOf({ type: 'rect' }, { x0: 0, y0: 0, x1: 10, y1: 20 }); assert.equal(pts.length, 9); assert.deepEqual(nearestPoint(pts, [9.5, 10.4], 1), [10, 10]);
  assert.equal(nearestPoint(pts, [3, 3], 1), null); assert.deepEqual(snapPointsOf({ type: 'path', anchors: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }), [[1, 2], [3, 4]]);
});
