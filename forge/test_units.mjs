// Headless test for src/units.js: conversions, rounding, parsing, round trips. Run: node test_units.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { LEN, getUnits, setUnits, resetUnits, fmtLen, fmtLens, parseLen, parseAng, fmtAng, toUnit, fromUnit, normalize, onUnits, keepUnits, openUnits } from './src/units.js';
resetUnits();
assert.deepEqual(getUnits(), { len: 'mm', dec: 2, ang: 'deg' });
assert.equal(fmtLen(25.4, { unit: 'in', dec: 2 }), '1.00 in');
assert.equal(fmtLen(304.8, { unit: 'ft', dec: 3 }), '1.000 ft');
assert.equal(fmtLen(1500, { unit: 'm', dec: 1 }), '1.5 m');
assert.equal(fmtLen(12.345, { unit: 'cm', dec: 0 }), '1 cm');
assert.equal(fmtLen(-0.001, { dec: 2 }), '0.00 mm', 'no negative zero');
assert.equal(fmtLen(12.5, { bare: true, dec: 1 }), '12.5');
let seen = null; const off = onUnits((u) => { seen = u; });
setUnits({ len: 'in', dec: 3 }, { persist: false });
assert.equal(seen.len, 'in'); assert.equal(fmtLen(25.4), '1.000 in');
assert.equal(fmtLens([25.4, 50.8, 76.2], { dec: 1 }), '1.0 × 2.0 × 3.0 in');
assert.equal(normalize({ len: 'furlong', dec: 9, ang: 'x' }).len, 'mm'); assert.equal(normalize({ dec: 9 }).dec, 4); assert.equal(normalize({ dec: -3 }).dec, 0);
// explicit suffix wins over the setting; bare numbers use the setting
assert.equal(parseLen('1.5in'), 38.1); assert.equal(parseLen('25 mm'), 25); assert.equal(parseLen('2.5 cm'), 25); assert.equal(parseLen('1ft'), 304.8); assert.equal(parseLen('2'), 50.8); assert.equal(parseLen('3"'), 76.2);
assert.equal(parseLen('1e2mm'), 100); assert.ok(Number.isNaN(parseLen('abc'))); assert.ok(Number.isNaN(parseLen('1 parsec'))); assert.ok(Number.isNaN(parseLen('')));
setUnits({ len: 'mm' }, { persist: false }); assert.equal(parseLen('2'), 2); assert.equal(parseLen('1in'), 25.4);
// round trip: mm -> text -> mm within half a unit of the last shown decimal
for (const u of Object.keys(LEN)) for (const mm of [0, 0.5, 7.25, 100, 1234.5678, -42]) {
  setUnits({ len: u, dec: 4 }, { persist: false });
  const back = parseLen(fmtLen(mm)); assert.ok(Math.abs(back - mm) <= 0.5 * LEN[u] * 1e-4 + 1e-9, `${u} ${mm} -> ${back}`);
  assert.ok(Math.abs(fromUnit(toUnit(mm)) - mm) < 1e-9);
}
// angles
setUnits({ ang: 'rad', dec: 3 }, { persist: false }); assert.equal(fmtAng(180), '3.142 rad'); assert.ok(Math.abs(parseAng('3.14159') - 180) < 0.01); assert.equal(parseAng('90deg'), 90);
setUnits({ ang: 'deg', dec: 1 }, { persist: false }); assert.equal(fmtAng(45), '45.0°'); assert.ok(Math.abs(parseAng('1 rad') - 57.29578) < 1e-4);
off(); resetUnits(); console.log('test_units: ok');

test('the unit follows the project: one opened from a file brings its own, one without any (a new one, or back through undo) takes the unit being read', () => {
  setUnits({ len: 'in', dec: 3 }); const plain = keepUnits({ settings: { edition: 'x' } }); assert.deepEqual(plain.settings, { edition: 'x', units: getUnits() }); assert.equal(plain.settings.units.len, 'in');
  const old = keepUnits({ settings: { units: { len: 'mm', dec: 2, ang: 'deg' } } }); assert.equal(old.settings.units.len, 'in', 'undo does not leave the exports in another unit than the status bar'); assert.equal(getUnits().len, 'in');
  const file = openUnits({ settings: { units: { len: 'cm', dec: 1, ang: 'deg' } } }); assert.equal(getUnits().len, 'cm'); assert.equal(file.settings.units.len, 'cm');
  assert.equal(openUnits({ features: [] }).settings.units.len, 'cm', 'a file without a unit keeps the one on the page'); resetUnits();
  // main.js: every place that puts another project on the page goes through one of the two
  const main = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); for (const m of main.matchAll(/S\.project = (?!r\.project|applyOps|proj && )([^;]*);/g)) assert.match(m[1], /^keepUnits\(/, m[0].slice(0, 80));
  for (const m of main.matchAll(/commit\((?=migrate)/g)) assert.fail('opened without its unit: ' + main.slice(m.index, m.index + 60));
});
