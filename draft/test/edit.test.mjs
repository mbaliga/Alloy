// Item 4, second part: offset, trim and fillet, as drafting tools do them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { boxOf } from '../src/scene.js';
import { offsetClosed, offsetOpen, trimAt, filletAt, joinEnds } from '../src/edit.js';
import { edgesOf, pointsOf, away, arc, line, anchorsOf, ringsOf } from '../src/curves.js';
import { combineShapes, grow } from '../src/regions.js';
import { pathBox, flatten, flattenTo, smoothStroke, segmentDistance } from '../src/shapes.js';
import { clipReady } from '../src/clip.js';

await clipReady; // the library that combines shapes is fetched on its own

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const area = (r0) => { const r = flattenTo(r0, true, 0.001).map(([x, y]) => ({ x, y })); let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a / 2); };
const grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 0.5, opacity: 1 };

test('a closed shape grows with rounded corners, shrinks with sharp ones, and vanishes when shrunk past its middle', () => {
  const sq = { type: 'path', closed: true, anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] };
  near(area(offsetClosed(sq, 2)[0]), 100 + 80 + Math.PI * 4, 0.01); near(area(offsetClosed(sq, -2)[0]), 36); assert.deepEqual(offsetClosed(sq, -6), []);
  const holed = { ...sq, anchors: sq.anchors.map((a) => ({ x: a.x * 3, y: a.y * 3 })), rings: [[{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }]] };
  const g = offsetClosed(holed, 2); assert.equal(g.length, 2, 'the hole stays'); near(area(g[1]), 36, 1e-6); assert.deepEqual(offsetClosed(holed, -6), [], 'grown hole and shrunk outside meet: nothing left');
  const b = pathBox(offsetClosed({ type: 'ellipse', x: 0, y: 0, w: 30, h: 20 }, 3)[0], true); near(b.x0, -3, 0.05); near(b.y1, 23, 0.05);
});

test('an open line moves sideways by the distance', () => {
  assert.deepEqual(offsetOpen([{ x: 0, y: 0 }, { x: 10, y: 0 }], 2), [[{ x: 0, y: -2 }, { x: 10, y: -2 }]]);
  const [l] = offsetOpen([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], -1); assert.deepEqual(l[1], { x: 9, y: 1 }, 'the corner moves in square-on');
});

test('trim cuts back to the nearest crossings on either side of the tap', () => {
  const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }], cut = (x) => [[x, -1], [x, 1]];
  assert.deepEqual(trimAt(line, false, [cut(4), cut(7)], [5, 0]), [[{ x: 0, y: 0 }, { x: 4, y: 0 }], [{ x: 7, y: 0 }, { x: 10, y: 0 }]]);
  assert.deepEqual(trimAt(line, false, [cut(4)], [8, 0]), [[{ x: 0, y: 0 }, { x: 4, y: 0 }]], 'an overhang goes');
  assert.equal(trimAt(line, false, [], [5, 0]), null, 'nothing crossing: nothing to cut back to');
  assert.deepEqual(trimAt([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], true, [[[5, -1], [5, 11]]], [9, 5]), [[{ x: 5, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }, { x: 5, y: 0 }]], 'a closed path opens where it was cut');
});

test('a fillet replaces a sharp corner with a true quarter circle', () => {
  const a = filletAt([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], false, 1, 2); assert.equal(a.length, 4); assert.deepEqual([a[1].x, a[1].y, a[2].x, a[2].y], [8, 0, 10, 2]);
  for (const p of flatten(a.slice(1, 3), false, 16)) near(Math.hypot(p[0] - 8, p[1] - 2), 2, 0.002); // every point of the arc is 2 mm from its centre
  assert.throws(() => filletAt([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], false, 0, 2), /not an end/);
  assert.throws(() => filletAt([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }], false, 1, 5), /too big/);
  assert.throws(() => filletAt([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }], false, 1, 1), /not a corner/);
});

test('offset, trim and fillet are ops: undoable steps with words, kept in the file', () => {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'rect', x: 0, y: 0, w: 20, h: 10, fill: grey }, { op: 'add_shape', page: pg, kind: 'path', anchors: [{ x: -5, y: 5 }, { x: 30, y: 5 }], stroke: ink }]).doc;
  const [rect, line] = d.pages[0].nodes;
  let r = act(d, [{ op: 'offset', page: pg, id: rect.id, by: 2 }]); assert.equal(r.log[0], 'Rectangle 1 offset 2 mm out as Offset 1');
  const o = r.doc.pages[0].nodes[1]; assert.deepEqual([o.type, o.x, o.w, o.radius], ['rect', -2, 24, 2], 'a rectangle stays a rectangle, rounded by the distance');
  assert.match(tryAct(d, [{ op: 'offset', page: pg, id: rect.id, by: -6 }]).error, /to nothing/);
  r = act(d, [{ op: 'trim', page: pg, id: line.id, at: [25, 5] }]); assert.deepEqual(r.doc.pages[0].nodes[1].anchors, [{ x: -5, y: 5 }, { x: 20, y: 5 }], 'the line cut back to the rectangle');
  r = act(d, [{ op: 'trim', page: pg, id: line.id, at: [10, 5] }]); assert.equal(r.doc.pages[0].nodes.length, 3, 'cutting out the middle leaves two lines'); assert.deepEqual(boxOf(r.doc.pages[0].nodes[2]), { x0: 20, y0: 5, x1: 30, y1: 5 });
  assert.match(tryAct(d, [{ op: 'trim', page: pg, id: rect.id, at: [1, 1] }]).error, /lines and paths/);
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'path', anchors: [{ x: 0, y: 20 }, { x: 10, y: 20 }, { x: 10, y: 30 }], stroke: ink }]).doc; const el = d.pages[0].nodes[2].id;
  r = act(d, [{ op: 'fillet', page: pg, id: el, index: 1, radius: 3 }]); assert.equal(r.log[0], 'A corner of Path 1 rounded, 3 mm'); assert.equal(r.doc.pages[0].nodes[2].anchors.length, 4);
  assert.deepEqual(fromFile(toFile(r.doc)), r.doc);
});
const at = (...l) => l.map(([x, y]) => ({ x, y })), xy = (r) => r.map((run) => run.map((p) => [p.x, p.y]));
test('an offset line has no spurs or crossings where a step or a notch is smaller than the distance', () => {
  assert.deepEqual(xy(offsetOpen(at([0, 0], [30, 0], [30, 1], [60, 1]), 2)), [[[0, -2], [32, -2], [32, -1], [60, -1]]]); assert.deepEqual(xy(offsetOpen(at([0, 0], [30, 0], [30, 1], [60, 1]), -2)), [[[0, 2], [28, 2], [28, 3], [60, 3]]]);
  const notch = at([0, 0], [20, 0], [20, 10], [23, 10], [23, 0], [40, 0]); assert.deepEqual(xy(offsetOpen(notch, 2)), [[[0, -2], [40, -2]]], 'a notch too narrow for the copy is passed by'); assert.deepEqual(xy(offsetOpen(notch, -2)), [[[0, 2], [18, 2], [18, 12], [25, 12], [25, 2], [40, 2]]]);
  assert.deepEqual(xy(offsetOpen(at([0, 0], [29, 0], [30, 1], [30, 30]), -3)), [[[0, 3], [27, 3], [27, 30]]]); assert.deepEqual(offsetOpen(at([0, 0], [30, 0], [30, 5], [0, 5]), -8), [], 'nothing inside a narrow U is 8 mm from it');
});
test('no part of an offset line is nearer than the distance, on curves too, and a long line is quick', () => {
  const s = [{ x: 0, y: 0, ox: 30, oy: 0 }, { x: 10, y: 20, ix: -20, iy: 20 }], E = edgesOf(s, false); for (const d of [0.1, 2, -2, 8, -8]) { const runs = offsetOpen(s, d); assert.ok(runs.length); for (const r of runs) for (const p of pointsOf(edgesOf(r, false), 0.005)) near(Math.max(Math.abs(d), Math.min(...E.map((e) => away(e, p)))), Math.abs(d), 0.004); for (const r of runs) for (const p of pointsOf(edgesOf(r, false), 0.005)) assert.ok(Math.min(...E.map((e) => away(e, p))) > Math.abs(d) - 0.004); }
  const t = performance.now(), wave = Array.from({ length: 1500 }, (_, i) => ({ x: i * 0.5, y: 10 * Math.sin(i / 30) })); assert.equal(offsetOpen(wave, 4).length, 1); assert.ok(performance.now() - t < 3000, `${Math.round(performance.now() - t)} ms`);
});
test('a path that comes apart when it is offset gives a line for each part, and words when nothing is left', () => {
  let d = newDoc(); const pg = d.pages[0].id, bow = at([0, 0], [30, 30], [30, 0], [0, 30]); d = act(d, [{ op: 'add_shape', page: pg, kind: 'path', anchors: bow, stroke: ink, name: 'Bow' }]).doc; const id = d.pages[0].nodes[0].id, r = act(d, [{ op: 'offset', page: pg, id, by: 2 }]); assert.deepEqual(r.doc.pages[0].nodes.map((n) => n.name), ['Bow', 'Offset 1', 'Offset 2', 'Offset 3']); assert.match(r.log[0], /as Offset 1 and 2 more, as it comes apart there/); assert.deepEqual(fromFile(toFile(r.doc)), r.doc);
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'path', anchors: at([0, 100], [30, 100], [30, 105], [0, 105]), stroke: ink, name: 'Clip' }]).doc; assert.match(tryAct(d, [{ op: 'offset', page: pg, id: d.pages[0].nodes[1].id, by: -8 }]).error, /Nothing of Clip is left that far to this side/);
});
test('holes that close in an offset are gone at once, however many there are, and other round ends stay right', () => {
  const C = (x, y, r) => ({ type: 'ellipse', x: x - r, y: y - r, w: 2 * r, h: 2 * r }), holes = []; for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) holes.push(C(20 + i * 22, 20 + j * 20, 2.5)); const plate = (cut) => { const r = combineShapes([{ type: 'rect', x: 0, y: 0, w: 200, h: 120 }, ...cut], 'subtract'); return { type: 'path', closed: true, anchors: r[0], rings: r.slice(1) }; };
  const t = performance.now(); for (const by of [2.5, 3, 5]) { const r = offsetClosed(plate(holes), by); assert.equal(r.length, 1); near(area(r[0]), 200 * 120 + 2 * 320 * by + Math.PI * by * by, 0.05); } assert.equal(offsetClosed(plate(holes), 2).length, 41); assert.ok(performance.now() - t < 4000, `${Math.round(performance.now() - t)} ms`);
  const slot = (x, y, r, l, a) => { const c = Math.cos(a), s = Math.sin(a), one = arc([x + c * l, y + s * l], r, a - Math.PI / 2, Math.PI), two = arc([x - c * l, y - s * l], r, a + Math.PI / 2, Math.PI); return { type: 'path', closed: true, anchors: anchorsOf([one, line(one.q, two.p), two, line(two.q, one.p)], true) }; }, cut = [slot(-2, 40, 4, 9, 0.5), slot(202, 60, 5, 8, 2.8), slot(100, 60, 3, 10, 1)], n = plate(cut), E = ringsOf(n).flat();
  for (const by of [2, 4.2, 5.5, -3]) for (const e of grow(n, by)) for (const p of pointsOf(e, 0.01)) near(Math.min(...E.map((q) => away(q, p))), Math.abs(by), 0.004);
});
test('lines that meet end to end become one outline, which can then be combined; dimensions on them stay', () => {
  let d = newDoc(); const pg = d.pages[0].id, L = (...p) => ({ op: 'add_shape', page: pg, kind: 'path', anchors: at(...p), stroke: ink }); d = act(d, [L([0, 0], [40, 0]), L([40, 30], [40, 0]), L([40, 30], [0, 30]), L([0, 0], [0, 30]), { op: 'add_shape', page: pg, kind: 'rect', x: 10, y: 10, w: 5, h: 5, fill: grey }]).doc; const ids = d.pages[0].nodes.map((n) => n.id), four = ids.slice(0, 4);
  assert.match(tryAct(d, [{ op: 'combine', page: pg, ids, how: 'subtract' }]).error, /Line 1 is open, so it has no area to combine/); assert.match(tryAct(d, [{ op: 'combine', page: pg, ids: [ids[4], ids[0]], how: 'union' }]).error, /is open/); assert.match(tryAct(d, [{ op: 'join_paths', page: pg, ids: [ids[0], ids[2]] }]).error, /Line 3 does not meet the others: its nearest end is 30 mm away/); assert.match(tryAct(d, [{ op: 'join_paths', page: pg, ids: [ids[0], ids[4]] }]).error, /no open ends/);
  d = act(d, [{ op: 'add_constraint', page: pg, type: 'coincident', refs: [`${ids[0]}:1`, `${ids[1]}:1`] }, { op: 'add_constraint', page: pg, type: 'distance', refs: [`${ids[2]}:0`, `${ids[2]}:1`], axis: 'x' }, { op: 'add_constraint', page: pg, type: 'vertical', refs: [`${ids[3]}~0`] }]).doc; const r = act(d, [{ op: 'join_paths', page: pg, ids: four }]), n = r.doc.pages[0].nodes[0]; assert.equal(r.log[0], '4 lines joined into Line 1, a closed outline');
  assert.deepEqual([n.closed, n.anchors], [true, at([0, 0], [40, 0], [40, 30], [0, 30])]); assert.deepEqual(r.doc.pages[0].constraints.map((c) => [c.type, c.refs]), [['distance', [`${n.id}:2`, `${n.id}:3`]], ['vertical', [`${n.id}~3`]]]);
  near(area(act(r.doc, [{ op: 'combine', page: pg, ids: [n.id, ids[4]], how: 'subtract' }]).doc.pages[0].nodes[0].anchors), 1200); const round = joinEnds([anchorsOf([arc([0, 0], 5, 0, Math.PI)], false), anchorsOf([arc([0, 0], 5, 0, -Math.PI)], false)]); assert.equal(round.closed, true); near(area(round.anchors), Math.PI * 25, 0.05);
});
test('a curved copy is not nearer than the distance where it meets another part of the line', () => {
  for (const [d, pts] of [[5, [[37.97, 11.5], [28.67, 56.56], [10.41, 54.47], [49.29, 54.34]]], [-2, [[51.93, 45.8], [3.49, 5.69], [23.29, 8.8], [54.34, 38.1], [35.32, 0.45], [37.59, 29.18], [10.56, 48.11], [43.88, 54.01]]], [5, [[51.53, 59.68], [33.42, 35.47], [50.57, 50.96], [38.65, 28.71]]], [-1, [[2.28, 34.39], [55.32, 34.9], [59.77, 16.78], [52.26, 8.76], [34.9, 0.52], [8.37, 43.87], [35.15, 53.06], [47.28, 52.69]]]]) {
    const a = smoothStroke(pts, 0, { closed: false }), line = flattenTo(a, false, 0.0005), runs = offsetOpen(a, d); assert.ok(runs.length); let least = Infinity;
    for (const r of runs) for (const p of flattenTo(r, false, 0.0005)) for (let i = 1; i < line.length; i++) least = Math.min(least, segmentDistance(p, line[i - 1], line[i])); assert.ok(least > Math.abs(d) - 0.0225, `${least} of ${d}`);
  }
});
test('an outline with shallow bends, or a curve in short straight pieces, is offset at any distance', () => {
  const ring = (pts) => ({ type: 'path', closed: true, anchors: pts.map(([x, y]) => ({ x, y })) }), apart = (pts, out, d) => { for (const r of out) for (const q of r) { let m = Infinity; pts.forEach((a, i) => { m = Math.min(m, segmentDistance([q.x, q.y], a, pts[(i + 1) % pts.length])); }); near(m, Math.abs(d), 0.002); } }, ds = [0.05, 0.1, 0.2, 0.5, 1, 2, 5].flatMap((d) => [d, -d]);
  for (const bend of [0.1, 0.2, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 20]) for (const way of [1, -1]) for (const d of ds) { const h = way * 40 * Math.tan((bend * Math.PI) / 360), pts = [[0, 0], [40, h], [80, 0], [80, 40], [0, 40]], r = offsetClosed(ring(pts), d); assert.equal(r.length, 1, `${bend} degrees at ${d}`); apart(pts, r, d); near(area(r[0]), pts.reduce((sum, p, i) => { const q = pts[(i + 1) % 5], o = pts[(i + 4) % 5], u = [p[0] - o[0], p[1] - o[1]], v = [q[0] - p[0], q[1] - p[1]], t = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]); return sum + d * Math.hypot(...v) + (t * d > 0 ? t / 2 : Math.tan(t / 2)) * d * d; }, area(ring(pts).anchors)), 0.02); }
  const heart = (q) => [32 * Math.sin(q) ** 3, -(26 * Math.cos(q) - 10 * Math.cos(2 * q) - 4 * Math.cos(3 * q) - 2 * Math.cos(4 * q))]; for (const n of [20, 46, 80, 131, 200]) for (const d of ds) { const pts = Array.from({ length: n }, (_, i) => heart(((i + 0.3) / n) * 2 * Math.PI)), r = offsetClosed(ring(pts), d); assert.ok(r.length, `${n} pieces at ${d}`); apart(pts, r, d); }
});
