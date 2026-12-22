// "Make them flush": the Sticks-out tips an Inside part keeps below the outer surface (assembly-design.js marks them: tipRecess, recessParts)
// are brought to the surface by setting the Inside parts that hold that face out to Sticks out and designing again (round 19 Q9: four pogo pin
// tips 1.6 mm behind their holes because two magnets reach as far). Pure (Node-testable): the plan is tried on a copy first, and the parts that
// still hold a face out after a try are added, so one tap is enough. Locked parts are never changed; a face the board holds cannot be fixed this way.
import { applyOps } from '../../packages/core/src/model.js';
import { live } from '../../packages/core/src/part-ops.js';

const FLUSH = 0.5; // mm: a tip this far below the surface or less counts as flush (the scorecard row "Sticks-out tips flush or proud")

const asmId = (P) => Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop();
/** The Sticks-out contacts (and parts set to Sticks out by hand) with an opening whose tip sits more than 0.5 mm below the outer surface, as the last design measured them. */
export function recessedTips(P) {
  const id = asmId(P); if (!id) return [];
  return ((P.pcb && P.pcb.components) || []).filter((c) => c.stick && c.flushTip && c.opening && c.source === id && c.tipRecess > FLUSH); // contacts and parts set to Sticks out by hand (assembly-design.js flushTip)
}
/** The parts (asset indexes) that hold the face out over `tips` and may be changed: live, not the board, not locked. */
function holders(P, tips) {
  const a = P.assets[asmId(P)], out = new Map(); // part index -> the side it holds out (the side its opening is to face)
  for (const c of tips) for (const i of c.recessParts || []) { const p = a.parts[i]; if (p && live(p) && p.tag !== 'board' && !p.locked && !out.has(i)) out.set(i, c.opening); }
  return out;
}
/** True when a chip can be offered: some recessed tip is held out by parts that can be set to Sticks out. */
export function canFlush(P) { return holders(P, recessedTips(P)).size > 0; }
const opsFor = (id, set) => {
  const by = new Map(); for (const [i, d] of set) { if (!by.has(d)) by.set(d, []); by.get(d).push(i); }
  return [...[...by.entries()].sort().map(([d, list]) => ({ op: 'set_part_role', asset: id, part: list.sort((x, y) => x - y), role: 'sticks', face: d })), { op: 'design_enclosure', asset: id }];
};

/**
 * The typed ops that make the recessed tips flush: set_part_role (Sticks out, opening on the side it holds out) for the parts that hold a face out, then design_enclosure
 * with what the enclosure has. Tried on a copy, up to `rounds` times, adding the parts that still hold a face out. Returns
 * { ops, parts: [names], flush: bool (every recessed tip within 0.5 mm after the ops), left: [names of tips still recessed], why } or null
 * when no tip is recessed or no part can be changed (locked, or the board holds the face).
 */
export function flushPlan(P, { rounds = 4 } = {}) {
  const id = asmId(P), tips = recessedTips(P); if (!id || !tips.length) return null;
  const set = holders(P, tips); if (!set.size) return null;
  const a = P.assets[id];
  let ops = null, left = tips.map((c) => c.name), why = '';
  for (let r = 0; r < rounds; r++) {
    ops = opsFor(id, set);
    let Q;
    try { Q = applyOps(P, ops, { actor: 'user' }).project; } catch (e) { return { ops: null, parts: [], flush: false, left, why: String(e.message || e) }; }
    const still = recessedTips(Q); // the tips that were deep, and the parts just set to Sticks out: every Sticks-out tip must end up flush
    left = still.map((c) => c.name);
    if (!still.length) break;
    const more = [...holders(Q, still)].filter(([i]) => !set.has(i));
    if (!more.length) { why = still.some((c) => c.recessBoard) ? 'the board holds the face out' : 'a locked part holds the face out'; break; }
    for (const [i, d] of more) set.set(i, d);
  }
  return { ops, parts: [...set.keys()].sort((x, y) => x - y).map((i) => a.parts[i].name), flush: !left.length, left, why };
}
