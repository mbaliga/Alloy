// Sizes: how they are typed, kept and shown.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { emptyDoc, applyOps, byId, OpError } from '../src/doc.js'; import { fmtLen, draw } from '../src/drawings.js'; import { readSize, showSize, readPair, readParam } from '../src/size.js'; import { parsePair } from '../src/snap.js';
import { make, wasm } from './helpers.mjs';
const doc = (units = 'm') => ({ ...applyOps(emptyDoc(), [{ op: 'set_param', name: 'bay', expr: '3600' }, { op: 'set_param', name: 'n', expr: '4' }, { op: 'set_param', name: 'gap', expr: '20' }]).doc, units }), run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc;
const box = { op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]] }, refuse = (f, re) => assert.throws(f, (e) => e instanceof OpError && re.test(e.message) && e.message.length > 5);

test('feet and inches below zero, and level marks in the building\'s own unit', () => {
  assert.deepEqual([-2800, 2800, -1, 0, -3048].map((v) => fmtLen(v, 'ft')), [`-9' 2"`, `9' 2"`, `0'`, `0'`, `-10'`]);
  const d = run(emptyDoc(), box, { op: 'set_level', id: 'L0', elev: -2800, height: 2800 }, { op: 'copy_level', from: 'L0', name: 'First' }, { op: 'set_project', units: 'ft' }), r = make(d); for (const id of ['sect-long', 'elev-south']) { const s = draw(r.model, r.bodies, wasm, id).items.filter((i) => i.layer === 'LEVEL' && i.k === 'text').map((i) => i.s); assert.ok(s.includes(`First  +0'`), s.join()); if (id === 'sect-long') assert.ok(s.includes(`Ground  -9' 2"`), s.join()); }
  const m = make(run(d, { op: 'set_project', units: 'mm' })); assert.ok(draw(m.model, m.bodies, wasm, 'sect-long').items.some((i) => i.s === 'Ground  -2800'));
});
test('metres show a third figure only where it says something', () => { assert.deepEqual([115, 230, 3100, 2385, 0, -0.3, -115, 8000].map((v) => fmtLen(v)), ['0.115', '0.23', '3.10', '2.385', '0.00', '0.00', '-0.115', '8.00']); });
test('a bare number in a formula is in the unit of the building, and only where it is a length', () => {
  const mm = (s, u) => readSize(s, doc(u)).mm; for (const [s, v] of [['2.4', 2400], ['bay', 3600], ['bay-0.5', 3100], ['bay - 0,5', 3100], ['bay*2', 7200], ['2*bay', 7200], ['(bay+0.4)/2', 2000], ['bay/2-0.1', 1700], ['bay*(n+1)', 18000], ['(n+1)*bay', 18000], ['n*0.5', 2000], ['gap*2', 40], ['floor(bay/0.5)*0.5', 3500], ['max(bay, 4)', 4000], ['bay+500mm', 4100], [`bay+1'6"`, 4057.2], ['bay*sin(30)', 1800], ['sqrt(bay^2+2.7^2)', 4500]]) assert.ok(Math.abs(mm(s) - v) < 1e-6, `${s}: ${mm(s)}`);
  assert.ok(Math.abs(mm('bay-1', 'ft') - 3295.2) < 1e-6); assert.equal(mm('bay-500', 'mm'), 3100); assert.equal(mm('bay*2', 'ft'), 7200);
});
test('the document keeps formulas in mm: another unit changes none, and one from before gives what it gave', () => {
  let d = run(doc(), box, { op: 'add', type: 'window', wall: 'w1', at: 4000, w: readSize('bay-2.4', doc()).v }); assert.equal(byId(d, 'n1').w, 'bay-2400'); assert.equal(make(d).model.byId.get('n1').w, 1200); assert.equal(showSize('bay-2400', d), 'bay-2.4');
  d = run(d, { op: 'set_project', units: 'ft' }); assert.equal(make(d).model.byId.get('n1').w, 1200); assert.equal(showSize('bay-609.6', d), 'bay-2'); const old = run(doc(), box, { op: 'add', type: 'window', wall: 'w1', at: 4000, w: 'bay/2 - 300' }); assert.equal(make(old).model.byId.get('n1').w, 1500); assert.equal(showSize('bay/2 - 300', old), 'bay/2 - 0.3');
  for (const s of ['bay*2', '(bay+0.4)/2', 'max(bay, 4)', 'n*0.5', 'bay-0.115']) assert.equal(showSize(readSize(s, doc()).v, doc()), s);
});
test('a mistake in a formula is refused in plain words, typed or sent as a step', () => {
  for (const [s, re] of [['bya', /no parameter called "bya"/], ['bay-', /"bay-" is not a size or a formula/], ['foo(2)', /no function called "foo"/], ['bay/0', /does not come out as a number/], ['', /not a size/]]) refuse(() => readSize(s, doc()), re);
  const d = run(doc(), box); for (const [op, re] of [[{ op: 'set', id: 'w1', set: { t: 'bya' } }, /no parameter called "bya"/], [{ op: 'set', id: 'w1', set: { t: 'bay-' } }, /"bay-" is not a size/], [{ op: 'set_param', name: 'bay', expr: '2*' }, /not a size/], [{ op: 'set_param', name: 'bay', expr: 'bay+1' }, /"bay" depends on itself/], [{ op: 'push', id: 'w1', face: 'left', by: 'x y' }, /not a size/]]) refuse(() => run(d, op), re);
  refuse(() => run(run(d, { op: 'set_param', name: 'half', expr: 'bay/2' }), { op: 'remove_param', name: 'bay' }), /still used/);
});
test('names work while drawing too, and a parameter takes a unit', () => {
  assert.deepEqual([readPair('bay x 3', doc()), readPair('4x3', doc()), readPair('2*bay x 3', doc()), readPair('4', doc()), readPair('bya x 3', doc())], [[3600, 3000], [4000, 3000], [7200, 3000], null, null]); assert.deepEqual([parsePair('4 x 3', 'm'), parsePair('4 3', 'm'), parsePair('4m x 300cm', 'm')], [[4000, 3000], [4000, 3000], [4000, 3000]]); assert.deepEqual([readParam('3600'), readParam('3.6m'), readParam('bay/2 - 50')], ['3600', '3600', 'bay/2 - 50']);
});
