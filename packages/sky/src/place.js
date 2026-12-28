// Where the sun and the moon are, seen from a place. Angles in degrees, azimuth clockwise from north. The moon follows Meeus, Astronomical
// Algorithms, chapter 47 (within about 10 arcseconds); the sun chapter 25 (0.01°).
import { LR, B } from './moon-terms.js';
export const R = Math.PI / 180, clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));
const turn = (x) => ((x % 360) + 360) % 360, sin = (d) => Math.sin(d * R), cos = (d) => Math.cos(d * R), asin = (x) => Math.asin(clamp(x)) / R, acos = (x) => Math.acos(clamp(x)) / R, atan2 = (y, x) => Math.atan2(y, x) / R;

/** Julian day of a clock time. date: { y, m, d }; hour: clock hours, which may run past 24 into the next day; tz: hours from UTC. */
export const julian = ({ y, m, d }, hour = 0, tz = 0) => Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 + (hour - tz) / 24;
/** Seconds between the clocks and the even time the sky keeps: Espenak and Meeus' polynomials for 1986 to 2050, held at the ends. */
export function deltaT(jd) { const y = clamp(2000 + (jd - 2451545) / 365.25, 1986, 2050), t = y - 2000; return y < 2005 ? 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5 : 62.92 + 0.32217 * t + 0.005589 * t * t; }
const century = (jd) => (jd + deltaT(jd) / 86400 - 2451545) / 36525;
/** The Earth's small nod and the tilt of its axis, in degrees (Meeus chapter 22, to 0.5 arcseconds). */
export function axis(T) {
  const om = 125.04452 - 1934.136261 * T, L = 280.4665 + 36000.7698 * T, l = 218.3165 + 481267.8813 * T;
  return { nod: (-17.2 * sin(om) - 1.32 * sin(2 * L) - 0.23 * sin(2 * l) + 0.21 * sin(2 * om)) / 3600, tilt: 23.4392911 - 0.0130042 * T + (9.2 * cos(om) + 0.57 * cos(2 * L) + 0.1 * cos(2 * l) - 0.09 * cos(2 * om)) / 3600 };
}
const equator = (lon, lat, e) => ({ ra: turn(atan2(sin(lon) * cos(e) - Math.tan(lat * R) * sin(e), cos(lon))), dec: asin(sin(lat) * cos(e) + cos(lat) * sin(e) * sin(lon)) });

/** The sun from the middle of the Earth: ecliptic longitude, right ascension, declination, distance in astronomical units. */
export function sunFrom(jd) {
  const T = century(jd), M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T), C = sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sin(2 * M) * (0.019993 - 0.000101 * T) + sin(3 * M) * 0.000289, a = axis(T);
  const au = 1.000001018 * (1 - e * e) / (1 + e * cos(M + C)), lon = turn(280.46646 + T * (36000.76983 + T * 0.0003032) + C + a.nod - 0.005691 / au); return { lon, lat: 0, au, ...equator(lon, 0, a.tilt) };
}
/** The moon from the middle of the Earth: ecliptic longitude and latitude, right ascension, declination, distance in kilometres. */
export function moonFrom(jd) {
  const T = century(jd), Lm = 218.3164477 + T * (481267.88123421 + T * (-0.0015786 + T * (1 / 538841 - T / 65194000))), D = 297.8501921 + T * (445267.1114034 + T * (-0.0018819 + T * (1 / 545868 - T / 113065000))), M = 357.5291092 + T * (35999.0502909 + T * (-0.0001536 + T / 24490000));
  const m = 134.9633964 + T * (477198.8675055 + T * (0.0087414 + T * (1 / 69699 - T / 14712000))), F = 93.272095 + T * (483202.0175233 + T * (-0.0036539 + T * (-1 / 3526000 + T / 863310000))), E = 1 - T * (0.002516 + 0.0000074 * T), A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.29 * T, A3 = 313.45 + 481266.484 * T;
  let l = 3958 * sin(A1) + 1962 * sin(Lm - F) + 318 * sin(A2), r = 0, b = -2235 * sin(Lm) + 382 * sin(A3) + 175 * (sin(A1 - F) + sin(A1 + F)) + 127 * sin(Lm - m) - 115 * sin(Lm + m);
  for (let i = 0; i < LR.length; i += 6) { const a = LR[i] * D + LR[i + 1] * M + LR[i + 2] * m + LR[i + 3] * F, k = E ** Math.abs(LR[i + 1]); l += LR[i + 4] * k * sin(a); r += LR[i + 5] * k * cos(a); }
  for (let i = 0; i < B.length; i += 5) b += B[i + 4] * E ** Math.abs(B[i + 1]) * sin(B[i] * D + B[i + 1] * M + B[i + 2] * m + B[i + 3] * F);
  const a = axis(T), lat = b / 1e6, lon = turn(Lm + l / 1e6 + a.nod); return { lon, lat, km: 385000.56 + r / 1000, ...equator(lon, lat, a.tilt) };
}
/** The angle the sky has turned through at a longitude, east positive (apparent sidereal time). */
export function turned(jd, lon) { const d = jd - 2451545, T = d / 36525, a = axis(T); return turn(280.46061837 + 360.98564736629 * d + T * T * (0.000387933 - T / 38710000) + a.nod * cos(a.tilt) + lon); }
/** How much the air lifts a true altitude (Saemundsson 1986), in degrees, at sea level and 10 °C. */
export const lift = (alt) => (alt < -1.2 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * R) / 60 + 0.0000321);
/** Altitude and azimuth of a point in the sky. km: how near it is, for what is close enough to shift as the place moves off the middle of the Earth. Altitude is true: add lift() for what the eye sees. */
export function look({ ra, dec, km }, jd, { lat, lon }) {
  let H = turned(jd, lon) - ra;
  if (km) { const u = atan2(0.99664719 * sin(lat), cos(lat)), p = 6378.14 / km, x = p * cos(u), y = p * 0.99664719 * sin(u), A = cos(dec) * sin(H), Bq = cos(dec) * cos(H) - x, C = sin(dec) - y; H = atan2(A, Bq); dec = asin(C / Math.hypot(A, Bq, C)); km *= Math.hypot(A, Bq, C); }
  return { altitude: asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(H)), azimuth: turn(atan2(sin(H), cos(H) * sin(lat) - Math.tan(dec * R) * cos(lat)) + 180), ...(km ? { km } : {}) };
}
/** Degrees between two directions given as { ra, dec }. */
export const apart = (a, b) => acos(sin(a.dec) * sin(b.dec) + cos(a.dec) * cos(b.dec) * cos(a.ra - b.ra));

/**
 * The moon and the sun at a moment, for a place. phase: degrees at the moon between the sun and us (0 full, 180 new). lit: the bright part of its face.
 * waxing: it is growing. shade: how much of the moon the Earth's own shadow leaves, 1 except in an eclipse.
 */
export function moonAt(jd, place) {
  const m = moonFrom(jd), s = sunFrom(jd), au = 149597870.7, gap = apart(m, s), phase = atan2(s.au * au * sin(gap), m.km - s.au * au * cos(gap)), at = look(m, jd, place);
  // An eclipse: the shadow at the moon's distance is a circle opposite the sun (Meeus chapter 54, with the usual 2 % for the air).
  const off = 180 - gap, par = asin(6378.14 / m.km), sr = 0.2666 / s.au, umbra = 1.02 * (par + 0.0024 - sr), pen = 1.02 * (par + 0.0024 + sr), r = asin(1737.4 / m.km);
  const shade = off > pen + r ? 1 : off <= umbra - r ? 2e-5 : off >= umbra + r ? 1 - 0.5 * clamp((pen + r - off) / (pen - umbra), 0, 1) : 0.5 * (off - umbra + r) / (2 * r);
  return { ...at, phase, lit: (1 + cos(phase)) / 2, waxing: turn(m.lon - s.lon) < 180, age: turn(m.lon - s.lon), shade, au: s.au, ra: m.ra, dec: m.dec, sun: s };
}
export function sunNow(jd, place) { const s = sunFrom(jd); return { ...look(s, jd, place), au: s.au, ra: s.ra, dec: s.dec, lon: s.lon }; }

const RIM = { sun: -0.8333, moon: null };
/** How far the upper edge of the sun or moon is above the horizon as the eye sees it, in degrees. */
export function clear(which, jd, place) { if (which === 'sun') return look(sunFrom(jd), jd, place).altitude - RIM.sun; const m = look(moonFrom(jd), jd, place); return m.altitude + 34 / 60 + asin(1737.4 / m.km); }
/** The rises and sets of the sun or the moon in the clock hours from..to of a day: [{ up: true for a rise, hour }]. */
export function crossings(which, date, place, from = 0, to = 24) {
  const f = (h) => clear(which, julian(date, h, place.tz), place), out = []; let a = f(from);
  for (let h = from; h < to - 1e-9; h += 0.25) { const e = Math.min(to, h + 0.25), b = f(e); if (a < 0 !== b < 0) { let lo = h, hi = e; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (f(m) < 0 === a < 0) lo = m; else hi = m; } out.push({ up: a < 0, hour: (lo + hi) / 2 }); } a = b; }
  return out;
}
/** The night round an hour of a day, or the one after it when the sun is up: from sunset to sunrise in clock hours of that day. null when the sun does not set or rise. */
export function nightOf(date, hour, place) {
  const X = crossings('sun', date, place, hour - 24, hour + 48), up = clear('sun', julian(date, hour, place.tz), place) >= 0, set = up ? X.find((x) => !x.up && x.hour > hour) : [...X].reverse().find((x) => !x.up && x.hour <= hour); if (!set) return null;
  const rise = X.find((x) => x.up && x.hour > set.hour); return rise ? { from: set.hour, to: rise.hour } : null;
}
/** The next moment after jd when the moon has gone `age` degrees round from the sun: 0 new, 90 first quarter, 180 full, 270 last quarter. */
export function nextPhase(jd, age) { const f = (t) => turn(moonFrom(t).lon - sunFrom(t).lon - age); let t = jd + (360 - f(jd)) / 360 * 29.530588; for (let i = 0; i < 6; i++) { const g = f(t); t -= (g > 180 ? g - 360 : g) / 360 * 29.530588; } return t; }
/** What people call a moon. */
export function phaseName({ lit, waxing }) { return lit < 0.02 ? 'New moon' : lit > 0.98 ? 'Full moon' : Math.abs(lit - 0.5) < 0.04 ? (waxing ? 'First quarter' : 'Last quarter') : `${waxing ? 'Waxing' : 'Waning'} ${lit < 0.5 ? 'crescent' : 'gibbous'}`; }
