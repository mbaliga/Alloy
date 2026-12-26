// What the sky gives this building: the air of its site, which part of the sky each window sees, and the light and hours of moonlight on it. The sky itself is packages/sky.
import { PATCHES, onSurface, dirOf, sunNow, moonAt, julian, lift, nightOf } from '../../packages/sky/src/index.js';
import { SKY_START } from './doc.js';
const R = Math.PI / 180;
/** The air and the lamps of a site, as packages/sky wants them. */
export function airOf(site) { const haze = site.haze ?? SKY_START.haze; return site.town ? { haze, town: { people: site.town, km: site.townKm ?? 0, dir: site.townDir ?? 0 } } : { haze, mag: site.skyMag ?? SKY_START.mag, magAt: site.skyMagAt ?? SKY_START.haze }; }
/** From east, north, up to the building's axes, and back. north: degrees the north arrow is turned clockwise from +Y, as in sun.js. */
export const toPlan = ([e, n, u], north = 0) => { const c = Math.cos(north * R), s = Math.sin(north * R); return [e * c + n * s, n * c - e * s, u]; };
export const toEast = ([x, y, z], north = 0) => toPlan([x, y, z], -north);

/** The part of the sky one pane sees past the building and its neighbours, patch by patch, from the middle of the glass. pane: { n, at } from sunHours; hit: from shadower. */
export function paneSees(pane, id, hit, north) {
  const n = toEast(pane.n, north), skip = new Set([id]), out = new Float32Array(PATCHES.length), o = pane.at[4]; PATCHES.forEach((p, i) => { if (p.dir[0] * n[0] + p.dir[1] * n[1] + p.dir[2] * n[2] > 0) out[i] = hit(o, toPlan(p.dir, north), skip) ? 0 : 1; }); return out;
}
/** How much of a pane a light in the sky shines on, 0 to 1. body: { altitude, azimuth }. */
export function lit(pane, id, hit, north, body, points = pane.at) { if (body.altitude <= 0) return 0; const v = toPlan(dirOf(body), north); if (v[0] * pane.n[0] + v[1] * pane.n[1] + v[2] * pane.n[2] <= 0) return 0; const skip = new Set([id]); return points.filter((p) => !hit(p, v, skip)).length / points.length; }
/** Light on the outside of a pane now, in lux. */
export function paneLight(pane, id, hit, north, now, sees) { return onSurface(now, toEast(pane.n, north), { sees, lit: { sun: now.straight.sun > 0 ? lit(pane, id, hit, north, now.sun) : 0, moon: now.straight.moon > 0 ? lit(pane, id, hit, north, now.moon) : 0 } }); }
/** Where the moon stands through a night, every `step` minutes: what moonHours needs, worked out once for all windows. */
export function moonPath(night, date, site, step = 10) { if (!night) return []; const out = []; for (let h = night.from + step / 120; h < night.to; h += step / 60) { const m = moonAt(julian(date, h, site.tz), site), altitude = m.altitude + lift(m.altitude); if (altitude > 0) out.push({ altitude, azimuth: m.azimuth, hours: step / 60 }); } return out; }
/** Hours in a night that the moon shines straight on a pane. */
export const moonHours = (pane, id, hit, north, path) => path.reduce((a, m) => a + m.hours * lit(pane, id, hit, north, m, [pane.at[0], pane.at[4], pane.at[8]]), 0);
/** The hour of a night when the moon is highest, or the middle of the night when it does not come up. */
export function moonTop(night, date, site) { let best = (night.from + night.to) / 2, top = 0; for (let h = night.from + 0.75; h < night.to - 0.75; h += 0.1) { const a = moonAt(julian(date, h, site.tz), site).altitude; if (a > top) { top = a; best = h; } } return best; }
export const sunUp = (jd, site) => sunNow(jd, site).altitude > -0.8333; export { nightOf };

// ── colours: a guide to how bright the sky is, on a scale the screen can show. Real numbers stand beside it.
const SKY = [[3, [0.933, 0.945, 0.953]], [6, [0.64, 0.74, 0.82]], [9, [0.35, 0.47, 0.6]], [12, [0.17, 0.25, 0.37]], [15, [0.105, 0.15, 0.235]], [17.5, [0.07, 0.1, 0.165]], [19.5, [0.042, 0.063, 0.11]], [21, [0.024, 0.038, 0.07]], [22.5, [0.012, 0.02, 0.04]]];
/** mag: brightness in magnitudes per square arcsecond; lamps: the city's share of it, which turns it warm. */
export function skyColour(mag, lamps = 0) {
  let i = 1; while (i < SKY.length - 1 && mag > SKY[i][0]) i++; const [m0, a] = SKY[i - 1], [m1, b] = SKY[i], t = Math.max(0, Math.min(1, (mag - m0) / (m1 - m0))), c = a.map((x, k) => x + (b[k] - x) * t), y = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, w = [y * 1.55, y * 1.02, y * 0.62], k = lamps * 0.75; return c.map((x, j) => x + (w[j] - x) * k);
}
/** How light to draw the ground, against full day as 1. felt: as dark as it feels, by Stevens' cube root; otherwise lifted so it can be read, with a darker night still darker. */
export function shown(lux, felt) { if (felt) return Math.min(1, Math.cbrt(lux / 80000)); const x = Math.log10(Math.max(lux, 1e-6)) + 0.5, t = Math.max(0, Math.min(1, x / 3.5)); return 0.3 + 0.7 * t * t * (3 - 2 * t) + 0.06 * Math.max(-2.8, Math.min(0, x)); }
