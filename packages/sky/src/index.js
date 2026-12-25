// The light a place gets at a moment, day or night, and from what. No screen code: Alloy Build and Alloy Plan both read it.
import { R, clamp, julian, turned, lift, sunNow, moonAt } from './place.js';
import { PATCHES, dirOf, scattered, sunlight } from './air.js';
import { moonlight } from './moonlight.js';
import { darkSky, toSky, fromSky, where, fromMag, toMag, kept } from './dark.js';
import { stars, starLux, faintest, dimmed, OVERHEAD } from './stars.js';
import { glowTable, glowFromReading } from './glow.js';
export * from './place.js'; export * from './air.js'; export * from './moonlight.js'; export * from './dark.js'; export * from './stars.js'; export * from './glow.js';

/** The air and the lamps of a place. haze: optical depth at 550 nm. mag: how bright the night sky is overhead with no moon, in magnitudes per square arcsecond, read when the haze was magAt. town: { people, km, dir } instead of a reading. */
export const HAZES = [['Very clear', 0.05], ['Clear', 0.12], ['Light haze', 0.25], ['City haze', 0.45], ['Thick haze', 0.7], ['Smog', 1.2]];
export const GLOWS = [['Middle of a big city', 17.5], ['City', 18.5], ['Suburb', 19.5], ['Edge of a town', 20.5], ['Countryside', 21.3], ['No lamps near', 22]];
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a));
export const hazeName = (h) => nearest(HAZES, h)[0], glowName = (m) => nearest(GLOWS, m)[0];

/** The night sky overhead with no lamps in clear air. What a reading has beyond this is city light. */
export const NATURAL = 21.7;

let last = null;
/** The city's share of the sky as (alt, azimuth) -> cd/m². Kept until the settings change. */
export function cityGlow({ haze, mag, magAt = haze, town }) {
  const key = JSON.stringify([haze, mag, magAt, town]); if (last?.key === key) return last.f; let f;
  if (town) { const t = glowTable({ people: town.people, km: town.km }, haze); f = (alt, az) => t(alt, az - (town.dir || 0)); }
  else { const lamps = fromMag(mag) - fromMag(NATURAL); f = lamps > 1e-8 ? glowFromReading(lamps, magAt, haze) : () => 0; }
  last = { key, f }; return f;
}

/**
 * Everything about the light of a place at a clock hour.
 *   place: { lat, lon, tz }, date: { y, m, d }, hour (may run past 24), air: { haze, mag, magAt, town }
 * Gives sun and moon (altitude as the eye sees it), ground: lux on open ground by source, sky: brightness of each patch in cd/m², at(p): of any direction, lamps(alt, az): the
 * city's part of it, overhead (mag/arcsec²), and seen(): the stars.
 */
export function skyAt({ place, date, hour, air }) {
  const jd = julian(date, hour, place.tz), haze = air.haze, up = (o) => ({ ...o, altitude: o.altitude + lift(o.altitude) }), sun = up(sunNow(jd, place)), moon = up(moonAt(jd, place)), turn = turned(jd, place.lon), city = cityGlow(air);
  const S = sunlight(sun.altitude, haze, sun.au), M = moonlight(moon, moon.altitude, haze), bySun = scattered(sun, S.sky, haze), byMoon = scattered(moon, M.sky, haze), dark = (alt, at) => darkSky(alt, at, sun.lon, haze);
  const g = { sun: S.flat, day: S.sky, moon: M.flat, moonsky: M.sky, stars: 0, air: 0, city: 0 }, sky = new Float64Array(PATCHES.length);
  PATCHES.forEach((p, i) => { const d = dark(p.alt, where(toSky(p.dir, place.lat, turn))), c = city(p.alt, p.az), k = p.sr * p.up; g.stars += d.stars * k; g.air += d.air * k; g.city += c * k; sky[i] = d.stars + d.air + c + bySun(p) + byMoon(p); });
  const all = stars(date.y); let points = 0; for (const s of all) { if (s.mag > 4) break; const u = fromSky(s.v, place.lat, turn)[2]; if (u > 0) points += starLux(s.mag) * u * kept(Math.asin(u) / R, haze); } g.stars += points * 1.78; // those from magnitude 4 to 6 add another 78 % between them
  const total = Object.values(g).reduce((a, b) => a + b, 0), at = (p, star) => { const d = dark(p.alt, star || where(toSky(p.dir, place.lat, turn))); return d.stars + d.air + city(p.alt, p.az) + bySun(p) + byMoon(p); }, top = at({ alt: 90, az: 0, dir: [0, 0, 1] });
  return {
    jd, sun, moon, turn, ground: g, total, sky, at, overhead: toMag(top), lamps: city, straight: { sun: S.straight, moon: M.straight },
    /** The stars an eye would find: [{ dir [east, north, up], mag (as it looks overhead in clear air), colour }]. */
    seen() { const out = []; if (sun.altitude > -4) return out; for (const s of all) { const dir = fromSky(s.v, place.lat, turn); if (dir[2] < 0.02) continue; const alt = Math.asin(clamp(dir[2])) / R, mag = s.mag + dimmed(alt, haze) - OVERHEAD, az = Math.atan2(dir[0], dir[1]) / R; if (mag <= faintest(at({ alt, az, dir }, s))) out.push({ dir, mag, colour: s.colour }); } return out; },
  };
}
/**
 * Light on a flat surface in lux: { straight, sky, ground, total }. normal: unit vector [east, north, up]. sees: which patches of the sky it sees (0 to 1 each), all when left out;
 * lit: { sun, moon }, the part of it each shines on; back: how much of the light on the ground comes off it again.
 */
export function onSurface(now, normal, { sees, lit = { sun: 1, moon: 1 }, back = 0.2, seesGround = 1 } = {}) {
  const dot = (d) => Math.max(0, d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2]); let sky = 0; PATCHES.forEach((p, i) => { const k = dot(p.dir); if (k > 0) sky += now.sky[i] * p.sr * k * (sees ? sees[i] : 1); });
  const straight = now.straight.sun * dot(dirOf(now.sun)) * lit.sun + now.straight.moon * dot(dirOf(now.moon)) * lit.moon, ground = back * now.total * (1 - normal[2]) / 2 * seesGround; return { straight, sky, ground, total: straight + sky + ground };
}
/** Lux as people read it: 98,000 lx, 0.21 lx, 1.4 mlx. */
export function luxWords(v) { if (!(v > 1e-7)) return '0 lx'; const two = (x) => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2)); return v >= 0.01 ? (v >= 1000 ? `${(Math.round(v / 100) * 100).toLocaleString('en-US')} lx` : `${two(v)} lx`) : `${two(v * 1000)} mlx`; }
