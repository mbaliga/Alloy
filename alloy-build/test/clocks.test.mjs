// The clock on the wall of a city, summer time included, and the hours of a place that somebody typed.
import test from 'node:test'; import assert from 'node:assert/strict';
import { cityCalled, siteOn, summerWords } from '../src/cities.js'; import { sunAt, daylight, clock } from '../src/sun.js'; import { openPage } from './page.mjs';
const JUN = { y: 2027, m: 6, d: 21 }, DEC = { y: 2027, m: 12, d: 21 }, at = (name, day, more = {}) => siteOn({ ...cityCalled(name), north: 0, ...more }, day), quiet = { cfg: { sound: false } };

test('a city has the clock of its own zone on each day, and a typed place keeps its hours', () => {
  for (const [name, june, dec] of [['New York', -4, -5], ['London', 1, 0], ['Berlin', 2, 1], ['Los Angeles', -7, -8], ['Sydney', 10, 11], ['Hyderabad', 5.5, 5.5], ['Phoenix', -7, -7]]) { assert.equal(at(name, JUN).tz, june, name); assert.equal(at(name, DEC).tz, dec, name); assert.equal(summerWords(at(name, JUN)), june > Math.min(june, dec) ? 'summer time' : '', name); }
  const day = daylight(JUN, at('New York', JUN)); assert.equal(clock(day.rise), '05:25'); assert.equal(clock(day.set), '20:31'); const post = (s) => 1 / Math.tan(s.altitude * Math.PI / 180); assert.ok(Math.abs(post(sunAt(JUN, 9, at('New York', JUN))) - 1.29) < 0.01);
  for (const s of [{ lat: 40, lon: -74, tz: -5 }, { ...cityCalled('New York'), tz: -4 }]) { assert.equal(siteOn(s, JUN), s, 'no city of the list, or hours that somebody changed'); assert.equal(summerWords(siteOn(s, JUN)), ''); }
  assert.equal(at('New York', { y: 2027, m: 3, d: 13 }).tz, -5); assert.equal(at('New York', { y: 2027, m: 3, d: 14 }).tz, -4, 'the day the clocks change');
});
test('the Sky page says the hour on the wall, with "summer time" beside it on the days that have it', async () => {
  const t = await openPage({ saved: quiet }), { B } = t, field = (n) => t.$$('#side .f').find((f) => f.querySelector('label')?.textContent.startsWith(n)).querySelector('input'), side = () => t.$('#side').textContent, press = (x) => t.$$('#side button').find((b) => b.textContent === x).click();
  B.load(B.sample('studio')); B.S.sun.date = '2027-12-21'; B.page('sun'); t.fill(field('Place'), 'New York'); assert.match(side(), /Rises 07:16, sets 16:32/); assert.doesNotMatch(t.$('#sunnow').textContent, /summer/);
  press('21 Jun'); assert.match(side(), /Rises 05:25, sets 20:31/); assert.match(t.$('#sunnow').textContent, /^12:00 summer time/); assert.equal(B.S.doc.site.tz, -5, 'the building keeps the usual clock'); t.fill(field('Hours from UTC'), '-4'); assert.match(side(), /Rises 05:25/); assert.doesNotMatch(t.$('#sunnow').textContent, /summer/);
  t.fill(field('Place'), 'Hyderabad'); assert.match(side(), /Rises 05:4\d, sets 18:5\d/); assert.doesNotMatch(t.$('#sunnow').textContent, /summer/); press('Next full moon'); assert.deepEqual(t.errors, []);
});
