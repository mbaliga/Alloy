// Who is already there: homes, people, jobs and trips in the buildings that stand today, from each building's size, floors and use. The
// map gives none of this, so all of it is a guess, worked out the way a new plot is (zoning.js), so that old and new count alike.
import { area, centroid } from './geo.js';
import { PLOT_DEFAULTS } from './zoning.js';
import { tripsOf } from './demand.js';

const OTHER = { school: 40, civic: 40, industry: 60 }; // m² of floor for each job where the use is not homes, offices or shops
/** Buildings that hold nobody: outbuildings, car parks, and what is being built or falling down. */
export const EMPTY = new Set(['minor', 'parking', 'empty']);
/** What one building holds. A building the map gives no use for is taken as homes: most of them are. A house is one home, however large. A shop building has its shops on the ground floor and homes above. */
export function living(b) {
  const gfa = Math.abs(area(b.ring)) * Math.max(1, b.levels || 1), P = PLOT_DEFAULTS, r = { gfa, homes: 0, people: 0, jobs: 0, shop: 0 };
  if (EMPTY.has(b.use) || gfa < 20) return r;
  if (b.use === 'homes' || b.use === 'unknown' || !b.use) { r.homes = b.one ? 1 : gfa / P.homeSize; r.people = r.homes * P.perHome; } else if (b.use === 'shops') { r.shop = gfa / Math.max(1, b.levels || 1); r.jobs = r.shop / P.shopJob; r.homes = (gfa - r.shop) / P.homeSize; r.people = r.homes * P.perHome; } else if (b.use === 'offices') r.jobs = gfa / P.officeJob; else r.jobs = gfa / (OTHER[b.use] || 40);
  return r;
}
export function livingIn(buildings) {
  const t = { homes: 0, people: 0, jobs: 0 }; for (const b of buildings) { const r = living(b); for (const k in t) t[k] += r[k]; } return t;
}

/** The share of a car town's vehicle trips that is made here. In 72 Indian cities 34 % of trips to work were by two-wheeler, car or auto (2011 census: pmc.ncbi.nlm.nih.gov/articles/PMC7197754). The figure for everywhere else is a middle with no study behind it. */
export const DRIVE = { mixed: 0.35, lanes: 0.6 };
export const driveOf = (p) => p.traffic.drive ?? ((p.settings?.like ?? ((p.settings?.left ?? p.base.left) ? 'mixed' : 'lanes')) === 'mixed' ? DRIVE.mixed : DRIVE.lanes);

/**
 * Their trips, gathered into about a hundred blocks. A block keeps its place and its name in every option, worked out from today's
 * buildings, so the same drivers set out in each; only how many changes, as buildings go.
 */
export function blocks(base, buildings, peak = 'pm') {
  const [x0, y0, x1, y1] = base.box, size = Math.max(120, Math.sqrt(((x1 - x0) * (y1 - y0)) / 110)), B = new Map(), here = buildings === base.buildings ? null : new Set(buildings.map((b) => b.id));
  for (const b of base.buildings) {
    const r = living(b); if (!r.homes && !r.jobs) continue; const c = centroid(b.ring), key = `b${Math.floor((c[0] - x0) / size)}.${Math.floor((c[1] - y0) / size)}`, t = tripsOf(r, peak), w = t.out + t.in;
    let e = B.get(key); if (!e) B.set(key, e = { key, x: 0, y: 0, w: 0, out: 0, in: 0, name: '' }); e.x += c[0] * w; e.y += c[1] * w; e.w += w; if (!here || here.has(b.id)) { e.out += t.out; e.in += t.in; }
  }
  return [...B.values()].map(({ key, x, y, w, out, in: into, name }) => ({ key, x: x / w, y: y / w, out, in: into, name }));
}
