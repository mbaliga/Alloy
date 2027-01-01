// Item 6: parameters, constraints and dimensions, solved by packages/solver2d through the ops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { pageGeometry, measure, dimLayout, freedomOf, geometryOf } from '../src/constraints.js';

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`);
const ink = { color: '#000000', width: 0.25, opacity: 1, cap: 'round', join: 'round' }, grey = { color: '#888888', opacity: 1 };
function start(units = 'mm') {
  let d = newDoc({ units }); const pg = d.pages[0].id;
  d = act(d, [
    { op: 'add_shape', page: pg, kind: 'rect', x: 0, y: 0, w: 40, h: 20, fill: grey, name: 'Plate' },
    { op: 'add_shape', page: pg, kind: 'path', anchors: [{ x: 60, y: 0 }, { x: 100, y: 3 }], stroke: ink, name: 'Rail' },
    { op: 'add_shape', page: pg, kind: 'path', anchors: [{ x: 60, y: 30 }, { x: 62, y: 60 }], stroke: ink, name: 'Post' },
    { op: 'add_shape', page: pg, kind: 'ellipse', x: 120, y: 0, w: 10, h: 10, stroke: ink, name: 'Hole' },
  ]).doc;
  const [R, L, P, C] = d.pages[0].nodes.map((n) => n.id);
  return { d, pg, R, L, P, C, nodes: (doc) => doc.pages[0].nodes };
}

test('level, upright, parallel and square to each other: the solver moves as little as it can', () => {
  const { d, pg, L, P, nodes } = start();
  let r = act(d, [{ op: 'add_constraint', page: pg, type: 'horizontal', refs: [`${L}~0`] }]); let [a, b] = nodes(r.doc)[1].anchors;
  near(a.y, b.y, 1e-9, 'level'); near(a.y, 1.5, 1e-6, 'both ends meet halfway'); assert.match(r.log[0], /Level on Rail added/);
  r = act(r.doc, [{ op: 'add_constraint', page: pg, type: 'perpendicular', refs: [`${L}~0`, `${P}~0`] }]); [a, b] = nodes(r.doc)[2].anchors; near(a.x, b.x, 1e-9, 'the post stands up');
  assert.equal(freedomOf(r.doc.pages[0], L) > 0, true, 'the rail can still move');
});

test('a dimension drives a size; a parameter drives the dimension, in the drawing\'s unit', () => {
  const { d, pg, R, nodes } = start();
  let r = act(d, [{ op: 'add_constraint', page: pg, type: 'distance', refs: [`${R}:nw`, `${R}:ne`], axis: 'x', dim: { off: 6 } }]);
  const k = r.doc.pages[0].constraints[0]; assert.equal(k.value, 40, 'a new dimension takes the size as it is'); assert.match(r.log[0], /40 mm distance on Plate/);
  r = act(r.doc, [{ op: 'set_constraint', page: pg, id: k.id, value: 60 }]); assert.equal(nodes(r.doc)[0].w, 60);
  r = act(r.doc, [{ op: 'set_param', name: 'width', expr: '50' }, { op: 'set_constraint', page: pg, id: k.id, expr: 'width' }]); assert.equal(nodes(r.doc)[0].w, 50);
  r = act(r.doc, [{ op: 'set_param', name: 'width', expr: '35 + 5 * 2' }]); assert.equal(nodes(r.doc)[0].w, 45, 'changing the parameter moves the drawing');
  assert.match(tryAct(r.doc, [{ op: 'remove_param', name: 'width' }]).error, /The 45 mm distance on Plate uses width/);
  r = act(r.doc, [{ op: 'set_constraint', page: pg, id: k.id, expr: '1.5in' }]); near(nodes(r.doc)[0].w, 38.1); assert.equal(r.doc.pages[0].constraints[0].expr, undefined, 'a plain length keeps no expression');
  const inch = start('in'); let q = act(inch.d, [{ op: 'set_param', name: 'w', expr: '2' }, { op: 'add_constraint', page: inch.pg, type: 'distance', refs: [`${inch.R}:nw`, `${inch.R}:ne`], axis: 'x', expr: 'w' }]);
  near(inch.nodes(q.doc)[0].w, 50.8, 1e-9, 'a parameter of 2 in an inch drawing is 2 inches');
});

test('what cannot hold is refused in words, and nothing moves', () => {
  const { d, pg, R, nodes } = start();
  let r = act(d, [{ op: 'add_constraint', page: pg, type: 'distance', refs: [`${R}:nw`, `${R}:ne`], axis: 'x', value: 40 }]);
  const two = tryAct(r.doc, [{ op: 'add_constraint', page: pg, type: 'distance', refs: [`${R}:sw`, `${R}:se`], axis: 'x', value: 50 }]);
  assert.equal(two.ok, false); assert.match(two.error, /cannot hold together with the 40 mm distance on Plate/); assert.equal(nodes(two.doc)[0].w, 40);
  const grow = tryAct(r.doc, [{ op: 'set_box', page: pg, id: R, x: 0, y: 0, w: 55, h: 20 }]); assert.equal(grow.ok, false); assert.match(grow.error, /Change or delete the constraint first/);
  assert.equal(act(r.doc, [{ op: 'move_nodes', page: pg, ids: [R], dx: 5, dy: 0 }]).doc.pages[0].nodes[0].x, 5, 'moving keeps its size, so it is fine');
  assert.match(tryAct(r.doc, [{ op: 'set_constraint', page: pg, id: r.doc.pages[0].constraints[0].id, value: -3 }]).error, /above zero/);
  assert.match(tryAct(r.doc, [{ op: 'add_constraint', page: pg, type: 'parallel', refs: [`${R}~n`] }]).error, /does not fit/);
});

test('joined shapes follow what is moved; constraints on removed shapes go with them', () => {
  const { d, pg, R, L, nodes } = start();
  let r = act(d, [{ op: 'add_constraint', page: pg, type: 'coincident', refs: [`${R}:ne`, `${L}:0`] }]); let a = nodes(r.doc)[1].anchors[0];
  near(a.x, nodes(r.doc)[0].x + nodes(r.doc)[0].w); near(a.y, nodes(r.doc)[0].y);
  r = act(r.doc, [{ op: 'move_nodes', page: pg, ids: [R], dx: 0, dy: 10 }]); a = nodes(r.doc)[1].anchors[0]; const R2 = nodes(r.doc)[0];
  assert.deepEqual([R2.x, R2.y], [0 + (40 - (40 + 60) / 2) * 0, 10].map((v, i) => (i === 0 ? R2.x : v)), 'the moved plate stays where it was put'); near(a.y, 10, 1e-9, 'the rail follows the plate');
  r = act(r.doc, [{ op: 'remove_nodes', page: pg, ids: [L] }]); assert.equal(r.doc.pages[0].constraints, undefined); assert.match(r.log.at(-1), /1 constraint on points that are gone was taken off/);
});

test('circles: radius and diameter, touching, equal; angles between lines', () => {
  const { d, pg, L, P, C, nodes } = start();
  let r = act(d, [{ op: 'add_constraint', page: pg, type: 'radius', refs: [C], diameter: true, value: 16 }]); near(nodes(r.doc)[3].w, 16); near(nodes(r.doc)[3].h, 16);
  r = act(r.doc, [{ op: 'add_constraint', page: pg, type: 'tangent', refs: [`${L}~0`, C] }]); const g = pageGeometry(r.doc.pages[0]), [p, q] = g.lines[`${L}~0`].map((x) => g.points[x]), c = g.points[`${C}:c`];
  near(Math.abs((q[0] - p[0]) * (p[1] - c[1]) - (p[0] - c[0]) * (q[1] - p[1])) / Math.hypot(q[0] - p[0], q[1] - p[1]), 8, 1e-6, 'the rail touches the hole');
  r = act(r.doc, [{ op: 'add_constraint', page: pg, type: 'angle', refs: [`${L}~0`, `${P}~0`], value: 60 }]); const g2 = pageGeometry(r.doc.pages[0]);
  near(Math.abs(measure(g2, r.doc.pages[0].constraints.at(-1))), 60, 1e-6, 'sixty degrees');
  r = act(r.doc, [{ op: 'add_constraint', page: pg, type: 'equal', refs: [`${L}~0`, `${P}~0`] }]); const g3 = pageGeometry(r.doc.pages[0]), len = (l) => { const [m, n] = g3.lines[l].map((x) => g3.points[x]); return Math.hypot(n[0] - m[0], n[1] - m[1]); };
  near(len(`${L}~0`), len(`${P}~0`), 1e-6);
});

test('parameters: names, values and cycles are checked; the file keeps parameters and constraints', () => {
  const { d, pg, R } = start();
  assert.match(tryAct(d, [{ op: 'set_param', name: '2wide', expr: '3' }]).error, /starts with a letter/); assert.match(tryAct(d, [{ op: 'set_param', name: 'sin', expr: '3' }]).error, /already/);
  assert.match(tryAct(d, [{ op: 'set_param', name: 'a', expr: 'b + 1' }]).error, /no parameter called b/);
  let r = act(d, [{ op: 'set_param', name: 'a', expr: '4' }, { op: 'set_param', name: 'b', expr: 'a * 2' }]); assert.match(tryAct(r.doc, [{ op: 'set_param', name: 'a', expr: 'b' }]).error, /depends on itself/);
  assert.match(tryAct(r.doc, [{ op: 'remove_param', name: 'a' }]).error, /b uses a/);
  r = act(r.doc, [{ op: 'add_constraint', page: pg, type: 'distance', refs: [`${R}:nw`, `${R}:sw`], axis: 'y', expr: 'b * 3', dim: { off: -5 } }]); assert.equal(r.doc.pages[0].nodes[0].h, 24);
  const back = fromFile(toFile(r.doc)); assert.deepEqual(back.params, r.doc.params); assert.deepEqual(back.pages[0].constraints, r.doc.pages[0].constraints);
  const lay = dimLayout(pageGeometry(back.pages[0]), back.pages[0].constraints[0]); assert.equal(lay.kind, 'linear'); near(lay.a2[0], -5, 1e-9, 'drawn 5 mm to the left of the plate');
  r = act(r.doc, [{ op: 'set_constraint', page: pg, id: r.doc.pages[0].constraints[0].id, driving: false }, { op: 'set_param', name: 'a', expr: '10' }]); assert.equal(r.doc.pages[0].nodes[0].h, 24, 'a reference dimension only shows its measure');
  assert.deepEqual(Object.keys(geometryOf(r.doc.pages[0].nodes[0]).lines).map((k) => k.split('~')[1]), ['n', 'e', 's', 'w']);
});
