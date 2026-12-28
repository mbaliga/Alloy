// Which side of the board a connector faces, from the part boxes alone (pure, shared by the opening generator in assembly-design.js and
// the exact check in occt/checks.js, so the two can never disagree about what a connector is).
//
// Frame: x along the board (the cap closes the +x end), y up from the board's underside, z across the board. A part whose box reaches within
// `edge` mm of the board's outline on a side faces that side: '+z', '-z', '-x' and the rear '+x'. A part that spans most of the board in the
// direction it would face is a body, not a connector, and is left alone (SPAN is that share).
import { reachOf } from './device.js';
export const PORT_EDGE = 1.0;
export const PORT_SPAN = 0.75;

/** The board component of a pcb block, or null. */
export const boardOf = (pcb) => ((pcb && pcb.components) || []).find((x) => x.role === 'board' && x.box) || null;

/** '+z' | '-z' | '-x' | '+x' | null for one part box against the board box. */
export function edgeDir(box, board, edge = PORT_EDGE) {
  const [bx0, bx1, , , bz0, bz1] = board, [x0, x1, , , z0, z1] = box;
  if (z1 >= bz1 - edge && z1 - z0 < (bz1 - bz0) * PORT_SPAN) return '+z';
  if (z0 <= bz0 + edge && z1 - z0 < (bz1 - bz0) * PORT_SPAN) return '-z';
  if (x0 <= bx0 + edge && x1 - x0 < (bx1 - bx0) * PORT_SPAN) return '-x';
  if (x1 >= bx1 - edge && x1 - x0 < (bx1 - bx0) * PORT_SPAN) return '+x';
  return null;
}

/** E7: a part tagged as a connector that stays inside the case (a JST-PH): it gets no opening, and its plug needs room inside instead. */
export const staysInside = (pcb, comp) => { const t = pcb && pcb.partTypes && comp && pcb.partTypes[comp.name]; return !!(t && t.kind === 'connector' && t.req && t.req.external === false); };

/**
 * The parts that must have an opening through the wall: [{ comp, dir }]. A design made by design_enclosure records the side on each part
 * (comp.opening, src/device.js openingDirs); a block with none falls back to the parts at the board's outline that are connectors by their name and place (only parts
 * that came from an imported assembly or the starter: they have a source).
 */
export function edgeConnectors(pcb) {
  const comps = pcb.components || [];
  if (comps.some((c) => c.opening)) return comps.filter((c) => c.opening && c.box && c.role !== 'board' && !staysInside(pcb, c)).map((comp) => ({ comp, dir: comp.opening }));
  const board = boardOf(pcb); if (!board) return [];
  const out = [];
  for (const comp of comps) {
    if (comp === board || comp.role === 'board' || comp.role === 'keepout' || comp.noOpen || !comp.box || !comp.source || staysInside(pcb, comp)) continue;
    const dir = edgeDir(comp.box, board.box), at = (b) => ({ min: [b[0], b[2], b[4]], max: [b[1], b[3], b[5]] }); if (dir && reachOf({ name: comp.name, bbox: at(comp.box) }, board.box).mouth) out.push({ comp, dir });
  }
  return out;
}
