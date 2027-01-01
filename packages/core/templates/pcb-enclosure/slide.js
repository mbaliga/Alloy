// Slide-lid architecture (milestone E4): an open-top box and a flat lid that slides in along x from the rear, in a groove under a rail in
// each side wall. The front wall stops it, and a detent bump on the rear wall holds it shut (the lid rides over it with a small click).
// The board drops in from the top onto corner pads inside corner fences; the lid over its tallest part keeps it from lifting further.
//
// Section of a side wall (y up, the wall on the right, hi = the inner wall face, tt the tongue, gd its depth into the wall, gs the clearance):
//
//            lid plate | rail
//   ys + tt + gs  ─────┘│ ......  the rail (base) over the tongue
//   ys + tt  lid ──────────┐      tongue: hi - gs .. hi + gd
//   ys       ──────────────┘      groove (base): hi .. hi + gd + gs, ys - gs .. ys + tt + gs
//                       │wall
//
// It prints without support: the base upright on its floor, the lid on its flat underside (y = ys). The one overhang is the roof of each
// groove, gd + gs = 1.0 mm deep, which bridges.
//
//   slidePlan(pcb, enc, st, ref) -> { ys, hi, zc, ... clamps, detent, notes }   (pure numbers)
//   generateSlide(k, pcb, enc, ctx) -> { shell: base, cap: lid, outer, keepouts, xFront, xRear, stations, warnings, timings, plan, architecture }
//
// enc.slide (from the enclosure's spec.slide): { tongue?, groove?, gap?, detent?, stop? } exist so a deliberately bad value can be tried; the
// checks catch it. detent: false builds no bump; stop: false cuts the front wall down with the rest (no stop).
import { frameOf, stationsFor, keepoutShapes } from './generate.js';
import { clamshellPlan, closedBody } from './clamshell.js';

/** Fixed rules of the sliding lid, in mm. */
export const SLIDE = {
  minWall: 2.0, // the groove takes 1.0 mm of the side wall, the rail over it keeps 1.0
  tongue: 0.8, // the lid's tongue: thickness
  groove: 0.8, // how far the tongue reaches into the side wall
  gap: 0.2, // clearance all round the lid
  maxTopFillet: 1.0, // the outer top corners are rounded at most this much, so the rail over the groove keeps its full section
  detentR: 0.5, // the detent bump's radius on the rear wall (it stands detentR - gap into the lid's path)
  detentLen: 8, // its length across the box
  minClear: 0.1, // the smallest lid-to-base clearance the check accepts
  maxLift: 2.0, // how far the board may lift before a part meets the lid
  maxDetent: 0.5, // the most the detent may stand into the lid's path (more, and it blocks the lid rather than clicking)
  minRail: 0.6, // the share of each side's length a rail must cover
};

const r2 = (v) => Math.round(v * 100) / 100;

/** Where the lid, the grooves and the detent go. Throws when the body is not straight (a sliding lid needs a constant section). */
export function slidePlan(pcb, enc, st, ref) {
  const sl = enc.slide || {}, w = enc.wall, notes = [];
  const full = st.slice(1, -1);
  const s1 = full[0] || st[0];
  const same = (k) => full.every((s) => Math.abs(s[k] - s1[k]) < 1e-6);
  if (!full.length || !full.every((s) => Math.abs(s.hb - s.ht) < 1e-6) || !same('hb') || !same('yt') || !same('zc')) {
    throw new Error('slide lid: the lid needs a straight body with upright side walls (style monolith or cell); a tapered body cannot take a lid that slides');
  }
  const topR = Math.max(...st.map((s) => s.rt));
  const tt = Number.isFinite(sl.tongue) ? sl.tongue : SLIDE.tongue, gd = Number.isFinite(sl.groove) ? sl.groove : SLIDE.groove, gs = Number.isFinite(sl.gap) ? sl.gap : SLIDE.gap;
  const hi = r2(s1.hb - w), ys = r2(s1.yt - w), zc = s1.zc || 0, xa = st[0].x, xb = st[st.length - 1].x;
  const cp = clamshellPlan(pcb, { ...enc, clamshell: { holes: [], noScrews: true } }, st, ref); // the corner clamps (only their base half is built)
  const parts = (pcb.components || []).filter((c) => c.role !== 'board' && c.box);
  const tallest = parts.length ? Math.max(...parts.map((c) => c.box[3])) : cp.board[3];
  const hz = r2(Math.min(SLIDE.detentLen / 2, hi - 1));
  const detent = sl.detent === false ? null : { x: r2(xb - w / 2), y: r2(ys - gs), r: SLIDE.detentR, hz };
  if (topR > SLIDE.maxTopFillet + 1e-9) notes.push(`the top corners are rounded ${r2(topR)} mm; the rails need at most ${SLIDE.maxTopFillet} mm (run design_enclosure with architecture slide)`);
  const stop = sl.stop !== false;
  return { ys, hi, zc, xa, xb, xFrontInner: stop ? r2(xa + w) : r2(xa - 1), xLid0: stop ? r2(xa + w + gs) : r2(xa), stop, tt, gd, gs, topR, clamps: cp.clamps, board: cp.board, bolts: [], lift: r2(ys - tallest), detent, notes, wall: w };
}

/** The lid's region and the clearance region cut from the base, as boxes (the lid is the closed body inside the first; the base loses the second). */
export function slideRegions(k, plan, X1, Y1, xFrom = null) {
  const { ys, hi, zc, tt, gd, gs } = plan, x0 = xFrom ?? plan.xLid0;
  return {
    lid: [k.box(x0, X1, ys, Y1, zc - (hi - gs), zc + (hi - gs)), k.box(x0, X1, ys, ys + tt, zc - (hi + gd), zc + (hi + gd))],
    gap: [k.box(plan.xFrontInner, X1, ys - gs, Y1, zc - hi, zc + hi), k.box(plan.xFrontInner, X1, ys - gs, ys + tt + gs, zc - (hi + gd + gs), zc + (hi + gd + gs))],
  };
}

export function generateSlide(k, pcb, enc, ctx = {}) {
  const warnings = [];
  const warn = (m) => { warnings.push(m); ctx.warn && ctx.warn(m); };
  const T0 = Date.now(), timings = {};
  const lap = (n) => { timings[n] = Date.now() - T0; };
  const stage = (name, fn) => { try { const r = fn(); lap(name); return r; } catch (e) { throw new Error(`slide lid ${name}: ${e && e.message ? e.message : 'geometry operation failed'}`); } };
  if (!(enc.wall >= SLIDE.minWall - 1e-9)) throw new Error(`slide lid: the wall is ${enc.wall} mm; the groove and the rail over it need at least ${SLIDE.minWall} mm (set wall to ${SLIDE.minWall} or more)`);
  const ref = frameOf(pcb, enc), style = enc.style || 'monolith';
  const st = stationsFor(enc, ref, style);
  const plan = slidePlan(pcb, enc, st, ref);
  if (plan.topR > SLIDE.maxTopFillet + 1e-9) throw new Error(`slide lid: ${plan.notes[plan.notes.length - 1]}`);
  for (const n of plan.notes) warn(n);
  const body = closedBody(k, pcb, enc, st, ref, { stage, warn, ctx, top: plan.ys });
  const { outer, ob, X1, Y1, cavity, whole } = body;
  const R = slideRegions(k, plan, X1, Y1);
  let lid = stage('lid', () => whole.intersect(k.fuseAll(R.lid)));
  let base = stage('base', () => whole.cut(k.fuseAll(R.gap)));
  // corner pads and fences in the base: the board rests on them (the clamshell's clamps, base half only)
  const bb = plan.board, pads = plan.clamps.map((c) => k.box(c.fx[0], c.fx[1], ob.min[1] - 1, bb[3], c.fz[0], c.fz[1]));
  if (pads.length) base = stage('corner pads', () => base.fuse(k.fuseAll(pads).intersect(outer).cut(cavity)));
  if (plan.detent) { // a bump on the rear wall's top, and a notch over it in the lid: the lid clicks over the bump as it slides
    const d = plan.detent, gs = plan.gs;
    base = stage('detent', () => base.fuse(k.cyl('z', d.r, plan.zc - d.hz, plan.zc + d.hz, d.x, d.y).intersect(outer)));
    lid = stage('detent notch', () => lid.cut(k.cyl('z', d.r + gs, plan.zc - d.hz - gs, plan.zc + d.hz + gs, d.x, d.y)));
  }
  return { shell: base, cap: lid, outer, keepouts: keepoutShapes(k, pcb), xFront: ref.xFront, xRear: ref.xRear, stations: st, warnings, timings, plan, cells: body.cells, architecture: 'slide' };
}
