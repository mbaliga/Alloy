// Shapes: rectangles, ellipses, paths and text, their boxes, picking, moving and sizing, the pencil's smoothing, and the ops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { hitTest, boxOf, find } from '../src/scene.js';
import { pathBox, flatten, hitShape, simplify, smoothStroke, textBox, segments } from '../src/shapes.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 1, opacity: 1 };
function setup() { const d = newDoc(); return { d, pg: d.pages[0].id }; }
const add = (d, pg, o) => act(d, [{ op: 'add_shape', page: pg, ...o }]);

test('a curve\'s box holds its bulge, not just its points', () => {
  const arc = [{ x: 0, y: 0, ox: 0, oy: -40 }, { x: 100, y: 0, ix: 100, iy: -40 }];
  const b = pathBox(arc, false); near(b.x0, 0); near(b.x1, 100); near(b.y1, 0); near(b.y0, -30, 1e-9); // a cubic with both handles at -40 peaks at 3/4 of it
  const line = [{ x: 0, y: 0 }, { x: 10, y: 5 }]; assert.deepEqual(pathBox(line, false), { x0: 0, y0: 0, x1: 10, y1: 5 }); assert.equal(flatten(line, false).length, 2, 'a straight piece stays one piece');
  assert.equal(segments([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], true).length, 3, 'closing adds the last side');
});

test('a tap hits a filled shape inside, an outline only near its line, and an open path near its stroke', () => {
  const r = { type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: grey, stroke: null };
  assert.ok(hitShape(r, [5, 5])); assert.ok(!hitShape({ ...r, fill: null, stroke: ink }, [5, 5]), 'an empty box is not hit in the middle'); assert.ok(hitShape({ ...r, fill: null, stroke: ink }, [0.3, 5]));
  const e = { type: 'ellipse', x: 0, y: 0, w: 20, h: 10, fill: grey, stroke: null }; assert.ok(hitShape(e, [10, 5])); assert.ok(!hitShape(e, [1, 1]), 'the corner of an ellipse\'s box is outside it');
  const l = { type: 'path', anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false, fill: null, stroke: ink };
  assert.ok(hitShape(l, [5, 0.4])); assert.ok(!hitShape(l, [5, 2])); assert.ok(hitShape(l, [5, 2], 2), 'a wider reach for a finger');
  const tri = { type: 'path', anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }], closed: true, fill: grey, stroke: null }; assert.ok(hitShape(tri, [5, 3])); assert.ok(!hitShape(tri, [1, 8]));
});

test('the pencil keeps the shape of a stroke with a few smooth points', () => {
  const pts = []; for (let i = 0; i <= 200; i++) { const t = (i / 200) * Math.PI; pts.push([50 - 50 * Math.cos(t), -30 * Math.sin(t) + (i % 2 ? 0.05 : -0.05)]); }
  const kept = simplify(pts, 0.5); assert.ok(kept.length < 20 && kept.length > 3, `${kept.length} points`);
  const a = smoothStroke(pts, 0.5); assert.equal(a[0].ix, undefined, 'an open stroke has no handle before its start'); assert.equal(a.at(-1).ox, undefined);
  const b = pathBox(a, false); near(b.x0, 0, 0.1); near(b.x1, 100, 0.1); near(b.y0, -30, 1.5);
  for (const p of flatten(a, false, 8)) { const t = Math.acos(Math.max(-1, Math.min(1, (50 - p[0]) / 50))); assert.ok(Math.abs(p[1] + 30 * Math.sin(t)) < 1.6, 'the curve stays near the stroke'); }
});

test('text is measured in lines', () => {
  const m = (s) => s.length * 2; const t = textBox('Hello\nAlloy Draft', 4, m); assert.deepEqual(t.lines, ['Hello', 'Alloy Draft']); assert.equal(t.w, 22); assert.equal(t.h, 10);
});

test('shapes are added with a style, named, and refused when they could not be seen', () => {
  const { d, pg } = setup();
  let r = add(d, pg, { kind: 'rect', x: 0, y: 0, w: 20, h: 10, fill: grey, radius: 2 }); assert.equal(r.log[0], 'Rectangle 1 added'); const rect = r.doc.pages[0].nodes[0];
  assert.deepEqual([rect.type, rect.radius, rect.fill.color, rect.stroke], ['rect', 2, '#888888', null]);
  r = add(r.doc, pg, { kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 5, y: 5 }], stroke: ink }); assert.equal(r.doc.pages[0].nodes[1].name, 'Line 1');
  r = add(r.doc, pg, { kind: 'text', x: 0, y: 20, w: 30, h: 5, text: 'Section A-A\nscale 1:2', fill: { color: '#111111' } }); const t = r.doc.pages[0].nodes[2]; assert.equal(t.name, 'Section A-A'); near(t.size, 12 * 25.4 / 72);
  for (const [o, re] of [[{ kind: 'rect', w: 5, h: 5 }, /cannot be seen/], [{ kind: 'star', w: 5, h: 5 }, /rectangle, an ellipse/], [{ kind: 'rect', w: 5, h: 5, fill: { color: 'red' } }, /#rrggbb/],
    [{ kind: 'path', anchors: [{ x: 0, y: 0 }], stroke: ink }, /two points/], [{ kind: 'text', w: 5, h: 5, text: '  ', fill: grey }, /one letter/], [{ kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 1, y: 1 }], stroke: { ...ink, width: 0 } }, /stroke width/]])
    assert.match(tryAct(d, [{ op: 'add_shape', page: pg, ...o }]).error, re);
});

test('shapes move, size, group and duplicate with frames; a frame carries them', () => {
  let { d, pg } = setup(); d = act(d, [{ op: 'add_frame', page: pg, x: 0, y: 0, w: 100, h: 100 }]).doc; const f = d.pages[0].nodes[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, parent: f, kind: 'rect', x: 10, y: 10, w: 20, h: 20, fill: grey }, { op: 'add_shape', page: pg, parent: f, kind: 'path', anchors: [{ x: 40, y: 40, ox: 50, oy: 30 }, { x: 60, y: 40 }], stroke: ink }]).doc;
  const [rect, path] = d.pages[0].nodes[0].children;
  d = act(d, [{ op: 'move_nodes', page: pg, ids: [f], dx: 5, dy: 5 }]).doc; let [r2, p2] = d.pages[0].nodes[0].children;
  assert.deepEqual([r2.x, r2.y], [15, 15]); assert.deepEqual([p2.anchors[0].x, p2.anchors[0].ox, p2.anchors[1].y], [45, 55, 45], 'points and handles move together');
  d = act(d, [{ op: 'set_box', page: pg, id: rect.id, x: 15, y: 15, w: 40, h: 10 }]).doc; r2 = find(d.pages[0], rect.id).node; assert.deepEqual([r2.w, r2.h], [40, 10]);
  const pb = boxOf(find(d.pages[0], path.id).node); d = act(d, [{ op: 'set_box', page: pg, id: path.id, x: pb.x0, y: pb.y0, w: (pb.x1 - pb.x0) * 2, h: pb.y1 - pb.y0 }]).doc;
  near(find(d.pages[0], path.id).node.anchors[1].x, pb.x0 + (65 - pb.x0) * 2, 1e-9);
  d = act(d, [{ op: 'group_nodes', page: pg, ids: [rect.id, path.id] }]).doc; const g = d.pages[0].nodes[0].children[0]; const gb = boxOf(g);
  d = act(d, [{ op: 'set_box', page: pg, id: g.id, x: gb.x0, y: gb.y0, w: (gb.x1 - gb.x0) / 2, h: (gb.y1 - gb.y0) / 2 }]).doc; near(find(d.pages[0], rect.id).node.w, 20, 1e-9, 'a group scales its shapes');
  d = act(d, [{ op: 'duplicate_nodes', page: pg, ids: [g.id], dx: 3, dy: 0 }]).doc; const [g1, g2] = d.pages[0].nodes[0].children;
  near(boxOf(g2).x0, boxOf(g1).x0 + 3); assert.notEqual(g2.children[1].anchors, g1.children[1].anchors, 'a copy has its own points');
});

test('style, points and text change by op; text keeps a colour; a locked shape refuses', () => {
  let { d, pg } = setup(); d = add(d, pg, { kind: 'ellipse', x: 0, y: 0, w: 10, h: 10, fill: grey }).doc; const e = d.pages[0].nodes[0].id;
  let r = act(d, [{ op: 'set_style', page: pg, ids: [e], fill: null, stroke: { color: '#FF0000', width: 0.25, dash: [1, 1] } }]); assert.equal(r.log[0], 'Ellipse 1: no fill, stroke #ff0000, 0.25 mm'); d = r.doc;
  assert.deepEqual(d.pages[0].nodes[0].stroke.dash, [1, 1]);
  d = add(d, pg, { kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 5, y: 0 }], stroke: ink }).doc; const pth = d.pages[0].nodes[1].id;
  d = act(d, [{ op: 'set_path', page: pg, id: pth, anchors: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], closed: true }]).doc; assert.equal(d.pages[0].nodes[1].closed, true);
  d = add(d, pg, { kind: 'text', x: 0, y: 0, w: 10, h: 5, text: 'A', fill: { color: '#000000' } }).doc; const t = d.pages[0].nodes[2].id;
  assert.match(tryAct(d, [{ op: 'set_style', page: pg, ids: [t], fill: null }]).error, /Text needs a colour/);
  r = act(d, [{ op: 'set_text', page: pg, id: t, text: 'Plan view', size: 5, weight: 700, w: 30, h: 6.25 }]); assert.equal(r.log[0], 'Text changed to "Plan view"'); d = r.doc; assert.deepEqual([d.pages[0].nodes[2].weight, d.pages[0].nodes[2].w], [700, 30]);
  d = act(d, [{ op: 'lock_nodes', page: pg, ids: [e] }]).doc; assert.match(tryAct(d, [{ op: 'set_style', page: pg, ids: [e], fill: grey }]).error, /locked/);
});

test('a tap inside a page-level frame reaches the shape in it; the file keeps shapes and refuses a broken one', () => {
  let { d, pg } = setup(); d = act(d, [{ op: 'add_frame', page: pg, x: 0, y: 0, w: 100, h: 100, name: 'Sheet' }]).doc; const f = d.pages[0].nodes[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, parent: f, kind: 'rect', x: 10, y: 10, w: 20, h: 20, fill: grey }]).doc;
  assert.equal(hitTest(d.pages[0], [15, 15]).type, 'rect'); assert.equal(hitTest(d.pages[0], [80, 80]).name, 'Sheet', 'empty space in the frame picks the frame');
  assert.equal(hitTest(d.pages[0], [15, 15], { scope: f }).type, 'rect');
  const back = fromFile(toFile(d)); assert.deepEqual(back, d);
  const broken = JSON.parse(toFile(d)); broken.pages[0].nodes[0].children[0].fill = { color: 'blue' }; assert.throws(() => fromFile(JSON.stringify(broken)), /damaged/);
});
