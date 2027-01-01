// Combining shapes (union, subtract, intersect, exclude) the way Figma's boolean operations do. They are worked out on the curves themselves
// (regions.js), so a plate with a round hole keeps a round hole. Outlines too tangled for that are cut into straight sides within a hundredth of
// a millimetre and handed to polygon-clipping (MIT).
import { clip } from './clip.js';
import { combineShapes } from './regions.js';
import { outlinesOf } from './shapes.js';

export const HOW = ['union', 'subtract', 'intersect', 'exclude'];
const RUN = { union: 'union', subtract: 'difference', intersect: 'intersection', exclude: 'xor' };
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** One shape's filled area as a multipolygon: its outlines combined even-odd, as it is drawn. */
function areaOf(n, pc) {
  const rings = outlinesOf(n).map((r) => [r.map(([x, y]) => [x, y])]);
  if (!rings.length) return [];
  return rings.length === 1 ? [rings[0]] : pc.xor(rings[0], ...rings.slice(1));
}
/** The same in straight sides, with the library. */
export function combineSides(nodes, how, pc = clip()) {
  const areas = nodes.map((n) => areaOf(n, pc)).filter((a) => a.length); if (areas.length < 2) return [];
  const rings = []; for (const poly of pc[RUN[how]](areas[0], ...areas.slice(1))) for (const ring of poly) { const pts = ring.slice(0, ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined); if (pts.length > 2) rings.push(pts.map(([x, y]) => ({ x: r6(x), y: r6(y) }))); } return rings;
}

/**
 * Combine shapes, bottom first (subtract takes the rest away from the bottom one). Returns the outlines of the result as rings of
 * { x, y, ... } points (the first is the largest, the rest are holes and other pieces), or [] when nothing is left.
 */
export function combine(nodes, how) {
  if (!RUN[how]) throw new Error('Shapes combine by union, subtract, intersect or exclude.');
  return combineShapes(nodes, how) || combineSides(nodes, how);
}
