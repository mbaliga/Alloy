// The stars one can see, one by one: where they stand and which of them get through the glow of the sky.
import { R } from './place.js';
import { mass, CLEAN, OZONE } from './air.js';
import { fromMag, toMag, where } from './dark.js';
import { STARS } from './star-data.js';
/** Light of one star outside the air on a surface facing it, in lux. */
export const starLux = (mag) => fromMag(mag) * 2.3504e-11;
let list = null;
/** Every star of the list for a year: { v (unit vector, RA 0 and the pole), mag, colour (B-V), milky, lon, off }. The slow turn of the Earth's axis since 2000 is taken out once. */
export function stars(year = 2027) {
  if (list && Math.abs(list.year - year) < 5) return list; const b = Uint8Array.from(atob(STARS), (c) => c.charCodeAt(0)), n = b.length / 6, T = (year - 2000) / 100, z0 = 0.640616 * T * R, z1 = 0.640616 * T * R, th = 0.556753 * T * R, out = []; // Lieske's angles, first order
  for (let i = 0; i < n; i++) { const o = i * 6, a = (b[o] | b[o + 1] << 8) / 65536 * 2 * Math.PI + z0, d = ((b[o + 2] | b[o + 3] << 8) / 65535 * 180 - 90) * R, A = Math.cos(d) * Math.sin(a), B = Math.cos(th) * Math.cos(d) * Math.cos(a) - Math.sin(th) * Math.sin(d), C = Math.sin(th) * Math.cos(d) * Math.cos(a) + Math.cos(th) * Math.sin(d), v = [B * Math.cos(z1) - A * Math.sin(z1), B * Math.sin(z1) + A * Math.cos(z1), C]; out.push({ v, mag: b[o + 4] / 25 - 2, colour: b[o + 5] / 100 - 0.5, ...where(v) }); }
  out.year = year; list = out; return out;
}
/** The faintest star an ordinary eye finds overhead in clear air, against a sky of a brightness in cd/m², given time to adapt (Schaefer 1990). */
export const faintest = (level) => 7.93 - 5 * Math.log10(10 ** (4.316 - toMag(level) / 5) + 1);
/** How many magnitudes the air takes off a star. */
export const dimmed = (alt, haze) => 1.0857 * (CLEAN + OZONE + haze) * mass(alt);
/** What clear air takes off a star overhead. faintest() has it in already, as it comes from what observers see. */
export const OVERHEAD = 0.25;
