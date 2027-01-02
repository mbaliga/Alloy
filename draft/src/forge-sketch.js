// Draft to Forge: the picked layers or a page as Forge sketches (an .alloy-sketch file Forge opens beside its features). Each closed
// shape becomes a closed sketch and each open path an open one (a path to sweep along). Rectangles, rounded rectangles, circles and
// ellipses keep Forge's own quick shapes; paths become Forge's point tables, where a curve that is part of a circle (a rounded corner,
// an SVG arc) becomes a true arc (a bulge) and any other curve is cut into
// straight pieces that stay within a hundredth of a millimetre of it. A frame shows only what is inside it, and so do the sketches. Forge works with y up, so the
// drawing is turned the right way up, with its lower left corner at the sketch's origin. No DOM.
import { isEmpty, boxesOf } from './scene.js';
import { asPath, arcBulge } from './shapes.js';
import { edgesOf, breaks, at, within, anchorsOf, circleIn } from './curves.js';
import { clipShape } from './regions.js';
export { arcBulge };

export const SKETCH_FORMAT = 'alloy-sketch';
const MOST = 20000; // points Forge takes in one sketch
const n4 = (v) => String(Math.round(v * 1e4) / 1e4 + 0);

/**
 * Forge sketches for `nodes`: { format, version, units, origin, sketches: [{ name, shape, closed?, w?, h?, r?, cx?, cy?, pts? }], notes }.
 * `box` is the region whose lower left corner becomes the origin (a frame, or the layers' own box). Numbers are written as text,
 * as Forge's fields are expressions.
 */
export function toForgeSketch(nodes, { box = null, name = 'Draft' } = {}) {
  const shown = nodes.filter((n) => !n.hidden), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1);
  const b = box || boxesOf(shown);
  if (!shown.length || isEmpty(b)) throw new Error('There is nothing to send to Forge.');
  const U = (x) => x - b.x0, V = (y) => b.y1 - y, uv = (p) => [U(p[0]), V(p[1])], out = [], names = new Set();
  const nameOf = (base) => { let n = String(base || 'Sketch').slice(0, 60), k = 2; while (names.has(n)) n = `${String(base).slice(0, 56)} ${k++}`; names.add(n); return n; };
  const table = (edges, closed) => {
    const pts = [], put = (p, bulge = 0) => pts.push(bulge ? [n4(p[0]), n4(p[1]), n4(bulge)] : [n4(p[0]), n4(p[1])]);
    for (const e of edges) {
      if (e.k === 'l') { put(uv(e.p)); continue; }
      if (e.k === 'a') { const n = Math.ceil(Math.abs(e.s) / (Math.PI * 0.75)); for (let i = 0; i < n; i++) put(uv(at(e, i / n)), -Math.tan(e.s / n / 4)); continue; } // y is up in Forge, so a turn goes the other way
      note('curves that are not parts of circles, cut into short straight pieces'); for (const t of breaks(e, 0.01).slice(0, -1)) put(uv(at(e, t)));
    }
    if (!closed && edges.length) put(uv(edges.at(-1).q)); return pts;
  };
  const points = (name, edges, closed) => { const o = closed && circleIn(edges); if (o) { out.push({ name: nameOf(name), shape: 'circle', w: n4(2 * o.r), cx: n4(U(o.c[0])), cy: n4(V(o.c[1])) }); return; } const pts = table(edges, closed); if (pts.length >= 2) out.push({ name: nameOf(name), shape: 'points', closed: closed ? 'closed' : 'open', pts }); };
  const rings = (n, list) => list.forEach((r, i) => points(i ? `${n.name} hole ${i}` : n.name, edgesOf(r, true), true));
  const put = (n) => {
    const at0 = { cx: n4(U(n.x + n.w / 2)), cy: n4(V(n.y + n.h / 2)) };
    if (n.type === 'rect') out.push(n.radius > 0 ? { name: nameOf(n.name), shape: 'rounded_rect', w: n4(n.w), h: n4(n.h), r: n4(Math.min(n.radius, n.w / 2, n.h / 2)), ...at0 } : { name: nameOf(n.name), shape: 'rect', w: n4(n.w), h: n4(n.h), ...at0 });
    else if (n.type === 'ellipse') out.push(Math.abs(n.w - n.h) < 1e-9 ? { name: nameOf(n.name), shape: 'circle', w: n4(n.w), ...at0 } : { name: nameOf(n.name), shape: 'ellipse', w: n4(n.w), h: n4(n.h), ...at0 });
    else { points(n.name, edgesOf(n.anchors, n.closed), n.closed); (n.rings || []).forEach((r, i) => points(`${n.name} hole ${i + 1}`, edgesOf(r, true), true)); if (n.rings) note('holes, sent as sketches of their own to cut'); }
  };
  const go = (list, clip) => { for (const n of list) {
    if (n.hidden) continue; if (n.type === 'group') { go(n.children || [], clip); continue; }
    if (n.type === 'frame') { const c = clip || { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }; go(n.children || [], { x0: Math.max(c.x0, n.x), y0: Math.max(c.y0, n.y), x1: Math.min(c.x1, n.x + n.w), y1: Math.min(c.y1, n.y + n.h) }); continue; }
    if (n.type === 'text') { note('text, which Forge sketches do not take'); continue; } if (!clip) { put(n); continue; } if (clip.x1 <= clip.x0 || clip.y1 <= clip.y0) continue;
    const { anchors, closed } = asPath(n), runs = [[anchors, closed], ...(n.rings || []).map((r) => [r, true])].map(([a, shut]) => within(edgesOf(a, shut), shut, clip));
    if (runs.every((r) => r === null)) { put(n); continue; } // all of it shows
    if (!closed) { runs[0].forEach((r, i) => points(i ? `${n.name} ${i + 1}` : n.name, edgesOf(anchorsOf(r, false), false), false)); continue; }
    const shape = clipShape(n, clip); if (!shape) { put(n); note('shapes that could not be cut at the edge of their frame, sent whole'); continue; } if (!shape.length) continue;
    rings(n, shape); if (shape.length > 1) note('holes and parts of a shape, sent as sketches of their own');
  } };
  go(shown, null);
  if (!out.length) throw new Error('Forge sketches are made from rectangles, ellipses and paths; there are none here.');
  const long = out.findIndex((k) => k.pts && k.pts.length > MOST); if (long >= 0) throw new Error(`"${out[long].name}" has too many points for a Forge sketch. Draw it with fewer, or split it.`);
  return { format: SKETCH_FORMAT, version: 1, units: 'mm', name: String(name).slice(0, 80), origin: 'lower left', sketches: out, notes: [...notes].map(([w, k]) => `${k} × ${w}`) };
}
