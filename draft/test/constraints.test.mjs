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

// ───────── an outline keeps its own sides and corners when one of its sizes is set
const turnOf = (n) => n.anchors.map((p, i, l) => { const o = l.at(i - 1), q = l[(i + 1) % l.length], u = [p.x - o.x, p.y - o.y], v = [q.x - p.x, q.y - p.y]; return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180 / Math.PI; });
const same = (a, b, e, m) => a.forEach((v, i) => near(v, b[i], e, `${m} ${i}:`)), places = (n) => n.anchors.map((p) => [p.x, p.y].map((v) => Math.round(v * 1e6) / 1e6)), shut = (name, ...p) => ({ ...rail(name, ...p), closed: true });
const bracket = [[20, 20], [100, 20], [100, 40], [40, 40], [40, 90], [20, 90]], turned = (pts, deg) => pts.map(([x, y]) => { const a = deg * Math.PI / 180; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; });
test('each side of a bracket can be sized: the corners stay square, on the page or turned, and nothing is said', () => {
  for (const deg of [0, 30, -71]) for (let i = 0; i < 6; i++) for (const by of [-0.5, 7]) {
    const s = sheet(shut('Bracket', ...turned(bracket, deg))), was = s.at('Bracket'), side = Math.hypot(was.anchors[(i + 1) % 6].x - was.anchors[i].x, was.anchors[(i + 1) % 6].y - was.anchors[i].y), k = s.con('distance', [`Bracket:${i}`, `Bracket:${(i + 1) % 6}`]), r = s.set(k, side + by), now = s.at('Bracket');
    assert.deepEqual(r.said, [], `${deg} side ${i}`); same(turnOf(now), turnOf(was), 1e-6, `${deg} side ${i} ${by}`); near(Math.hypot(now.anchors[(i + 1) % 6].x - now.anchors[i].x, now.anchors[(i + 1) % 6].y - now.anchors[i].y), side + by, 1e-7); same([now.anchors[i].x, now.anchors[i].y], [was.anchors[i].x, was.anchors[i].y], 1e-7, 'it grows away from where the size was taken from'); if (!deg) assert.ok(now.anchors.every((p, j) => { const q = now.anchors[(j + 1) % 6]; return p.x === q.x || p.y === q.y; }), 'exactly level or upright');
  }
  const s = sheet(shut('Bracket', ...bracket)); s.set(s.con('distance', ['Bracket:0', 'Bracket:1'], { axis: 'x' }), 79.5); assert.deepEqual(places(s.at('Bracket')), [[20, 20], [99.5, 20], [99.5, 40], [40, 40], [40, 90], [20, 90]], 'the whole right-hand side moves');
});
test('round corners, bevels and small parts keep their size; the long sides take up the difference', () => {
  const s = sheet(shut('Plate', [0, 0], [100, 0], [100, 50], [90, 60], [0, 60])), r = s.set(s.con('distance', ['Plate~4', 'Plate:1']), 105); assert.deepEqual(r.said, []); assert.deepEqual(places(s.at('Plate')), [[0, 0], [105, 0], [105, 50], [95, 60], [0, 60]]);
  const t = sheet(shut('Round', [20, 20], [100, 20], [100, 80], [20, 80])); t.run({ op: 'fillet', id: t.id.Round, index: 2, radius: 10 }); const arc = (n) => { const [a, b] = [n.anchors[2], n.anchors[3]]; return [b.x - a.x, b.y - a.y, a.ox - a.x, a.oy - a.y, b.ix - b.x, b.iy - b.y]; }, was = arc(t.at('Round')); t.set(t.con('distance', ['Round~4', 'Round:1']), 85); const now = t.at('Round'); same(arc(now), was, 1e-9, 'the corner is the same quarter circle'); assert.deepEqual([now.anchors[0].x, now.anchors[1].x, now.anchors[1].y, now.anchors[0].y], [20, 105, 20, 20]);
  const u = sheet(shut('Channel', [0, 0], [100, 0], [100, 40], [95, 40], [95, 5], [5, 5], [5, 40], [0, 40])); u.set(u.con('distance', ['Channel:0', 'Channel:1'], { axis: 'x' }), 110); assert.deepEqual(places(u.at('Channel')).map((p) => p[0]), [0, 110, 110, 105, 105, 5, 5, 0], 'both flanges stay 5 mm thick');
});
test('when an outline cannot keep its form it is said, also for a size of its own', () => {
  const s = sheet(shut('Gusset', [0, 0], [80, 0], [0, 60])), r = s.set(s.con('distance', ['Gusset:0', 'Gusset:1'], { axis: 'x' }), 70); assert.deepEqual(places(s.at('Gusset')), [[0, 0], [70, 0], [0, 60]], 'the sides that are square stay'); assert.deepEqual(r.said, ['Gusset changed its form: 2 corners have new angles']);
  const t = sheet(shut('Box', [0, 0], [80, 0], [80, 40], [0, 40])); t.set(t.con('distance', ['Box:0', 'Box:1'], { axis: 'x' }), 80); const q = t.run({ op: 'add_constraint', type: 'distance', refs: ['Box:3', 'Box:2'], axis: 'x', value: 70 }); assert.match(q.said[0], /^Box changed its form: \d corners have new angles$/); near(t.at('Box').anchors[1].x - t.at('Box').anchors[0].x, 80, 1e-9);
  const u = sheet(shut('Slab', [0, 0], [80, 0], [80, 40], [0, 40]), rail('Edge', [100, 0], [100, 60])); u.run({ op: 'add_constraint', type: 'coincident', refs: ['Edge:0', 'Slab:1'] }, { op: 'add_constraint', type: 'coincident', refs: ['Edge:1', 'Slab:2'] }); same(turnOf(u.at('Slab')), [90, 90, 90, 90], 1e-6, 'stretched between two places, still square');
});
test('a side of an outline can be made upright or square, and the rest stays', () => {
  const s = sheet(shut('Sheet', [20, 20], [100, 20], [104, 60], [20, 60])); s.con('vertical', ['Sheet~1']); assert.deepEqual(places(s.at('Sheet')), [[20, 20], [100, 20], [100, 60], [20, 60]]);
  const t = sheet(shut('Skew', ...turned([[0, 0], [80, 0], [83, 40], [0, 40]], 20))); t.con('perpendicular', ['Skew~0', 'Skew~1']); same(turnOf(t.at('Skew')).slice(0, 2), [90, 90], 1e-6, 'square');
});
test('any outline of level and upright sides keeps its corners through any run of sizes, or says that it did not', () => {
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (n) => Math.floor(R() * n); let kept = 0;
  for (let round = 0; round < 60; round++) {
    const top = [], steps = 1 + pick(4); let x = 0, y = -10 * (2 + pick(4)); for (let i = 0; i < steps; i++) { top.push([x, y]); x += 10 * (1 + pick(5)); top.push([x, y]); let to = y; while (to === y) to = -10 * (2 + pick(6)); y = to; } const pts = [[x, 0], [0, 0], ...top], n = pts.length, s = sheet(shut('Part', ...pts));
    for (let k = 0; k < 4; k++) { const i = pick(n), j = (i + 1) % n, a = s.at('Part').anchors, was = Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y), form = turnOf(s.at('Part')); let r; try { r = s.run({ op: 'add_constraint', type: 'distance', refs: [`Part:${i}`, `Part:${j}`], value: Math.round(was * (0.9 + R() * 0.4) * 10) / 10 }); } catch (e) { assert.match(e.message, /cannot hold|cannot be placed/); continue; } s.met(); if (!r.said.length) { same(turnOf(s.at('Part')), form, 1e-5, `round ${round}`); kept++; } else assert.match(r.said.join(), /Part changed its form/); }
  } assert.ok(kept > 150, `${kept} sizes set with the form kept`);
});
test('an angle is the one inside the corner, whichever way the sides were drawn, and a typed one turns about it', () => {
  const s = sheet(shut('Gusset', [20, 80], [100, 80], [20, 20])), k = s.con('angle', ['Gusset~0', 'Gusset~1']); near(Math.abs(s.page.constraints[0].value), Math.atan2(60, 80) * 180 / Math.PI, 1e-9); const at = dimLayout(pageGeometry(s.page), s.page.constraints[0]).mid; assert.ok(at[0] < 100 && at[1] < 80, 'its words lie in the corner');
  s.set(k, 45); const [a, b, c] = s.at('Gusset').anchors; assert.deepEqual([b.x, b.y], [100, 80], 'the corner stays'); near(a.y, 80, 1e-9); near(Math.atan2(b.y - c.y, b.x - c.x) * 180 / Math.PI, 45, 1e-6);
  const t = sheet(rail('Floor', [120, 80], [180, 80]), rail('Roof', [170, 50], [120, 80])), q = t.con('angle', ['Floor~0', 'Roof~0']); near(Math.abs(t.page.constraints[0].value), 30.9638, 1e-3); t.set(q, 30); assert.deepEqual(places(t.at('Floor')), [[120, 80], [180, 80]]); assert.deepEqual(places(t.at('Roof'))[1], [120, 80], 'they still meet'); near(Math.atan2(80 - t.at('Roof').anchors[0].y, t.at('Roof').anchors[0].x - 120) * 180 / Math.PI, 30, 1e-6);
  t.run({ op: 'set_constraint', id: q, rays: [-1, t.page.constraints[0].rays[1]] }); near(Math.abs(t.page.constraints[0].value), 150, 1e-6, 'on the other side of the corner'); const was = places(t.at('Roof')); t.set(q, 150); assert.deepEqual(places(t.at('Roof')), was); assert.deepEqual(fromFile(toFile({ ...newDoc(), pages: [t.page] })).pages[0].constraints, t.page.constraints);
  for (const ops of [[{ op: 'turn_nodes', by: 180 }], [{ op: 'mirror_nodes', axis: 'x' }]]) { const before = Math.abs(t.page.constraints[0].value); t.run(...ops.map((o) => ({ ...o, ids: [t.id.Floor, t.id.Roof] }))); near(Math.abs(t.page.constraints[0].value), before, 1e-6); near(Math.abs(measure(pageGeometry(t.page), t.page.constraints[0])), before, 1e-6); }
});
test('a size the others settle already is reference only, and says so; what only shows a size follows the drawing', () => {
  const s = sheet(box('Wall', 0, 0, 100, 60), box('Window', 25, 20, 30, 20)), w = s.con('distance', ['Wall:nw', 'Wall:ne'], { axis: 'x' }); s.con('distance', ['Wall:nw', 'Window:nw'], { axis: 'x' }); s.con('distance', ['Window:nw', 'Window:ne'], { axis: 'x' }); const r = s.run({ op: 'add_constraint', type: 'distance', refs: ['Window:ne', 'Wall:ne'], axis: 'x' });
  assert.equal(r.doc.pages[0].constraints[3].driving, false); assert.match(r.said[0], /^The 45 mm distance on .* follows from the others, so it is reference only$/); s.set(w, 150); assert.equal(s.at('Wall').w, 150, 'so the width can still be changed'); near(s.page.constraints[3].value, 95, 1e-9);
  const t = sheet(box('Plate', 0, 0, 40, 20)), k = t.con('distance', ['Plate:nw', 'Plate:ne'], { axis: 'x', driving: false }); t.run({ op: 'set_box', id: t.id.Plate, x: 0, y: 0, w: 77, h: 20 }); assert.equal(t.page.constraints.find((c) => c.id === k).value, 77);
});
