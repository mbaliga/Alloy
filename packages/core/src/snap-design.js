// design_enclosure's part of the snap-fit (milestone E4): size the case for the snaps, so the exact checks pass by construction and the log
// says what was done. Pure functions over the document (Node-testable); the geometry is built by templates/pcb-enclosure/snapfit.js from what
// this writes into the enclosure's spec (spec.snap, spec.clamshell, the station table, the frame).
//
// The beams are sized from the base body's material: its allowable snap strain (analysis/materials.json, snap_fit.allowable_strain). A body
// with no material set is PLA, as in every analysis, and the log says it was assumed.
import { frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { snapPlan, snapClamshell, SNAP } from '../templates/pcb-enclosure/snapfit.js';
import { CLAM, clamshellPlan } from '../templates/pcb-enclosure/clamshell.js';
import { shiftFront, shiftCol, openFront } from './clamshell-design.js';
import { snapStrainOf } from './analysis/materials.js';

const r2 = (v) => Math.round(v * 100) / 100;
const pct = (v) => `${r2(v * 100)} %`;

/** The material line of the log and the reply: "PLA (allowable strain 1.5 % at assembly, a typical value; PLA assumed: no material is set on Shell)". */
export function snapMaterialText(lim, body = 'Shell') {
  return `${lim.material.name} (allowable strain ${pct(lim.value)} at assembly, a ${lim.quality} value${lim.assumed ? `; ${lim.material.name} assumed: no material is set on ${body}` : ''})`;
}

/**
 * Size the case for the snap-fit: write spec.snap and spec.clamshell, lengthen the ends for the snaps, and raise the top until the hooks fit
 * under the lid. Mutates `spec` and `pcb` (a rear opening grows with the rear margin). Returns { plan, log }.
 */
export function sizeSnap(project, spec, pcb, { wall, clearance, style = 'monolith', body = 'Shell' }) {
  const log = [];
  const lim = snapStrainOf(project, body);
  if (lim.value == null) throw new Error(`snap-fit: the ${body} body is ${lim.material.name}, which has no allowable snap strain in the material data; set a printable plastic on it (set_body_material, for example pla or petg) or choose another architecture`);
  spec.clamshell = snapClamshell({});
  spec.snap = { limit: lim.value, material: lim.material.id, quality: lim.quality };
  spec.print = { ...(spec.print || {}), up: [0, 1, 0] }; // each half prints on its flat face
  const encOf = () => ({ wall, clearance, style, stations: spec.stations, xFront: spec.xFront, xRear: spec.xRear ?? null, yBottom: spec.yBottom, clamshell: spec.clamshell, snap: spec.snap });
  const planNow = () => { const e = encOf(), ref = frameOf(pcb, e); return { plan: snapPlan(pcb, e, stationsFor(e, ref, style), ref), ref }; };
  let { plan, ref } = planNow();
  const mF = plan.need.front, mR = plan.need.rear;
  if (mF > 0 || mR > 0) { // room in front of and behind the parts for the snaps
    const xRear0 = ref.xRear;
    if (mF > 0) { const tip = stationsFor(encOf(), ref, style)[0].x; pcb.cutouts = openFront(pcb.cutouts, tip, tip - mF); for (const key of Object.keys(spec.stations)) spec.stations[key] = shiftFront(spec.stations[key], -mF); spec.xFront = r2(spec.xFront - mF); }
    if (mR > 0) {
      spec.xRear = r2(xRear0 + mR);
      // an opening through the rear end must now reach through the rear wall where it moved to
      pcb.cutouts = (pcb.cutouts || []).map((c) => (c.cap && c.box ? { ...c, box: [c.box[0], r2(Math.max(c.box[1], c.box[1] + mR)), ...c.box.slice(2)] } : c));
    }
    if (spec.texture && Array.isArray(spec.texture.window)) spec.texture.window = [r2(spec.texture.window[0] - mF), r2(spec.texture.window[1] + mR), ...spec.texture.window.slice(2)];
    ({ plan, ref } = planNow());
  }
  if (plan.need.dyTop > 0) { const dy = plan.need.dyTop; for (const key of Object.keys(spec.stations)) spec.stations[key] = shiftCol(spec.stations[key], 4, dy); log.push(`snap-fit: the top is ${dy} mm higher so the snap beams are long enough and their hooks fit under the lid`); ({ plan, ref } = planNow()); }
  { // the corner clamps the generator adds (the clamshell's, no screws): the vents keep clear of them too
    const e = encOf(), r = frameOf(pcb, e);
    plan = { ...plan, bolts: [], clamps: clamshellPlan(pcb, e, stationsFor(e, r, style), r).clamps };
  }
  const s0 = plan.snaps[0];
  log.unshift(`snap-fit: two halves split at the board's top face, a ${CLAM.lipH} mm lip on the base in a groove in the lid (${CLAM.lipGap} mm gap), no screws: they snap together`);
  log.push('edge clamps: the board is held at its corners by clamps in the base and the lid (tool-free: no screws)');
  if (plan.snaps.length) {
    const ends = [...new Set(plan.snaps.map((s) => s.end))];
    const Ls = plan.snaps.map((s) => s.L), eps = Math.max(...plan.snaps.map((s) => s.strain));
    log.push(`snaps: ${plan.snaps.length} cantilever snaps (${ends.map((e) => `${plan.snaps.filter((s) => s.end === e).length} at the ${e}`).join(', ')}), each beam ${s0.t} mm thick, ${SNAP.b} mm wide and ${r2(Math.min(...Ls))}${Math.max(...Ls) > Math.min(...Ls) + 0.01 ? ` to ${r2(Math.max(...Ls))}` : ''} mm long with a ${s0.y} mm undercut, sized for ${snapMaterialText(lim, body)}: about ${pct(eps)} strain at assembly (an estimate, 1.5·t·y/L²)`);
  }
  if (mF > 0 || mR > 0) log.push(`snap-fit: the case is ${r2(mF + mR)} mm longer for the snaps (${mF > 0 ? `${mF} mm at the front` : ''}${mF > 0 && mR > 0 ? ', ' : ''}${mR > 0 ? `${mR} mm at the rear` : ''})`);
  for (const n of plan.notes) log.push('snap-fit: ' + n);
  return { plan, log, lim };
}
