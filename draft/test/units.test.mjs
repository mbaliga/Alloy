// Units: every field takes a length in any unit, and a plain number is read in the unit the field shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLength, readAs, formatLength, toMm, fromMm, UNITS } from '../src/units.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('the five units are the ones SVG, PDF and the browser use', () => {
  near(UNITS.in, 25.4); near(UNITS.cm, 10); near(UNITS.pt * 72, 25.4); near(UNITS.px * 96, 25.4);
  near(toMm(1, 'in'), 25.4); near(fromMm(25.4, 'pt'), 72); assert.throws(() => toMm(1, 'yd'), /Unknown unit/);
});

test('a length with its own unit wins over the field unit', () => {
  near(parseLength('12mm', 'in').mm, 12); near(parseLength('0.5in', 'mm').mm, 12.7); near(parseLength('3 pt', 'mm').mm, 3 * 25.4 / 72);
  near(parseLength('2cm').mm, 20); near(parseLength('96px', 'mm').mm, 25.4); near(parseLength('1"', 'mm').mm, 25.4);
  near(parseLength('2 inches', 'mm').mm, 50.8); near(parseLength('5 Millimetres', 'in').mm, 5);
});

test('a plain number is read in the unit the field shows', () => {
  near(parseLength('12', 'mm').mm, 12); near(parseLength('12', 'in').mm, 304.8); near(parseLength('.5', 'cm').mm, 5); near(parseLength('-4', 'mm').mm, -4);
});

test('fractions and sums are read the way people type them', () => {
  near(parseLength('1 1/2 in', 'mm').mm, 38.1); near(parseLength('3/4in', 'mm').mm, 19.05); near(parseLength('1in 3mm', 'mm').mm, 28.4);
  near(parseLength('10mm + 2mm', 'mm').mm, 12); near(parseLength('1in - 4mm', 'mm').mm, 21.4); near(parseLength('1,000', 'mm').mm, 1, 1e-9); near(parseLength('1,000.0', 'mm').mm, 1000);
});

test('anything that is not a length is an error in words, never NaN', () => {
  for (const s of ['', '   ', 'abc', '12 yards', '1/0', '12mm mm', 'mm', '--3', '1e400', null, undefined]) {
    const r = parseLength(s, 'mm'); assert.ok(r.error && !('mm' in r), `${JSON.stringify(s)} gave ${JSON.stringify(r)}`);
  }
  assert.match(parseLength('1/0').error, /zero/); assert.match(parseLength('12', 'yd').error, /Unknown unit/);
});

test('formatting trims zeros, keeps useful precision and never prints -0', () => {
  assert.equal(formatLength(12.5, 'mm'), '12.5'); assert.equal(formatLength(12, 'mm', { withUnit: true }), '12 mm');
  assert.equal(formatLength(25.4, 'in'), '1'); assert.equal(formatLength(10, 'in'), '0.3937'); assert.equal(formatLength(-0.0001, 'mm'), '0');
  assert.equal(formatLength(1 / 3, 'mm'), '0.33'); assert.equal(formatLength(25.4, 'pt'), '72'); assert.equal(formatLength(100, 'cm'), '10');
});

test('format then parse gives the same length to the shown precision in every unit', () => {
  for (const u of Object.keys(UNITS)) for (const mm of [0, 0.1, 1, 12.7, 210, 297, 1234.5]) near(parseLength(formatLength(mm, u), u).mm, mm, UNITS[u] * 10 ** -({ mm: 2, cm: 3, in: 4, pt: 2, px: 2 }[u]));
});
test('five and a half inches with a hyphen, feet, metres, and the quote marks of a phone', () => {
  const inch = (t, u = 'in') => parseLength(t, u).mm / 25.4; for (const [t, v] of [['5-1/2', 5.5], ['5-1/2"', 5.5], ['5-1/2”', 5.5], ['10-3/4 in', 10.75], ['1-1/2+1-1/4', 2.75], ['5 - 1/2', 4.5], ['5-3/2', 3.5], ['8/5-1/2', 1.1], ["2'", 24], ['2ft', 24], [`1' 6"`, 18], [`1'-6 1/2"`, 18.5], [`1’ 6”`, 18], ['2ft - 6in', 18]]) assert.ok(Math.abs(inch(t) - v) < 1e-9, `${t} is ${inch(t)}`);
  assert.equal(parseLength('5-1/2', 'mm').mm, 4.5, 'in millimetres it is a sum'); assert.ok(Math.abs(inch('5-1/2"', 'mm') - 5.5) < 1e-9); assert.equal(parseLength('1.2m', 'mm').mm, 1200); assert.equal(parseLength('2 metres', 'in').mm, 2000);
  assert.equal(readAs('5-1/2"', 'mm'), '"5-1/2" was read as 5 1/2. To take 1/2 away, type 5 - 1/2.'); for (const t of ['5 - 1/2', '5 1/2', '5-3/2']) assert.equal(readAs(t, 'in'), ''); assert.equal(readAs('5-1/2', 'mm'), '');
});
