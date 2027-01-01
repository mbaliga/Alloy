// City light on the sky: Garstang (1986), "Model for artificial night-sky illumination", Publications of the Astronomical Society of the Pacific 98, 364.
// A round city sends part of its lamplight up; air and haze scatter some of it down again. Haze here is the same haze the moon shines through. The Earth is flat in it, which holds for cities up to about 100 km off.
import { R, clamp } from './place.js';
import { CLEAN, OZONE, HAZE } from './air.js';
const HM = 1 / 0.104, HA = HAZE.height;
/**
 * Lamps: lumens for each person, the part that goes up past the lamp, and the part of the rest that the ground sends up. Garstang found 1000, 0.15 and 0.15 for
 * American cities of the 1980s. Street lamps now send less straight up: 0.05 fits the sky measured over Berlin (Jechow, Kyba and Hölker 2022).
 */
export const LAMPS = { lumens: 1000, up: 0.05, ground: 0.15 };
/** Radius in km of a city of so many people, at 5,000 to the square kilometre. */
export const radiusOf = (people) => Math.sqrt(people / 5000 / Math.PI);
const HG = (c, g) => (1 - g * g) / (1 + g * g - 2 * g * c) ** 1.5 / (4 * Math.PI), RAY = (c) => 3 / (16 * Math.PI) * (1 + c * c);
const STEPS = 26, FAR = 60; // points along a line of sight, closer together near the eye

/** Patches of a round city seen from the place: [x, y, share]. The city lies along +x. */
function parts(km, radius) {
  if (km > 5 * radius) return [[km, 0, 1]]; const out = [], rings = 7, spokes = 12;
  if (km < radius * 0.05) { let r0 = 0; for (let i = 1; i <= rings; i++) { const r1 = radius * (i / rings) ** 2, share = (r1 * r1 - r0 * r0) / radius ** 2 / spokes, r = Math.sqrt((r0 * r0 + r1 * r1) / 2); for (let j = 0; j < spokes; j++) { const a = (j + 0.5) / spokes * 2 * Math.PI; out.push([r * Math.cos(a), r * Math.sin(a), share]); } r0 = r1; } return out; }
  for (let i = 0; i < 5; i++) { const r = radius * Math.sqrt((i + 0.5) / 5), n = 4 + 4 * i; for (let j = 0; j < n; j++) { const a = (j + 0.5) / n * 2 * Math.PI; out.push([km + r * Math.cos(a), r * Math.sin(a), 1 / 5 / n]); } } return out;
}
/**
 * Brightness of a city's glow in cd/m² at an altitude and an angle round from the city.
 * city: { people, km (to its middle, 0 inside it), radius (km), lumens, up, ground }.
 */
export function glowOf(city, haze) {
  const { people, km = 0, lumens = LAMPS.lumens, up = LAMPS.up, ground = LAMPS.ground } = city, radius = city.radius || radiusOf(people), P = parts(km, radius), sM = CLEAN / HM, xA = haze / HA, sA = xA * HAZE.albedo;
  const depth = (h, len, up1) => (up1 < 1e-4 ? [sM * len, xA * len] : [sM * HM * (1 - Math.exp(-h / HM)) / up1, xA * HA * (1 - Math.exp(-h / HA)) / up1]);
  return (alt, round) => {
    const ca = Math.cos(alt * R), v = [ca * Math.cos(round * R), ca * Math.sin(round * R), Math.sin(alt * R)]; let sum = 0, u0 = 0;
    for (let i = 1; i <= STEPS; i++) {
      const u1 = FAR * (i / STEPS) ** 2.2, u = (u0 + u1) / 2, x = v[0] * u, y = v[1] * u, h = v[2] * u, eM = Math.exp(-h / HM), eA = Math.exp(-h / HA), [oM, oA] = depth(h, u, v[2]), seen = Math.exp(-oM - oA); let lit = 0;
      for (const [cx, cy, share] of P) {
        const dx = x - cx, dy = y - cy, s2 = dx * dx + dy * dy + h * h, s = Math.sqrt(s2), cz = h / s, z = Math.acos(cz), [tM, tA] = depth(h, s, cz), c = clamp(-(dx * v[0] + dy * v[1] + h * v[2]) / s); // the angle light turns through: on from the city, then back along the line of sight
        lit += share * (2 * ground * (1 - up) * cz + 0.554 * up * z ** 4) / s2 * Math.exp(-tM - tA) * (1 + tM / 3 + tA * HAZE.albedo) * (sM * eM * RAY(c) + sA * eA * HG(c, HAZE.forward));
      }
      sum += lit * seen * (u1 - u0); u0 = u1;
    }
    return sum * people * lumens / (2 * Math.PI) * 1e-6;
  };
}
const ALT = [2, 5, 10, 15, 25, 35, 45, 60, 75, 90], RND = [0, 15, 30, 60, 90, 135, 180];
/** The same as a table that is quick to read: (alt, round) -> cd/m². */
export function glowTable(city, haze) {
  const f = glowOf(city, haze), all = !(city.km > 0), T = ALT.map((a) => (all ? [f(a, 0)] : RND.map((r) => f(a, r)))), at = (list, x) => { let i = 1; while (i < list.length - 1 && x > list[i]) i++; return [i - 1, clamp((x - list[i - 1]) / (list[i] - list[i - 1]), 0, 1)]; };
  return (alt, round = 0) => { const [i, u] = at(ALT, alt); if (all) return T[i][0] * (1 - u) + T[i + 1][0] * u; const [j, w] = at(RND, Math.abs(((round + 540) % 360) - 180)); return (1 - u) * ((1 - w) * T[i][j] + w * T[i][j + 1]) + u * ((1 - w) * T[i + 1][j] + w * T[i + 1][j + 1]); };
}
/** How a glow measured overhead at one haze changes with another, and how it lies over the sky: from a wide city round the place. */
const WIDE = { people: 1e6, km: 0, radius: 15 };
export function glowFromReading(level, hazeThen, hazeNow) { const now = glowTable(WIDE, hazeNow), k = level / glowOf(WIDE, hazeThen)(90, 0); return (alt) => k * now(alt); }
