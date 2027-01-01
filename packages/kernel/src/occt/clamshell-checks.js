// Exact checks of the clamshell (milestone E3), added to the enclosure scorecard when the enclosure's architecture is clamshell. Every
// number is measured on the B-rep of the halves as they are printed (booleans, volumes and BRepExtrema distances), never taken from the plan:
// the plan (templates/pcb-enclosure/clamshell.js) says where each screw is and how long it is, the geometry says whether it works.
//
//   boss wall           round every screw pilot, a ring CLAM.bossWall thick over the engaged length is all lid material
//   screw engagement    every screw reaches two diameters into the lid, its pilot is open to the tip, its clearance hole and counterbore are open
//   lip clearance       the lip stands clear of the lid by at least CLAM.minClear everywhere, and the halves share no volume
//   board held          the screws go through the board's mounting holes, or edge clamps touch it from below and above at its corners
//   two halves          the base and the lid are one solid each (a loose piece would fall out)
import { CLAM } from '../../../core/templates/pcb-enclosure/clamshell.js';
import { OVERLAP_TOL } from './checks.js'; // the scorecard's own tolerance (a cycle, but only read when a check runs)

const r2 = (v) => Math.round(v * 100) / 100;
const solidsOf = (s) => (s && s.solids ? s.solids.length : 0);
const shared = (k, a, b) => { if (!a || !b) return 0; try { const x = a.intersect(b); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };

export const CLAMSHELL_CHECKS = ['boss wall around every screw pilot', 'screw engagement', 'lip clearance between the halves', 'board held in the clamshell', 'two halves, one solid each'];

/**
 * @param gen { shell: base, cap: lid, plan } (plan from clamshellPlan)
 * @returns [{ check, pass, detail }]
 */
export function clamshellChecks(k, gen, pcb, enc) {
  const base = gen.shell, lid = gen.cap, plan = gen.plan, out = [];
  const row = (check, pass, detail) => out.push({ check, pass: !!pass, detail });
  if (!plan) { for (const c of CLAMSHELL_CHECKS) row(c, false, 'the enclosure was not built as a clamshell'); return out; }
  const empty = [...(gen.emptied || []), ...(!base || !solidsOf(base) ? ['base'] : []), ...(!lid || !solidsOf(lid) ? ['lid'] : [])];
  if (empty.length) { for (const c of CLAMSHELL_CHECKS) row(c, false, `the ${[...new Set(empty)].join(' and ')} body is empty (a later feature removed it)`); return out; }
  const bolts = plan.bolts || [];
  const label = (b) => `${b.fastener}${b.L != null ? ' x ' + b.L : ''} at ${b.kind === 'board' ? 'mounting hole' : 'case screw'} ${b.name}`;

  // boss wall: a ring from the pilot out by bossWall, over the engaged length, must be all lid material (exact volume ratio)
  if (!bolts.length) row(CLAMSHELL_CHECKS[0], false, 'no screw bosses were built');
  else {
    const bad = [], fill = [];
    for (const b of bolts) {
      const y0 = b.ySplitTop, y1 = b.tip != null ? Math.max(b.tip, y0 + 0.1) : b.pilotTop;
      const ring = k.cyl('y', b.pilotR + CLAM.bossWall, y0, y1, b.x, b.z).cut(k.cyl('y', b.pilotR, y0 - 0.01, y1 + 0.01, b.x, b.z));
      const v = k.volume(ring), m = shared(k, ring, lid), f = v > 0 ? m / v : 0;
      fill.push(f);
      if (f < 0.999) bad.push(`${label(b)}: ${r2(f * 100)}% of the ${CLAM.bossWall} mm ring is material`);
    }
    row(CLAMSHELL_CHECKS[0], bad.length === 0, bad.length ? bad.join('; ') : `${bolts.length} boss${bolts.length > 1 ? 'es' : ''}: a full ${CLAM.bossWall} mm wall round every pilot over the engaged length (exact volume, min ${r2(Math.min(...fill) * 100)}%)`);
  }

  // screw engagement: E >= 2 d, and the screw's whole path is open (pilot to the tip, clearance hole, counterbore)
  if (!bolts.length) row(CLAMSHELL_CHECKS[1], false, 'no screws hold the halves together');
  else {
    const bad = [], good = [];
    for (const b of bolts) {
      if (b.L == null || b.tip == null) { bad.push(`${label(b)}: no standard screw (up to 30 mm) is long enough`); continue; }
      const why = [];
      if (b.E < 2 * b.d - 1e-6) why.push(`${r2(b.E)} mm engaged, needs ${r2(2 * b.d)}`);
      const pilot = shared(k, k.cyl('y', Math.max(b.pilotR - 0.05, 0.1), b.ySplitTop + 0.01, b.tip, b.x, b.z), lid);
      if (pilot > OVERLAP_TOL) why.push(`the pilot is closed before the tip (${r2(pilot)} mm³ of lid in the screw's path)`);
      const hole = b.ySplitBase - b.yHS > 0.05 ? shared(k, k.cyl('y', b.clearR - 0.05, b.yHS + 0.01, b.ySplitBase - 0.01, b.x, b.z), base) : 0;
      if (hole > OVERLAP_TOL) why.push(`the clearance hole is blocked (${r2(hole)} mm³)`);
      if (b.ySplitBase - b.yHS < 0.5) why.push('no room under the parting face for the clearance hole');
      const head = shared(k, k.cyl('y', b.headR - 0.05, b.yb - 0.5, b.yHS - 0.01, b.x, b.z), base);
      if (head > OVERLAP_TOL) why.push(`the counterbore is blocked (${r2(head)} mm³)`);
      // the thread: a thin ring round the pilot over the engaged length must be all lid material, so the engaged length is measured, not planned
      const tr = k.cyl('y', b.pilotR + 0.3, b.ySplitTop, b.tip, b.x, b.z).cut(k.cyl('y', b.pilotR, b.ySplitTop - 0.01, b.tip + 0.01, b.x, b.z)), tv = k.volume(tr);
      const thread = tv > 0 ? shared(k, tr, lid) / tv : 0;
      if (thread < 0.999) why.push(thread <= 0.001 ? 'there is no lid material for the thread' : `only ${r2(thread * 100)}% of the engaged length has lid material for the thread`);
      // the head: a ring between the clearance hole and the counterbore wall just over the seat must be base material
      const seat = k.cyl('y', b.headR - 0.05, b.yHS, b.yHS + 0.3, b.x, b.z).cut(k.cyl('y', b.clearR + 0.05, b.yHS - 0.01, b.yHS + 0.31, b.x, b.z)), sv = k.volume(seat);
      if (!(sv > 0) || shared(k, seat, base) / sv < 0.5) why.push('the screw head has nothing to seat on');
      if (why.length) bad.push(`${label(b)}: ${why.join(', ')}`); else good.push(`${label(b)} ${r2(b.E)} mm`);
    }
    row(CLAMSHELL_CHECKS[1], bad.length === 0, bad.length ? bad.join('; ') : `${bolts.length} screw${bolts.length > 1 ? 's' : ''} reach at least two diameters into the lid, path open (engaged: ${good.join(', ')})`);
  }

  // lip clearance: what of the base stands above the parting plane is the lip; exact distance to the lid, and no shared volume
  {
    const bb = k.bounds(base), yp = plan.yp;
    let lipS = null;
    try { lipS = base.intersect(k.box(bb.min[0] - 1, bb.max[0] + 1, yp + 0.01, bb.max[1] + 1, bb.min[2] - 1, bb.max[2] + 1)); } catch (_) { lipS = null; }
    const both = shared(k, base, lid);
    if (!lipS || !solidsOf(lipS)) row(CLAMSHELL_CHECKS[2], false, `no lip on the base above the parting plane (${r2(both)} mm³ shared by the halves)`);
    else {
      const d = k.distance(lipS, lid);
      row(CLAMSHELL_CHECKS[2], d >= CLAM.minClear - 1e-6 && both <= OVERLAP_TOL,
        `lip ${r2(plan.lip.h)} mm high, ${r2(d)} mm from the lid (exact distance, needs ${CLAM.minClear}); ${r2(both)} mm³ shared by the halves`);
    }
  }

  // board held: through its mounting holes, or by clamps touching it below and above at the corners (thin probe slabs, exact volume)
  {
    const bb = plan.board, boardBolts = bolts.filter((b) => b.kind === 'board');
    if (plan.mode === 'holes') { // each screw clamps the board: a standoff under it in the base and a boss over it in the lid (thin probe rings, exact volume)
      let clamped = 0; const miss = [];
      for (const b of boardBolts) {
        const t = 0.3, ring = (y0, y1) => k.cyl('y', b.bossR - 0.1, y0, y1, b.x, b.z).cut(k.cyl('y', b.clearR + 0.1, y0 - 0.01, y1 + 0.01, b.x, b.z));
        const rb = ring(bb[2] - t, bb[2]), rl = ring(bb[3], bb[3] + t), vb = k.volume(rb), vl = k.volume(rl);
        const fb = vb > 0 ? shared(k, rb, base) / vb : 0, fl = vl > 0 ? shared(k, rl, lid) / vl : 0;
        if (fb > 0.5 && fl > 0.5) clamped++; else miss.push(`${b.name} (${fb <= 0.5 ? 'no standoff under it' : ''}${fb <= 0.5 && fl <= 0.5 ? ', ' : ''}${fl <= 0.5 ? 'no boss over it' : ''})`);
      }
      row(CLAMSHELL_CHECKS[3], clamped >= 2, `${clamped} of ${boardBolts.length} screws clamp the board through its mounting holes between a standoff and a boss (needs 2)${miss.length ? '; ' + miss.join(', ') : ''}`);
    }
    else {
      let under = 0, over = 0; const miss = [];
      for (const c of plan.clamps) {
        const [x0, x1, z0, z1] = c.over, area = (x1 - x0) * (z1 - z0), t = 0.3;
        const below = shared(k, k.box(x0, x1, bb[2] - t, bb[2], z0, z1), base) / (area * t);
        const above = shared(k, k.box(x0, x1, bb[3], bb[3] + t, z0, z1), lid) / (area * t);
        if (below > 0.25) under++; if (above > 0.25) over++;
        if (below <= 0.25 || above <= 0.25) miss.push(`${c.name} (${below <= 0.25 ? 'nothing under it' : ''}${below <= 0.25 && above <= 0.25 ? ', ' : ''}${above <= 0.25 ? 'nothing over it: a part is there' : ''})`);
      }
      row(CLAMSHELL_CHECKS[3], under >= 3 && over >= 2, `${plan.unused.length || plan.skipped ? 'mounting holes not used' : 'no mounting holes'}: edge clamps at the corners, ${under} of 4 support it from below and ${over} of 4 press it from above (needs 3 and 2)${miss.length ? '; ' + miss.join(', ') : ''}`);
    }
  }

  const nb = solidsOf(base), nl = solidsOf(lid);
  row(CLAMSHELL_CHECKS[4], nb === 1 && nl === 1, `base: ${nb} solid${nb === 1 ? '' : 's'}, lid: ${nl} solid${nl === 1 ? '' : 's'}`);
  return out;
}
