// The drawing on this device and what can go wrong with keeping it (src/ui/keeping.js), with a made-up clock and store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWork, hasWork, shelfLabel, SOON, AT_LEAST } from '../src/ui/keeping.js';
import { newDoc, act } from '../src/doc.js';

function bench(saved = null) {
  let clock = 0, due = null, stamp = 1, seen = 1, text = 'one'; const shelf = [], states = [], st = { error: null, unread: false }, writes = [], room = { shelf: true };
  const keep = { state: st, load: async () => (st.unread ? null : saved === null ? null : { text: saved }), save: async (t) => { if (st.error) return false; saved = t; writes.push([clock, t]); return true; }, flush: async () => true, setAside: async () => room.aside !== false, exported: async (t) => { saved = t; }, shelf: { put: async (l, t) => { if (!room.shelf) return null; shelf.push(t); return { id: 'x', ...l }; } } };
  const tabs = { start() { seen = stamp; }, clear: () => seen === stamp, wrote() { seen = ++stamp; } };
  const work = createWork({ keep, tabs, read: (t) => { if (t === 'bad') throw new Error('It is damaged.'); return { t }; }, text: () => text, label: (t) => ({ name: t, info: '' }), onState: (s) => states.push(s), now: () => clock, setTimer: (f, ms) => { due = { f, at: clock + ms }; return due; }, clearTimer: () => { due = null; } });
  return { work, keep, tabs, shelf, states, writes, st, room, type(t) { text = t; work.changed(); }, other(t) { saved = t; stamp += 100; }, get saved() { return saved; }, async go(ms) { const end = clock + ms; while (due && due.at <= end) { clock = due.at; const f = due.f; due = null; await f(); } clock = end; } };
}

test('changes are saved soon after the last one, and during a long run of them every two seconds', async () => {
  const b = bench('zero'); await b.work.open(); b.type('a'); await b.go(SOON - 1); assert.equal(b.saved, 'zero'); await b.go(2); assert.equal(b.saved, 'a');
  for (let i = 0; i < 60; i++) { b.type('n' + i); await b.go(100); } assert.ok(b.writes.length >= 3, 'work that never pauses is saved all the same'); const gaps = b.writes.slice(1).map((w, i) => w[0] - b.writes[i][0]); assert.ok(Math.max(...gaps) <= AT_LEAST + 200, gaps.join()); assert.equal(b.work.state, '');
});
test('nothing is saved while the kept drawing is not read; mine goes to the shelf before the old one opens', async () => {
  const b = bench('old'); b.st.unread = true; const got = await b.work.open(); assert.deepEqual([got.doc, got.why, b.work.state], [null, 'unread', 'unread']); b.type('mine'); await b.go(5000); await b.work.flush(); assert.equal(b.saved, 'old'); assert.equal((await b.work.again()).why, 'unread');
  b.st.unread = false; b.room.shelf = false; assert.equal((await b.work.again({ mine: () => 'mine' })).why, 'room'); assert.equal(b.work.hold, 'unread'); b.room.shelf = true; const r = await b.work.again({ mine: () => 'mine' }); assert.deepEqual([r.doc.t, b.shelf, b.work.state, b.saved], ['old', ['mine'], '', 'old']);
});
test('a drawing that cannot be opened is put away whole, or nothing is saved over it', async () => {
  const b = bench('bad'), got = await b.work.open(); assert.deepEqual([got.why, got.words, b.shelf, b.work.state], ['damaged', 'It is damaged.', ['bad'], '']);
  const c = bench('bad'); c.room.shelf = false; c.room.aside = false; await c.work.open(); assert.equal(c.work.state, 'damaged'); c.type('new'); await c.go(5000); assert.equal(c.saved, 'bad'); await c.work.release(); assert.equal(c.saved, 'new'); assert.equal(c.work.state, '');
});
test('a save that fails is a state until one works, and is tried again with the next change', async () => {
  const b = bench('zero'); await b.work.open(); b.st.error = 'quota'; b.type('a'); await b.go(1000); assert.equal(b.work.state, 'quota'); assert.equal(b.work.dirty, true); b.st.error = null; b.type('b'); await b.go(1000); assert.deepEqual([b.work.state, b.saved, b.work.dirty], ['', 'b', false]); assert.deepEqual(b.states, ['quota', '']);
});
test('after another window has saved nothing is saved here until one of the two is chosen, and the other is kept', async () => {
  for (const how of ['takeOver', 'giveWay']) {
    const b = bench('zero'); await b.work.open(); b.other('theirs'); b.type('mine'); await b.go(3000); assert.deepEqual([b.saved, b.work.state], ['theirs', 'behind']); b.room.shelf = false; assert.equal(how === 'takeOver' ? await b.work.takeOver() : (await b.work.giveWay('mine')).room, false); assert.deepEqual([b.saved, b.work.state], ['theirs', 'behind'], 'no room: nothing happens'); b.room.shelf = true;
    if (how === 'takeOver') { assert.equal(await b.work.takeOver(), true); assert.deepEqual([b.saved, b.shelf, b.work.state], ['mine', ['theirs'], '']); } else { assert.equal((await b.work.giveWay('mine')).doc.t, 'theirs'); assert.deepEqual([b.saved, b.shelf, b.work.state], ['theirs', ['mine'], '']); }
  }
});
test('another window that saves while this one is writing is noticed', async () => {
  const b = bench('zero'); await b.work.open(); const save = b.keep.save; b.keep.save = async (t) => { const ok = await save(t); b.other('theirs'); return ok; }; b.type('mine'); await b.go(1000); assert.equal(b.work.state, 'behind'); assert.equal(b.work.dirty, true);
});
test('work on its way to the disk is not yet saved: another window heard of meanwhile does not make it disappear', async () => {
  const b = bench('zero'); await b.work.open(); const save = b.keep.save; let dirty = null; b.keep.save = async (t, o) => { assert.equal(o.mine, true); dirty = b.work.dirty; b.other('theirs'); assert.equal(b.work.behind(), true); void save; void t; return 'other'; }; b.type('mine'); await b.go(1000);
  assert.deepEqual([dirty, b.work.dirty, b.work.state, b.saved], [true, true, 'behind', 'theirs']);
});
test('a saved copy counts as kept only where this window may save', async () => {
  const b = bench('zero'); await b.work.open(); b.other('theirs'); await b.work.exported('mine'); assert.equal(b.saved, 'theirs');
  const c = bench('zero'); await c.work.open(); c.keep.exported = async () => 'other'; await c.work.exported('mine'); assert.equal(c.work.state, 'behind', 'and one that saved a moment ago is noticed');
});
test('what a person would miss, and what it is called in the list', () => {
  let d = newDoc(); assert.equal(hasWork(d), false); assert.equal(hasWork({ ...d, name: 'Plan' }), true); d = act(d, [{ op: 'add_guide', page: d.pages[0].id, axis: 'x', pos: 5 }]).doc; assert.equal(hasWork(d), true);
  assert.deepEqual(shelfLabel(JSON.stringify({ name: 'Box', pages: [{ nodes: [1, 2] }, { nodes: [] }] }), (n) => n.length), { name: 'Box', info: '2 layers, 2 pages' }); assert.match(shelfLabel('{', () => 0).name, /could not be read/);
});
