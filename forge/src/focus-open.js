// Openings through the wall as a pointing target: which connector opening is nearest to a spot, how big it is, where a click can land on it
// in the 3D view, and the numbers (never geometry) the model is given about it. Pure functions over the project; Node-testable.
//
//   openingsOf(project)                 -> [{ name, dir, box, bare, removed, size:[w,h], pad, shift }]   every connector opening, current and default box
//   nearestOpening(project, pt, face)   -> { ...opening, dist } | null                                   the opening nearest to a point (document mm)
//   openingPickBoxes(project)           -> [{ name, box }]                                               what a click in the 3D view is tested against
//   sizeNote(project, ops, name)        -> 'The opening is 8.9 mm wide, 5.7 mm high (was 8.4 by 5.2 mm).' | ''              before and after a set_port op
//   openingFacts(project, name)         -> numbers for the model
import { fieldValue } from '../../packages/core/src/expr.js';
import { portCutouts } from '../../packages/core/src/assembly-design.js';
import { portPads, portOverride, portWide } from '../../packages/core/src/part-overrides.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { applyOps } from '../../packages/core/src/model.js';

const AXI = { x: 0, y: 1, z: 2 };
const r2 = (v) => Math.round(v * 100) / 100;
export const NEAR_OPENING_MM = 8; // a spot on the shell this close to an opening box is "about that opening"

const enc = (P) => (P.features || []).find((f) => f.type === 'enclosure');
const wallOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.wall, 1.6) : 1.6; };
const clrOf = (P) => { const f = enc(P); return f ? fieldValue(P, f.clearance, 0.3) : 0.3; };

/** The two sizes of an opening box across its direction: [w, h] in mm. */
export function boxSize(box, dir) {
  const a = AXI[dir[1]], out = [];
  for (let k = 0; k < 3; k++) if (k !== a) out.push(r2(box[k * 2 + 1] - box[k * 2]));
  return out;
}
/** [width, height] as the wall is looked at from outside: a case stands with y up. */
const wideHigh = (o) => { const a = AXI[o.dir[1]], w = portWide(o.dir), h = [0, 1, 2].find((k) => k !== a && k !== w), at = (k) => r2(o.box[2 * k + 1] - o.box[2 * k]); return [at(w), at(h)]; };
const sizeText = (o) => { const [w, h] = wideHigh(o); return `${w} mm wide, ${h} mm high`; };

export function openingsOf(project) {
  if (!project || !enc(project) || !project.pcb) return [];
  const w = wallOf(project), c = clrOf(project), bare = JSON.parse(JSON.stringify(project.pcb)); delete bare.portOverrides;
  let b, n;
  try { b = portCutouts(bare, w, c); n = portCutouts(project.pcb, w, c); } catch (_) { return []; }
  return b.names.map((name, i) => {
    const removed = n.removed.includes(name), j = n.names.indexOf(name), box = j >= 0 ? n.cutouts[j].box : b.cutouts[i].box, ov = portOverride(project.pcb, name) || {};
    return { name, dir: b.dirs[name], box, bare: b.cutouts[i].box, removed, size: boxSize(box, b.dirs[name]), pad: Math.max(...Object.values(portPads(ov))), pads: portPads(ov), shift: Array.isArray(ov.shift) ? ov.shift.map(Number) : [0, 0, 0] };
  });
}

/** Distance (mm) from a point to an axis-aligned box [x0,x1,y0,y1,z0,z1]; 0 inside. */
export function distToBox(p, box) {
  let s = 0;
  for (let k = 0; k < 3; k++) { const d = Math.max(box[k * 2] - p[k], 0, p[k] - box[k * 2 + 1]); s += d * d; }
  return Math.sqrt(s);
}

/** The opening nearest to a point on a face, within NEAR_OPENING_MM; an opening on the face the point is on wins a near tie. */
export function nearestOpening(project, pt, face, within = NEAR_OPENING_MM) {
  if (!Array.isArray(pt)) return null;
  let best = null;
  for (const o of openingsOf(project)) {
    const d = distToBox(pt, o.box), score = d - (face && o.dir === face ? 1.5 : 0);
    if (d <= within && (!best || score < best.score)) best = { ...o, dist: r2(d), score };
  }
  if (best) delete best.score;
  return best;
}

/** Every opening within `within` mm of the point, best first (an opening on the pointed face wins a near tie), each with its distance. */
export function nearestOpenings(project, pt, face, within = NEAR_OPENING_MM) {
  if (!Array.isArray(pt)) return [];
  return openingsOf(project).map((o) => { const d = distToBox(pt, o.box); return { ...o, dist: r2(d), score: d - (face && o.dir === face ? 1.5 : 0) }; })
    .filter((o) => o.dist <= within).sort((a, b) => a.score - b.score).map(({ score, ...o }) => o);
}

/** The boxes a click is tested against: the opening, trimmed so it reaches only 0.5 mm beyond the outside of the wall (not the 3 mm the cutter uses). */
export function openingPickBoxes(project) {
  const P = project, out = [], os = openingsOf(P);
  if (!os.length) return out;
  const comps = (P.pcb && P.pcb.components) || [], board = comps.find((x) => x.role === 'board' && x.box);
  if (!board) return out;
  const reach = clrOf(P) + wallOf(P) + 1 + Math.max(0, ...Object.values((P.pcb && P.pcb.partClearance) || {}).map(Number).filter(Number.isFinite));
  for (const o of os) {
    const box = [...o.box], a = AXI[o.dir[1]], plus = o.dir[0] === '+';
    box[a * 2 + (plus ? 1 : 0)] = plus ? board.box[a * 2 + 1] + reach : board.box[a * 2] - reach;
    out.push({ name: o.name, box });
  }
  return out;
}

/** What the opening measures, width first, for the ops of a plan (set_port only), simulated on a copy. '' when nothing about the size is known. */
export function sizeNote(project, ops, name) {
  try {
    const before = openingsOf(project).find((o) => o.name === name); if (!before) return '';
    const r = applyOps(project, ops.filter((o) => o.op === 'set_port'), { actor: 'user' }), after = openingsOf(r.project).find((o) => o.name === name);
    if (!after) return '';
    if (after.removed) return `It was ${sizeText(before)}.`;
    if (before.removed) return `The opening is ${sizeText(after)}.`;
    const moved = after.shift.some((v, i) => v !== before.shift[i]);
    return `The opening is ${sizeText(after)}${sizeText(before) === sizeText(after) ? '' : ` (was ${wideHigh(before).join(' by ')} mm)`}${moved ? ` (shift now ${after.shift.map(r2).join(', ')} mm)` : ''}.`;
  } catch (_) { return ''; }
}

/** Each opening with the size it has after some set_port ops: 'Mini HDMI (13.8 × 3.8 mm)'; the name alone when it is closed or cannot be measured. */
export function openingsNow(project, ops, names) {
  let all = []; try { all = openingsOf(applyOps(project, ops, { actor: 'user' }).project); } catch (_) { /* the op itself says why */ }
  return names.map((n) => { const o = all.find((x) => x.name === n); return `${plainPartName(n)}${o && !o.removed ? ` (${wideHigh(o).join(' × ')} mm)` : ''}`; });
}
/** Numbers about an opening for the model: where it is and how big, never a mesh. */
export function openingFacts(o) {
  return { part: o.name, dir: o.dir, box: o.box.map(r2), size_mm: o.size, pad_mm: r2(o.pad), ...(o.pads.w !== o.pads.h ? { pad_w_mm: r2(o.pads.w), pad_h_mm: r2(o.pads.h) } : {}), shift_mm: o.shift.map(r2), removed: o.removed };
}
