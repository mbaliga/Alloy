// Two branches of one building come together: walls still meet, openings stand where they were drawn, and what opens is said.
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps, emptyDoc, OpError } from '../src/doc.js'; import { buildHistory as app } from '../src/history.js'; import { closedSpaces } from '../src/together.js'; import { settleNames } from '../src/names.js'; import { sample } from '../src/samples.js'; import { make } from './helpers.mjs';
import { Session } from '../../packages/history/src/session.js'; import { memoryStore } from '../../packages/history/src/store.js';
const run = (d, ...o) => applyOps(d, o, { actor: 'user' }).doc, sq = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]], base = (...o) => run(emptyDoc(), { op: 'add_walls', closed: true, pts: sq(0, 0, 10000, 8000) }, ...o), P = (id, face, by) => ({ op: 'push', id, face, by }), W = (a, b, more = {}) => ({ op: 'add', type: 'wall', a, b, t: 115, ...more });
/** What comes out when `theirs` was done on a branch and `ours` on the main line: { d, el(id), asked, notes, wrong, rooms }. pick: whose answer to every question. */
async function together(b, theirs, ours, pick = 'ours') {
  const h = { doc: { ...b, assets: {} } }; h.s = new Session({ app, store: memoryStore(), host: { get: () => h.doc, set: (d) => { h.doc = d; }, show() {}, changed() {} } }); const go = (ops) => { for (const o of ops) { const { assets, ...d } = h.doc, r = applyOps(d, [o], { actor: 'user' }); settleNames(make(r.doc).model); h.doc = { ...r.doc, assets }; h.s.step(r.log); } };
  await h.s.open(); await h.s.start('b'); go(theirs); await h.s.go('refs/heads/main'); go(ours); let p = await h.s.weigh('refs/heads/b'); const asked = p.clashes; if (asked.length) p = await h.s.weigh('refs/heads/b', Object.fromEntries(asked.map((c) => [c.key, pick]))); if (!p.design) return null;
  const { assets, ...d } = p.design, m = make(d).model; return { d, el: (id) => d.elements.find((e) => e.id === id), asked, notes: p.notes, wrong: p.wrong, m, rooms: Object.fromEntries(m.levels.flatMap((l) => l.rooms.map((r) => [r.name, Math.round(r.area * 10) / 10]))) };
}
const calm = (r) => assert.deepEqual([r.asked, r.notes, r.wrong, r.m.notes], [[], [], null, []]);

test('two pushed walls that share a corner meet where both pushes lead, with no question', async () => {
  const r = await together(base(), [P('w2', 'right', 600)], [P('w1', 'right', 900)]); calm(r); assert.deepEqual([r.el('w1').b, r.el('w2').a, r.el('w2').b, r.el('w4').b], [[10600, -900], [10600, -900], [10600, 8000], [0, -900]]);
  const skew = run(emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [10000, 0], [12000, 8000], [0, 8000]] }), a = [P('w2', 'right', 500)], b = [P('w3', 'right', 700), P('w1', 'right', 300)], q = await together(skew, a, b), one = run(skew, ...a, ...b); calm(q); for (const e of one.elements) for (const k of ['a', 'b']) assert.ok(Math.hypot(q.el(e.id)[k][0] - e[k][0], q.el(e.id)[k][1] - e[k][1]) < 0.5, `${e.id} ${k}: as when one person does both`);
});
test('one wall pushed two ways is one question, and either answer leaves a whole house', async () => {
  for (const [pick, x] of [['ours', 10300], ['theirs', 10600]]) { const r = await together(base(), [P('w2', 'right', 600)], [P('w2', 'right', 300)], pick); assert.equal(r.asked.length, 1); assert.deepEqual([r.asked[0].text, r.asked[0].ours, r.asked[0].theirs], ['Where w1, w2 and w3 end', 'Moved 0.30 m to the right', 'Moved 0.60 m to the right']); assert.deepEqual([r.el('w1').b, r.el('w2').a, r.el('w2').b, r.el('w3').a], [[x, 0], [x, 0], [x, 8000], [x, 8000]]); assert.equal(r.m.levels[0].rooms.length, 1); }
});
test('a partition drawn on one side reaches the wall the other side pushed out, and both rooms keep their names', async () => {
  const r = await together(base(), [P('w2', 'right', 600)], [W([0, 4000], [10000, 4000]), { op: 'name_room', at: [5000, 2000], name: 'Living' }, { op: 'name_room', at: [5000, 6000], name: 'Bed' }]); calm(r); assert.deepEqual(r.el('w5').b, [10600, 4000]); assert.deepEqual(Object.keys(r.rooms).sort(), ['Bed', 'Living']);
  const t = await together(base(W([5000, 0], [5000, 8000])), [P('w5', 'left', 800)], [W([5000, 4000], [10000, 4000])]); calm(t); assert.deepEqual(t.el('w6').a, [4200, 4000]); assert.equal(t.m.levels[0].rooms.length, 3);
  const on = await together(base(), [P('w1', 'right', 900)], [{ op: 'add_walls', pts: [[10000, 0], [14000, 0], [14000, 8000], [10000, 8000]] }]); calm(on); assert.deepEqual([on.el('w5').a, on.el('w5').b, on.el('w6').a], [[10000, -900], [14000, -900], [14000, -900]], 'a wall that runs on from a pushed one goes with it');
  const n = await together(base(), [W([3000, 0], [3000, 8000])], [P('w1', 'right', 500), P('w3', 'right', 700)]); calm(n); assert.deepEqual([n.el('w5').a, n.el('w5').b], [[3000, -500], [3000, 8700]], 'the other way round too');
});
test('a window stays where it was drawn when the other side makes its wall longer at the start', async () => {
  const push = [P('w4', 'right', 1500)], at = (r, id) => r.el(r.el(id).wall).a[0] + r.el(id).at; let r = await together(base(), push, [{ op: 'add', type: 'window', wall: 'w1', at: 2000, w: 1200 }]); calm(r); assert.equal(at(r, 'n1'), 2000);
  const has = base({ op: 'add', type: 'window', wall: 'w1', at: 5000, w: 1200 }); r = await together(has, push, [{ op: 'set', id: 'n1', set: { at: 7000 } }]); calm(r); assert.equal(at(r, 'n1'), 7000, 'one of them moved it, the other did not'); r = await together(has, [...push, { op: 'set', id: 'n1', set: { at: 3500 } }], [{ op: 'set', id: 'n1', set: { at: 7000 } }], 'theirs'); assert.equal(r.asked.length, 1); assert.equal(at(r, 'n1'), 2000);
});
test('what is built on a house the other side moved goes along', async () => {
  const r = await together(base(), [{ op: 'move', ids: ['w1', 'w2', 'w3', 'w4'], by: [1000, 500] }], [P('w2', 'right', 600), W([5000, 0], [5000, 8000]), { op: 'add', type: 'window', wall: 'w1', at: 2000, w: 1200 }, { op: 'add', type: 'column', at: [3000, 3000] }]); calm(r); assert.deepEqual([r.el('w1').a, r.el('w1').b, r.el('w5').a, r.el('w5').b, r.el('n1').at, r.el('c1').at], [[1000, 500], [11600, 500], [6000, 500], [6000, 8500], 2000, [4000, 3500]]);
});
test('a room that opens when two branches come together is named, with the wall that no longer meets another', async () => {
  const r = await together(base(), [{ op: 'remove', id: 'w3' }], [W([5000, 0], [5000, 8000]), { op: 'name_room', at: [2000, 4000], name: 'Study' }]); assert.ok(r.notes.some((n) => n === 'Wall 5 no longer meets Wall 3, which is gone'), r.notes.join('\n')); assert.ok(r.notes.some((n) => n === 'Study on Ground is no longer closed all round')); assert.ok(r.notes.some((n) => /^Ground has 0 closed spaces where the two together should have 1/.test(n)));
});
test('two floors or two roofs added to one level are one question each, and what is on the roof stays on it', async () => {
  const S = { op: 'add', type: 'slab' }, R = (kind) => ({ op: 'add', type: 'roof', kind }), dorm = { op: 'add', type: 'dormer', roof: 'r1', at: [2000, 4000], h: 900 };
  for (const [pick, kind, t] of [['ours', 'hip', 200], ['theirs', 'gable', 150]]) { const r = await together(base(), [S, R('gable')], [{ ...S, t: 200 }, R('hip')], pick); assert.deepEqual(r.asked.map((c) => [c.text, c.ours, c.theirs]), [['The floor on Ground: both added one, and only one can stay', '0.20 m thick', '0.15 m thick'], ['The roof on Ground: both added one, and only one can stay', 'Hip, 25°', 'Gable, 25°']]); assert.deepEqual(r.d.elements.filter((e) => ['slab', 'roof'].includes(e.type)).map((e) => e.kind || e.t), [t, kind]); }
  const same = await together(base(), [S, R('gable'), dorm], [S, R('gable')]); assert.deepEqual(same.asked, []); assert.equal(same.d.elements.filter((e) => e.type === 'roof').length, 1); assert.equal(same.el('y1').roof, 'r1'); const apart = await together(base(), [{ ...S, pts: sq(0, 0, 3000, 3000) }], [{ ...S, pts: sq(5000, 5000, 8000, 8000) }]); assert.equal(apart.d.elements.filter((e) => e.type === 'slab').length, 2, 'two floors in two places are two floors');
});
test('two people partition the sample house: nobody is asked about the walls round a room', async () => {
  const r = await together(sample('house'), [{ op: 'add', type: 'wall', level: 'L0', a: [0, 1500], b: [1200, 1500], t: 115 }], [P('w1', 'right', 300)]); assert.deepEqual([r.asked, r.wrong], [[], null]);
  const q = await together(base({ op: 'name_room', at: [5000, 4000], name: 'Hall' }), [W([3000, 0], [3000, 8000])], [W([7000, 0], [7000, 8000])]); calm(q); assert.equal(Object.keys(q.rooms).length, 3); assert.ok('Hall' in q.rooms);
});
test('closed spaces are counted from the lines of the walls alone', () => {
  for (const s of ['house', 'studio']) { const d = sample(s), m = make(d).model; for (const l of m.levels) assert.equal(closedSpaces(d, l.id), l.rooms.length, `${s} ${l.name}`); } assert.equal(closedSpaces(base(), 'L0'), 1); assert.equal(closedSpaces(run(base(), { op: 'remove', id: 'w2' }), 'L0'), 0); assert.equal(closedSpaces(base({ op: 'add_walls', closed: true, pts: sq(20000, 0, 24000, 3000) }), 'L0'), 2);
});
test('random work on two branches: no room goes missing without a word, and it comes out as when one person does it all', async () => {
  let n = 0, alike = 0; for (let seed = 1; seed <= Number(process.env.MERGES || 60); seed++) {
    let a = seed * 2654435761 >>> 0; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }, R = (lo, hi) => lo + Math.floor(r() * ((hi - lo) / 50 + 1)) * 50, of = (l) => l[Math.floor(r() * l.length)], k = r() < 0.25 ? R(500, 2500) : 0;
    const b = run(emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [12000, 0], [12000 + k, 9000], [0, 9000]] }, W([4000, 0], [4000, 9000]), W([4000, 5000], [12000 + k * 5 / 9, 5000]), { op: 'add', type: 'window', wall: 'w1', at: 2000, w: 1200 }), ids = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']; let i = 0;
    const side = (mine, x0) => Array.from({ length: 1 + Math.floor(r() * 3) }, () => { const t = r(); if (t < 0.6) return P(of(mine), of(['left', 'right']), R(-800, 1200)); if (t < 0.8) { const x = R(x0, x0 + 2500); return W([x, 0], [x, 5000], { id: `q${x0}${i++}` }); } return { op: 'add', type: 'window', wall: 'w1', at: R(x0, x0 + 2500), w: 900, id: `z${x0}${i++}` }; });
    const A = side(ids.filter((_, j) => j % 2), 5000), B = side(ids.filter((_, j) => !(j % 2)), 8500), both = []; for (const o of [[...A, ...B], [...B, ...A]]) try { both.push(run(b, ...o)); } catch (e) { if (!(e instanceof OpError)) throw e; } if (both.length < 2) continue; let m; try { run(b, ...A); run(b, ...B); m = await together(b, B, A); } catch (e) { if (e instanceof OpError) continue; throw e; } if (!m) continue; n++;
    const at = `seed ${seed} ${JSON.stringify(A)} ${JSON.stringify(B)}`, walls = (d) => d.elements.filter((e) => e.type === 'wall').map((e) => [...e.a, ...e.b].map((v) => Math.round(v / 2)).join()).sort().join(';'); assert.deepEqual(m.asked, [], at); assert.equal(m.wrong, null, at); const count = both.map((d) => make(d).model.levels[0].rooms.length); if (m.m.levels[0].rooms.length < Math.min(...count)) assert.ok(m.notes.length, at); if (both.some((d) => walls(d) === walls(m.d))) alike++;
  }
  assert.ok(n > 20 && alike / n > 0.85, `${alike} of ${n}`);
});
