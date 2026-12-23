// Exact checks of the sliding lid (milestone E4), added to the enclosure scorecard when the enclosure's architecture is slide. Every number
// is measured on the B-rep of the base and the lid as they are printed (booleans, volumes, BRepExtrema distances and the lid moved along x).
//
//   slide rails hold the lid with clearance   the lid stands at least SLIDE.minClear from the base everywhere and shares no volume with it;
//                                             on each side a rail of the base stands over the lid's tongue along most of its length
//   lid slides out and stops                  the lid lies inside its slide envelope, and nothing of the base (but the detent bump) or of the
//                                             parts is in that envelope from the lid to past the rear: it slides out along +x (also checked by
//                                             moving it); moved forward it meets the front wall (the stop); moved back past its notch it meets
//                                             the detent bump
//   board held in the slide box               corner pads under the board, and the lid keeps it from lifting more than SLIDE.maxLift
//   two halves, one solid each                the base and the lid are one solid each
import { SLIDE, slideRegions } from '../../../core/templates/pcb-enclosure/slide.js';
import { OVERLAP_TOL } from './checks.js'; // the scorecard's own tolerance (a cycle, but only read when a check runs)

const r2 = (v) => Math.round(v * 100) / 100;
const solidsOf = (s) => (s && s.solids ? s.solids.length : 0);
const shared = (k, a, b) => { if (!a || !b) return 0; try { const x = a.intersect(b); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
const moved = (s, dx) => s.clone().translate(dx, 0, 0);

export const SLIDE_CHECKS = ['slide rails hold the lid with clearance', 'lid slides out and stops', 'board held in the slide box', 'two halves, one solid each'];

/**
 * @param gen { shell: base, cap: lid, plan (slidePlan), keepouts }
 * @returns [{ check, pass, detail }]
 */
export function slideChecks(k, gen, pcb, enc) {
  const base = gen.shell, lid = gen.cap, plan = gen.plan, out = [];
  const row = (check, pass, detail) => out.push({ check, pass: !!pass, detail });
  if (!plan || !Number.isFinite(plan.ys)) { for (const c of SLIDE_CHECKS) row(c, false, 'the enclosure was not built with a sliding lid'); return out; }
  const empty = [...(gen.emptied || []), ...(!base || !solidsOf(base) ? ['base'] : []), ...(!lid || !solidsOf(lid) ? ['lid'] : [])];
  if (empty.length) { for (const c of SLIDE_CHECKS) row(c, false, `the ${[...new Set(empty)].join(' and ')} body is empty (a later feature removed it)`); return out; }
  const { ys, hi, zc, tt, gd, gs } = plan;
  const bb = k.bounds(base), lb = k.bounds(lid), X1 = Math.max(bb.max[0], lb.max[0]) + 5, Y1 = Math.max(bb.max[1], lb.max[1]) + 5;
  const keep = Object.values(gen.keepouts || {});

  // rails: clearance everywhere (exact), no shared volume, and on each side a rail over the tongue along most of the length
  {
    const d = k.distance(base, lid), both = shared(k, base, lid);
    const xr0 = plan.xLid0 + 1, xr1 = plan.xb - plan.wall - 1, len = Math.max(xr1 - xr0, 0.1), t = 0.3;
    const sides = [1, -1].map((sg) => {
      const z = (v0, v1) => { const a = zc + sg * v0, b = zc + sg * v1; return [Math.min(a, b), Math.max(a, b)]; };
      const zr = z(hi + 0.05, hi + gd - 0.05), area = len * (zr[1] - zr[0]);
      const rail = shared(k, k.box(xr0, xr1, ys + tt + gs, ys + tt + gs + t, zr[0], zr[1]), base) / (area * t);
      const tongue = shared(k, k.box(xr0, xr1, ys + 0.05, ys + tt - 0.05, zr[0], zr[1]), lid) / (area * (tt - 0.1));
      return { sg, rail, tongue };
    });
    const weak = sides.filter((x) => x.rail < SLIDE.minRail || x.tongue < SLIDE.minRail);
    const ok = d >= SLIDE.minClear - 1e-6 && both <= OVERLAP_TOL && weak.length === 0;
    row(SLIDE_CHECKS[0], ok, `${r2(d)} mm from the lid to the base (exact distance, needs ${SLIDE.minClear}); ${r2(both)} mm³ shared; `
      + sides.map((x) => `${x.sg > 0 ? '+z' : '-z'} side: a rail over ${r2(x.rail * 100)}% and the tongue under it over ${r2(x.tongue * 100)}% of the length`).join(', ')
      + ` (needs ${SLIDE.minRail * 100}%)`);
  }

  // travel and stop: the lid's envelope from where it is to past the rear holds nothing of the base but the detent, nor any part
  {
    const why = [];
    const L = lb.max[0] - lb.min[0];
    const env = slideRegions(k, plan, X1 + L + 5, Y1, lb.min[0] - 0.01).lid, envS = k.fuseAll(env);
    const outside = k.volume(lid) - shared(k, lid, envS);
    if (outside > OVERLAP_TOL) why.push(`${r2(outside)} mm³ of the lid lies outside the shape that can slide (it would catch)`);
    const det = plan.detent;
    const detZone = det ? k.box(det.x - det.r - 0.02, det.x + det.r + 0.02, det.y - 0.02, det.y + det.r + 0.02, zc - det.hz - 0.02, zc + det.hz + 0.02) : null;
    const baseFree = detZone ? base.cut(detZone) : base;
    const inWay = shared(k, baseFree, envS), partsInWay = keep.reduce((a, ko) => a + shared(k, ko, envS), 0);
    if (inWay > OVERLAP_TOL) why.push(`${r2(inWay)} mm³ of the base in the lid's way out`);
    if (partsInWay > OVERLAP_TOL) why.push(`${r2(partsInWay)} mm³ of a part in the lid's way out`);
    const half = shared(k, moved(lid, L / 2), baseFree), outV = shared(k, moved(lid, L + 1), base);
    if (half > OVERLAP_TOL) why.push(`moved ${r2(L / 2)} mm it meets the base (${r2(half)} mm³)`);
    if (outV > OVERLAP_TOL) why.push(`moved ${r2(L + 1)} mm it is still in the base (${r2(outV)} mm³)`);
    const stop = shared(k, moved(lid, -(gs + 0.5)), baseFree); // the detent bump is not a stop: the lid rides over it
    if (!(stop > OVERLAP_TOL)) why.push('moved forward it meets nothing: there is no stop');
    let click = 0;
    if (!det) why.push('no detent holds it shut');
    else {
      try { const x = moved(lid, det.r + gs + 0.6).intersect(base.intersect(detZone)); click = x.solids.length ? (() => { const b = k.bounds(x); return b.max[1] - b.min[1]; })() : 0; } catch (_) { click = 0; }
      if (!(click >= 0.1)) why.push(`the detent stands ${r2(click)} mm into the lid's path (needs 0.1)`);
      else if (click > SLIDE.maxDetent + 1e-6) why.push(`the detent stands ${r2(click)} mm into the lid's path: it blocks the lid (at most ${SLIDE.maxDetent})`);
    }
    row(SLIDE_CHECKS[1], why.length === 0, why.length ? why.join('; ')
      : `slides out of the rear along +x, ${r2(L)} mm of travel with nothing in its way (exact, and moved ${r2(L / 2)} and ${r2(L + 1)} mm); the front wall stops it (${r2(stop)} mm³ meet when moved ${r2(gs + 0.5)} mm forward); the detent stands ${r2(click)} mm into its path`);
  }

  // board held: corner pads under it (thin probe slabs, exact volume), and the lid limits how far it can lift (exact distance to the parts)
  {
    const b = plan.board; let under = 0; const miss = [];
    for (const c of plan.clamps) {
      const [x0, x1, z0, z1] = c.over, t = 0.3, v = shared(k, k.box(x0, x1, b[2] - t, b[2], z0, z1), base) / ((x1 - x0) * (z1 - z0) * t);
      if (v > 0.25) under++; else miss.push(c.name);
    }
    const lift = keep.length ? Math.min(...keep.map((ko) => k.distance(lid, ko))) : Infinity;
    row(SLIDE_CHECKS[2], under >= 3 && lift <= SLIDE.maxLift + 1e-6,
      `corner pads under ${under} of 4 corners (needs 3)${miss.length ? `; nothing under ${miss.join(', ')}` : ''}; the board can lift ${Number.isFinite(lift) ? r2(lift) : '?'} mm before a part meets the lid (at most ${SLIDE.maxLift})`);
  }

  const nb = solidsOf(base), nl = solidsOf(lid);
  row(SLIDE_CHECKS[3], nb === 1 && nl === 1, `base: ${nb} solid${nb === 1 ? '' : 's'}, lid: ${nl} solid${nl === 1 ? '' : 's'}`);
  return out;
}
