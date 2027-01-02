// The drawing changes only through ops: each is checked, all or nothing, logged in a sentence, undoable, and locks hold for every
// actor. The file is stable JSON with one guide per line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile, GRID_DEFAULT } from '../src/doc.js';
import { createHistory } from '../../packages/doc/src/index.js';

const fresh = () => { const d = newDoc(); return { d, pg: d.pages[0].id }; };

test('a new drawing is in millimetres with a 10 mm grid and one page', () => {
  const { d } = fresh(); assert.equal(d.units, 'mm'); assert.deepEqual(d.grid, { ...GRID_DEFAULT }); assert.equal(d.pages.length, 1); assert.deepEqual(d.pages[0].guides, []);
});

test('guides are added, moved, locked and removed by ops, each with a sentence', () => {
  let { d, pg } = fresh();
  let r = act(d, [{ op: 'add_guide', page: pg, axis: 'x', pos: 12.5 }, { op: 'add_guide', page: pg, axis: 'y', pos: -4 }]);
  assert.deepEqual(r.log, ['Vertical guide added at x = 12.5 mm', 'Horizontal guide added at y = -4 mm']); d = r.doc;
  const [gx, gy] = d.pages[0].guides; assert.match(gx.id, /^g_/); assert.notEqual(gx.id, gy.id);
  r = act(d, [{ op: 'move_guide', id: gx.id, pos: 20 }]); assert.equal(r.doc.pages[0].guides[0].pos, 20); d = r.doc;
  d = act(d, [{ op: 'lock_guide', id: gx.id }]).doc; assert.equal(d.pages[0].guides[0].locked, true);
  d = act(d, [{ op: 'remove_guide', id: gy.id }]).doc; assert.equal(d.pages[0].guides.length, 1);
  assert.equal(r.steps[0].by.kind, 'person');
});

test('a locked guide cannot be moved or removed by anyone, and only a person unlocks it', () => {
  let { d, pg } = fresh();
  d = act(d, [{ op: 'add_guide', page: pg, axis: 'x', pos: 10 }]).doc; const id = d.pages[0].guides[0].id;
  d = act(d, [{ op: 'lock_guide', id }]).doc;
  for (const actor of ['person', 'rules', { kind: 'model', name: 'm', request: 'move the guide' }]) {
    assert.throws(() => act(d, [{ op: 'move_guide', id, pos: 30 }], actor), /locked\. Unlock it first/);
    assert.throws(() => act(d, [{ op: 'remove_guide', id }], actor), /locked/);
  }
  assert.throws(() => act(d, [{ op: 'unlock_guide', id }], { kind: 'model', name: 'm', request: 'unlock it' }));
  assert.throws(() => act(d, [{ op: 'unlock_guide', id }], 'rules'));
  const u = act(d, [{ op: 'unlock_guide', id }], 'person').doc; assert.equal(u.pages[0].guides[0].locked, undefined);
  const cleared = act(act(d, [{ op: 'add_guide', page: pg, axis: 'y', pos: 3 }]).doc, [{ op: 'clear_guides', page: pg }]);
  assert.deepEqual(cleared.doc.pages[0].guides.map((g) => g.id), [id], 'clearing keeps the locked guide'); assert.match(cleared.log[0], /1 locked kept/);
});

test('ops are all or nothing: one bad step leaves the drawing as it was', () => {
  const { d, pg } = fresh(), before = JSON.stringify(d);
  const r = tryAct(d, [{ op: 'add_guide', page: pg, axis: 'x', pos: 1 }, { op: 'add_guide', page: pg, axis: 'z', pos: 1 }]);
  assert.equal(r.ok, false); assert.equal(r.index, 1); assert.match(r.error, /down \(x\) or across \(y\)/); assert.equal(JSON.stringify(d), before);
});

test('bad values are refused in words: positions, units, grid sizes and pages', () => {
  const { d, pg } = fresh(), no = (ops, re) => { const r = tryAct(d, ops); assert.equal(r.ok, false, JSON.stringify(ops)); assert.match(r.error, re); };
  no([{ op: 'add_guide', page: pg, axis: 'x', pos: NaN }], /number/); no([{ op: 'add_guide', page: pg, axis: 'x', pos: '12' }], /number/);
  no([{ op: 'add_guide', page: pg, axis: 'x', pos: 2e6 }], /too large: 1 km at most/); no([{ op: 'add_guide', page: 'pg_nope', axis: 'x', pos: 1 }], /page is not/);
  no([{ op: 'set_units', units: 'yd' }], /not a unit/); no([{ op: 'set_grid', size: 0 }], /more than zero/); no([{ op: 'set_grid', size: -5 }], /more than zero/);
  no([{ op: 'set_grid', every: 0 }], /1 to 100/); no([{ op: 'set_grid' }], /Nothing to change/); no([{ op: 'set_grid', show: 'yes' }], /on or off/);
  no([{ op: 'remove_page', id: pg }], /at least one page/); no([{ op: 'move_guide', id: 'g_none', pos: 1 }], /not in this drawing/); no([{ op: 'paint', id: pg }], /./);
});

test('units and the grid change by ops; the sentences use the drawing unit', () => {
  let { d } = fresh();
  let r = act(d, [{ op: 'set_units', units: 'in' }, { op: 'set_grid', size: 25.4 / 4, every: 4, snap: false }]);
  assert.deepEqual(r.log, ['Units set to inches, the grid to 0.25 in', 'Grid: size 0.25 in, a major line every 4, snapping off']); d = r.doc;
  assert.equal(d.units, 'in'); assert.equal(d.grid.size, 6.35); assert.equal(d.grid.every, 4); assert.equal(d.grid.snap, false); assert.equal(d.grid.show, true);
});

test('pages are added after the current one, renamed and removed', () => {
  let { d, pg } = fresh();
  let r = act(d, [{ op: 'add_page', after: pg, name: 'Bezel' }]); d = r.doc; const p2 = r.steps[0].op.id;
  d = act(d, [{ op: 'add_page', after: pg }]).doc; assert.deepEqual(d.pages.map((p) => p.name), ['Page 1', 'Page 2', 'Bezel']);
  d = act(d, [{ op: 'rename_page', id: p2, name: 'Band' }]).doc; d = act(d, [{ op: 'remove_page', id: pg }]).doc; assert.deepEqual(d.pages.map((p) => p.name), ['Page 2', 'Band']);
});

test('undo and redo walk the history back and forth', () => {
  const H = createHistory(); let { d, pg } = fresh(); const d0 = d;
  const step = (ops) => { const r = act(d, ops); H.record(d, r.log.join('. ')); d = r.doc; };
  step([{ op: 'add_guide', page: pg, axis: 'x', pos: 5 }]); step([{ op: 'set_units', units: 'cm' }]);
  let e = H.undo(d); d = e.doc; assert.equal(d.units, 'mm'); assert.equal(e.label, 'Units set to centimetres');
  e = H.undo(d); d = e.doc; assert.equal(d, d0); assert.equal(H.canUndo(), false);
  e = H.redo(d); d = e.doc; assert.equal(d.pages[0].guides.length, 1);
});

test('the file is stable JSON with one guide per line, and reads back the same', () => {
  let { d, pg } = fresh(); for (const pos of [1, 2, 3]) d = act(d, [{ op: 'add_guide', page: pg, axis: 'x', pos }]).doc;
  const text = toFile(d); assert.equal(text, toFile(fromFile(text))); assert.equal(text.split('\n').filter((l) => /"axis":"x"/.test(l)).length, 3);
  assert.deepEqual(fromFile(text), JSON.parse(text));
});

test('a file that is not a drawing, or is damaged, or is newer, is refused in words', () => {
  assert.throws(() => fromFile('not json'), /not an Alloy Draft file/); assert.throws(() => fromFile('{"format":"alloy-plan","version":1}'), /not an Alloy Draft file/);
  assert.throws(() => fromFile('{"format":"alloy-draft","version":9,"pages":[]}'), /newer version of Alloy Draft/);
  assert.throws(() => fromFile('{"format":"alloy-draft","version":1,"units":"mm","pages":[]}'), /no pages/);
  assert.throws(() => fromFile('{"format":"alloy-draft","version":1,"units":"mm","pages":[{"id":"p","guides":[{"id":"g","axis":"q","pos":1}]}]}'), /guide g is not a guide/);
  const old = fromFile('{"format":"alloy-draft","version":1,"units":"pt","pages":[{"id":"p"}]}'); assert.deepEqual(old.grid, { ...GRID_DEFAULT }); assert.deepEqual(old.pages[0].guides, []);
});
