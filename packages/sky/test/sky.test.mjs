// Every number here that the code is held to comes from a published table or a measurement, named where it is used. None is the code's own output.
import test from 'node:test'; import assert from 'node:assert/strict';
import { julian, deltaT, sunFrom, moonFrom, moonAt, look, lift, crossings, nightOf, nextPhase, phaseName, beam, through, dusk, sunlight, scattered, dirOf, PATCHES, SUN, mass, hazeFromView, viewFromHaze, CLEAN, OZONE, moonOut, moonlight, fromMag, toMag, S10, dust, faint, darkSky, stars, starLux, faintest, where, toSky, fromSky, glowOf, glowTable, glowFromReading, skyAt, onSurface, luxWords, hazeName, glowName, HAZES, GLOWS } from '../src/index.js';
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`), ratio = (a, b, most, what = '') => assert.ok(a / b < most && b / a < most, `${what} ${a} is not within a factor of ${most} of ${b}`);
const HYD = { lat: 17.385, lon: 78.487, tz: 5.5 }, clock = (t) => { const m = /(\d+):(\d+) (am|pm)/.exec(t); return (m[1] % 12) + (m[3] === 'pm' ? 12 : 0) + m[2] / 60; };

test('the moon: Meeus, Astronomical Algorithms, examples 47.a and 48.a', () => {
  const j = julian({ y: 1992, m: 4, d: 12 }), jd = j - deltaT(j) / 86400, m = moonFrom(jd), a = moonAt(jd, { lat: 0, lon: 0 });
  near(m.lon, 133.167264, 1e-4); near(m.lat, -3.229126, 1e-5); near(m.km, 368409.7, 0.1); near(m.ra, 134.688469, 1e-4); near(m.dec, 13.768367, 1e-4); near(a.lit, 0.6786, 5e-4); near(a.phase, 69.0756, 0.01); assert.equal(a.waxing, true);
});
test('the moon from a place: JPL Horizons, Green Bank, 8 Nov 2028 23:34:54 UTC', () => {
  const jd = julian({ y: 2028, m: 11, d: 8 }, 23 + 34 / 60 + 54 / 3600), p = look(moonFrom(jd), jd, { lat: 38.433129, lon: 280.1601614 }); near(p.azimuth, 17.219373, 0.005); near(p.altitude, -33.379181, 0.005);
});
test('moonrise, moonset, height and phase over Hyderabad: timeanddate.com, January 2026', () => {
  for (const [d, rise, riseAz, set, setAz, high, highAlt, miles, lit] of [[1, '3:39 pm', 61, '4:20 am', 298, '10:33 pm', 79.3, 223930, 95.6], [6, '9:02 pm', 77, '9:13 am', 286, '2:41 am', 89.7, 231718, 91.9], [14, '2:58 am', 116, '2:11 pm', 243, '8:35 am', 46.6, 251904, 19.6], [20, '7:54 am', 109, '7:30 pm', 253, '1:40 pm', 54.8, 242593, 2.4], [27, '12:31 pm', 66, '1:02 am', 292, '7:17 pm', 83.1, 228992, 65.6], [31, '4:38 pm', 63, '5:19 am', 298, '11:28 pm', 82.9, 228611, 98.1]]) {
    const date = { y: 2026, m: 1, d }, X = crossings('moon', date, HYD); for (const [up, t, az] of [[true, rise, riseAz], [false, set, setAz]]) { const x = X.find((c) => c.up === up); near(x.hour, clock(t), 1.6 / 60, `day ${d} ${up ? 'rise' : 'set'}`); const jd = julian(date, x.hour, 5.5); near(look(moonFrom(jd), jd, HYD).azimuth, az, 1); }
    const m = moonAt(julian(date, clock(high), 5.5), HYD); near(m.altitude, highAlt, 0.25, `day ${d} height`); near(m.lit * 100, lit, 0.4, `day ${d} lit`); near(m.km / 1.609344, miles, 4000);
  }
});
test('phases and an eclipse: the total eclipse of 3 March 2026 (NASA: greatest 11:33:37 UT, total 11:04 to 12:03, first shadow 9:50)', () => {
  const at = (h) => moonAt(julian({ y: 2026, m: 3, d: 3 }, h), HYD); near((nextPhase(julian({ y: 2026, m: 2, d: 20 }), 180) - julian({ y: 2026, m: 3, d: 3 }, 11.633)) * 24, 0, 0.05); // full moon 11:38 UT
  for (const h of [11.15, 11.56, 11.95]) assert.ok(at(h).shade < 1e-3, `in the shadow at ${h}`); for (const h of [10.95, 12.2]) assert.ok(at(h).shade > 1e-3 && at(h).shade < 0.4); assert.ok(at(9.7).shade >= 0.5 && at(8).shade === 1);
  assert.equal(phaseName({ lit: 0.8, waxing: true }), 'Waxing gibbous'); assert.equal(phaseName({ lit: 0.5, waxing: false }), 'Last quarter');
});
test('the sun: the same place and moment Build is tested with (Reda and Andreas, NREL 2004), and a night that runs past midnight', () => {
  const place = { lat: 39.742476, lon: -105.1786, tz: -7 }, jd = julian({ y: 2003, m: 10, d: 17 }, 12 + 30.5 / 60, -7), p = look(sunFrom(jd), jd, place); near(90 - p.altitude, 50.11162, 0.02); near(p.azimuth, 194.34024, 0.02);
  const X = crossings('sun', { y: 2026, m: 2, d: 14 }, HYD); near(X[0].hour, clock('6:43 am'), 0.02); near(X[1].hour, clock('6:17 pm'), 0.02); // timeanddate.com
  const d = { y: 2026, m: 12, d: 25 }, n = nightOf(d, 22, HYD), e = nightOf(d, 3, HYD); assert.ok(n.from > 17 && n.to > 30 && n.to < 31.5); near(e.to, n.to - 24, 0.02); assert.equal(nightOf({ y: 2026, m: 6, d: 21 }, 12, { lat: 80, lon: 0, tz: 0 }), null);
});
test('sun through clean and hazy air: the IES clear sky, Seidelmann\'s table, and nothing made from nothing', () => {
  for (const h of [90, 60, 30, 20]) { const s = Math.sin(h * Math.PI / 180), b = beam(SUN, h, 0.1); ratio(b.straight, 127500 * Math.exp(-0.21 / s), 1.05, `straight at ${h}`); ratio(b.sky, 800 + 15500 * Math.sqrt(s), 1.15, `sky at ${h}`); } // IES (1984), clear sky
  for (const [h, lux] of [[90, 129000], [60, 103000], [30, 46300], [10, 11100]]) { const b = beam(SUN, h, 0.2); ratio(b.flat + b.sky, lux, 1.2, `all at ${h}`); }
  for (const [h, lux] of [[0, 759], [-6, 3.41], [-12, 0.0081], [-18, 0.00065]]) ratio(dusk(h), lux, 1.02); // Seidelmann (1992): sunset, end of civil, nautical and astronomical twilight
  let last = Infinity; for (let h = 20; h >= -18; h -= 0.1) { const s = sunlight(h, 0.45), all = s.flat + s.sky; assert.ok(all <= last * 1.02, `dusk only falls, at ${h}`); assert.ok(s.sky >= 0 && s.flat >= 0); last = all; }
  for (const haze of [0, 0.3, 1, 1.5]) for (const mu of [0.05, 0.3, 0.6, 1]) { const t = through(mu, haze, 0); assert.ok(t.all > 0 && t.all < 1 && t.all >= t.beam * 0.98); } const a = beam(SUN, 45, 0.1), b = beam(SUN, 45, 0.8); assert.ok(b.straight < a.straight * 0.5 && b.sky > a.sky * 1.5 && b.flat + b.sky < a.flat + a.sky);
  near(mass(90), 1, 1e-3); near(mass(0), 38, 0.5); near(viewFromHaze(hazeFromView(8)), 8, 1e-9); near(hazeFromView(23), 0.235, 0.03);
});
test('moonlight: how bright it is, by height and phase', () => {
  const m = { km: 384400, waxing: true }, all = (o, h, z) => { const b = moonlight(o, h, z); return b.flat + b.sky; };
  const bright = all({ km: 351000, waxing: false, phase: 5 }, 55.5, 0.1); ratio(bright, 0.26, 1.15, 'Kyba, Mohar and Posch (2017), measured 14 Nov 2016'); assert.ok(all({ km: 356500, waxing: true, phase: 1.6 }, 90, 0.1) < 0.4, 'no moon gives more than about 0.3 to 0.4 lx');
  for (const [h, lux] of [[90, 0.269], [45, 0.164]]) ratio(all({ ...m, phase: 6 }, h, 0.15), lux, 1.15, `Seidelmann, full, ${h}°`); for (const [h, lux] of [[90, 0.0319], [45, 0.0195]]) ratio(all({ ...m, phase: 90 }, h, 0.15), lux, 1.25, `Seidelmann, half, ${h}°`);
  assert.ok(moonOut({ ...m, phase: 90 }) / moonOut({ ...m, phase: 7 }) < 0.13, 'a half moon gives about a tenth, not a half'); assert.ok(moonOut({ ...m, phase: 60 }) > moonOut({ ...m, phase: 60, waxing: false }), 'a growing moon is the brighter one'); assert.ok(moonOut({ ...m, phase: 5, shade: 2e-5 }) < 1e-5);
});
test('the moonlit sky: Krisciunas and Schaefer (1991), table 2, in nanolamberts', () => {
  const haze = 0.172 / 1.0857 - CLEAN - OZONE, source = { altitude: 30, azimuth: 0 }, nL = 3.183e-6;
  for (const [phase, row] of [[30, [1160, 530, 437, 818]], [60, [541, 247, 204, 381]], [90, [217, 99, 82, 153]]]) { const L = scattered(source, moonlight({ km: 384400, waxing: true, phase }, 30, haze).sky, haze); [[60, 0], [90, 0], [60, 180], [30, 180]].forEach(([alt, azimuth], i) => ratio(L({ alt, dir: dirOf({ altitude: alt, azimuth }) }) / nL, row[i], 1.2, `phase ${phase}, ${alt}° up`)); }
  const b = moonlight({ km: 384400, waxing: true, phase: 10 }, 40, 0.4), L = scattered({ altitude: 40, azimuth: 120 }, b.sky, 0.4); let sum = 0; for (const p of PATCHES) sum += L(p) * p.sr * p.up; near(sum / b.sky, 1, 1e-6, 'the patches add up to the light of the sky');
});
test('the dark sky and its stars', () => {
  near(toMag(fromMag(21.6)), 21.6, 1e-9); near(S10 / 3.183e-6, 0.263, 0.002); // Krisciunas and Schaefer: one S10 is 0.263 nL
  assert.equal(dust(180, 0), 180); assert.equal(dust(-90, 30), 103); assert.equal(dust(270, 30), 103); near(dust(97.5, 0), 184, 1e-9); near(faint(0), 285, 1e-9); // Leinert et al. (1998), table 16
  const pole = darkSky(90, { milky: 60, lon: 0, off: 60 }, 180, 0.05); near(toMag(pole.stars + pole.air), 21.9, 0.15, 'Benn and Ellison (1998), La Palma');
  const s = skyAt({ place: HYD, date: { y: 2026, m: 12, d: 9 }, hour: 23, air: { haze: 0.1, mag: 22 } }); ratio(s.total, 6.5e-4, 1.6, 'Seidelmann: the night sky alone gives 0.65 mlx'); assert.equal(s.ground.city, 0);
  assert.equal(stars().length, 5044); near(starLux(0), 2.54e-6, 5e-8); near(faintest(fromMag(21.9)), 6.58, 0.02);
  const v = where([Math.cos(-28.936 * Math.PI / 180) * Math.cos(266.405 * Math.PI / 180), Math.cos(-28.936 * Math.PI / 180) * Math.sin(266.405 * Math.PI / 180), Math.sin(-28.936 * Math.PI / 180)]); near(v.milky, 0, 0.01, 'the middle of the Milky Way'); const d = [0.3, 0.5, Math.sqrt(0.66)], r = fromSky(toSky(d, 17, 200), 17, 200); d.forEach((x, i) => near(r[i], x, 1e-12));
  const jd = julian({ y: 2026, m: 6, d: 1 }, 21, 0), sirius = stars(2026)[0]; near(sirius.mag, -1.46, 0.05); near(Math.asin(sirius.v[2]) * 180 / Math.PI, -16.75, 0.03, 'Sirius in 2026'); assert.ok(jd > 0);
});
test('city light: Garstang\'s Denver, and skies measured over Berlin and Balaguer', () => {
  const over = (c, haze) => toMag(glowOf(c, haze)(90, 0) + fromMag(21.9)), D = { people: 1.3e6, km: 40, radius: 12 }; near(over({ ...D, up: 0.15 }, 0.1), 21.2, 0.1, 'Garstang (1991)'); near(over({ ...D, up: 0.075 }, 0.1), 21.42, 0.1, 'half the light sent up');
  const flat = (f) => PATCHES.reduce((a, p) => a + f(p.alt, p.az) * p.sr * p.up, 0), at = (c, z) => { const f = glowTable(c, z); return [f(90, 0) * 1e3 + 0.2, flat(f) * 1e3 + 0.9]; }; // with the natural sky, in mcd/m² and mlx
  for (const [km, zen, lux] of [[0, 11.3, 72.6], [28, 0.67, 4.6], [34.5, 0.42, 2.6], [43.5, 0.33, 1.8], [58.5, 0.26, 1.3]]) { const r = at({ people: 3.6e6, km, radius: 15 }, 0.15); ratio(r[0], zen, 1.3, `Berlin, ${km} km, overhead`); ratio(r[1], lux, 1.4, `Berlin, ${km} km, on the ground`); } // Jechow, Kyba and Hölker (2022), table 1
  for (const [km, zen, lux] of [[1.1, 1.16, 5.6], [2.2, 0.62, 3.4], [27.2, 0.21, 1.15]]) { const r = at({ people: 17000, km }, 0.15); ratio(r[0], zen, 1.3, `Balaguer, ${km} km`); ratio(r[1], lux, 1.65); } // Jechow et al. (2017)
  const f = glowTable({ people: 5e6, km: 40 }, 0.2); assert.ok(f(10, 0) > 5 * f(10, 180), 'it lies towards the city'); const c = { people: 5e6, km: 0 }, far = { people: 5e6, km: 60 }; assert.ok(glowOf(c, 0.6)(90, 0) > 1.2 * glowOf(c, 0.05)(90, 0), 'haze over a city brightens its sky'); assert.ok(glowOf(far, 0.6)(90, 0) < 0.6 * glowOf(far, 0.1)(90, 0), 'and hides a far one');
  const g = glowFromReading(fromMag(18), 0.4, 0.4); near(toMag(g(90)), 18, 1e-6); const k = flat(g) / fromMag(18); assert.ok(k > 4.6 && k < 9, `light on the ground against the sky overhead: ${k}; measured 4.6 to 7.4 over Berlin`);
});
test('all of it together: what haze and city light do to a night', () => {
  const night = (d, air) => skyAt({ place: HYD, date: { y: 2026, m: 12, d }, hour: 22, air }), clean = { haze: 0.1, mag: 22 }, city = { haze: 0.45, mag: 18 }, full = night(24, clean), fullCity = night(24, city), none = night(9, clean), noneCity = night(9, city);
  assert.ok(full.total > 100 * none.total && full.total < 0.3); assert.ok(noneCity.total > 20 * none.total); near(noneCity.overhead, 18, 0.1); assert.ok(fullCity.ground.moon < full.ground.moon * 0.75 && fullCity.ground.moonsky > full.ground.moonsky); assert.ok(none.seen().length > 1200 && none.seen().length < 3000); assert.ok(full.seen().length < none.seen().length / 4 && noneCity.seen().length < 200);
  const up = onSurface(none, [0, 0, 1]); near(up.total / none.total, 1, 0.15); const wall = onSurface(full, [-Math.sin(full.moon.azimuth * Math.PI / 180) * -1, Math.cos(full.moon.azimuth * Math.PI / 180), 0]), away = onSurface(full, [-Math.sin(full.moon.azimuth * Math.PI / 180), -Math.cos(full.moon.azimuth * Math.PI / 180), 0]); assert.ok(wall.straight > 0.1 && away.straight === 0 && wall.total > 5 * away.total); assert.equal(onSurface(full, [0, 0, 1], { lit: { sun: 0, moon: 0 } }).straight, 0);
  const day = skyAt({ place: HYD, date: { y: 2026, m: 12, d: 25 }, hour: 12.2, air: city }); assert.ok(day.total > 60000 && day.total < 110000); assert.equal(day.seen().length, 0);
  assert.equal(luxWords(0.214), '0.21 lx'); assert.equal(luxWords(0.00065), '0.65 mlx'); assert.equal(luxWords(84234), '84,200 lx'); assert.equal(luxWords(0), '0 lx'); assert.equal(hazeName(0.5), 'City haze'); assert.equal(glowName(19.3), 'Suburb'); assert.ok(HAZES.length && GLOWS.length);
});
