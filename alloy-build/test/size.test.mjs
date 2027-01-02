// Sizes: how they are typed, kept and shown.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { emptyDoc, applyOps, byId, OpError } from '../src/doc.js'; import { fmtLen, draw } from '../src/drawings.js'; import { readSize, showSize, readPair, readParam, readAs } from '../src/size.js'; import { sizesIn } from '../src/typed.js'; import { parsePair } from '../src/snap.js';
import { make, wasm } from './helpers.mjs';
const doc = (units = 'm') => ({ ...applyOps(emptyDoc(), [{ op: 'set_param', name: 'bay', expr: '3600' }, { op: 'set_param', name: 'n', expr: '4' }, { op: 'set_param', name: 'gap', expr: '20' }]).doc, units }), run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc;
const box = { op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]] }, refuse = (f, re) => assert.throws(f, (e) => e instanceof OpError && re.test(e.message) && e.message.length > 5);

test('feet and inches below zero, and level marks in the building\'s own unit', () => {
  assert.deepEqual([-2800, 2800, -0.5, 0, -3048].map((v) => fmtLen(v, 'ft')), [`-9' 2 1/4"`, `9' 2 1/4"`, `0'`, `0'`, `-10'`]); assert.deepEqual([3765.55, 15.875, 12.7, 304.7, 165.1].map((v) => fmtLen(v, 'ft')), [`12' 4 1/4"`, `0' 5/8"`, `0' 1/2"`, `1'`, `0' 6 1/2"`], 'to a sixteenth, as a tape has it'); for (const v of [3765.55, 15.875, 2743.2, 1000]) assert.ok(Math.abs(readSize(fmtLen(v, 'ft'), { units: 'ft' }).mm - v) <= 0.8, `${v} reads back`);
  const d = run(emptyDoc(), box, { op: 'set_level', id: 'L0', elev: -2800, height: 2800 }, { op: 'copy_level', from: 'L0', name: 'First' }, { op: 'set_project', units: 'ft' }), r = make(d); for (const id of ['sect-long', 'elev-south']) { const s = draw(r.model, r.bodies, wasm, id).items.filter((i) => i.layer === 'LEVEL' && i.k === 'text').map((i) => i.s); assert.ok(s.includes(`First  +0'`), s.join()); if (id === 'sect-long') assert.ok(s.includes(`Ground  -9' 2 1/4"`), s.join()); }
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
const A = 'metres, millimetres, feet', T = [ // typed, then what it is in a building in metres, in millimetres and in feet; one figure when the unit makes no difference; null = refused
  [`12'-6"`, 3810], [`12'6"`, 3810], [`12' 6"`, 3810], [`12'-6`, 3810], [`12'6`, 3810], [`12' - 6"`, 3810], [`12'  -  6"`, 3810], [`12′-6″`, 3810], [`12’-6”`, 3810], [`12‘ 6“`, 3810], [`12’–6”`, 3810], [`12'-6''`, 3810], [`12'-6 1/2"`, 3822.7], [`12'-6-1/2"`, 3822.7], [`12' 6½”`, 3822.7], [`12'-0 3/4"`, 3676.65], [`12'-0"`, 3657.6], [`-12'-6"`, -3810], [`−12'-6"`, -3810], [`12'-6.5"`, 3822.7],
  [`12 ft 6 in`, 3810], [`12ft6in`, 3810], [`5 ft 3`, 1600.2], [`5 feet 3 inches`, 1600.2], [`12' + 6"`, 3810], [`10' - 18"`, 2590.8], [`10'-18"`, 2590.8], [`10.5' - 6"`, 3048], [`12'-6'`, 1828.8], [`12' - 6 cm`, 3597.6], [`20' - 10'-6"`, 2895.6], [`(12'-6")/2`, 1905], [`2*12'-6"`, 7620],
  [`1/2"`, 12.7], [`½"`, 12.7], [`3/4 in`, 19.05], [`6 1/2"`, 165.1], [`6½"`, 165.1], [`6-1/2"`, 165.1], [`6 1/2'`, 1981.2], [`1/2'`, 152.4], [`3/4 m`, 750], [`1/2 cm`, 5], [`6"`, 152.4], [`6.5"`, 165.1], [`12"`, 304.8], [`12''`, 304.8], [`6 - 1/2"`, [5987.3, -6.7, 1816.1]], [`1/0"`, null], [`6 1/2`, null], [`12'-`, null], [`12' 6 x 3`, null],
  [`bay-12'-6"`, -210], [`bay - 1/2"`, 3587.3], [`bay+6 1/2"`, 3765.1], [`bay-1' - 6"`, 3142.8], [`bay-0,5`, [3100, 3599.5, 3447.6]], [`max(bay, 4)`, [4000, 3600, 3600]], [`max(12'-6", 3)`, 3810],
  ['3.2', [3200, 3.2, 975.36]], ['3,2', [3200, 3.2, 975.36]], ['3,600', [3600, 3600, 1097280]], ['3,600mm', 3600], ['3,600 m', 3600], ['3,600.5', [3600500, 3600.5, 1097432.4]], ['3.600,5mm', 3600.5], ['12,345,678mm', 12345678], ['1,20,000mm', 120000], ['0,500', [500, 0.5, 152.4]], ['3,600"', 91440], ['1m 20cm', 1200], ['1m-20cm', 800], ['320 cm', 3200], ['3 metres', 3000], ['3,60,0', null]];
test(`${T.length} ways to write a size, each in ${A}`, () => {
  assert.ok(T.length >= 60); ['m', 'mm', 'ft'].forEach((u, i) => { for (const [s, want] of T) { const v = Array.isArray(want) ? want[i] : want; if (v == null) refuse(() => readSize(s, doc(u)), /is not a size|does not come out/); else { const g = readSize(s, doc(u)).mm; assert.ok(Math.abs(g - v) < 1e-6, `${s} in ${u}: ${g}, not ${v}`); } } });
});
test('two sizes for a rectangle, with feet, inches, fractions and thousands in them', () => {
  for (const [s, a, b] of [[`12'-6" x 10'-0"`, 3810, 3048], [`12' 6" x 10' 4"`, 3810, 3149.6], [`12'6"x10'4"`, 3810, 3149.6], [`12'x10'`, 3657.6, 3048], [`12' - 6" × 10'`, 3810, 3048], [`12' 6"  10' 4"`, 3810, 3149.6], [`6 1/2' x 3½'`, 1981.2, 1066.8], ['4mx3m', 4000, 3000], ['400cmx3m', 4000, 3000], ['3,600mm x 4,200mm', 3600, 4200], [`bay x 12'-6"`, 3600, 3810], [`12'-6" x bay`, 3810, 3600], ['3mxbay', 3000, 3600]]) for (const u of ['m', 'mm', 'ft']) { const p = readPair(s, doc(u)); assert.ok(p && Math.abs(p[0] - a) < 1e-6 && Math.abs(p[1] - b) < 1e-6, `${s} in ${u}: ${p}`); }
  assert.deepEqual([readPair('4, 3', doc()), readPair('4,5 x 3,2', doc()), readPair('3,600 x 4,200', doc('mm'))], [[4000, 3000], [4500, 3200], [3600, 4200]]); for (const s of ['6 1/2', '4 x', 'x 4', '4 x 3 x 2', `12'-6"`]) assert.equal(readPair(s, doc()), null, s);
});
test('what can be read in two ways says how it was read, and nothing else does', () => {
  for (const [s, u, want] of [[`12' - 6"`, 'm', `Read as 3.81 m, 12' 6"`], [`12' - 6"`, 'ft', `Read as 12' 6"`], [`12'-6`, 'ft', `Read as 12' 6"`], [`6-1/2"`, 'mm', `Read as 165.1 mm, 0' 6 1/2"`], [`12-6"`, 'ft', `Read as 11' 6"`], ['3,600', 'mm', 'Read as 3600 mm'], ['3,600', 'm', 'Read as 3.60 m'], ['3,6', 'mm', 'Read as 3.6 mm'], ['3,600 x 4,200', 'mm', 'Read as 3600 mm × 4200 mm']]) assert.equal(readAs(s, doc(u)), want, s);
  for (const s of [`12'-6"`, `12'6"`, `10' - 18"`, `1/2"`, '3.2', '3,6', 'bay-0.5', '4 x 3', '12,345,678', 'nonsense', '']) assert.equal(readAs(s, doc()), '', s);
});
test('parameters, and what the model is told of the sizes in a request', () => {
  assert.deepEqual([`12'-6"`, `1/2"`, '3,600', '3,6m', `bay-6 1/2"`].map(readParam), ['3810', '12.7', '3600', '3600', 'bay-165.1']); refuse(() => readParam('6 1/2'), /"6 1\/2" is not a size/);
  assert.deepEqual(sizesIn(`a 12’-6” x 10' room, 1/2" board and 6 1/2" sill, 2 in the kitchen, 3 of 5 ft 3 in, as in the 1960's`), [[`12'-6"`, 3810], [`10'`, 3048], ['1/2"', 12.7], ['6 1/2"', 165.1], ['5 ft 3 in', 1600.2]]); assert.deepEqual(sizesIn('make the hall 3 m wide'), []);
});
