// What stands outdoors: how thick a wall is by where it comes to stand, doors over a drop, and levels no stair comes up to.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, OpError } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { stairUp } from '../src/nudge.js';
import { make } from './helpers.mjs'; import { openPage } from './page.mjs';
const run = (d, ...o) => applyOps(d, o, { actor: 'user' }).doc, box = (x, y, w, d, more = {}) => ({ op: 'add_walls', closed: true, pts: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], ...more }), quiet = { cfg: { sound: false } };
const walls = (t) => t.B.S.model.levels[0].walls, areas = (t) => t.B.S.model.levels[0].rooms.map((r) => Number(r.area.toFixed(3))).sort((a, b) => b - a), draw = (t, ...sizes) => { for (const s of sizes) { t.key('r'); t.type(s); t.key('Enter'); } }, note = (t) => (t.$('#note').hidden ? '' : t.$('#note').querySelector('span').textContent);
const sound = (t, outer) => { for (const w of walls(t)) if (w.outer.length) assert.ok(Math.abs(w.t - outer) < 0.1, `${w.id} is ${w.t}`); assert.deepEqual(t.errors, []); };

test('room after room has outside walls of the full thickness, and every room its typed size', async () => {
  const t = await openPage({ saved: quiet }); draw(t, '6x4', '4x4', '3x3', '3x5'); assert.deepEqual(areas(t), [24, 16, 15, 9]); sound(t, 230); assert.deepEqual(new Set(walls(t).filter((w) => w.outer.length && w.a[1] === w.b[1] && w.a[1] < 0).map((w) => w.a[1])), new Set([-115]), 'the front is one line');
  const f = await openPage({ saved: quiet }); f.B.commit([{ op: 'set_project', units: 'ft' }]); draw(f, '24x16', `12'6"x10'`); sound(f, 203.2); assert.deepEqual(areas(f).map((v) => Math.round(v * 10.7639)), [384, 125]);
});
test('by mouse too; only what ends up between rooms is thin, and a thickness set by hand rules', async () => {
  const t = await openPage({ saved: quiet }); t.B.togglePlan(true); t.key('r'); t.drag(t.at(0, 0), t.at(8000, 4000)); t.key('r'); t.drag(t.at(8000, 0), t.at(12000, 4000)); sound(t, 230); assert.equal(walls(t).length, 7);
  t.key('w'); for (const p of [[4000, -115], [4000, 4115]]) { t.pointer('pointermove', t.at(...p)); t.pointer('pointerdown', t.at(...p)); t.pointer('pointerup', t.at(...p)); } t.key('Escape'); t.key('Escape'); const w = walls(t).at(-1); assert.deepEqual([w.t, w.outer.length], [115, 0], 'a wall drawn across a room divides it'); assert.equal(t.B.S.model.levels[0].rooms.length, 3);
  t.key('w'); for (const p of [[0, 4115], [0, 7000], [3000, 7000], [3000, 4115]]) { t.pointer('pointermove', t.at(...p)); t.pointer('pointerdown', t.at(...p)); t.pointer('pointerup', t.at(...p)); } t.key('Escape'); t.key('Escape'); assert.deepEqual(walls(t).slice(-3).map((x) => x.t), [230, 230, 230], 'and a chain drawn outdoors is outside walls');
  t.key('r'); const i = t.$('#opts input'); assert.equal(i.value, ''); assert.equal(i.placeholder, 'auto'); t.fill(i, '0.15'); t.win.document.activeElement.blur(); t.type('4x4'); t.key('Enter'); assert.ok(walls(t).slice(-3).every((x) => x.t === 150)); assert.deepEqual(t.errors, []);
});
test('add_walls takes one thickness, or one for each side', () => {
  const d = run(emptyDoc(), box(0, 0, 4000, 3000, { t: [230, 115, 230, 300] })); assert.deepEqual(d.elements.map((e) => e.t), [230, 115, 230, 300]); assert.throws(() => run(emptyDoc(), box(0, 0, 4000, 3000, { t: [230, 115] })), (e) => e instanceof OpError && /one for each side/.test(e.message));
});
test('a room copied beside itself is closed by outside walls where its copy stands outdoors', async () => {
  const t = await openPage({ saved: quiet }); t.B.commit([box(0, 0, 4000, 3000), { op: 'add_walls', pts: [[4000, 0], [8000, 0], [8000, 3000], [4000, 3000]] }, box(8000, 0, 4000, 3000), { op: 'set', id: 'w2', set: { t: 115 } }, box(4000, -3000, 4000, 3000), { op: 'set', id: 'w5', set: { t: 115 } }]);
  const lv = t.B.S.model.levels[0], room = lv.rooms.find((r) => Math.abs(r.at[0] - 6000) < 500 && r.at[1] > 0), had = new Set(walls(t).map((w) => w.id)); t.B.on.actions.run(t.B.on.actions.get('roomcopy'), { kind: 'room', room, lv }); const more = walls(t).filter((w) => !had.has(w.id)); assert.ok(more.length >= 3); assert.ok(more.every((w) => !w.outer.length || w.t === 230), more.map((w) => `${w.id} ${w.t}`).join()); assert.deepEqual(t.errors, []);
});
const front = [box(0, 0, 9000, 7000), { op: 'add', type: 'door', wall: 'w1', at: 2000 }, { op: 'add', type: 'window', wall: 'w1', at: 5000 }, { op: 'add', type: 'slab' }];
test('a level copied on top: the front door is asked about, and one left there is in the notes', async () => {
  const up = async (answer) => { const t = await openPage({ saved: quiet }); t.B.commit(front); t.button('+ Level', '#levels').click(); t.$$('.menu button')[0].click(); assert.match(t.$('#dlg').textContent, /Leave out door 1\?.*3\.00 above the ground, where it leads nowhere/); t.button(answer, '#dlg').click(); assert.deepEqual(t.errors, []); return t.B.S; };
  const out = await up('Leave it out'); assert.deepEqual(out.doc.elements.filter((e) => e.type === 'door').length, 1); assert.equal(out.doc.elements.filter((e) => e.type === 'window').length, 2); assert.deepEqual(out.model.notes, []); const both = await up('Copy it too'); assert.deepEqual(both.model.notes, ['d2 leads outside, 3000 mm up']);
  const d = run(run(emptyDoc(), ...front), { op: 'copy_level', from: 'L0' }); assert.deepEqual(make(run(d, { op: 'add', type: 'slab', level: 'L1', pts: [[500, -2000], [4000, -2000], [4000, 100], [500, 100]] })).model.notes, [], 'a balcony in front of it is a way out'); for (const s of ['house', 'studio']) assert.deepEqual(make(sample(s)).model.notes, []);
  const c = make(run(emptyDoc(), ...front, { op: 'add', type: 'stair', at: [3000, 3000] })).model; assert.deepEqual(stairUp({ model: c, ids: ['t1'] }).choices[0].ops[0].skip, ['d1']);
});
test('a stair that stays behind is said, and a level without a way up is in the notes', async () => {
  const t = await openPage({ saved: quiet }); t.B.commit([box(0, 0, 9000, 7000), { op: 'add', type: 'slab' }, { op: 'add', type: 'stair', at: [3000, 2000], kind: 'dogleg' }]); const up = () => { t.button('+ Level', '#levels').click(); t.$$('.menu button')[0].click(); }; up(); assert.equal(note(t), 'The stair of Ground is not copied: nothing is above First yet'); assert.deepEqual(t.B.S.model.notes, []);
  up(); assert.deepEqual(t.B.S.model.notes, ['No stair leads up to Second']); up(); assert.deepEqual(t.B.S.model.notes, ['No stair leads up to Second and Level 3']); assert.deepEqual(make(run(emptyDoc(), box(0, 0, 9000, 7000), { op: 'copy_level', from: 'L0', floor: true })).model.notes, [], 'a building without any stair is not nagged'); assert.deepEqual(t.errors, []);
});
