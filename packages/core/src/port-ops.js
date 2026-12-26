// The two ops that fix one part of a designed enclosure by hand: set_port (size, shift or remove one connector opening) and
// set_part_clearance (extra room around one part). Both write plain data in the pcb block (see part-overrides.js), regenerate what
// depends on it (the opening boxes, the frame table) and keep it across design_enclosure. Locks are enforced here, like every op.
import { portCutouts } from './assembly-design.js';
import { autoSpec } from '../templates/pcb-enclosure/index.js';
import { reachPorts } from './enclosure-stations.js';
import { fieldValue } from './expr.js';
import { emptyPcb, featureLocked } from './model.js';
import { PORT_PAD_MAX, PORT_SHIFT_MAX, PART_CLEARANCE_MAX, withPartClearance } from './part-overrides.js';
import { withTypeRoom } from './part-types.js'; // E7: room a tagged part needs (the same object when no part is tagged)

const enclosureOf = (P) => P.features.find((f) => f.type === 'enclosure');
const wallClr = (P, f) => ({ wall: fieldValue(P, f.wall, 1.6), clearance: fieldValue(P, f.clearance, 0.3) }); // they may be parameters
const rnd = (v) => Math.round(v * 100) / 100;

function need(P, op) {
  P.pcb = Object.assign(emptyPcb(), P.pcb || {});
  const f = enclosureOf(P);
  if (f && featureLocked(P, f)) throw new Error(`the enclosure "${f.name}" is locked by the user — cannot change it. Tell the user it needs unlocking.`);
  const comp = P.pcb.components.find((c) => c.name === op.part);
  if (!comp) throw new Error(`no part "${op.part}" in the pcb block (parts: ${P.pcb.components.map((c) => c.name).join(', ') || 'none'})`);
  if (comp.locked) throw new Error(`pcb component "${comp.name}" is locked by the user`);
  return { f, comp };
}

/** Regenerate the "port:" openings from the part boxes, the enclosure's wall and clearance, and the stored overrides. */
export function refreshOpenings(P, f = enclosureOf(P)) {
  if (!f) return null;
  const { wall, clearance } = wallClr(P, f), ports = portCutouts(P.pcb, wall, clearance);
  P.pcb.cutouts = [...(P.pcb.cutouts || []).filter((x) => !/^port:/.test(x.name || '')), ...ports.cutouts];
  reachPorts(P, f);
  return ports;
}

/** { op:'set_port', part, pad?, pad_w?, pad_h?, shift?, remove?, reset? }: pad = mm larger than the part on every side (0 to 4), pad_w and pad_h = the same for its width or its height alone, shift = [dx,dy,dz] mm (each within 20), remove = no opening, reset = back to the default. */
export function setPort(P, op) {
  const { f, comp } = need(P, op);
  if (!f) throw new Error('there is no enclosure yet: design one first');
  const { wall, clearance } = wallClr(P, f);
  const bare = JSON.parse(JSON.stringify(P.pcb)); delete bare.portOverrides;
  if (!portCutouts(bare, wall, clearance).names.includes(comp.name)) throw new Error(`"${comp.name}" has no opening: it does not reach the board edge`);
  const before = JSON.stringify(P.pcb.cutouts || []);
  const all = { ...(P.pcb.portOverrides || {}) }; let o = op.reset ? {} : { ...(all[comp.name] || {}) };
  if (op.pad != null) { const n = Number(op.pad); if (!Number.isFinite(n) || n < 0 || n > PORT_PAD_MAX) throw new Error(`pad must be between 0 and ${PORT_PAD_MAX} mm`); o.pad = rnd(n); delete o.padW; delete o.padH; }
  for (const [from, to] of [['pad_w', 'padW'], ['pad_h', 'padH']]) if (op[from] != null) { const n = Number(op[from]); if (!Number.isFinite(n) || n < 0 || n > PORT_PAD_MAX) throw new Error(`${from} must be between 0 and ${PORT_PAD_MAX} mm`); o[to] = rnd(n); }
  if (op.shift != null) {
    const s = Array.isArray(op.shift) ? op.shift.map(Number) : [];
    if (s.length !== 3 || s.some((v) => !Number.isFinite(v) || Math.abs(v) > PORT_SHIFT_MAX)) throw new Error(`shift must be [dx,dy,dz] numbers within ${PORT_SHIFT_MAX} mm`);
    if (s.some((v) => v)) o.shift = s.map(rnd); else delete o.shift;
  }
  if (op.remove != null) { if (op.remove) o.remove = true; else delete o.remove; }
  if (Object.keys(o).length) all[comp.name] = o; else delete all[comp.name];
  if (Object.keys(all).length) P.pcb.portOverrides = all; else delete P.pcb.portOverrides;
  refreshOpenings(P, f);
  if (JSON.stringify(P.pcb.cutouts || []) === before) return [];
  const bits = [];
  if (op.reset) bits.push('back to the default');
  if (o.remove) bits.push('closed'); else if (op.remove === false) bits.push('open again');
  if (op.pad != null) bits.push(`${rnd(o.pad)} mm larger than the part`);
  if (op.pad_w != null) bits.push(`${o.padW} mm wider than the part on each side`);
  if (op.pad_h != null) bits.push(`${o.padH} mm taller than the part above and below`);
  if (op.shift != null) bits.push(o.shift ? `moved [${o.shift.join(', ')}] mm` : 'centred on the part');
  return [`~ opening "${comp.name}": ${bits.join(', ') || 'changed'}`];
}

/** { op:'set_part_clearance', part, mm }: extra room around one part, 0 to 5 mm, on top of the enclosure's clearance. The shell steps out to keep its wall. `refit`: false = the caller designs the case again (model.js). */
export function setPartClearance(P, op, { refit = true } = {}) {
  const { f, comp } = need(P, op);
  const n = Number(op.mm);
  if (!Number.isFinite(n) || n < 0 || n > PART_CLEARANCE_MAX) throw new Error(`mm must be between 0 and ${PART_CLEARANCE_MAX}`);
  const cur = Number((P.pcb.partClearance || {})[comp.name]) || 0;
  if (rnd(n) === rnd(cur)) return [];
  const all = { ...(P.pcb.partClearance || {}) };
  if (n > 0) all[comp.name] = rnd(n); else delete all[comp.name];
  if (Object.keys(all).length) P.pcb.partClearance = all; else delete P.pcb.partClearance;
  if (f && refit) { const { wall, clearance } = wallClr(P, f); f.spec = { ...(f.spec || {}), ...autoSpec(withTypeRoom(withPartClearance(P.pcb)), { wall, clearance }) }; refreshOpenings(P, f); }
  return [`~ room around "${comp.name}": +${rnd(n)} mm (was +${rnd(cur)})`];
}
