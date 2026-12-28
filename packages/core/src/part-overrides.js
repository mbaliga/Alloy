// Per-part overrides stored in the pcb block, so a person (or the rules planner) can fix one connector opening or one part's room
// without a redesign wiping it. Leaf module: no imports, pure functions over the pcb block.
//
//   pcb.portOverrides[componentName] = { pad?: mm, padW?: mm, padH?: mm, shift?: [dx,dy,dz], remove?: true }   the opening through the wall for that part
//   pcb.partClearance[componentName] = mm                                                extra room around that part, on top of the enclosure's
//
// Both are plain optional data: the generator ignores them when they are absent, design_enclosure keeps them (it only regenerates the
// openings and the frame from them), and set_port / set_part_clearance (model.js) are the only writers.

export const PORT_PAD = 0.3;          // mm: how much larger than the part an opening is by default
export const PORT_PAD_MAX = 4;        // mm
export const PORT_SHIFT_MAX = 20;     // mm
export const PART_CLEARANCE_MAX = 5;  // mm

export const portOverride = (pcb, name) => (pcb && pcb.portOverrides && pcb.portOverrides[name]) || null;
const mmOr = (v, d) => (v != null && Number.isFinite(+v) ? +v : d);
/** How much larger than the part its opening is, in mm on each side: { w, h }. `pad` is both; padW and padH are the width's and the height's own. */
export const portPads = (ov, dflt = PORT_PAD) => { const p = mmOr(ov && ov.pad, dflt); return { w: mmOr(ov && ov.padW, p), h: mmOr(ov && ov.padH, p) }; };
/** The axis (0 x, 1 y, 2 z) an opening's width runs along, by the side it faces ('+z' ...); its height is the other one across. */
export const portWide = (dir) => (dir[1] === 'x' ? 2 : 0);

/** Extra room (mm) around one component, on top of the enclosure's clearance. 0 when none is set. */
export const partExtra = (pcb, comp) => { const v = pcb && pcb.partClearance && comp ? Number(pcb.partClearance[comp.name]) : 0; return Number.isFinite(v) && v > 0 ? v : 0; };

/** The box [x0,x1,y0,y1,z0,z1] of a component, whatever its kind. */
export function boxOfComponent(c) {
  if (c.kind !== 'cylinder') return c.box;
  const y = c.cyl, r = y.r, [u, v] = y.c;
  return y.axis === 'y' ? [u - r, u + r, y.a0, y.a1, v - r, v + r] : y.axis === 'z' ? [u - r, u + r, v - r, v + r, y.a0, y.a1] : [y.a0, y.a1, u - r, u + r, v - r, v + r];
}

/**
 * The pcb block as the frame generator should see it: every component with extra room is grown by that room, so the shell steps out
 * around it. Returns the same object when nothing is set.
 */
export function withPartClearance(pcb) {
  if (!pcb || !pcb.partClearance || !Object.keys(pcb.partClearance).length) return pcb;
  const comps = (pcb.components || []).map((c) => {
    const e = partExtra(pcb, c); if (!e) return c;
    if (c.kind === 'cylinder') return { ...c, cyl: { ...c.cyl, r: c.cyl.r + e, a0: c.cyl.a0 - e, a1: c.cyl.a1 + e } };
    const [x0, x1, y0, y1, z0, z1] = c.box;
    return { ...c, box: [x0 - e, x1 + e, y0 - e, y1 + e, z0 - e, z1 + e] };
  });
  return { ...pcb, components: comps };
}
