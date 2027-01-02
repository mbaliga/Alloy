// A building in feet and inches: which number means what in each box, on the sheets and on the ground.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { readSize, readAs, mostOf, groundCap, STOREY } from '../src/size.js'; import { sample } from '../src/samples.js'; import { sheets, SIZES } from '../src/paper.js'; import { wideOf, draw, contourSteps, surveyHeight } from '../src/drawings.js'; import { stepFor, finestOf, inUnit } from '../src/relief.js';
import { make, wasm } from './helpers.mjs'; import { openPage } from './page.mjs';
const ft = { ...emptyDoc(), units: 'ft' }, quiet = { cfg: { sound: false } }, on = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc;

test('each field takes the number people there say: an 8 wall, a 7 riser, a 36 door, an 8 ceiling', () => {
  const at = (f, t) => { const [type, k] = f.split('.'), most = mostOf(type, k), v = readSize(t, ft, most).mm, how = readAs(t, ft, 'ft', most); assert.equal(how, how && `Read as ${t} in`, `${f} ${t}`); return [Math.round(v / 2.54) / 10, !!how]; };
  const inches = { 'wall.t': [4.5, 6, 8, 12], 'slab.t': [4, 6], 'roof.t': [6, 8], 'stair.riser': [7, 7.5], 'stair.tread': [10, 11], 'stair.w': [36, 42], 'column.w': [8, 12, 24], 'column.d': [12], 'door.w': [18, 30, 36, 72], 'door.h': [80, 84, 96], 'window.w': [12, 24, 30, 60], 'window.h': [36, 48, 60], 'window.sill': [18, 30, 36, 44], 'railing.h': [36, 42], 'roof.overhang': [12, 18, 24], 'roof.parapet': [36, 42], 'wall.h': [42, 96, 108], 'column.h': [96], 'wall.bay': [48, 60], 'dormer.w': [72], 'slab.drop': [6] };
  for (const [f, typed] of Object.entries(inches)) for (const n of typed) assert.deepEqual(at(f, String(n)), [n, true], `${f} ${n} is in inches, and that is said`);
  const feet = { 'door.w': [3, 16], 'door.h': [7, 8], 'window.w': [3, 5], 'window.h': [4], 'window.sill': [3], 'wall.h': [8, 9, 10], 'stair.w': [3, 4], 'roof.overhang': [1.5, 2], 'railing.h': [3], 'volume.h': [10, 40, 120] };
  for (const [f, typed] of Object.entries(feet)) for (const n of typed) assert.deepEqual(at(f, String(n)), [n * 12, false], `${f} ${n} is in feet`);
});
test('fractions, a unit of its own, storeys and the ground outside', () => {
  const riser = mostOf('stair', 'riser'), wall = mostOf('wall', 't'), mm = (t, most, d = ft) => readSize(t, d, most).mm; assert.equal(mm('7 1/2', riser), 190.5); assert.equal(readAs('7 1/2', ft, 'ft', riser), 'Read as 7 1/2 in'); assert.equal(mm('5/8', wall), 15.88); assert.equal(mm('35 1/2', mostOf('window', 'w')), 901.7);
  assert.ok(Math.abs(mm("8'", wall) - 2438.4) < 1e-6, 'a unit is taken at its word'); assert.ok(Math.abs(mm('9', STOREY) - 2743.2) < 1e-6); assert.equal(mm('108', STOREY), 2743.2);
  assert.equal(mm('-18', groundCap(0)), -457.2, 'a step down to the ground is in inches'); assert.ok(Math.abs(mm('-18', groundCap(30000)) + 5486.4) < 1e-6, 'but not where the ground is far up already'); assert.equal(mm('8', mostOf('door', 'w'), { ...ft, units: 'm' }), 8000, 'in metres nothing changes');
});
test('a wall, a floor and a stair typed on the page come out as meant, said, and shown in feet and inches', async () => {
  const t = await openPage({ saved: quiet }), { B } = t, field = (n) => t.$$('#side .f').find((f) => f.querySelector('label')?.textContent.startsWith(n)).querySelector('input'); B.load(sample('house')); B.commit([{ op: 'set_project', units: 'ft' }]);
  const one = (type) => B.S.doc.elements.find((e) => e.type === type && !e.build).id; for (const [type, label, typed, k, mm, shows] of [['wall', 'Thickness', '8', 't', 203.2, `0' 8"`], ['slab', 'Thickness', '6', 't', 152.4, `0' 6"`], ['stair', 'Riser,', '7', 'riser', 177.8, `0' 7"`]]) { const id = one(type); B.select([id]); const box = field(label); t.fill(box, typed); assert.equal(B.S.doc.elements.find((e) => e.id === id)[k], mm); assert.equal(t.$('#note').querySelector('span').textContent, `Read as ${typed} in`); assert.equal(field(label).value, shows); }
  assert.deepEqual(t.errors, []);
});
test('the layers of a wall show their unit, and take mm in metres and inches in feet', async () => {
  for (const [units, typed, mm, shows] of [['m', '115', 115, '115 mm'], ['m', '0.115', 115, '115 mm'], ['m', '4', 4, '4 mm'], ['mm', '90', 90, '90 mm'], ['ft', '4', 101.6, '4"'], ['ft', '3 5/8', 92.08, '3 5/8"']]) {
    const t = await openPage({ saved: quiet }); t.B.commit([{ op: 'set_project', units }, { op: 'add_walls', closed: true, pts: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]], build: 'brick' }]); t.B.select(['w1']); t.button('Edit its layers', '#side').click();
    const boxes = () => t.$$('#dlg input').filter((e) => e.getAttribute('aria-label') === 'Thickness'); assert.match(boxes()[1].value, units === 'ft' ? /"$/ : / mm$/); t.fill(boxes()[1], typed); assert.equal(t.B.S.doc.builds[0].layers[1].t, mm, `${typed} in ${units}`); assert.equal(boxes()[1].value, shows); t.fill(boxes()[1], '0'); assert.equal(t.B.S.doc.builds[0].layers[1].t, mm, 'no layer is nothing thick'); assert.deepEqual(t.errors, []);
  }
});
test('a long name of a building stays clear of the title of its sheet, on every paper', () => {
  const name = 'Residence for Mr and Mrs Sharma, Plot 42, Jubilee Hills'; for (const [size, long] of [['Letter', name], ['A3', name], ['Letter', `${name} and ${name}`.slice(0, 80)]]) { const r = make(on(sample('house'), { op: 'set_project', name: long })); for (const s of sheets(r.model, r.bodies, wasm, { size })) { const W = SIZES[size][0], text = s.items.filter((i) => i.k === 'text' && Math.abs(i.at[1] - 15) < 0.01), mine = text.find((i) => i.at[0] === 12), title = text.find((i) => i.align === 'middle'); assert.ok(12 + wideOf(mine.s, mine.size) * 1.07 + 4 < W / 2 - wideOf(title.s, title.size) / 2, `${size}: ${mine.s} | ${title.s}`); assert.ok(long.startsWith(mine.s.replace('…', ''))); } }
});
test('the ground is read in feet: steps, heights and how far off they can be', () => {
  const FT = 0.3048, rec = { vertical: 0.03 }, U = inUnit('ft'); assert.equal(finestOf(rec, 'ft'), 0.5 * FT); assert.equal(stepFor({ rec, range: [0, 5] }, 'ft'), 2 * FT); assert.equal(stepFor({ rec, range: [0, 5] }, 'm'), 0.5); assert.deepEqual(contourSteps('ft').slice(0, 5).map((v) => Math.round(v / FT * 10) / 10), [0.5, 1, 2, 5, 10]); assert.equal(U.step(0.5 * FT), '0.5 ft'); assert.equal(U.say(10 * FT, 2 * FT), '10'); assert.equal(U.off(0.03), '0.1\u00a0ft'); assert.equal(inUnit('m').off(0.03), '0.03\u00a0m'); assert.equal(surveyHeight(542, 'ft'), '1778.22');
  const pts = []; for (let x = -10; x <= 20; x += 5) for (let y = -10; y <= 20; y += 5) pts.push([x * 1000, y * 1000, y * 80]); const r = make(on(sample('house'), { op: 'set_project', units: 'ft' }, { op: 'set_ground', grade: 'A', points: pts, frame: { epsg: 0, e: 0, n: 0, height: 100 * FT } })), C = draw(r.model, r.bodies, wasm, 'site', { scale: 192 }).items.filter((i) => i.layer === 'CONTOUR' && i.k === 'text').map((i) => Number(i.s)); assert.ok(C.length && C.every((v) => v > 95 && v < 106 && Number.isInteger(v * 2)), C.join());
});
test('the card of the ground speaks feet in a building in feet', async () => {
  const t = await openPage({ saved: { ...quiet, contours: true } }), pts = []; for (let x = -10; x <= 20; x += 5) for (let y = -10; y <= 20; y += 5) pts.push([x * 1000, y * 1000, y * 80]); t.B.load(sample('house')); t.B.commit([{ op: 'set_project', units: 'ft' }, { op: 'set_ground', grade: 'A', points: pts }]); const card = t.$('#gcard').textContent; assert.match(card, /A line every.*0\.5 ft|A line every.*1 ft/); assert.match(card, /good to 0\.1\u00a0ft/); assert.doesNotMatch(card, /\d\s?m\b/); assert.deepEqual(t.errors, []);
});
