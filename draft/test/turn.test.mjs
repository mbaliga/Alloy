// Turning, mirroring, copying and pasting, and what becomes of the dimensions and constraints on what is turned, copied or cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { boxOf, find, walk } from '../src/scene.js';
import { pathBox } from '../src/shapes.js';
import { copyLayers, readClip, pasteShift } from '../src/clipboard.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 0.5, opacity: 1 };
function make(...shapes) { let d = newDoc(); const page = d.pages[0].id; d = act(d, shapes.map((s) => ({ op: 'add_shape', page, fill: grey, ...s }))).doc; return { d, page, ids: d.pages[0].nodes.map((n) => n.id) }; }
const box = { kind: 'rect', x: 20, y: 30, w: 40, h: 20 };

test('a quarter turn keeps a rectangle a rectangle, about its own middle; four of them bring it back', () => {
  const { d, page, ids } = make({ ...box, radius: 3 }); let t = d; t = act(t, [{ op: 'turn_nodes', page, ids, by: 90 }]).doc; const n = t.pages[0].nodes[0]; assert.deepEqual([n.type, n.x, n.y, n.w, n.h, n.radius], ['rect', 30, 20, 20, 40, 3]);
  for (let i = 0; i < 3; i++) t = act(t, [{ op: 'turn_nodes', page, ids, by: 90 }]).doc; const { x, y, w, h } = t.pages[0].nodes[0]; assert.deepEqual([x, y, w, h], [20, 30, 40, 20]);
});
test('any other angle makes a path of the same line; positive is counterclockwise, as on a drawing', () => {
  const { d, page, ids } = make(box), n = act(d, [{ op: 'turn_nodes', page, ids, by: 30 }]).doc.pages[0].nodes[0], b = pathBox(n.anchors, true), c = Math.cos(Math.PI / 6), s = 0.5; assert.equal(n.type, 'path'); assert.equal(n.closed, true); near(b.x1 - b.x0, 40 * c + 20 * s); near(b.y1 - b.y0, 40 * s + 20 * c); near((b.x0 + b.x1) / 2, 40);
  const l = make({ kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false, fill: null, stroke: ink }), m = act(l.d, [{ op: 'turn_nodes', page: l.page, ids: l.ids, by: 90, about: [0, 0] }]).doc.pages[0].nodes[0]; near(m.anchors[1].x, 0); near(m.anchors[1].y, -10, 1e-9);
});
test('a mirror swaps sides and curves; a frame turns by quarters only; text stays level; locks hold', () => {
  const { d, page, ids } = make({ kind: 'path', closed: true, anchors: [{ x: 0, y: 0, ox: 5, oy: 0 }, { x: 10, y: 10, ix: 10, iy: 5 }, { x: 0, y: 10 }] }); const m = act(d, [{ op: 'mirror_nodes', page, ids, axis: 'x' }]).doc.pages[0].nodes[0]; near(m.anchors[0].x, 10); near(m.anchors[0].ox, 5); near(m.anchors[1].x, 0);
  let f = act(d, [{ op: 'add_frame', page, x: 100, y: 0, w: 30, h: 10 }]).doc; const fid = f.pages[0].nodes[1].id; assert.match(tryAct(f, [{ op: 'turn_nodes', page, ids: [fid], by: 30 }]).error, /quarter turns only/); f = act(f, [{ op: 'turn_nodes', page, ids: [fid], by: -90 }]).doc; assert.deepEqual([f.pages[0].nodes[1].w, f.pages[0].nodes[1].h], [10, 30]);
  const t = make({ kind: 'text', x: 0, y: 0, w: 30, h: 5, text: 'Level', size: 4 }), r = act(t.d, [{ op: 'turn_nodes', page: t.page, ids: t.ids, by: 90 }]); assert.equal(r.doc.pages[0].nodes[0].w, 30); assert.match(r.log[0], /level/);
  const k = act(d, [{ op: 'lock_nodes', page, ids }]).doc; assert.match(tryAct(k, [{ op: 'mirror_nodes', page, ids, axis: 'y' }]).error, /locked/); assert.match(tryAct(d, [{ op: 'turn_nodes', page, ids, by: 360 }]).error, /angle/);
});
test('dimensions turn with what they measure', () => {
  let { d, page, ids } = make(box); d = act(d, [{ op: 'add_constraint', page, type: 'distance', refs: [`${ids[0]}:nw`, `${ids[0]}:ne`], axis: 'x' }]).doc; d = act(d, [{ op: 'turn_nodes', page, ids, by: 90 }]).doc; const c = d.pages[0].constraints[0], n = d.pages[0].nodes[0]; near(n.h, 40); near(c.value, 40); assert.equal(c.axis, 'y');
  d = act(d, [{ op: 'set_constraint', page, id: c.id, expr: '50' }]).doc; near(d.pages[0].nodes[0].h, 50); near(d.pages[0].nodes[0].w, 20);
});

test('duplicating and pasting take the dimensions between the copied layers along, and say which stay behind', () => {
  let { d, page, ids } = make(box, { ...box, x: 80 }, { ...box, x: 140 }); const [a, b, c] = ids; d = act(d, [{ op: 'add_constraint', page, type: 'distance', refs: [`${a}:ne`, `${b}:nw`], axis: 'x' }, { op: 'add_constraint', page, type: 'distance', refs: [`${b}:ne`, `${c}:nw`], axis: 'x' }]).doc;
  const r = act(d, [{ op: 'duplicate_nodes', page, ids: [a, b], dx: 0, dy: 100 }]), copies = [a, b].map((id) => find(r.doc.pages[0], r.steps[0].op.map[id]).node); assert.equal(r.doc.pages[0].constraints.length, 3); assert.match(r.log.join(' '), /constraint|dimension/i); assert.ok(copies.every((n) => r.doc.pages[0].constraints[2].refs.some((q) => q.startsWith(n.id)))); near(copies[0].y, 130);
  const clip = readClip(JSON.stringify(copyLayers(d, d.pages[0], [a, b]))); assert.equal(clip.constraints.length, 1); assert.equal(clip.cut, 1); const p = act(d, [{ op: 'add_page' }]).doc, to = p.pages[1].id, q = act(p, [{ op: 'paste_nodes', page: to, nodes: clip.nodes, constraints: clip.constraints, dx: 5, dy: 0 }]).doc.pages[1];
  assert.equal(q.nodes.length, 2); near(q.nodes[0].x, 25); assert.equal(q.constraints.length, 1); assert.ok(q.nodes.every((n) => !ids.includes(n.id)), 'new ids'); assert.equal(readClip('<svg/>'), null); assert.equal(readClip('{"format":"other"}'), null);
});
test('a pasted layer is checked like one from a file', () => {
  const { d, page } = make(box); assert.ok(tryAct(d, [{ op: 'paste_nodes', page, nodes: [{ id: 'x', type: 'rect', x: 0, y: 0, w: 1, h: 1, tag: '"><b>', fill: { color: 'red;}', opacity: 1 } }] }]).error); assert.ok(tryAct(d, [{ op: 'paste_nodes', page, nodes: [{ type: 'script' }] }]).error); assert.ok(tryAct(d, [{ op: 'paste_nodes', page, nodes: [] }]).error);
});
test('copies land a step beside the original, in place on another page, and in the middle of the view when out of sight', () => {
  const { d, page, ids } = make(box), c = copyLayers(d, d.pages[0], ids), view = { x0: 0, y0: 0, x1: 200, y1: 200 }, o = { doc: d.id, page, view, step: 10, times: 2 }; assert.deepEqual(pasteShift(c, o), { dx: 20, dy: 20 }); assert.deepEqual(pasteShift(c, { ...o, page: 'other' }), { dx: 0, dy: 0 }); assert.deepEqual(pasteShift(c, { ...o, times: 0, view: { x0: 1000, y0: 1000, x1: 1100, y1: 1100 } }), { dx: 1010, dy: 1010 });
});

test('points that go, round or are cut take the right dimensions with them', () => {
  let { d, page, ids } = make({ kind: 'path', closed: true, anchors: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }] }); const id = ids[0], spot = (doc, ref) => { const a = find(doc.pages[0], id).node.anchors[Number(ref.split(':')[1])]; return [a.x, a.y]; };
  d = act(d, [{ op: 'add_constraint', page, type: 'distance', refs: [`${id}:2`, `${id}:3`], axis: 'x' }]).doc; const was = d.pages[0].constraints[0].refs.map((r) => spot(d, r));
  const r = act(d, [{ op: 'fillet', page, id, index: 1, radius: 5 }]).doc, now = r.pages[0].constraints[0].refs.map((q) => spot(r, q)); assert.deepEqual(now, was, 'rounding another corner leaves the dimension on its own points');
  const cut = act(d, [{ op: 'set_path', page, id, closed: true, anchors: find(d.pages[0], id).node.anchors.filter((_, i) => i !== 0) }]).doc; assert.deepEqual(cut.pages[0].constraints[0].refs.map((q) => spot(cut, q)), was, 'taking a point out too');
  const gone = act(d, [{ op: 'set_path', page, id, closed: true, anchors: find(d.pages[0], id).node.anchors.filter((_, i) => i !== 2) }]); assert.equal((gone.doc.pages[0].constraints || []).length, 0, 'a dimension on the point that goes, goes'); assert.match(gone.log.join(' '), /taken off/);
});
test('a dimension grows a shape from its first point; typing the size again changes nothing', () => {
  let { d, page, ids } = make(box); d = act(d, [{ op: 'add_constraint', page, type: 'distance', refs: [`${ids[0]}:nw`, `${ids[0]}:ne`], axis: 'x' }]).doc; d = act(d, [{ op: 'set_constraint', page, id: d.pages[0].constraints[0].id, expr: '60' }]).doc; const n = d.pages[0].nodes[0]; near(n.x, 20); near(n.w, 60); near(n.y, 30); near(n.h, 20);
});
test('trimming a shape with holes cuts the outline that was tapped and keeps the others', () => {
  const sq = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }]; let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'import_nodes', page, name: 'plate', nodes: [{ kind: 'path', closed: true, anchors: sq(0, 0, 60), rings: [sq(20, 20, 20)], fill: grey, stroke: ink }] }]).doc; d = act(d, [{ op: 'ungroup', page, id: d.pages[0].nodes[0].id }, { op: 'add_shape', page, kind: 'path', closed: false, anchors: [{ x: 50, y: -10 }, { x: 50, y: 10 }], stroke: ink }, { op: 'add_shape', page, kind: 'path', closed: false, anchors: [{ x: 10, y: -10 }, { x: 10, y: 10 }], stroke: ink }]).doc;
  const id = d.pages[0].nodes[0].id, r = act(d, [{ op: 'trim', page, id, at: [30, 0] }]).doc, paths = [...walk(r.pages[0].nodes)].map(({ node }) => node).filter((n) => n.type === 'path'), hole = paths.filter((n) => { const b = pathBox(n.anchors, n.closed); return Math.abs(b.x0 - 20) < 1e-6 && Math.abs(b.x1 - 40) < 1e-6; }); assert.equal(hole.length, 1, 'the hole is still there'); assert.ok(paths.every((n) => !n.fill || n.closed), 'an open line has no fill');
  assert.deepEqual(boxOf(hole[0]), { x0: 20, y0: 20, x1: 40, y1: 40 }); assert.equal(toFile(fromFile(toFile(r))), toFile(r));
});
