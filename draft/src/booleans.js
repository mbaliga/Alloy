// Combining shapes (union, subtract, intersect, exclude) the way Figma's boolean operations do, on the outlines of rectangles,
// ellipses and closed paths. Curves are cut into short straight pieces first, so the result is a path of straight sides: exact
// for straight shapes, and within a few hundredths of a millimetre of a curve at the default fineness. Uses polygon-clipping (MIT).
import { clip } from './clip.js';
import { outlinesOf } from './shapes.js';

export const HOW = ['union', 'subtract', 'intersect', 'exclude'];
const RUN = { union: 'union', subtract: 'difference', intersect: 'intersection', exclude: 'xor' };
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** One shape's filled area as a multipolygon: its outlines combined even-odd, as it is drawn. */
function areaOf(n) {
  const rings = outlinesOf(n).map((r) => [r.map(([x, y]) => [x, y])]);
  if (!rings.length) return [];
  return rings.length === 1 ? [rings[0]] : clip().xor(rings[0], ...rings.slice(1));
}

/**
 * Combine shapes, bottom first (subtract takes the rest away from the bottom one). Returns the outlines of the result as rings of
 * { x, y } anchors (the first is the main outline, the rest are holes and other pieces), or [] when nothing is left.
 */
export function combine(nodes, how) {
  if (!RUN[how]) throw new Error('Shapes combine by union, subtract, intersect or exclude.');
  const areas = nodes.map(areaOf).filter((a) => a.length);
  if (areas.length < 2) return [];
  const out = clip()[RUN[how]](areas[0], ...areas.slice(1));
  const rings = [];
  for (const poly of out) for (const ring of poly) { const pts = ring.slice(0, ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined); if (pts.length > 2) rings.push(pts.map(([x, y]) => ({ x: r6(x), y: r6(y) }))); }
  return rings;
}
