// How bright the moon is: the ROLO model of Kieffer and Stone (2005), Astronomical Journal 129, 2887, fitted to 1249 nights of measurements. Equation 10
// at 549 and 554 nm, without its small terms for the moon's wobble (1 %). It has what simpler laws lack: the surge near full moon, and a growing moon that is brighter than a waning one.
import { R } from './place.js';
import { SUN, beam } from './air.js';
const ROWS = [[-2.10782, -1.66736, 0.41697, -0.22026, 0.03451, 0.01452, -0.00517, 0.36814, -0.09815, 0], [-2.12504, -1.6597, 0.38409, -0.20655, 0.04052, 0.01009, -0.00388, 0.37206, -0.10745, 0.00347]], P1 = 4.06054, P2 = 12.8802, P3 = -30.5858, P4 = 16.7498, DISC = 6.4177e-5;
/** The part of the sunlight falling on it that the moon's face sends our way. phase in degrees. */
export function face(phase, waxing) {
  const g = phase * R, f = waxing ? g : -g, of = ([a0, a1, a2, a3, b1, b2, b3, d1, d2, d3]) => Math.exp(a0 + a1 * g + a2 * g * g + a3 * g ** 3 + b1 * f + b2 * f ** 3 + b3 * f ** 5 + d1 * Math.exp(-phase / P1) + d2 * Math.exp(-phase / P2) + d3 * Math.cos((phase - P3) / P4));
  return (of(ROWS[0]) + of(ROWS[1])) / 2;
}
/** Light of a moon outside the air, in lux, on a surface facing it. moon: from moonAt. The fit ends 97° from full; past it the same curve is used, where the moon gives under a twentieth of its light. */
export const moonOut = ({ phase, waxing, km, au = 1, shade = 1 }) => face(phase, waxing) * DISC / Math.PI * SUN / au ** 2 * (384400 / km) ** 2 * shade;
/** Moonlight at a place, through its haze: { straight, flat, sky } in lux. alt: as the eye sees it. */
export const moonlight = (moon, alt, haze) => beam(moonOut(moon), alt, haze);
