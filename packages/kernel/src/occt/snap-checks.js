// Exact checks of the snap-fit (milestone E4), added to the enclosure scorecard when the enclosure's architecture is snap. The beam's
// thickness and the hook's undercut are measured on the B-rep of the printed halves (booleans and volumes of thin probe slabs); the free
// length comes from the plan and the check proves the beam is free over it (nothing of the base beside it, room for it to bend).
//
//   snap hooks engage the lid             every hook has a catch under it on the lid, with at least SNAP.minUndercut of undercut and at most
//                                         SNAP.maxPlay of play; the beam is joined at its root and free to bend over its length
//   snap strain at assembly (estimate)    1.5 * t * y / L^2 for a constant-section rectangular cantilever, with t and y measured, against the
//                                         base material's allowable snap strain (analysis/materials.json); labelled an estimate
//   lip clearance, board held, two halves the clamshell's own rows, measured the same way (the halves are the clamshell's)
import { SNAP } from '../../../core/templates/pcb-enclosure/snapfit.js';
import { clamshellChecks, CLAMSHELL_CHECKS } from './clamshell-checks.js';
import { OVERLAP_TOL } from './checks.js'; // the scorecard's own tolerance (a cycle, but only read when a check runs)

const r2 = (v) => Math.round(v * 100) / 100;
const pct = (v) => `${r2(v * 100)} %`;
const solidsOf = (s) => (s && s.solids ? s.solids.length : 0);
const shared = (k, a, b) => { if (!a || !b) return 0; try { const x = a.intersect(b); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };

export const SNAP_CHECKS = ['snap hooks engage the lid', 'snap strain at assembly (estimate)', 'lip clearance between the halves', 'board held between the halves', 'two halves, one solid each'];

/**
 * @param gen { shell: base, cap: lid, plan (with plan.snaps), keepouts }
 * @param enc  the enclosure parameters; enc.snapStrain = snapStrainOf(project, base body) (the session sets it)
 * @returns [{ check, pass, detail }]
 */
export function snapChecks(k, gen, pcb, enc) {
  const base = gen.shell, lid = gen.cap, plan = gen.plan, out = [];
  const row = (check, pass, detail) => out.push({ check, pass: !!pass, detail });
  if (!plan || !Array.isArray(plan.snaps)) { for (const c of SNAP_CHECKS) row(c, false, 'the enclosure was not built as a snap-fit'); return out; }
  const empty = [...(gen.emptied || []), ...(!base || !solidsOf(base) ? ['base'] : []), ...(!lid || !solidsOf(lid) ? ['lid'] : [])];
  if (empty.length) { for (const c of SNAP_CHECKS) row(c, false, `the ${[...new Set(empty)].join(' and ')} body is empty (a later feature removed it)`); return out; }
  const snaps = plan.snaps, keep = Object.values(gen.keepouts || {});
  const meas = [];
  for (const s of snaps) {
    const Z = (v0, v1) => { const a = s.zc + s.sgn * v0, b = s.zc + s.sgn * v1; return [Math.min(a, b), Math.max(a, b)]; };
    const xi0 = s.x0 + 0.2, xi1 = s.x1 - 0.2, wx = xi1 - xi0, h = 0.2;
    const slab = (y0, y1, v0, v1) => { const z = Z(v0, v1); return k.box(xi0, xi1, y0, y1, z[0], z[1]); };
    const m = { s, why: [] };
    // the beam's thickness, half way up its free length: the base material in a thin slab across it
    const ym = (s.yRoot + s.yc) / 2;
    m.t = shared(k, slab(ym, ym + h, s.vb - s.t - s.y - 0.5, s.vb + SNAP.c - 0.05), base) / (wx * h);
    // the undercut: the hook's underside moved down onto the catch's top face; what they share, per mm of beam and mm of height, is the overlap
    const hook = (() => { try { return base.intersect(slab(s.yc, s.yc + h, s.vb - s.t - 0.5, s.vi - 0.01)); } catch (_) { return null; } })();
    const cat = (() => { try { return lid.intersect(slab(s.yl1 - h, s.yl1, s.vb - s.t - 0.5, s.vi - 0.01)); } catch (_) { return null; } })();
    const hasHook = hook && solidsOf(hook), hasCatch = cat && solidsOf(cat);
    m.y = hasHook && hasCatch ? shared(k, hook.clone().translate(0, s.yl1 - h - s.yc, 0), cat) / (wx * h) : 0;
    m.play = hasHook && hasCatch ? k.distance(hook, cat) : null;
    if (!hasHook) m.why.push('no hook on the beam');
    if (!hasCatch) m.why.push('no catch on the lid under the hook');
    if (hasHook && hasCatch && m.y < SNAP.minUndercut - 1e-6) m.why.push(`${r2(m.y)} mm of undercut, needs ${SNAP.minUndercut}`);
    if (m.play != null && m.play > SNAP.maxPlay + 1e-6) m.why.push(`the hook stands ${r2(m.play)} mm over its catch (at most ${SNAP.maxPlay})`);
    // joined at the root: base material just under the free length, across the beam's section
    const rootV = (s.x1 - s.x0 - 0.4) * 0.3 * (s.t - 0.1), root = shared(k, slab(s.yRoot - 0.3, s.yRoot, s.vb - s.t + 0.05, s.vb - 0.05), base);
    if (root < 0.9 * rootV) m.why.push('the beam is not joined to the base at its root');
    // free to bend: nothing of the base or the lid between the beam and the catch, and room behind it to bend by the undercut (no part either)
    const y0 = s.yRoot + 0.1, outerP = slab(y0, s.yc - 0.05, s.vb + 0.05, s.vb + SNAP.c - 0.05), backP = slab(y0, s.yHook, s.vb - s.t - Math.max(m.y, s.y) - 0.15, s.vb - s.t - 0.05);
    const beside = shared(k, outerP, base) + shared(k, outerP, lid), back = shared(k, backP, base) + shared(k, backP, lid) + keep.reduce((a, ko) => a + shared(k, backP, ko), 0);
    if (beside > OVERLAP_TOL) m.why.push(`${r2(beside)} mm³ of material beside the beam: it is not free over its ${s.L} mm`);
    if (back > OVERLAP_TOL) m.why.push(`${r2(back)} mm³ in the room it needs to bend`);
    meas.push(m);
  }
  const bad = meas.filter((m) => m.why.length);
  if (!snaps.length) row(SNAP_CHECKS[0], false, 'no snaps were built (the planner found no room for them)');
  else if (snaps.length < 2) row(SNAP_CHECKS[0], false, 'only one snap: one snap cannot hold the lid');
  else row(SNAP_CHECKS[0], bad.length === 0, bad.length ? bad.map((m) => `${m.s.name}: ${m.why.join(', ')}`).join('; ')
    : `${snaps.length} snaps: every hook reaches ${r2(Math.min(...meas.map((m) => m.y)))} mm or more over a catch on the lid (needs ${SNAP.minUndercut}), ${r2(Math.max(...meas.map((m) => m.play)))} mm of play at most; every beam is joined at its root and free to bend (exact volumes)`);

  // strain at assembly: an estimate, labelled so; the material's limit from the data, with its quality
  const lim = enc.snapStrain || (plan.snap && plan.snap.limit != null ? { value: plan.snap.limit, quality: 'planned', material: { name: 'the planned material' }, assumed: false } : null);
  const matText = lim ? `${lim.material.name}${lim.quality ? ` (${lim.quality} value${lim.assumed ? `, assumed: no material is set on the base` : ''})` : ''}` : 'the base material';
  if (!snaps.length) row(SNAP_CHECKS[1], false, 'estimate: no snaps to check');
  else if (!lim || lim.value == null) row(SNAP_CHECKS[1], false, `estimate: ${matText} has no allowable snap strain in the material data (analysis/materials.json snap_fit.allowable_strain), so the snaps cannot be checked; set a plastic on the base body`);
  else {
    const eps = meas.map((m) => ({ m, e: m.t > 0 && m.y > 0 ? (1.5 * m.t * m.y) / (m.s.L * m.s.L) : Infinity }));
    const worst = eps.reduce((a, b) => (b.e > a.e ? b : a));
    const over = eps.filter((x) => !(x.e <= lim.value + 1e-9));
    const desc = (x) => `${x.m.s.name} ${Number.isFinite(x.e) ? pct(x.e) : 'not measurable'} (t ${r2(x.m.t)}, y ${r2(x.m.y)}, L ${x.m.s.L} mm)`;
    row(SNAP_CHECKS[1], over.length === 0,
      `estimate (constant-section rectangular cantilever, strain = 1.5·t·y/L², t and y measured, L the free length): ${over.length ? `over the limit: ${over.map(desc).join('; ')}` : `max ${desc(worst)}`} against ${pct(lim.value)} allowed for ${matText}`);
  }

  // the clamshell's rows: the halves, the lip and the corner clamps are the clamshell's (no screws)
  const cl = clamshellChecks(k, gen, pcb, enc);
  const pick = (name) => cl.find((c) => c.check === name);
  const lip = pick(CLAMSHELL_CHECKS[2]), held = pick(CLAMSHELL_CHECKS[3]), two = pick(CLAMSHELL_CHECKS[4]);
  row(SNAP_CHECKS[2], lip.pass, lip.detail);
  row(SNAP_CHECKS[3], held.pass, held.detail);
  row(SNAP_CHECKS[4], two.pass, two.detail);
  return out;
}
