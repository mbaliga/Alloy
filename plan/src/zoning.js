// What a plot can hold: floor space, homes, jobs, parking and the traffic it makes, from the rules set on it.
import { area, inset, centroid, simple } from './geo.js';
import { tripsOf } from './demand.js';

/** Uses, with a hatch so they read without colour. Floor space per home and per job in m² of gross floor. */
export const USES = {
  homes: { label: 'Homes', hatch: 'diagonal' }, mixed: { label: 'Homes over shops', hatch: 'cross' }, offices: { label: 'Offices', hatch: 'vertical' }, shops: { label: 'Shops', hatch: 'dots' },
  school: { label: 'School', hatch: 'horizontal' }, civic: { label: 'Public building', hatch: 'grid' }, park: { label: 'Park', hatch: 'tufts' },
};
export const PLOT_DEFAULTS = { use: 'homes', far: 2, cover: 0.4, setback: 4, floorH: 3.2, maxH: 0, homeSize: 90, perHome: 4, officeJob: 14, shopJob: 35, carsPerHome: 0.7, slot: 28 };

/** The setback a new plot starts with: the usual one, or on a small plot the widest that still leaves room for the share of it that may be built on. */
export function firstSetback(ring, cover = PLOT_DEFAULTS.cover) { const A = Math.abs(area(ring)); for (let s = PLOT_DEFAULTS.setback; s > 0; s -= 0.5) { const r = inset(ring, s); if (r && area(r) >= cover * A) return s; } return 0; }
const LEAST = 25, SLENDER = 8; // m² of a floor that still holds a stair and a room, and how many times taller than wide a building may be
/** Metres across a shape, the short way, as if it were a rectangle with that area and outline. */
const narrow = (ring) => { const A = Math.abs(area(ring)), half = ring.reduce((s, p, i) => s + Math.hypot(p[0] - ring.at(i - 1)[0], p[1] - ring.at(i - 1)[1]), 0) / 2; return (half - Math.sqrt(Math.max(0, half * half - 4 * A))) / 2; };

/** The ring pulled in until it covers `want` m² (or as near as its shape allows). */
export function footprintRing(ring, from, want) {
  let lo = from, r0 = inset(ring, from); if (!r0) return null; if (area(r0) <= want) return r0;
  let hi = from + Math.sqrt(area(r0)); let best = r0;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2, r = inset(ring, m); if (r && area(r) >= want) { lo = m; best = r; } else hi = m; }
  return best;
}
/** drive: the share of trips made by car, two-wheeler or auto, against a town where everyone drives. */
export function plotFacts(plot, peak = 'pm', drive = 1) {
  const p = { ...PLOT_DEFAULTS, ...plot }, A = Math.abs(area(p.ring)), c = centroid(p.ring);
  if (p.use === 'park') return { area: A, park: A, footprint: 0, floors: 0, height: 0, gfa: 0, homes: 0, people: 0, jobs: 0, spaces: 0, out: 0, in: 0, x: c[0], y: c[1], open: A, far: 0, cover: 0, notes: [] };
  const inner = inset(p.ring, p.setback), can = inner ? area(inner) : 0, notes = []; if (!simple(p.ring)) notes.push('Its outline crosses itself, so its area is wrong. Drag a corner back.'); // from an older plan
  if (!inner) notes.push(`A ${p.setback} m setback leaves nothing to build on.`);
  const foot = Math.min(can, p.cover * A); if (inner && can < p.cover * A) notes.push('The setback, not the coverage limit, sets the footprint.');
  const want = p.far * A; let floors = foot > 0 ? Math.max(1, Math.ceil(want / foot - 1e-6)) : 0;
  const cap = p.maxH > 0 ? Math.max(1, Math.floor(p.maxH / p.floorH + 1e-6)) : Infinity; if (floors > cap) { floors = cap; notes.push(`The ${p.maxH} m height limit stops it at ${cap} floors.`); }
  const gfa = Math.min(want, floors * foot), ring = foot > 0 ? footprintRing(p.ring, p.setback, foot) : null;
  const wide = ring ? narrow(ring) : 0, thin = foot > 0 && p.far > 0 && (foot < LEAST || floors * p.floorH > SLENDER * wide); if (thin) notes.unshift(`Too narrow to build: ${Math.round(foot)} m² a floor, ${wide.toFixed(1)} m wide and ${Math.round(floors * p.floorH)} m high.`);
  let homesF = 0, officeF = 0, shopF = 0, otherF = 0;
  if (p.use === 'homes') homesF = gfa; else if (p.use === 'mixed') { shopF = Math.min(foot, gfa); homesF = gfa - shopF; } else if (p.use === 'offices') officeF = gfa; else if (p.use === 'shops') shopF = gfa; else otherF = gfa;
  const homes = Math.floor(homesF / p.homeSize), jobs = Math.round(officeF / p.officeJob + shopF / p.shopJob + otherF / 40), spaces = Math.ceil(homes * p.carsPerHome + officeF / 70 + shopF / 50);
  if (p.use === 'school') notes.push('Staff only: children brought by car, van or bus are not in these trips. Near a school they are most of the traffic at the gate.');
  return { area: A, park: 0, footprint: foot, ring, floors, height: floors * p.floorH, gfa, homes, people: homes * p.perHome, jobs, spaces, parking: spaces * p.slot, ...tripsOf({ homes, jobs, shop: shopF }, peak, drive), x: c[0], y: c[1], open: A - foot, far: A ? gfa / A : 0, cover: A ? foot / A : 0, asked: p.far, thin, notes };
}
