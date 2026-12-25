// Frames, groups and layers: picking, the marquee, smart guides, measuring and resizing, and the ops that change the tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile } from '../src/doc.js';
import { find, hitTest, marquee, boxOf, frameAt, isLocked, walk } from '../src/scene.js';
import { smartSnap, measure, resize, handlePoint, HANDLES, shift } from '../src/geom.js';
import { PRESET, PRESETS, landscape } from '../src/presets.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
function setup() {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_frame', page: pg, preset: 'a4', x: 0, y: 0 }, { op: 'add_frame', page: pg, x: 300, y: 0, w: 100, h: 50, name: 'Card' }]).doc;
  const [a4, card] = d.pages[0].nodes; return { d, pg, a4: a4.id, card: card.id, page: () => d.pages[0] };
}

test('presets are the real sizes: ISO A-series, US Letter, icons and screens at 96 px to the inch', () => {
  near(PRESET.a4.w, 210); near(PRESET.a4.h, 297); near(PRESET.a0.w * PRESET.a0.h, 999949); near(PRESET.letter.w, 215.9); near(PRESET.letter.h, 279.4);
  near(PRESET.icon24.w, 24 * 25.4 / 96); near(PRESET['ig-post'].w, 1080 * 25.4 / 96); assert.deepEqual([landscape(PRESET.a4).w, landscape(PRESET.a4).h], [297, 210]);
  assert.ok(PRESETS.every((g) => g.items.every((p) => p.w > 0 && p.h > 0)));
});

test('frames are added from a preset or a size, named, and refused without a size', () => {
  const { d, pg } = setup(); assert.deepEqual(d.pages[0].nodes.map((n) => [n.name, n.w, n.h, n.preset]), [['A4', 210, 297, 'a4'], ['Card', 100, 50, undefined]]);
  const r = act(d, [{ op: 'add_frame', page: pg, x: 0, y: 400, w: 10, h: 10 }]); assert.equal(r.doc.pages[0].nodes[2].name, 'Frame 1');
  for (const [o, re] of [[{ w: 0, h: 5 }, /above zero/], [{ preset: 'b9' }, /not a frame size/], [{ w: NaN, h: 1 }, /number/], [{}, /number/]]) assert.match(tryAct(d, [{ op: 'add_frame', page: pg, ...o }]).error, re);
});

test('a tap picks the topmost visible, unlocked layer; a marquee picks what it touches', () => {
  let { d, pg, a4, card } = setup(); const page = () => d.pages[0];
  assert.equal(hitTest(page(), [10, 10]).id, a4); assert.equal(hitTest(page(), [350, 25]).id, card); assert.equal(hitTest(page(), [250, 10]), null);
  d = act(d, [{ op: 'add_frame', page: pg, x: 5, y: 5, w: 20, h: 20, name: 'Top' }]).doc; assert.equal(hitTest(page(), [10, 10]).name, 'Top');
  const top = page().nodes[2].id; d = act(d, [{ op: 'show_nodes', page: pg, ids: [top], hidden: true }]).doc; assert.equal(hitTest(page(), [10, 10]).id, a4, 'hidden layers are not picked');
  d = act(d, [{ op: 'lock_nodes', page: pg, ids: [a4] }]).doc; assert.equal(hitTest(page(), [10, 10]), null, 'locked layers are not picked on the canvas'); assert.equal(hitTest(page(), [10, 10], { locked: true }).id, a4);
  assert.deepEqual(marquee(page(), box(200, -10, 320, 10)).map((n) => n.id), [card], 'the marquee skips locked and hidden layers');
  assert.equal(hitTest(page(), [10, -5], { labels: [{ id: card, box: box(0, -8, 40, -2) }] }).id, card, 'a frame label picks its frame');
});

test('moving a frame moves what is in it and its own guides; a group moves its members', () => {
  let { d, pg, a4, card } = setup();
  d = act(d, [{ op: 'add_frame', page: pg, parent: a4, x: 10, y: 10, w: 50, h: 50, name: 'Inner' }, { op: 'add_guide', page: pg, axis: 'x', pos: 105, frame: a4 }, { op: 'add_guide', page: pg, axis: 'y', pos: 7 }]).doc;
  const r = act(d, [{ op: 'move_nodes', page: pg, ids: [a4], dx: 20, dy: -5 }]); assert.equal(r.log[0], 'A4 moved 20 mm right and 5 mm up'); d = r.doc;
  const inner = d.pages[0].nodes[0].children[0]; assert.deepEqual([inner.x, inner.y], [30, 5]); assert.deepEqual(d.pages[0].guides.map((g) => g.pos), [125, 7], 'the frame guide moves, the page guide stays');
  d = act(d, [{ op: 'move_nodes', page: pg, ids: [a4, inner.id], dx: 1, dy: 0 }]).doc; assert.equal(d.pages[0].nodes[0].children[0].x, 31, 'a frame and its child picked together move once');
  d = act(d, [{ op: 'group_nodes', page: pg, ids: [a4, card] }]).doc; const g = d.pages[0].nodes[0]; assert.equal(g.type, 'group'); assert.deepEqual(boxOf(g), box(21, -5, 400, 292));
  d = act(d, [{ op: 'move_nodes', page: pg, ids: [g.id], dx: -21, dy: 5 }]).doc; assert.deepEqual(boxOf(d.pages[0].nodes[0]), box(0, 0, 379, 297));
  d = act(d, [{ op: 'ungroup', page: pg, id: g.id }]).doc; assert.deepEqual(d.pages[0].nodes.map((n) => n.name), ['A4', 'Card'], 'ungrouping keeps the order');
});

test('a locked layer, or anything in a locked frame, refuses every change but showing, tagging and unlocking by a person', () => {
  let { d, pg, a4 } = setup(); d = act(d, [{ op: 'add_frame', page: pg, parent: a4, x: 10, y: 10, w: 5, h: 5, name: 'Inner' }, { op: 'lock_nodes', page: pg, ids: [a4] }]).doc;
  const inner = d.pages[0].nodes[0].children[0].id; assert.equal(isLocked(d.pages[0], inner), true);
  for (const op of [{ op: 'move_nodes', ids: [inner], dx: 1, dy: 0 }, { op: 'remove_nodes', ids: [a4] }, { op: 'set_box', id: a4, x: 0, y: 0, w: 1, h: 1 }, { op: 'rename_node', id: inner, name: 'x' }, { op: 'add_frame', parent: a4, w: 1, h: 1 }])
    assert.match(tryAct(d, [{ ...op, page: pg }]).error, /locked/, op.op);
  assert.equal(tryAct(d, [{ op: 'show_nodes', page: pg, ids: [a4], hidden: true }]).ok, true); assert.equal(tryAct(d, [{ op: 'tag_nodes', page: pg, ids: [a4], tag: 'blue' }]).ok, true);
  assert.equal(tryAct(d, [{ op: 'unlock_nodes', page: pg, ids: [a4] }], { kind: 'model', name: 'm', request: 'unlock' }).ok, false); assert.equal(tryAct(d, [{ op: 'unlock_nodes', page: pg, ids: [a4] }]).ok, true);
  assert.match(tryAct(d, [{ op: 'tag_nodes', page: pg, ids: [a4], tag: 'mauve' }]).error, /colour tag/);
});

test('resizing a group scales what is in it; resizing a frame does not', () => {
  let { d, pg, a4, card } = setup(); d = act(d, [{ op: 'add_frame', page: pg, parent: a4, x: 10, y: 10, w: 50, h: 50 }]).doc;
  let r = act(d, [{ op: 'set_box', page: pg, id: a4, x: 0, y: 0, w: 297, h: 210 }]); assert.deepEqual(r.doc.pages[0].nodes[0].children[0].w, 50);
  d = act(d, [{ op: 'add_guide', page: pg, axis: 'x', pos: 30, frame: a4 }]).doc;
  r = act(d, [{ op: 'set_box', page: pg, id: a4, x: 5, y: -2, w: 210, h: 297 }]); const kid = r.doc.pages[0].nodes[0].children[0];
  assert.deepEqual([kid.x, kid.y, kid.w], [15, 8, 50], 'moving a frame by its box carries what is in it'); assert.equal(r.doc.pages[0].guides.at(-1).pos, 35, 'and its guides');
  d = act(d, [{ op: 'group_nodes', page: pg, ids: [a4, card] }]).doc; const g = d.pages[0].nodes[0].id;
  r = act(d, [{ op: 'set_box', page: pg, id: g, x: 0, y: 0, w: 200, h: 148.5 }]); const [f1, f2] = r.doc.pages[0].nodes[0].children; assert.deepEqual([f1.w, f1.h, f2.x, f2.w], [105, 148.5, 150, 50]);
});

test('layers reorder, nest and refuse to go inside themselves', () => {
  let { d, pg, a4, card } = setup();
  d = act(d, [{ op: 'reorder_node', page: pg, id: card, parent: null, index: 0 }]).doc; assert.deepEqual(d.pages[0].nodes.map((n) => n.name), ['Card', 'A4']);
  d = act(d, [{ op: 'reorder_node', page: pg, id: card, parent: a4, index: 0 }]).doc; assert.equal(d.pages[0].nodes[0].children[0].id, card);
  assert.match(tryAct(d, [{ op: 'reorder_node', page: pg, id: a4, parent: card, index: 0 }]).error, /inside itself/); assert.match(tryAct(d, [{ op: 'reorder_node', page: pg, id: card, parent: null, index: 9 }]).error, /does not exist/);
});

test('duplicates get new ids all the way down and sit above the originals', () => {
  let { d, pg, a4 } = setup(); d = act(d, [{ op: 'add_frame', page: pg, parent: a4, x: 10, y: 10, w: 5, h: 5 }, { op: 'add_guide', page: pg, axis: 'x', pos: 50, frame: a4 }]).doc;
  d = act(d, [{ op: 'duplicate_nodes', page: pg, ids: [a4], dx: 250, dy: 0 }]).doc; const [orig, copy] = d.pages[0].nodes;
  assert.notEqual(copy.id, orig.id); assert.notEqual(copy.children[0].id, orig.children[0].id); assert.equal(copy.x, 250); assert.equal(copy.children[0].x, 260);
  const ids = [...walk(d.pages[0].nodes)].map(({ node }) => node.id); assert.equal(new Set(ids).size, ids.length); assert.deepEqual(d.pages[0].guides.map((g) => g.pos), [50, 300]);
});

test('removing a frame takes its guides with it; layout grids are checked', () => {
  let { d, pg, a4 } = setup(); d = act(d, [{ op: 'add_guide', page: pg, axis: 'x', pos: 50, frame: a4 }, { op: 'add_guide', page: pg, axis: 'x', pos: 9 }]).doc;
  let r = act(d, [{ op: 'set_layout_grids', page: pg, id: a4, grids: [{ kind: 'columns', count: 12, gutter: 5, margin: 10 }, { kind: 'square', size: 8 }] }]); assert.equal(r.log[0], 'A4: 12 columns and a 8 mm grid');
  for (const [g, re] of [[{ kind: 'columns', count: 0 }, /1 to 100/], [{ kind: 'diagonal' }, /columns, rows or square/], [{ kind: 'rows', count: 3, gutter: -1 }, /negative/], [{ kind: 'square', size: 0 }, /above zero/]]) assert.match(tryAct(d, [{ op: 'set_layout_grids', page: pg, id: a4, grids: [g] }]).error, re);
  d = act(r.doc, [{ op: 'remove_nodes', page: pg, ids: [a4] }]).doc; assert.deepEqual(d.pages[0].guides.map((g) => g.pos), [9]); assert.equal(d.pages[0].nodes.length, 1);
});

test('the file keeps frames, groups and grids and reads back the same; a broken layer is refused', () => {
  let { d, pg, a4, card } = setup(); d = act(d, [{ op: 'group_nodes', page: pg, ids: [a4, card] }, { op: 'set_layout_grids', page: pg, id: a4, grids: [{ kind: 'rows', count: 3, gutter: 2, margin: 0 }] }]).doc;
  const t = toFile(d); assert.equal(toFile(fromFile(t)), t);
  const bad = JSON.parse(t); bad.pages[0].nodes[0].children[0].w = null; assert.throws(() => fromFile(JSON.stringify(bad)), /has no size/);
  const older = JSON.parse(t); delete older.pages[0].nodes; assert.deepEqual(fromFile(JSON.stringify(older)).pages[0].nodes, [], 'an item-1 file opens with no layers');
});

test('smart guides line edges and middles up within the tolerance, guides win, the grid comes last', () => {
  const others = [box(0, 0, 100, 50)];
  let s = smartSnap(box(101.5, 60, 151.5, 80), others, { tol: 2 }); near(s.dx, -1.5); assert.equal(s.lines[0].axis, 'x'); near(s.lines[0].at, 100);
  s = smartSnap(box(24, 60, 74, 80), others, { tol: 2 }); near(s.dx, 1, 1e-9); // middles: 49 to 50
  s = smartSnap(box(103, 60, 153, 80), others, { tol: 2 }); assert.equal(s.dx, 0); assert.deepEqual(s.lines, []);
  s = smartSnap(box(101.5, 60, 151.5, 80), others, { tol: 2, guides: [{ axis: 'x', pos: 102 }] }); near(s.dx, 0.5, 1e-9);
  s = smartSnap(box(13, 63, 23, 73), [], { tol: 3, grid: 10 }); near(s.dx, -3); near(s.dy, -3);
});

test('equal gaps: a box between two others snaps to the middle and the two gaps are reported', () => {
  const s = smartSnap(box(61, 0, 81, 10), [box(0, 0, 40, 10), box(100, 0, 140, 10)], { tol: 3 });
  near(s.dx, -1); assert.equal(s.gaps.length, 1); near(s.gaps[0].size, 20); near(s.gaps[0].a[1] - s.gaps[0].a[0], s.gaps[0].b[1] - s.gaps[0].b[0]);
});

test('measuring gives the gaps between separate boxes and the margins of a box inside another', () => {
  let m = measure(box(0, 0, 10, 10), box(30, 5, 40, 20)); assert.equal(m.length, 1); assert.deepEqual([m[0].axis, m[0].size, m[0].at], ['x', 20, 7.5]);
  m = measure(box(0, 0, 10, 10), box(30, 40, 40, 50)); assert.deepEqual(m.map((q) => [q.axis, q.size]), [['x', 20], ['y', 30]]);
  m = measure(box(10, 20, 30, 40), box(0, 0, 100, 100)); assert.deepEqual(m.map((q) => q.size).sort((a, b) => a - b), [10, 20, 60, 70]);
});

test('resizing by each handle moves only that side, keeps proportions with Shift, works from the middle with Alt and flips instead of inverting', () => {
  const b = box(0, 0, 100, 50);
  assert.deepEqual(resize(b, 'e', [120, 999]), box(0, 0, 120, 50)); assert.deepEqual(resize(b, 'n', [999, -10]), box(0, -10, 100, 50)); assert.deepEqual(resize(b, 'sw', [-10, 60]), box(-10, 0, 100, 60));
  const r = resize(b, 'se', [200, 60], { ratio: true }); near((r.x1 - r.x0) / (r.y1 - r.y0), 2); near(r.x1 - r.x0, 200);
  assert.deepEqual(resize(b, 'e', [60, 0], { centre: true }), box(40, 0, 60, 50));
  assert.deepEqual(resize(b, 'e', [-20, 0]), box(-20, 0, 0, 50), 'past the far side it flips'); const tiny = resize(b, 'e', [0, 0]); assert.ok(tiny.x1 - tiny.x0 > 0);
  for (const h of HANDLES) { const [x, y] = handlePoint(b, h); assert.deepEqual(resize(b, h, [x, y]), b, `${h} at its own place changes nothing`); }
  assert.deepEqual(shift(b, 5, -5), box(5, -5, 105, 45));
});

test('a new frame drawn inside a frame goes into it', () => {
  const { d, a4 } = setup(); assert.equal(frameAt(d.pages[0], [10, 10]).id, a4); assert.equal(frameAt(d.pages[0], [250, 10]), null);
  assert.equal(find(d.pages[0], a4).parent, null);
});
