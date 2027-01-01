// The night over a building: the site's air, what each window sees of the sky, and the moonlight on it. The sky itself is tested in packages/sky.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, migrate, SKY_START } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { sunHours, sunVector, shadower, casters } from '../src/sun.js'; import { buildHistory } from '../src/history.js'; import { systemPrompt } from '../src/ai.js';
import { airOf, toPlan, toEast, paneSees, paneLight, moonPath, moonHours, moonTop, nightOf, skyColour, shown } from '../src/skylight.js'; import { skyAt, dirOf, PATCHES, luxWords } from '../../packages/sky/src/index.js';
import { make, near } from './helpers.mjs';
const FULL = { y: 2026, m: 12, d: 24 }, DARK = { y: 2026, m: 12, d: 9 }, set = (d, o) => applyOps(d, [{ op: 'set_sky', ...o }]).doc, no = (d, o, re) => assert.throws(() => applyOps(d, [{ op: 'set_sky', ...o }]), re);
const panes = (doc) => { const m = make(doc), hit = shadower(casters(m.model, m.bodies)), rows = sunHours(m.model, m.bodies, FULL); return { m, hit, rows, at: (id) => rows.find((r) => r.id === id) }; };

test('the air of a site: starting values, a reading, a city nearby, and what is refused', () => {
  const d = emptyDoc('x'); assert.deepEqual(airOf(d.site), { haze: SKY_START.haze, mag: SKY_START.mag, magAt: SKY_START.haze }); assert.equal(d.site.haze, undefined, 'nothing is written until somebody sets it');
  const a = set(d, { haze: 0.9 }), b = set(a, { mag: 17.2 }), c = set(b, { haze: 0.1 }); assert.deepEqual(airOf(a.site), { haze: 0.9, mag: 18.5, magAt: 0.45 }); assert.deepEqual(airOf(c.site), { haze: 0.1, mag: 17.2, magAt: 0.9 }, 'a reading keeps the haze it was read in');
  const e = set(c, { people: 1e7, km: 30, dir: 90 }); assert.deepEqual(airOf(e.site), { haze: 0.1, town: { people: 1e7, km: 30, dir: 90 } }); assert.equal(airOf(set(e, { mag: 20 }).site).town, undefined);
  no(d, { haze: 9 }, /Haze must be 0 to 2/); no(d, { mag: 30 }, /overhead must be 14 to 22/); no(d, { km: 10 }, /how many people/); no(d, { haze: 'thick' }, /Haze/); assert.deepEqual(airOf(migrate(JSON.parse(JSON.stringify(e))).site), airOf(e.site)); assert.match(systemPrompt(), /set_sky/);
});
test('its changes are named in the history, field by field', () => {
  const files = buildHistory.toFiles({ ...set(emptyDoc('x'), { haze: 0.9, mag: 17 }) }); assert.match(files.get('building.json'), /"haze": ?0.9/); const back = buildHistory.fromFiles(files, 2); assert.deepEqual(airOf(back.site ? back.site : back.doc?.site ?? back.file.site), { haze: 0.9, mag: 17, magAt: 0.9 });
});
test('turning between the compass and the plan agrees with the sun study', () => {
  for (const north of [0, 30, -110]) { const s = { azimuth: 200, altitude: 40 }, v = toPlan(dirOf(s), north); sunVector(s, north).forEach((x, i) => assert.ok(Math.abs(x - v[i]) < 1e-12)); toEast(v, north).forEach((x, i) => assert.ok(Math.abs(x - dirOf(s)[i]) < 1e-12)); }
});
test('moonlight on glass: the winter full moon rides north of the sun\'s path, a neighbour takes it away, and turning north moves it', () => {
  const run = (doc, air = { haze: 0.1, mag: 22 }) => { const P = panes(doc), site = P.m.model.doc.site, night = nightOf(FULL, 21, site), path = moonPath(night, FULL, site), now = skyAt({ place: site, date: FULL, hour: 21, air }); return Object.fromEntries(P.rows.map((r) => { const sees = paneSees(r.pane, r.id, P.hit, site.north); return [r.id, { hours: moonHours(r.pane, r.id, P.hit, site.north, path), sees, ...paneLight(r.pane, r.id, P.hit, site.north, now, sees) }]; })); };
  const a = run(sample('studio')), open = PATCHES.length / 2; assert.ok(a.n1 && a.n2); // n1 looks south, n2 north
  for (const k of ['n1', 'n2']) { const n = a[k].sees.reduce((x, y) => x + y, 0); assert.ok(n > open * 0.5 && n <= open + 5, `${k} sees half the sky at most: ${n} of ${PATCHES.length}`); assert.ok(a[k].total > 0.001 && a[k].total < 0.4); } assert.ok(a.n1.hours + a.n2.hours > 1 && a.n1.hours + a.n2.hours < 14);
  const t = run(applyOps(sample('studio'), [{ op: 'set_site', north: 180 }]).doc); assert.ok(Math.abs(t.n1.hours - a.n2.hours) < 1.2 && Math.abs(t.n2.hours - a.n1.hours) < 1.2, 'turned round, each window has what the other had');
  const wall = run(applyOps(sample('studio'), [{ op: 'add', type: 'volume', pts: [[-3000, -3000], [9000, -3000], [9000, -1000], [-3000, -1000]], h: 9000 }]).doc); assert.ok(wall.n1.sky < a.n1.sky * 0.6 && wall.n1.hours <= a.n1.hours); assert.ok(near(wall.n2.sky, a.n2.sky, 0.05));
  const next = run(applyOps(sample('studio'), [{ op: 'add_neighbour', pts: [[-3000, -3000], [9000, -3000], [9000, -1000], [-3000, -1000]], h: 9000 }]).doc); for (const k of ['n1', 'n2']) assert.ok(near(next[k].sky, wall[k].sky, 0.05) && Math.abs(next[k].hours - wall[k].hours) < 0.3, `a neighbour of the site shades ${k} like a volume of the same size`);
  const city = run(sample('studio'), { haze: 0.45, mag: 17.5 }); for (const k of ['n1', 'n2']) assert.ok(city[k].sky > a[k].sky * 1.5, 'city light and haze fill the shade');
});
test('the night to show: the highest moon, and colours and light levels that keep their order', () => {
  const site = emptyDoc('x').site, n = nightOf(FULL, 12, site), h = moonTop(n, FULL, site); assert.ok(h > 23 && h < 25.5, `a full moon is highest near midnight: ${h}`); const dark = nightOf(DARK, 12, site); assert.ok(near(moonTop(dark, DARK, site), (dark.from + dark.to) / 2, 0.01));
  let last = 9; for (let m = 3; m < 23; m += 0.5) { const c = skyColour(m), y = c[0] + c[1] + c[2]; assert.ok(y < last && c.every((x) => x >= 0 && x <= 1)); last = y; } const w = skyColour(18, 1); assert.ok(w[0] > w[2] && skyColour(18)[2] > skyColour(18)[0]);
  for (const felt of [false, true]) { let was = 0; for (let l = -4; l <= 5; l += 0.25) { const v = shown(10 ** l, felt); assert.ok(v >= was && v > 0 && v <= 1); was = v; } } assert.ok(shown(0.2, true) < 0.02, 'a full moon feels like a hundredth of the day'); assert.equal(luxWords(0.2), '0.20 lx');
});
