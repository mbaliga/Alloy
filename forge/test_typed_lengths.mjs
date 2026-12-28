// What a person types into a box for a length, in every unit: fractions, sums and suffixes mean what they say, in the unit the box is labelled with.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyProject } from '../packages/core/src/model.js';
import { readValue, readMm, paramUnit, newParamUnit, mmHint, lengthBox } from './src/fields.js';
import { setUnits, resetUnits, parseLen, parseAng } from './src/units.js';
import { inMm } from './src/word-lengths.js';

const use = (len) => setUnits({ len }, { persist: false }); afterEach(() => resetUnits());
const SUFFIXED = { '3/8 in': 9.525, '1/2"': 12.7, '1/2in': 12.7, '1 1/2 in': 38.1, '1in + 5mm': 30.4, '(1 + 1/2) in': 38.1, '2 * 3 mm': 6, '-1/4"': -6.35, "1' + 2\"": 355.6, '10mm / 4': 2.5, '1.5in': 38.1, '3 ft': 914.4 };
const BARE = { '1/2': 0.5, '1.5+0.25': 1.75, '1 1/2': 1.5, '2*(1 + 0.5)': 3, '-3/8': -0.375, '2': 2, '.5': 0.5 };

test('a fraction or a sum of numbers is in the unit of the box, a suffix wins, whatever unit is picked', () => {
  for (const [unit, k] of [['mm', 1], ['cm', 10], ['in', 25.4], ['ft', 304.8]]) {
    use(unit);
    for (const [t, mm] of Object.entries(SUFFIXED)) { assert.ok(Math.abs(+readValue(t, 'mm') - mm) < 1e-5, `${unit}: ${t} -> ${readValue(t, 'mm')}`); assert.ok(Math.abs(readMm(t) - mm) < 1e-5, `${unit} dialog: ${t}`); }
    for (const [t, v] of Object.entries(BARE)) { assert.ok(Math.abs(readMm(t) - v * k) < 1e-5, `${unit} dialog: ${t}`); if (unit !== 'mm') assert.ok(Math.abs(+readValue(t, 'mm') - v * k) < 1e-5, `${unit}: ${t}`); }
  }
  resetUnits(); assert.equal(readValue('1.5+0.25', 'mm'), '1.5+0.25', 'in millimetres an expression stays one');
});
test('names stay in mm, lengths beside them that say their unit are converted, and a plain number beside a name is said', () => {
  use('in'); assert.equal(readValue('wall + 1/8 in', 'mm'), 'wall + 3.175'); assert.equal(readValue('2*wall + 0.1in', 'mm'), '2*wall + 2.54'); assert.equal(readValue('wall * 2', 'mm'), 'wall * 2'); assert.equal(readValue('max(wall, 2)', 'mm'), 'max(wall, 2)');
  assert.match(mmHint('wall + 0.1', 'mm'), /in mm.*"0\.1 in"/); assert.equal(mmHint('wall * 2', 'mm'), ''); assert.equal(mmHint('2*wall', 'mm'), ''); assert.equal(mmHint('1/2', 'mm'), ''); assert.equal(mmHint('n + 1', ''), ''); resetUnits(); assert.equal(mmHint('wall + 0.1', 'mm'), '');
});
test('a count, a factor and an angle are never lengths; nonsense is refused, not guessed', () => {
  use('in'); assert.equal(readValue('1/2', ''), '1/2'); assert.equal(readValue('90/4', 'deg'), '90/4'); assert.equal(readValue('1/2 rad', 'deg'), String(+(90 / Math.PI).toFixed(6))); assert.equal(parseAng('45 in'), NaN);
  for (const t of ['', 'abc', '1 in 2', '2 in * 3 in', '4 / 2 in + ', '1/0', '()', '3 metres', '1..2', '5 5']) assert.ok(Number.isNaN(parseLen(t)), t); for (const t of ['1 in 2', '2 in * 3 in']) assert.equal(readValue(t, 'mm'), t);
});
test('a new parameter says what its number is: an inch stays an inch before and after it is used', () => {
  use('in'); assert.deepEqual(['gap', 'n', 'count', 'tiltAngle', 'rows', 'width2', 'scale'].map(newParamUnit), ['mm', '', '', 'deg', '', 'mm', '']);
  const P = emptyProject(); P.params = [{ name: 'gap', expr: readValue('2', 'mm'), unit: 'mm' }, { name: 'n', expr: '2' }]; assert.equal(P.params[0].expr, '50.8'); assert.equal(paramUnit(P, 'gap'), 'mm'); assert.equal(paramUnit(P, 'n'), '');
  const main = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.match(main, /What the number is/); assert.doesNotMatch(main, /if \(isExpr\(ne\.value\)\)/, 'a new parameter goes through the reader too');
});
test('no box for a length is a number box while another unit is picked: a number box drops "3/8"', () => {
  assert.equal(lengthBox().type, 'number'); use('in'); assert.equal(lengthBox().type, 'text');
  for (const f of ['main.js', 'pcb-ui.js', 'keep-region-ui.js', 'parts-panel.js']) for (const l of readFileSync(new URL(`./src/${f}`, import.meta.url), 'utf8').split('\n')) if (/type: 'number'/.test(l) && /showMm|readMm|shown\(/.test(l)) assert.fail(`${f}: ${l.trim().slice(0, 120)}`);
});
test('the same lengths in a sentence', () => { for (const [t, mm] of [['walls 1/8 in', '3.175 mm'], ['make it 1 1/2 inches longer', '38.1 mm'], ['3/8" wide', '9.525 mm']]) assert.ok(inMm(t).includes(mm), inMm(t)); });
