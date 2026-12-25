// What the air does to light: how much comes straight through and how much is scattered into the rest of the sky. One air for the sun, the moon and
// the stars, so haze acts on day and night alike. Green light (555 nm, where the eye is most sensitive) stands for all of it.
import { R, clamp } from './place.js';
const sin = (d) => Math.sin(d * R);
/** Optical depth of clean air at 555 nm (Rayleigh, sea level) and of the ozone above it. */
export const CLEAN = 0.0976, OZONE = 0.03;
/** Haze: how much of the light it stops it scatters on, and how strongly forward. Mid values for city haze in Dubovik et al. (2002). */
export const HAZE = { albedo: 0.9, forward: 0.68, height: 1.4 };
/** Air to look through towards an altitude, against straight up (Kasten and Young 1989). altitude: as the eye sees it, in degrees. */
export const mass = (alt) => 1 / (sin(Math.max(alt, 0)) + 0.50572 * (Math.max(alt, 0) + 6.07995) ** -1.6364);
/** Haze from how far one can see, in km, by day (Koschmieder: contrast of 2 %; haze thinning out over 1.4 km). And back. */
export const hazeFromView = (km) => Math.max(0, (3.912 / km - CLEAN / 8.4) * HAZE.height);
export const viewFromHaze = (haze) => 3.912 / (haze / HAZE.height + CLEAN / 8.4);

/** Total light on open ground under a layer of air, as a part of what falls on top of it: delta-Eddington (Joseph, Wiscombe and Weinman 1976; Shettle and Weinman 1970), with the ground giving part back. */
export function through(mu, haze, ground = 0.2) {
  const tO = OZONE, sR = CLEAN, sA = haze * HAZE.albedo, t0 = sR + haze, w0 = (sR + sA) / t0, g0 = sA * HAZE.forward / (sR + sA), f = (sA * HAZE.forward ** 2) / (sR + sA), t = (1 - w0 * f) * t0, w = Math.min(0.999999, (1 - f) * w0 / (1 - w0 * f)), g = (g0 - f) / (1 - f);
  // Two-stream in Eddington's form (Meador and Weaver 1980): transmittance of the scattering layer for a beam, then its reflection from below.
  const y1 = (7 - w * (4 + 3 * g)) / 4, y2 = -(1 - w * (4 - 3 * g)) / 4, y3 = (2 - 3 * g * mu) / 4, y4 = 1 - y3, k = Math.sqrt(Math.max(1e-12, y1 * y1 - y2 * y2)), a1 = y1 * y4 + y2 * y3, a2 = y1 * y3 + y2 * y4;
  let m = mu; if (Math.abs(1 - k * m) < 1e-4) m *= 1.001; const e1 = Math.exp(k * t), e2 = Math.exp(-k * t), b = Math.exp(-t / m), den = (1 - (k * m) ** 2) * ((k + y1) * e1 + (k - y1) * e2);
  const diffuse = b - b * w / den * ((1 + k * m) * (a1 + k * y4) * e1 - (1 - k * m) * (a1 - k * y4) * e2 - 2 * k * (y4 + a1 * m) / b) - b; // what is left of the beam in scaled depth counts as beam
  const back = y2 * (e1 - e2) / ((k + y1) * e1 + (k - y1) * e2), all = (b + diffuse) / (1 - ground * back) * Math.exp(-tO / mu);
  return { all, beam: Math.exp(-(t0 + tO) / mu), back };
}
/** Light from a point far away (sun, moon) in lux: `straight` on a surface facing it, `flat` on open ground from it alone, `sky` on open ground from the sky it lights. e0: lux outside the air. */
export function beam(e0, alt, haze) {
  if (alt <= 0) return { straight: 0, flat: 0, sky: 0 };
  const X = mass(alt), T = through(1 / X, haze), straight = e0 * Math.exp(-(CLEAN + OZONE + haze) * X), flat = straight * sin(alt); return { straight, flat, sky: Math.max(0, e0 * T.all * sin(alt) - flat) };
}
const HG = (c, g) => (1 - g * g) / (1 + g * g - 2 * g * c) ** 1.5, RAY = (c) => 0.75 * (1 + c * c);
/** How bright the scattered light of a point source is over the sky: brightness in a direction, not yet scaled to its total. c: cosine of the angle between the two. One scattering, plus the rest spread evenly over the sky. */
export function glowShape(altView, altSource, c, haze) {
  const Xv = mass(altView), Xs = mass(altSource), t = CLEAN + haze, d = Xv - Xs, path = Math.abs(d) < 1e-3 ? t * Xv * Math.exp(-t * Xv) : Xv * (Math.exp(-t * Xs) - Math.exp(-t * Xv)) / d;
  return (CLEAN * RAY(c) + haze * HAZE.albedo * HG(c, HAZE.forward)) / t * path;
}
/** The sky split into patches, for adding up light: 10° rings, each patch { alt, az, sr }. */
export const PATCHES = (() => { const out = []; for (let a = 5; a < 90; a += 10) { const n = Math.max(4, Math.round(36 * Math.cos(a * R))), sr = 2 * Math.PI * (sin(a + 5) - sin(a - 5)) / n; for (let i = 0; i < n; i++) out.push({ alt: a, az: (i + 0.5) * 360 / n, sr, up: sin(a), dir: [Math.sin((i + 0.5) * 2 * Math.PI / n) * Math.cos(a * R), Math.cos((i + 0.5) * 2 * Math.PI / n) * Math.cos(a * R), sin(a)] }); } return out; })();
export const dirOf = ({ altitude, azimuth }) => [Math.sin(azimuth * R) * Math.cos(altitude * R), Math.cos(azimuth * R) * Math.cos(altitude * R), sin(altitude)];
/** Brightness of the sky lit by a source, in candela per square metre: a function of a direction { alt, dir }. flat: the light it gives open ground, in lux. */
export function scattered(source, flat, haze) {
  if (!(flat > 0)) return () => 0; const s = dirOf(source), alt = Math.max(source.altitude, 0.5), shape = (p) => glowShape(p.alt, alt, clamp(p.dir[0] * s[0] + p.dir[1] * s[1] + p.dir[2] * s[2]), haze);
  let sum = 0, even = 0; for (const p of PATCHES) { sum += shape(p) * p.sr * p.up; even += p.sr * p.up; } const w = 1 / (1 + 1.2 * (CLEAN + haze)), a = w * flat / sum, b = (1 - w) * flat / even; return (p) => a * shape(p) + b;
}

// ── the sun
/** Light of the sun outside the air, in lux at the Earth's mean distance (Darula, Kittler and Gueymard 2005). */
export const SUN = 133334;
// The light on open ground from the sun, by its altitude: Seidelmann (1992), Explanatory Supplement, page 491. Used from 5° up to 18° down, where the air is lit from below and a flat layer no longer describes it.
const DUSK = [[-0.8, 2.88, 22.26, -207.64, 1034.3], [-5, 2.88, 21.81, -258.11, -858.36], [-12, 2.7, 12.17, -431.69, -1899.83], [-18, 13.84, 262.72, 1447.42, 2797.93]];
export function dusk(alt) { const c = DUSK.find((d) => alt >= d[0]); if (!c) return 0; const x = alt / 90; return 10 ** (c[1] + x * (c[2] + x * (c[3] + x * c[4]))); }
const NIGHT = dusk(-18);
/** The sun's light at an altitude (as the eye sees it), through haze: { straight, flat, sky } in lux. Below 5° the measured fall of dusk takes over, dimmed by haze as the sun at 5° is. */
export function sunlight(alt, haze, au = 1) {
  const e0 = SUN / au ** 2; if (alt >= 5) return beam(e0, alt, haze); if (alt <= -18) return { straight: 0, flat: 0, sky: 0 };
  const at5 = beam(e0, 5, haze), all = Math.max(0, (dusk(alt) - NIGHT) * (at5.flat + at5.sky) / dusk(5)), b = beam(e0, alt, haze), flat = Math.min(b.flat, all * 0.9); return { straight: alt > 0 ? flat / Math.max(1e-6, sin(alt)) : 0, flat, sky: all - flat };
}
