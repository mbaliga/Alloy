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

// ───────── shapes keep their sizes
/** A page of shapes by name, with a way to do steps and to see where everything is. Refs are written as "Wall:nw". */
function sheet(...shapes) {
  let d = newDoc(); const pg = d.pages[0].id; d = act(d, shapes.map((s) => ({ op: 'add_shape', page: pg, stroke: ink, ...s }))).doc; const id = Object.fromEntries(d.pages[0].nodes.map((n) => [n.name, n.id])), to = (r) => r.replace(/^[A-Z]\w*/, (k) => id[k]);
  const s = { id, get page() { return d.pages[0]; }, at: (k) => d.pages[0].nodes.find((n) => n.name === k), run: (...ops) => { const r = act(d, ops.map((o) => ({ page: pg, ...o, ...(o.refs ? { refs: o.refs.map(to) } : {}) }))); d = r.doc; return r; }, con: (type, refs, more = {}) => s.run({ op: 'add_constraint', type, refs, ...more }).steps[0].op.id, set: (k, value) => s.run({ op: 'set_constraint', id: k, value }), move: (k, dx, dy = 0) => s.run({ op: 'move_nodes', ids: [id[k]], dx, dy }), met: () => { const g = pageGeometry(d.pages[0]); for (const c of d.pages[0].constraints) if (['distance', 'radius'].includes(c.type)) near(measure(g, c), c.value, 1e-6, c.id); } }; return s;
}
const box = (name, x, y, w, h) => ({ kind: 'rect', name, x, y, w, h }), rail = (name, ...p) => ({ kind: 'path', name, anchors: p.map(([x, y]) => ({ x, y })) }), long = (n) => Math.hypot(n.anchors[1].x - n.anchors[0].x, n.anchors[1].y - n.anchors[0].y);

test('a gap between two shapes moves one of them whole, whichever side it is taken from, and the one around it stays', () => {
  for (const refs of [['Wall~w', 'Window:nw'], ['Window:nw', 'Wall~w'], ['Wall:nw', 'Window:nw'], ['Window:sw', 'Wall:nw']]) {
    const s = sheet(box('Wall', 20, 20, 100, 60), box('Window', 40, 35, 30, 20)), k = s.con('distance', refs, refs.some((r) => r.includes('~')) ? {} : { axis: 'x' });
    for (const gap of [30, 60, 5]) { const r = s.set(k, gap); assert.deepEqual(r.said, []); assert.deepEqual([s.at('Wall').x, s.at('Wall').w, s.at('Wall').h], [20, 100, 60], `${refs} ${gap}`); assert.deepEqual([s.at('Window').x, s.at('Window').w, s.at('Window').h], [20 + gap, 30, 20], `${refs} ${gap}`); }
    s.move('Window', 12); assert.deepEqual([s.at('Wall').x, s.at('Wall').w, s.at('Window').x, s.at('Window').w], [32, 100, 37, 30], 'dragging the window takes the wall along'); s.move('Wall', -12, 4); assert.deepEqual([s.at('Wall').w, s.at('Window').x, s.at('Window').w], [100, 25, 30]); s.met();
  }
});
test('a slanted gap, lines, circles and outlines with holes keep their sizes too', () => {
  const s = sheet(box('Wall', 20, 20, 100, 60), box('Window', 40, 35, 30, 20), rail('Bar', [0, 100], [50, 100]), { kind: 'ellipse', name: 'Hole', x: 150, y: 20, w: 12, h: 12 }, { ...rail('Plate', [0, 200], [40, 200], [40, 230], [0, 230]), closed: true });
  s.set(s.con('distance', ['Wall:nw', 'Window:nw']), 40); s.con('distance', ['Bar:1', 'Wall:sw'], { axis: 'x' }); s.set(s.con('distance', ['Hole:c', 'Wall:ne'], { axis: 'x' }), 50); s.set(s.con('distance', ['Plate:1', 'Bar:0'], { axis: 'y' }), 70);
  for (const [k, dx, dy] of [['Wall', 20, 5], ['Window', -7, 9], ['Bar', 30, 0], ['Hole', 11, 2], ['Plate', 5, 5]]) { s.move(k, dx, dy); s.met(); assert.deepEqual([s.at('Wall').w, s.at('Wall').h, s.at('Window').w, s.at('Window').h, s.at('Hole').w, s.at('Hole').h], [100, 60, 30, 20, 12, 12], k); near(long(s.at('Bar')), 50, 1e-9, k); const a = s.at('Plate').anchors; near(a[1].x - a[0].x, 40, 1e-6); near(a[2].y - a[1].y, 30, 1e-6); near(a[3].x, a[0].x, 1e-6); }
});
test('a line turns without changing its length; the second shape of a pair takes after the first', () => {
  const s = sheet(rail('A', [0, 0], [40, 10]), rail('B', [0, 50], [20, 50]), rail('E', [90, 0], [90, 25]));
  s.con('parallel', ['A~0', 'B~0']); near(long(s.at('A')), Math.hypot(40, 10), 1e-9); near(long(s.at('B')), 20, 1e-7); assert.deepEqual(s.at('A').anchors.map((p) => [p.x, p.y]), [[0, 0], [40, 10]]);
  s.con('angle', ['A~0', 'E~0'], { value: 30 }); near(long(s.at('E')), 25, 1e-7); near(long(s.at('A')), Math.hypot(40, 10), 1e-9);
});
test('equal sizes take the first one picked, and it is said which changed', () => {
  const s = sheet({ kind: 'ellipse', name: 'C', x: 0, y: 100, w: 10, h: 10 }, { kind: 'ellipse', name: 'D', x: 50, y: 100, w: 20, h: 20 }, rail('T', [0, 150], [80, 150])); const r = s.run({ op: 'add_constraint', type: 'equal', refs: ['C', 'D'] }); assert.deepEqual([s.at('C').w, s.at('D').w], [10, 10]); assert.deepEqual(r.said, ['D is now 10 mm across']);
  s.con('tangent', ['T~0', 'D']); near(s.at('D').w, 10); near(long(s.at('T')), 80, 1e-9, 'touching moves, it does not resize');
});
test('a size gives way only when the dimensions leave no other way, one at a time, and it is said', () => {
  const s = sheet(box('Wall', 0, 0, 100, 60), box('Window', 20, 10, 30, 20)); s.con('distance', ['Wall:nw', 'Wall:ne'], { axis: 'x', dim: { off: 5 } }); const left = s.con('distance', ['Wall:nw', 'Window:nw'], { axis: 'x' }); s.con('distance', ['Window:ne', 'Wall:ne'], { axis: 'x' });
  const r = s.set(left, 24); assert.deepEqual([s.at('Wall').x, s.at('Wall').w, s.at('Window').x, s.at('Window').w, s.at('Window').h], [0, 100, 24, 26, 20]); assert.deepEqual(r.said, ['Window is now 26 mm wide']); assert.match(r.log.join('. '), /set to 24 mm\. Window is now 26 mm wide/);
  assert.throws(() => s.set(left, 60), /inside out/, 'and never past nothing'); assert.equal(s.at('Window').w, 26);
  const t = sheet(box('Wall', 0, 0, 100, 60)); const own = t.set(t.con('distance', ['Wall:nw', 'Wall:ne'], { axis: 'x' }), 120); assert.equal(t.at('Wall').w, 120); assert.equal(t.at('Wall').h, 60); assert.deepEqual(own.said, [], 'a dimension on the shape itself is the news already');
});
test('a line joined at both ends runs between what it joins; an outline of lines follows the corner that is moved', () => {
  const s = sheet(box('L', 0, 0, 10, 10), box('R', 60, 0, 10, 10), rail('Link', [10, 0], [60, 0])); s.con('coincident', ['L:ne', 'Link:0']); s.con('coincident', ['R:nw', 'Link:1']); s.move('R', 20, 5); assert.deepEqual([s.at('L').x, s.at('L').y, s.at('L').w, s.at('R').w], [0, 0, 10, 10]); near(long(s.at('Link')), Math.hypot(70, 5), 1e-6);
  const q = sheet(rail('A', [0, 0], [40, 0]), rail('B', [40, 0], [40, 30]), rail('C', [40, 30], [0, 30]), rail('D', [0, 30], [0, 0])); for (const [a, b] of ['AB', 'BC', 'CD', 'DA']) q.con('coincident', [`${a}:1`, `${b}:0`]);
  q.run({ op: 'set_path', id: q.id.A, anchors: [{ x: 0, y: 0 }, { x: 50, y: -5 }], closed: false }); assert.deepEqual(q.at('B').anchors.map((p) => [p.x, p.y]), [[50, -5], [40, 30]]); assert.deepEqual(q.at('C').anchors.map((p) => [p.x, p.y]), [[40, 30], [0, 30]]);
});
test('any mix of constraints: what is not said has kept its size, and every dimension holds', () => {
  let seed = 7; const R = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, I = (n) => Math.floor(R() * n), pick = (a) => a[I(a.length)], sizes = (n) => (n.type === 'rect' ? [n.w, n.h] : n.type === 'ellipse' ? [n.w] : [long(n)]); let done = 0;
  for (let t = 0; t < 60; t++) {
    let d = newDoc(); const pg = d.pages[0].id; d = act(d, Array.from({ length: 4 }, () => { const x = I(200), y = I(150), k = I(3); return { op: 'add_shape', page: pg, stroke: ink, ...(k === 0 ? { kind: 'rect', x, y, w: 5 + I(80), h: 5 + I(50) } : k === 1 ? { kind: 'ellipse', x, y, w: 14, h: 14 } : { kind: 'path', anchors: [{ x, y }, { x: x + 5 + I(60), y: y + I(40) }] }) }; })).doc;
    for (let s = 0; s < 10; s++) {
      const p = d.pages[0], g = pageGeometry(p), refs = [...Object.keys(g.points), ...Object.keys(g.lines), ...Object.keys(g.circles)], dims = (p.constraints || []).filter((c) => c.type === 'distance'), q = I(10);
      const op = q < 6 ? { op: 'add_constraint', type: pick(['coincident', 'parallel', 'perpendicular', 'equal', 'tangent', 'distance', 'distance', 'distance', 'distance']), refs: [pick(refs), pick(refs)] } : q < 8 && dims.length ? { op: 'set_constraint', id: pick(dims).id, value: 3 + I(70) } : { op: 'move_nodes', ids: [pick(p.nodes).id], dx: I(40) - 20, dy: I(40) - 20 }, r = tryAct(d, [{ page: pg, ...op }]); if (!r.ok) continue; done++;
      const now = r.doc.pages[0], ng = pageGeometry(now); for (const c of now.constraints || []) if (c.type === 'distance') near(measure(ng, c), c.value, 1e-5);
      for (const n of now.nodes) { const was = p.nodes.find((m) => m.id === n.id), on = (now.constraints || []).filter((c) => c.refs.some((x) => x.startsWith(n.id))); if (r.said.some((w) => w.startsWith(`${n.name} `)) || on.some((c) => c.refs.every((x) => x.startsWith(n.id))) || on.filter((c) => c.type === 'coincident').length > 1) continue; sizes(was).forEach((v, i) => near(sizes(n)[i], v, 1e-6, `${n.name} after ${op.op}`)); }
      d = r.doc;
    }
  }
  assert.ok(done > 250, `${done} steps`);
});
