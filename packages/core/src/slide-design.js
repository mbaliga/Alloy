// design_enclosure's part of the sliding lid (milestone E4): make the body fit for a lid that slides (rounded top corners no larger than
// the rails allow, the cell texture kept clear of the grooves) and say what is built. Pure functions over the document (Node-testable); the
// geometry is built by templates/pcb-enclosure/slide.js from what this writes into the enclosure's spec (spec.slide, the station table).
import { frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { slidePlan, SLIDE } from '../templates/pcb-enclosure/slide.js';
import { partExtra } from './part-overrides.js';

const r2 = (v) => Math.round(v * 100) / 100;

/** Size the case for the sliding lid. Mutates `spec`. Returns { plan, log }. Throws for a tapered body. */
export function sizeSlide(project, spec, pcb, { wall, clearance, style = 'monolith' }) {
  const log = [];
  if (style === 'bullet') throw new Error('slide lid: a tapered (bullet) body cannot take a lid that slides. Use a plain body or a cell pattern');
  spec.slide = { ...(spec.slide || {}) };
  spec.print = { ...(spec.print || {}), up: [0, 1, 0] }; // the base upright, the lid on its flat underside
  // the outer top corners: rounded at most maxTopFillet, so the rail over each groove keeps its full section
  let was = 0;
  for (const key of Object.keys(spec.stations)) spec.stations[key] = spec.stations[key].map((r) => { if (r[6] > SLIDE.maxTopFillet) { was = Math.max(was, r[6]); return r.map((v, i) => (i === 6 ? SLIDE.maxTopFillet : v)); } return r; });
  const e = { wall, clearance, style, stations: spec.stations, xFront: spec.xFront, xRear: spec.xRear ?? null, yBottom: spec.yBottom, slide: spec.slide };
  const ref = frameOf(pcb, e); let plan = slidePlan(pcb, e, stationsFor(e, ref, style), ref);
  // the lid is what keeps the board down: with much space round the parts it comes no higher over the tallest one than the board may lift, and never into room a part was given
  const room = Math.max(...pcb.components.filter((q) => q.role !== 'board' && q.box).map((q) => q.box[3] + partExtra(pcb, q)), -Infinity), low = 0.02 + r2(Math.min(plan.lift - SLIDE.maxLift, plan.ys - room - Math.min(clearance, SLIDE.maxLift)));
  if (low > 0.03) {
    for (const key of Object.keys(spec.stations)) spec.stations[key] = spec.stations[key].map((r) => r.map((v, i) => (i === 4 ? r2(v - low) : v)));
    e.stations = spec.stations; plan = slidePlan(pcb, e, stationsFor(e, ref, style), ref);
    if (plan.lift < clearance - 0.01) log.push(`slide lid: ${Math.round(plan.lift * 10) / 10} mm over the tallest part, not ${r2(clearance)}, so the lid keeps the board from lifting off its pads`);
  }
  // the cell texture is a recess in the side walls: it stops 1 mm under the grooves
  if (spec.texture && Array.isArray(spec.texture.window)) { const yMax = r2(plan.ys - plan.gs - 1); if (spec.texture.window[3] > yMax) spec.texture.window = [...spec.texture.window.slice(0, 3), yMax]; }
  log.push(`slide lid: an open-top box; the lid slides in from the rear along x, a ${plan.tt} mm tongue on each side in a groove under a rail in the side wall (${plan.gs} mm clearance all round)`);
  log.push(`slide lid: the front wall stops the lid${plan.detent ? `, and a detent bump on the rear wall holds it shut (it stands ${r2(plan.detent.r - plan.gs)} mm into the lid's path)` : ''}`);
  if (was > 0) log.push(`slide lid: the top corners are rounded ${SLIDE.maxTopFillet} mm (from ${was} mm) so the rails keep their full section`);
  log.push(`slide lid: the board drops in from the top onto corner pads inside corner fences; the lid keeps it from lifting more than ${Math.ceil(plan.lift * 10 - 1e-6) / 10} mm (its tallest part then meets the lid)`);
  log.push(`slide lid: prints without support, the base upright and the lid on its flat underside; the only overhang is the ${r2(plan.gd + plan.gs)} mm roof of each groove`);
  return { plan, log };
}
