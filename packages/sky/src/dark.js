// The light of a night with no moon and no lamps: stars and the Milky Way, sunlight on dust between the planets, and the faint glow the upper air has of its own.
// Leinert et al. (1998), Astronomy and Astrophysics Supplement 127, 1; Benn and Ellison (1998), La Palma Technical Note 115, for the stars.
import { R, clamp } from './place.js';
import { mass, CLEAN, OZONE } from './air.js';
/** Brightness in candela per square metre from magnitudes per square arcsecond (V), and back (Garstang 1986). */
export const fromMag = (m) => 1.08e5 * 10 ** (-0.4 * m), toMag = (l) => -2.5 * Math.log10(l / 1.08e5);
/** One star of magnitude 10 in each square degree, the unit these tables use. */
export const S10 = fromMag(27.7815);
/** The upper air's own glow, straight up, in S10: a middle value. It is about 1.6 times that when the sun is most active. */
export const AIRGLOW = 145;
// Sunlight on the dust between the planets (zodiacal light) in S10, by degrees from the sun along the ecliptic (rows) and off it (columns): Leinert's table 16, with its empty corner near the sun held at the nearest value.
const FROM = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180], OFF = [0, 5, 10, 15, 20, 25, 30, 45, 60, 75, 90], DUST = [
  [9e3, 9e3, 3700, 2450, 1260, 770, 500, 215, 117, 78, 60], [9e3, 9e3, 3700, 2300, 1200, 740, 490, 212, 117, 78, 60], [9e3, 9e3, 3700, 1930, 1070, 675, 460, 206, 116, 78, 60], [9000, 5300, 2690, 1450, 870, 590, 410, 196, 114, 78, 60], [5000, 3500, 1880, 1100, 710, 495, 355, 185, 110, 77, 60],
  [3000, 2210, 1350, 860, 585, 425, 320, 174, 106, 76, 60], [1940, 1460, 955, 660, 480, 365, 285, 162, 102, 74, 60], [1290, 990, 710, 530, 400, 310, 250, 151, 98, 73, 60], [925, 735, 545, 415, 325, 264, 220, 140, 94, 72, 60], [710, 570, 435, 345, 278, 228, 195, 130, 91, 70, 60],
  [395, 345, 275, 228, 190, 163, 143, 105, 81, 67, 60], [264, 248, 210, 177, 153, 134, 118, 91, 73, 64, 60], [202, 196, 176, 151, 130, 115, 103, 81, 67, 62, 60], [166, 164, 154, 133, 117, 104, 93, 75, 64, 60, 60], [147, 145, 138, 120, 108, 98, 88, 70, 60, 58, 60],
  [140, 139, 130, 115, 105, 95, 86, 70, 60, 57, 60], [140, 139, 129, 116, 107, 99, 91, 75, 62, 56, 60], [153, 150, 140, 129, 118, 110, 102, 81, 64, 56, 60], [180, 166, 152, 139, 127, 116, 105, 82, 65, 56, 60]];
const spot = (list, x) => { let i = 1; while (i < list.length - 1 && x > list[i]) i++; return [i - 1, clamp((x - list[i - 1]) / (list[i] - list[i - 1]), 0, 1)]; };
export function dust(fromSun, off) { const [i, u] = spot(FROM, Math.abs(((fromSun + 540) % 360) - 180)), [j, v] = spot(OFF, Math.abs(off)); return (1 - u) * ((1 - v) * DUST[i][j] + v * DUST[i][j + 1]) + u * ((1 - v) * DUST[i + 1][j] + v * DUST[i + 1][j + 1]); }
/** Stars too faint to see one by one, and dust they light, in S10, by degrees from the Milky Way's middle line. */
export const faint = (off) => 25 + 250 * Math.exp(-Math.abs(off) / 20) + 10;

// Turning directions between the ways of naming them. Vectors: x to RA 0, z to the north pole.
const POLE = [192.85948, 27.12825], unit = (a, d) => [Math.cos(d * R) * Math.cos(a * R), Math.cos(d * R) * Math.sin(a * R), Math.sin(d * R)], GP = unit(...POLE);
/** Degrees off the Milky Way's middle line, and ecliptic longitude and latitude, of a unit vector in the sky. */
export function where(v) { const e = 23.4365 * R, y = v[1] * Math.cos(e) + v[2] * Math.sin(e), z = -v[1] * Math.sin(e) + v[2] * Math.cos(e); return { milky: Math.asin(clamp(v[0] * GP[0] + v[1] * GP[1] + v[2] * GP[2])) / R, lon: Math.atan2(y, v[0]) / R, off: Math.asin(clamp(z)) / R }; }
/** The sky vector of a direction over a place [east, north, up]. sky: how far the sky has turned there, in degrees. */
export function toSky([e, n, u], lat, sky) { const s = Math.sin(lat * R), c = Math.cos(lat * R), a = sky * R, x = u * c - n * s, z = n * c + u * s; return [x * Math.cos(a) - e * Math.sin(a), x * Math.sin(a) + e * Math.cos(a), z]; }
export function fromSky([x, y, z], lat, sky) { const s = Math.sin(lat * R), c = Math.cos(lat * R), a = sky * R, p = x * Math.cos(a) + y * Math.sin(a), e = -x * Math.sin(a) + y * Math.cos(a); return [e, z * c - p * s, p * c + z * s]; }

/** Light spread over the sky loses less than a point does, because what is scattered out of one direction comes back from others: three quarters of it (Duriscoe 2013). */
export const SPREAD = 0.75;
export const kept = (alt, haze) => Math.exp(-SPREAD * (CLEAN + OZONE + haze) * mass(alt));
/** How much brighter the air's own glow is off the vertical, seen edge on in a thin layer 87 km up (van Rhijn). */
export const slant = (alt) => 1 / Math.sqrt(1 - (6378 / 6465) ** 2 * Math.cos(alt * R) ** 2);
/** Brightness of the natural dark sky in a direction, in cd/m²: { stars, air } as they reach the ground. at: from where(); sunLon: the sun's ecliptic longitude. */
export function darkSky(alt, at, sunLon, haze) { const k = S10 * kept(alt, haze); return { stars: k * faint(at.milky), air: k * (AIRGLOW * slant(alt) + dust(at.lon - sunLon, at.off)) }; }
