// Turning and mirroring layers, in place, in millimetres with y down. A rectangle or an ellipse that ends up square to the page stays one;
// at any other angle it becomes the path that draws the same line. Text has no angle in the file: its box is carried along and the words
// stay level. A frame is always square to the page, so it turns by quarter turns only. No DOM.
import { asPath, asLevel } from './shapes.js';

const q9 = (v) => Math.round(v * 1e9) / 1e9 + 0;
const point = (f, x, y) => { const [a, b] = f(x, y); return [q9(a), q9(b)]; };
const anchors = (list, f) => list.map((a) => { const o = {}; [o.x, o.y] = point(f, a.x, a.y); if (a.ix !== undefined) [o.ix, o.iy] = point(f, a.ix, a.iy); if (a.ox !== undefined) [o.ox, o.oy] = point(f, a.ox, a.oy); return o; });
/** The quarter turns in `deg` degrees (0 to 3, counterclockwise), or null when it is not a whole number of them. */
export const quartersOf = (deg) => { const q = deg / 90; return Math.abs(q - Math.round(q)) < 1e-9 ? ((Math.round(q) % 4) + 4) % 4 : null; };
/** The point map of a turn by `deg` degrees counterclockwise, as seen on the screen, about [cx, cy]. */
export function turnMap(deg, [cx, cy]) {
  const q = quartersOf(deg), r = (deg * Math.PI) / 180, c = q === null ? Math.cos(r) : [1, 0, -1, 0][q], s = q === null ? Math.sin(r) : [0, 1, 0, -1][q];
  return (x, y) => [cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c];
}
/** The point map of a mirror: 'x' swaps left and right, 'y' swaps top and bottom. */
export const mirrorMap = (axis, [cx, cy]) => (axis === 'x' ? (x, y) => [2 * cx - x, y] : (x, y) => [x, 2 * cy - y]);

const box = (n, f, swap) => { const w = swap ? n.h : n.w, h = swap ? n.w : n.h, [cx, cy] = f(n.x + n.w / 2, n.y + n.h / 2); n.x = q9(cx - w / 2); n.y = q9(cy - h / 2); n.w = w; n.h = h; };
/** Put one shape or frame through the map `f`. `quarters` is 0 to 3 for a turn by quarters or a mirror, null for any other angle. */
export function turnShape(n, f, quarters) {
  if (n.type === 'group') return;
  if (n.type === 'path') { n.anchors = anchors(n.anchors, f); if (n.rings) n.rings = n.rings.map((r) => anchors(r, f)); const back = quarters === null ? asLevel(n) : null; if (back) { for (const k of ['anchors', 'closed', 'rings']) delete n[k]; Object.assign(n, back); } return; } // a rectangle turned and turned back is a rectangle again
  if (n.type === 'text') { box(n, f, false); return; }
  if (quarters !== null || (n.type === 'ellipse' && Math.abs(n.w - n.h) < 1e-9)) { box(n, f, quarters !== null && quarters % 2 === 1); if (n.type === 'frame' && quarters % 2) delete n.preset; return; }
  if (n.type === 'frame') throw new Error(`${n.name} is a frame, and a frame turns by quarter turns only.`);
  const p = asPath(n); for (const k of ['x', 'y', 'w', 'h', 'radius']) delete n[k]; n.type = 'path'; n.anchors = anchors(p.anchors, f); n.closed = true;
}
/** A frame's own guide, carried along by a quarter turn or a mirror. */
export function turnGuide(g, f, quarters) { const [x, y] = g.axis === 'x' ? f(g.pos, 0) : f(0, g.pos); if (quarters % 2) g.axis = g.axis === 'x' ? 'y' : 'x'; g.pos = q9(g.axis === 'x' ? x : y); }
