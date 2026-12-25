// Draft to Forge: the picked layers or a page as Forge sketches (an .alloy-sketch file Forge opens beside its features). Each closed
// shape becomes a closed sketch and each open path an open one (a path to sweep along). Rectangles, rounded rectangles, circles and
// ellipses keep Forge's own quick shapes; paths become Forge's point tables, where a curve that is part of a circle (a rounded corner,
// an SVG arc) becomes a true arc (a bulge) and any other curve is cut into short straight pieces. Forge works with y up, so the
// drawing is turned the right way up, with its lower left corner at the sketch's origin. No DOM.
import { boxOf, walk, isEmpty } from './scene.js';
import { segments } from './shapes.js';

export const SKETCH_FORMAT = 'alloy-sketch';
const n4 = (v) => String(Math.round(v * 1e4) / 1e4 + 0);

/** A cubic piece of a path, in (u, v) with v up: the bulge of the circular arc it draws, or null when it is not one. */
export function arcBulge(p0, c1, c2, p3) {
  const L = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), h1 = L(p0, c1), h2 = L(c2, p3), d = L(p0, p3);
  if (h1 < 1e-12 || h2 < 1e-12 || d < 1e-12) return null;
  const t0 = [(c1[0] - p0[0]) / h1, (c1[1] - p0[1]) / h1], t1 = [(p3[0] - c2[0]) / h2, (p3[1] - c2[1]) / h2];
  const th = Math.atan2(t0[0] * t1[1] - t0[1] * t1[0], t0[0] * t1[0] + t0[1] * t1[1]); if (Math.abs(th) < 1e-6 || Math.abs(th) > Math.PI / 2 + 1e-6) return null;
  const r = d / (2 * Math.sin(Math.abs(th) / 2)), h = (4 / 3) * Math.tan(Math.abs(th) / 4) * r, tol = 1e-4 * Math.max(r, 1);
  const chord = [(p3[0] - p0[0]) / d, (p3[1] - p0[1]) / d], half = Math.atan2(t0[0] * chord[1] - t0[1] * chord[0], t0[0] * chord[0] + t0[1] * chord[1]);
  if (Math.abs(h1 - h) > tol || Math.abs(h2 - h) > tol || Math.abs(half - th / 2) > 1e-4) return null;
  return Math.tan(th / 4);
}

/**
 * Forge sketches for `nodes`: { format, version, units, origin, sketches: [{ name, shape, closed?, w?, h?, r?, cx?, cy?, pts? }], notes }.
 * `box` is the region whose lower left corner becomes the origin (a frame, or the layers' own box). Numbers are written as text,
 * as Forge's fields are expressions.
 */
export function toForgeSketch(nodes, { box = null, name = 'Draft' } = {}) {
  const shown = nodes.filter((n) => !n.hidden), notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1);
  const b = box || shown.map(boxOf).reduce((a, q) => (isEmpty(q) ? a : { x0: Math.min(a.x0, q.x0), y0: Math.min(a.y0, q.y0), x1: Math.max(a.x1, q.x1), y1: Math.max(a.y1, q.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  if (!shown.length || isEmpty(b)) throw new Error('There is nothing to send to Forge.');
  const U = (x) => x - b.x0, V = (y) => b.y1 - y, uv = (p) => [U(p[0]), V(p[1])], out = [], names = new Set();
  const nameOf = (base) => { let n = String(base || 'Sketch').slice(0, 60), k = 2; while (names.has(n)) n = `${String(base).slice(0, 56)} ${k++}`; names.add(n); return n; };
  const table = (anchors, closed) => {
    const pts = [];
    for (const [p0, c1, c2, q] of segments(anchors, closed)) {
      const a = uv(p0), s = [uv(c1), uv(c2), uv(q)], straight = c1[0] === p0[0] && c1[1] === p0[1] && c2[0] === q[0] && c2[1] === q[1];
      const bulge = straight ? 0 : arcBulge(a, ...s);
      if (straight || bulge !== null) { pts.push(bulge ? [n4(a[0]), n4(a[1]), n4(bulge)] : [n4(a[0]), n4(a[1])]); continue; }
      note('curves that are not parts of circles, cut into short straight pieces');
      for (let i = 0; i < 12; i++) { const t = i / 12, m = 1 - t, x = m * m * m * a[0] + 3 * m * m * t * s[0][0] + 3 * m * t * t * s[1][0] + t * t * t * s[2][0], y = m * m * m * a[1] + 3 * m * m * t * s[0][1] + 3 * m * t * t * s[1][1] + t * t * t * s[2][1]; pts.push([n4(x), n4(y)]); }
    }
    if (!closed) { const z = anchors.at(-1); pts.push([n4(U(z.x)), n4(V(z.y))]); }
    return pts;
  };
  for (const { node: n } of walk(shown)) {
    if (n.hidden) continue;
    const c = (w, h) => ({ cx: n4(U(n.x + w / 2)), cy: n4(V(n.y + h / 2)) });
    if (n.type === 'rect') out.push(n.radius > 0 ? { name: nameOf(n.name), shape: 'rounded_rect', w: n4(n.w), h: n4(n.h), r: n4(Math.min(n.radius, n.w / 2, n.h / 2)), ...c(n.w, n.h) } : { name: nameOf(n.name), shape: 'rect', w: n4(n.w), h: n4(n.h), ...c(n.w, n.h) });
    else if (n.type === 'ellipse') out.push(Math.abs(n.w - n.h) < 1e-9 ? { name: nameOf(n.name), shape: 'circle', w: n4(n.w), ...c(n.w, n.h) } : { name: nameOf(n.name), shape: 'ellipse', w: n4(n.w), h: n4(n.h), ...c(n.w, n.h) });
    else if (n.type === 'path') {
      out.push({ name: nameOf(n.name), shape: 'points', closed: n.closed ? 'closed' : 'open', pts: table(n.anchors, n.closed) });
      (n.rings || []).forEach((r, i) => out.push({ name: nameOf(`${n.name} hole ${i + 1}`), shape: 'points', closed: 'closed', pts: table(r, true) }));
      if (n.rings) note('holes, sent as sketches of their own to cut');
    } else if (n.type === 'text') note('text, which Forge sketches do not take');
  }
  if (!out.length) throw new Error('Forge sketches are made from rectangles, ellipses and paths; there are none here.');
  return { format: SKETCH_FORMAT, version: 1, units: 'mm', name: String(name).slice(0, 80), origin: 'lower left', sketches: out, notes: [...notes].map(([w, k]) => `${k} × ${w}`) };
}
