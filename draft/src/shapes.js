// Shapes on a page: rectangles, ellipses, paths (lines, pen and pencil) and text. Their boxes, how they move and scale, what a tap
// hits, and turning a pencil stroke into a few smooth curves. Pure functions in millimetres, no DOM.
//
// A path is a list of anchors { x, y, ix?, iy?, ox?, oy? }: the point, and the handles that pull the curve in to it (i) and out of it
// (o), both absolute. A side with no handle is straight. `closed` joins the last anchor back to the first. A path made by combining
// shapes also has `rings`: more closed outlines in the same layer (holes and separate pieces), filled even-odd.

export const KINDS = ['rect', 'ellipse', 'path', 'text'];
export const FONTS = { sans: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', serif: 'Georgia,"Times New Roman",serif', mono: 'ui-monospace,"SF Mono",Menlo,Consolas,monospace' };
export const LINE_HEIGHT = 1.25;
export const PT = 25.4 / 72;
/** Where new shapes start, until the person picks their own (the UI remembers the last style used, on the device). */
export const DEFAULT_STYLE = Object.freeze({
  rect: { fill: { color: '#c9ced4', opacity: 1 }, stroke: null },
  ellipse: { fill: { color: '#c9ced4', opacity: 1 }, stroke: null },
  path: { fill: null, stroke: { color: '#5b6570', width: 0.5, opacity: 1, cap: 'round', join: 'round' } },
  text: { fill: { color: '#1e2328', opacity: 1 }, stroke: null },
});

const out = (a) => [a.ox ?? a.x, a.oy ?? a.y], inn = (a) => [a.ix ?? a.x, a.iy ?? a.y];
/** The segments of a path as cubic curves [p0, c1, c2, p1]. */
export function segments(anchors, closed) {
  const s = [];
  for (let i = 0; i + 1 < anchors.length; i++) s.push([[anchors[i].x, anchors[i].y], out(anchors[i]), inn(anchors[i + 1]), [anchors[i + 1].x, anchors[i + 1].y]]);
  if (closed && anchors.length > 2) { const a = anchors.at(-1), b = anchors[0]; s.push([[a.x, a.y], out(a), inn(b), [b.x, b.y]]); }
  return s;
}
const bez = (p0, p1, p2, p3, t) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
/** The t values in (0, 1) where one coordinate of a cubic turns. */
function turns(p0, p1, p2, p3) {
  const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0, ts = [];
  if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) ts.push(-c / b); }
  else { const d = b * b - 4 * a * c; if (d >= 0) { const r = Math.sqrt(d); ts.push((-b + r) / (2 * a), (-b - r) / (2 * a)); } }
  return ts.filter((t) => t > 0 && t < 1);
}
/** The exact box of a path (curves included, not just their handles). */
export function pathBox(anchors, closed, rings = []) {
  if (rings && rings.length) return rings.reduce((b, r) => { const q = pathBox(r, true); return { x0: Math.min(b.x0, q.x0), y0: Math.min(b.y0, q.y0), x1: Math.max(b.x1, q.x1), y1: Math.max(b.y1, q.y1) }; }, pathBox(anchors, closed));
  let b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x, y) => { b = { x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) }; };
  for (const a of anchors) add(a.x, a.y);
  for (const [p0, c1, c2, p1] of segments(anchors, closed)) {
    for (const t of turns(p0[0], c1[0], c2[0], p1[0])) add(bez(p0[0], c1[0], c2[0], p1[0], t), bez(p0[1], c1[1], c2[1], p1[1], t));
    for (const t of turns(p0[1], c1[1], c2[1], p1[1])) add(bez(p0[0], c1[0], c2[0], p1[0], t), bez(p0[1], c1[1], c2[1], p1[1], t));
  }
  return b;
}
/** A path as a polyline, each curve cut into `n` straight pieces (for hit tests and filling). */
export function flatten(anchors, closed, n = 16) {
  const pts = anchors.length ? [[anchors[0].x, anchors[0].y]] : [];
  for (const [p0, c1, c2, p1] of segments(anchors, closed)) {
    const straight = c1[0] === p0[0] && c1[1] === p0[1] && c2[0] === p1[0] && c2[1] === p1[1];
    for (let k = 1, m = straight ? 1 : n; k <= m; k++) { const t = k / m; pts.push([bez(p0[0], c1[0], c2[0], p1[0], t), bez(p0[1], c1[1], c2[1], p1[1], t)]); }
  }
  return pts;
}

/** A shape's box: its own for rect, ellipse and text, the curve's for a path. */
export const shapeBox = (n) => (n.type === 'path' ? pathBox(n.anchors, n.closed, n.rings) : { x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h });

const segDist = ([x, y], [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
const inPoly = ([x, y], pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/**
 * Does a tap at `pt` hit the shape? A filled shape is hit inside; its outline is hit within `tol` plus half the stroke. A line or an
 * open path is hit near its stroke only. Text is hit in its box.
 */
export function hitShape(n, pt, tol = 0) {
  const sw = n.stroke ? n.stroke.width / 2 : 0, near = tol + sw;
  if (n.type === 'text') { const b = shapeBox(n); return pt[0] >= b.x0 - tol && pt[0] <= b.x1 + tol && pt[1] >= b.y0 - tol && pt[1] <= b.y1 + tol; }
  if (n.type === 'rect') {
    const b = shapeBox(n), inside = pt[0] >= b.x0 && pt[0] <= b.x1 && pt[1] >= b.y0 && pt[1] <= b.y1, grown = pt[0] >= b.x0 - near && pt[0] <= b.x1 + near && pt[1] >= b.y0 - near && pt[1] <= b.y1 + near;
    if (n.fill) return grown; if (!grown) return false; if (!inside) return true;
    return Math.min(pt[0] - b.x0, b.x1 - pt[0], pt[1] - b.y0, b.y1 - pt[1]) <= near; // only the outline of an unfilled box
  }
  if (n.type === 'ellipse') {
    const rx = n.w / 2, ry = n.h / 2, cx = n.x + rx, cy = n.y + ry, k = Math.hypot((pt[0] - cx) / Math.max(rx, 1e-9), (pt[1] - cy) / Math.max(ry, 1e-9));
    const edge = Math.abs(k - 1) * Math.min(rx, ry); // about how far from the outline
    return (n.fill && k <= 1) || edge <= near || (k <= 1 && Math.min(rx, ry) <= near);
  }
  const outlines = [flatten(n.anchors, n.closed), ...(n.rings || []).map((r) => flatten(r, true))];
  if (n.fill && n.closed && outlines.filter((pts) => pts.length > 2 && inPoly(pt, pts)).length % 2 === 1) return true; // even-odd, like the fill
  for (const pts of outlines) for (let i = 0; i + 1 < pts.length; i++) if (segDist(pt, pts[i], pts[i + 1]) <= near) return true;
  return outlines[0].length === 1 && Math.hypot(pt[0] - outlines[0][0][0], pt[1] - outlines[0][0][1]) <= near;
}

const mapAnchor = (a, f) => { const o = { ...a }; [o.x, o.y] = f(a.x, a.y); if (a.ix !== undefined) [o.ix, o.iy] = f(a.ix, a.iy); if (a.ox !== undefined) [o.ox, o.oy] = f(a.ox, a.oy); return o; };
/** Move a shape in place by dx, dy. */
export function translate(n, dx, dy) {
  if (n.type === 'path') { const f = (x, y) => [x + dx, y + dy]; n.anchors = n.anchors.map((a) => mapAnchor(a, f)); if (n.rings) n.rings = n.rings.map((r) => r.map((a) => mapAnchor(a, f))); }
  else if (n.x !== undefined) { n.x += dx; n.y += dy; }
}
/** Fit a shape from box `b` into box `nb` in place: a path's points scale, text grows its letters with the height. */
export function scaleShape(n, b, nb) {
  const sx = (nb.x1 - nb.x0) / Math.max(b.x1 - b.x0, 1e-12), sy = (nb.y1 - nb.y0) / Math.max(b.y1 - b.y0, 1e-12), f = (x, y) => [nb.x0 + (x - b.x0) * sx, nb.y0 + (y - b.y0) * sy];
  if (n.type === 'path') { n.anchors = n.anchors.map((a) => mapAnchor(a, f)); if (n.rings) n.rings = n.rings.map((r) => r.map((a) => mapAnchor(a, f))); return; }
  const [x0, y0] = f(n.x, n.y), [x1, y1] = f(n.x + n.w, n.y + n.h);
  n.x = Math.min(x0, x1); n.y = Math.min(y0, y1); n.w = Math.abs(x1 - x0); n.h = Math.abs(y1 - y0);
  if (n.type === 'text') n.size *= Math.abs(sy);
  if (n.type === 'rect' && n.radius) n.radius *= Math.min(Math.abs(sx), Math.abs(sy));
}

/** Ramer–Douglas–Peucker: the fewest points that stay within `tol` of the stroke. */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts.slice();
  let best = 0, at = 0; const a = pts[0], b = pts.at(-1);
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i], a, b); if (d > best) { best = d; at = i; } }
  if (best <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}
/** A pencil stroke as anchors: simplified, then smoothed into curves through the kept points (Catmull–Rom). */
export function smoothStroke(pts, tol, { closed = false } = {}) {
  const k = simplify(pts, tol); if (k.length < 2) return k.map(([x, y]) => ({ x, y }));
  const n = k.length, at = (i) => (closed ? k[(i + n) % n] : k[Math.max(0, Math.min(n - 1, i))]);
  return k.map(([x, y], i) => {
    const p = at(i - 1), q = at(i + 1), a = { x, y };
    if (closed || i > 0) { a.ix = x - (q[0] - p[0]) / 6; a.iy = y - (q[1] - p[1]) / 6; }
    if (closed || i < n - 1) { a.ox = x + (q[0] - p[0]) / 6; a.oy = y + (q[1] - p[1]) / 6; }
    return a;
  });
}

/** Text lines and the box they need, measured by `measure(line, font)` (the UI passes canvas measureText; tests pass a stub). */
export function textBox(text, size, measure) {
  const lines = String(text).split('\n'), w = Math.max(size * 0.3, ...lines.map((l) => measure(l))), h = lines.length * size * LINE_HEIGHT;
  return { lines, w, h };
}
/** A CSS font for text at `px` pixels. */
export const cssFont = (n, px) => `${n.weight === 700 ? 700 : 400} ${px}px ${FONTS[n.font] || FONTS.sans}`;
/** A colour is #rrggbb. */
export const isColour = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** The closed outlines of a shape as polygons [[x, y], ...], curves cut into short pieces: what combining shapes works on. */
export function outlinesOf(n, pieces = 24) {
  if (n.type === 'rect') {
    const r = Math.min(n.radius || 0, n.w / 2, n.h / 2); if (!(r > 0)) return [[[n.x, n.y], [n.x + n.w, n.y], [n.x + n.w, n.y + n.h], [n.x, n.y + n.h]]];
    const out = [], c = [[n.x + n.w - r, n.y + r, -Math.PI / 2], [n.x + n.w - r, n.y + n.h - r, 0], [n.x + r, n.y + n.h - r, Math.PI / 2], [n.x + r, n.y + r, Math.PI]];
    for (const [cx, cy, a0] of c) for (let k = 0; k <= pieces / 4; k++) { const a = a0 + (k / (pieces / 4)) * (Math.PI / 2); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return [out];
  }
  if (n.type === 'ellipse') { const out = [], k = Math.max(pieces * 2, 32); for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2; out.push([n.x + n.w / 2 + (n.w / 2) * Math.cos(a), n.y + n.h / 2 + (n.h / 2) * Math.sin(a)]); } return [out]; }
  if (n.type === 'path') return [flatten(n.anchors, true, pieces), ...(n.rings || []).map((r) => flatten(r, true, pieces))].map((p) => (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1] ? p.slice(0, -1) : p)).filter((p) => p.length > 2);
  return [];
}
/** Twice the signed area of a polygon (positive when it runs clockwise with y down). */
export const area2 = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]); return -a; };
/** The key points of a layer that a pointer snaps to: corners, middles of sides and the centre of a box; a path's points. */
export function snapPointsOf(n, box) {
  if (n.type === 'path') return [...n.anchors, ...(n.rings || []).flat()].map((a) => [a.x, a.y]);
  const b = box, mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
  return [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [mx, b.y0], [b.x1, my], [mx, b.y1], [b.x0, my], [mx, my]];
}
/** The point nearest `p` within `tol`, or null. */
export function nearestPoint(points, p, tol) { let best = null, d = tol; for (const q of points) { const e = Math.hypot(q[0] - p[0], q[1] - p[1]); if (e <= d) { d = e; best = q; } } return best; }
