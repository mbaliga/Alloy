// Plans, elevations and sections as display lists. One list feeds every output (screen, SVG, PDF, DXF), so they cannot disagree.
//   { k: 'fill', loops, tone, layer }  { k: 'line', pts, closed, w (pen, mm on paper), dash, layer }  { k: 'text', at, s, size (mm on paper), align, rot, bold, layer }
// Coordinates are millimetres in the building. A drawing: { id, title, items, box: { min, max }, scale (chosen), north }.
import { MATERIALS } from './doc.js';
import { frameOf, project, toView } from './project.js';
import { profile, along as heightOn } from './land.js';
import { add, sub, mul, along, dist, dot, cross, unit, left, mid, bounds, hatch, rot, tidy } from './geom.js';

export const PEN = { cut: 0.5, edge: 0.18, fine: 0.13, sym: 0.25 };
export const SCALES = [20, 50, 100, 200, 500, 1000]; // the ones on a scale rule
const LAYER = { wall: 'WALL', plinth: 'WALL', slab: 'FLOOR', roof: 'ROOF', parapet: 'ROOF', stair: 'STAIR', column: 'COLUMN', volume: 'VOLUME', window: 'WINDOW', glass: 'GLASS', door: 'DOOR', leaf: 'DOOR', railing: 'RAILING', dormer: 'DORMER', 'dormer-roof': 'ROOF' };
export const fmtLen = (mm, units = 'm') => { if (units === 'mm') return String(Math.round(mm)); if (units === 'ft') { let i = Math.round(mm / 25.4 * 2) / 2, f = Math.floor(i / 12); i -= f * 12; return `${f}'${i ? ' ' + i + '"' : ''}`; } return (mm / 1000).toFixed(2); };
export const fmtArea = (m2, units = 'm') => (units === 'ft' ? `${Math.round(m2 * 10.7639)} sq ft` : `${m2.toFixed(1)} m²`);

const byMat = (bodies) => { const g = new Map(); for (const b of bodies) { const k = LAYER[b.role] + '|' + b.mat; if (!g.has(k)) g.set(k, []); g.get(k).push(b.manifold); } return [...g].map(([key, solids]) => ({ key, solids })); };
/** Join end-to-end pieces of the same straight line (drawing tools and DXF readers prefer whole lines). */
function chain(lines) {
  const by = new Map(); for (const l of lines) { const u = unit(sub(l.b, l.a)), s = u[0] < -1e-6 || (Math.abs(u[0]) <= 1e-6 && u[1] < 0) ? -1 : 1, v = mul(u, s), n = left(v), k = `${l.key}|${Math.round(v[0] * 500)},${Math.round(v[1] * 500)}|${Math.round(dot(l.a, n))}`; if (!by.has(k)) by.set(k, { v, n, o: dot(l.a, n), key: l.key, iv: [] }); const t = [dot(l.a, v), dot(l.b, v)].sort((a, b) => a - b); by.get(k).iv.push(t); }
  const out = []; for (const g of by.values()) { g.iv.sort((a, b) => a[0] - b[0]); let c = null; const put = () => out.push({ key: g.key, a: add(mul(g.v, c[0]), mul(g.n, g.o)), b: add(mul(g.v, c[1]), mul(g.n, g.o)) }); for (const t of g.iv) { if (c && t[0] <= c[1] + 1) c[1] = Math.max(c[1], t[1]); else { if (c) put(); c = [...t]; } } if (c) put(); } return out;
}
/** What a view of these bodies shows. Kept for as long as the bodies are, since a change of scale draws the same lines again. */
const shown = new WeakMap();
function projected(bodies, key, make) { let m = shown.get(bodies); if (!m) shown.set(bodies, m = new Map()); if (!m.has(key)) m.set(key, make()); return m.get(key); }
const boxOf = (items) => bounds(items.flatMap((i) => (i.k === 'fill' ? i.loops.flat() : i.k === 'text' ? [i.at] : i.pts)));
/** Cut faces with their hatch. Layers inside one wall get a fine line between them and one heavy outline round the whole, air gaps included. */
const cutItems = (cuts, scale, wasm) => {
  const W = cuts.filter((c) => c.key.startsWith('WALL|')), layered = W.length > 1 && wasm, out = cutFaces(cuts, scale, layered); if (!layered) return out;
  const one = wasm.CrossSection.union(W.map((c) => new wasm.CrossSection(c.loops, 'EvenOdd'))), grown = one.offset(41, 'Miter', 4), whole = grown.offset(-41, 'Miter', 4); for (const l of whole.toPolygons()) out.push({ k: 'line', pts: tidy(l.map((p) => [p[0], p[1]]), 1), closed: true, w: PEN.cut, layer: 'WALL' }); [one, grown, whole].forEach((c) => c.delete()); return out;
};
const cutFaces = (cuts, scale, layered) => cuts.flatMap(({ key, loops }) => {
  const [layer, m] = key.split('|'), M = MATERIALS[m] || MATERIALS.plaster;
  return [{ k: 'fill', loops, tone: 'cut', mat: m, layer }, ...M.hatch.flatMap(([a, g]) => hatch(loops, a, g * scale).map((pts) => ({ k: 'line', pts, w: PEN.fine, tone: 'hatch', layer: 'HATCH' }))), ...loops.map((l) => ({ k: 'line', pts: l, closed: true, w: layered && layer === 'WALL' ? PEN.edge : PEN.cut, layer }))];
});
const seen = (lines) => chain(lines).map((l) => ({ k: 'line', pts: [l.a, l.b], w: PEN.edge, layer: l.key.split('|')[0] }));

/** A dimension string through points p (positions along direction u) on the line through o. */
function dimension(o, u, ps, units, scale, flip = 1) {
  const n = mul(left(u), flip), out = [], T = (d) => ({ w: PEN.fine, layer: 'DIM', ...d }), P = [...ps].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 15); if (P.length < 2) return out;
  out.push(T({ k: 'line', pts: [along(o, u, P[0]), along(o, u, P.at(-1))] }));
  for (const v of P) { const c = along(o, u, v), t = unit(add(u, left(u))); out.push(T({ k: 'line', pts: [along(c, t, -1.1 * scale), along(c, t, 1.1 * scale)], w: PEN.sym }), T({ k: 'line', pts: [along(c, n, -1.2 * scale), along(c, n, 2.6 * scale)] })); }
  let a = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (a > 90.1 || a <= -89.9) a += 180; const upn = rot([0, 1], a);
  for (let i = 0; i + 1 < P.length; i++) { const w = P[i + 1] - P[i], s = fmtLen(w, units), size = w / scale < s.length * 1.5 ? 1.5 : 2; if (w / scale < 4) continue; out.push({ k: 'text', at: along(along(o, u, (P[i] + P[i + 1]) / 2), upn, 0.9 * scale), s, size, align: 'middle', rot: a, layer: 'DIM' }); }
  return out;
}

/** Doors with their swing, and windows, as lines on a plan cut at height z. */
export function symbols(l, z) {
  const items = [], S = (pts, w = PEN.sym, layer = 'DOOR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  for (const w of l.walls) if (w.kind === 'curtain' && w.z0 < z && w.z1 > z) { // glass between the frames, broken at doors
    const gaps = w.openings.map((o) => [o.at - o.w / 2, o.at + o.w / 2]).sort((a, b) => a[0] - b[0]); let s = 0; for (const [a, b] of [...gaps, [w.len, w.len]]) { if (a - s > 5) { const N = w.path.arc ? Math.max(2, Math.ceil((a - s) / 150)) : 1; for (const [d, pen, ly] of [[w.t / 2, PEN.edge, 'WINDOW'], [-w.t / 2, PEN.edge, 'WINDOW'], [6, PEN.fine, 'GLASS'], [-6, PEN.fine, 'GLASS']]) S(Array.from({ length: N + 1 }, (_, i) => { const q = w.path.at(s + (a - s) * i / N); return along(q.p, q.n, d); }), pen, ly); } s = Math.max(s, b); }
  }
  for (const w of l.walls) for (const o of w.openings) {
    const h = o.w / 2, t = w.t / 2, at = (x, y) => add(o.c, add(mul(o.u, x), mul(o.n, y))), cutIt = o.z0 < z && o.z1 > z;
    if (o.type === 'window') {
      const dash = cutIt ? null : [2, 1.5]; S([at(-h, t), at(h, t)], PEN.edge, 'WINDOW', { dash }); S([at(-h, -t), at(h, -t)], PEN.edge, 'WINDOW', { dash }); if (!cutIt) S([at(-h, 0), at(h, 0)], PEN.edge, 'WINDOW', { dash }); if (cutIt) { S([at(-h, 25), at(h, 25), at(h, -25), at(-h, -25)], PEN.sym, 'WINDOW', { closed: true }); S([at(-h, 0), at(h, 0)], PEN.fine, 'GLASS'); } continue;
    }
    if (o.kind === 'opening') { S([at(-h, t), at(-h, -t)], PEN.edge); S([at(h, t), at(h, -t)], PEN.edge); S([at(-h, t), at(h, t)], PEN.fine, 'DOOR', { dash: [2, 1.5] }); S([at(-h, -t), at(h, -t)], PEN.fine, 'DOOR', { dash: [2, 1.5] }); continue; }
    if (o.kind === 'sliding') { S([at(-h, 5), at(60, 5), at(60, 45), at(-h, 45)], PEN.sym, 'DOOR', { closed: true }); S([at(-60, -45), at(h, -45), at(h, -5), at(-60, -5)], PEN.sym, 'DOOR', { closed: true }); continue; }
    const s = o.side === 'left' ? 1 : -1, leaf = (x0, dir, W) => { // leaf open at 90°, with its swing
      const p = at(x0, s * t), arc = []; for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI / 2; arc.push(at(x0 + dir * W * Math.cos(a), s * (t + W * Math.sin(a)))); }
      S([p, at(x0, s * (t + W)), at(x0 + dir * 40, s * (t + W)), at(x0 + dir * 40, s * t)], PEN.sym, 'DOOR', { closed: true }); S(arc, PEN.fine); };
    if (o.kind === 'double') { leaf(-h, 1, h); leaf(h, -1, h); } else if (o.hinge === 'start') leaf(-h, 1, o.w); else leaf(h, -1, o.w);
  }
  return items;
}
/** Stairs on a plan: the part above the cut dashed, and the arrow that climbs. */
export function stairMarks(model, l, cut = 1200, scale = 100) {
  const items = [], S = (pts, w = PEN.sym, layer = 'STAIR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  for (const s of model.items.filter((x) => x.type === 'stair' && x.level === l.id)) { // the part above the cut is dashed; the arrow climbs
    const W = s.w / 2, D = { dash: [2, 1.5] }, cutN = Math.floor(cut / s.r);
    for (const k of s.runs) for (let i = Math.max(0, cutN - k.from); i < k.n; i++) { const c = along(k.p, k.u, i * s.tread), n = left(k.u); S([along(c, n, -W), along(c, n, W)], PEN.fine, 'STAIR', D); }
    S(s.foot, PEN.fine, 'STAIR', { closed: true, ...D });
    const e = s.way, tip = e.at(-1), b = unit(sub(e.at(-2), tip));
    S(e, PEN.sym, 'STAIR'); S([along(along(tip, b, 180), left(b), 70), tip, along(along(tip, b, 180), left(b), -70)], PEN.sym, 'STAIR'); items.push({ k: 'text', at: along(s.at, s.u, -2.2 * scale), s: 'UP', size: 1.8, align: 'middle', rot: 0, layer: 'TEXT' });
  }
  return items;
}
/** The mark of each door and window of a level in a ring beside it: outside the building, or on the side a door does not open to. */
function openingMarks(l, scale) {
  const out = []; for (const w of l.walls) for (const o of w.openings) {
    const s = o.out || (o.kind === 'swing' || o.kind === 'double' ? (o.side === 'left' ? -1 : 1) : 1), m = o.src.mark; if (!m) continue; const c = along(o.c, o.n, s * (w.t / 2 + 3.1 * scale)), r = 2.1 * scale;
    out.push({ k: 'line', pts: Array.from({ length: 24 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 12), c[1] + r * Math.sin(i * Math.PI / 12)]), closed: true, w: PEN.fine, layer: 'MARK' }, { k: 'text', at: [c[0], c[1] - 0.6 * scale], s: m, size: m.length > 2 ? 1.3 : 1.7, align: 'middle', rot: 0, layer: 'MARK' });
  } return out;
}
/** Where the sections are cut: a heavy stroke at both ends of each line, its letter, and an arrow the way it looks. */
function sectionMarks(model, B, past, scale) {
  const out = [], T = (d) => ({ layer: 'SECTION', ...d }); if (!model.levels.some((l) => l.outline)) return out;
  for (const [which, k, look, s] of [['long', 0, [0, 1], 'A'], ['cross', 1, [-1, 0], 'B']]) {
    const pos = sectionAt(model, which), P = (x) => (k ? [pos, x] : [x, pos]); if (pos < B.min[1 - k] || pos > B.max[1 - k]) continue;
    for (const e of [-1, 1]) { const at = (d) => P((e < 0 ? B.min[k] : B.max[k]) + e * (d + past) * scale), m = at(24), tip = along(m, look, 3 * scale), v = sub(at(25.2), m);
      out.push(T({ k: 'line', pts: [at(19.5), m], w: 0.7 }), T({ k: 'line', pts: [m, tip], w: PEN.sym }), T({ k: 'line', pts: [tip, add(along(tip, look, -1.8 * scale), mul(v, 0.7)), add(along(tip, look, -1.8 * scale), mul(v, -0.7))], closed: true, w: PEN.sym }), T({ k: 'text', at: k ? [m[0] + 2.2 * scale, m[1] - 0.9 * scale] : [m[0], m[1] - 3.6 * scale], s, size: 2.8, bold: true, align: 'middle', rot: 0 })); }
  }
  return out;
}
export function plan(model, bodies, wasm, levelId, { scale = 100, cut = 1200, notes = true } = {}) {
  const l = model.level(levelId), z = l.elev + cut, units = model.doc.units, items = [], f = frameOf([0, 0, 1], [0, 1, 0]);
  const vis = bodies.filter((b) => !['window', 'glass', 'door', 'leaf'].includes(b.role) && !(b.role === 'roof' && b.bbox.min[2] > z) && b.bbox.min[2] < z);
  const r = projected(bodies, `plan|${levelId}|${cut}`, () => project(byMat(vis), f, wasm, { at: z, far: l.elev - 400 })); items.push(...seen(r.lines), ...cutItems(r.cuts, scale, wasm));
  const S = (pts, w = PEN.sym, layer = 'DOOR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  items.push(...symbols(l, z));
  items.push(...stairMarks(model, l, cut, scale));
  for (const s of model.items.filter((x) => x.type === 'stair' && x.to === l.id)) { const c = bounds(s.foot); items.push({ k: 'text', at: [(c.min[0] + c.max[0]) / 2, c.max[1] - 3 * scale], s: 'DN', size: 1.8, align: 'middle', rot: 0, layer: 'TEXT' }); }
  if (l.roof && !l.roof.empty && l.roof.overhang) { const b = bodies.find((x) => x.id === l.roof.id && x.role === 'roof'); if (b) { const p = b.manifold.project(), loops = p.toPolygons(); p.delete(); for (const q of loops) S(q.map((v) => [v[0], v[1]]), PEN.fine, 'ROOF', { closed: true, dash: [4, 2] }); } }
  if (notes) for (const o of l.rooms) {
    const b = bounds(o.poly), w = b.max[0] - b.min[0], sq = o.poly.length === 4 && Math.abs(w * (b.max[1] - b.min[1]) / 1e6 - o.area) < 0.05, narrow = w / scale < 22;
    items.push({ k: 'text', at: along(o.at, [0, 1], 1.4 * scale), s: o.name, size: narrow ? 2 : 2.6, align: 'middle', rot: 0, bold: true, layer: 'ROOM' }, { k: 'text', at: along(o.at, [0, 1], -1.6 * scale), s: fmtArea(o.area, units), size: narrow ? 1.7 : 2, align: 'middle', rot: 0, layer: 'ROOM' });
    if (sq && !narrow) items.push({ k: 'text', at: along(o.at, [0, 1], -4.4 * scale), s: `${fmtLen(w, units)} × ${fmtLen(b.max[1] - b.min[1], units)}`, size: 1.7, align: 'middle', rot: 0, layer: 'ROOM' });
  }
  if (notes) items.push(...openingMarks(l, scale));
  if (l.outline) { // two strings on each side: openings and corners, then the whole
    const B = bounds(l.outline); if (notes) items.push(...sectionMarks(model, B, l.roof && !l.roof.empty ? l.roof.overhang / scale : 0, scale));
    for (const [u, ax, lo, flip] of [[[1, 0], 0, true, 1], [[1, 0], 0, false, -1], [[0, 1], 1, true, -1], [[0, 1], 1, false, 1]]) {
      const k = 1 - ax, edge = lo ? B.min[k] : B.max[k], s = lo ? -1 : 1, ps = l.outline.filter((p, i, a) => { const q = a[(i + a.length - 1) % a.length], r = a[(i + 1) % a.length]; return Math.abs(cross(unit(sub(p, q)), unit(sub(r, p)))) > 0.2 || p[ax] === B.min[ax] || p[ax] === B.max[ax]; }).map((p) => p[ax]), near = []; // corners, not the chords of a curve
      for (const w of l.walls) if (w.outer.length && !w.path.arc && Math.abs(w.u[k]) < 0.01) { const f0 = w.a[k], hid = l.walls.some((x) => x !== w && Math.abs(x.u[k]) < 0.01 && s * (x.a[k] - f0) > 1 && Math.min(x.a[ax], x.b[ax]) < Math.max(w.a[ax], w.b[ax]) - 300 && Math.max(x.a[ax], x.b[ax]) > Math.min(w.a[ax], w.b[ax]) + 300); if (!hid) for (const o of w.openings) near.push(o.c[ax] - o.w / 2, o.c[ax] + o.w / 2); }
      const past = l.roof && !l.roof.empty ? l.roof.overhang / scale : 0, at = (d) => (d += past, ax === 0 ? [0, edge + s * d * scale] : [edge + s * d * scale, 0]); const inner = [...ps, ...near];
      if (new Set(inner.map(Math.round)).size > 2) items.push(...dimension(at(9), u, inner, units, scale, flip)); items.push(...dimension(at(16), u, [B.min[ax], B.max[ax]], units, scale, flip));
    }
  }
  return { id: 'plan-' + l.id, kind: 'plan', level: l.id, title: `${l.name} floor plan`, items, box: boxOf(items), scale, north: model.doc.site.north };
}

const SIDE = { south: [0, -1, 0], east: [1, 0, 0], north: [0, 1, 0], west: [-1, 0, 0] };
/** The parts of a line of an elevation that stand above the ground, whose profile is [[t, z], ...]. */
function aboveLine(x, G) {
  const [p, q] = [x.a, x.b], d = [q[0] - p[0], q[1] - p[1]], at = [0, 1], out = []; if (Math.abs(d[0]) > 0.5) for (const [t] of G) { const s = (t - p[0]) / d[0]; if (s > 0 && s < 1) at.push(s); } at.sort((a, b) => a - b); const P = (s) => [p[0] + d[0] * s, p[1] + d[1] * s], over = (s) => P(s)[1] - heightOn(G, P(s)[0]) - 0.5;
  for (let i = 0; i + 1 < at.length; i++) { let [s, e] = [at[i], at[i + 1]]; const u = over(s), v = over(e); if (u <= 0 && v <= 0) continue; if (u <= 0 || v <= 0) { const m = s + (e - s) * u / (u - v); if (u <= 0) s = m; else e = m; } if (out.length && Math.abs(out.at(-1)[1] - s) < 1e-9) out.at(-1)[1] = e; else out.push([s, e]); }
  return out.map(([s, e]) => ({ ...x, a: P(s), b: P(e) }));
}
/** Where a section goes through rooms below the ground: the stretches [from, to, from, to...] in which there is no earth to draw. */
function dugOut(model, pos, k) {
  const at = []; for (const l of model.levels) for (const o of l.outlines) if (o.some((p) => l.elev < model.groundAt(p) - 1)) { const xs = []; o.forEach((p, i) => { const q = o[(i + 1) % o.length]; if ((p[1 - k] > pos) !== (q[1 - k] > pos)) xs.push(p[k] + (pos - p[1 - k]) * (q[k] - p[k]) / (q[1 - k] - p[1 - k])); }); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) at.push([xs[i], xs[i + 1]]); }
  const out = []; for (const [a, b] of at.sort((x, y) => x[0] - y[0])) if (out.length && a <= out.at(-1) + 1) out[out.length - 1] = Math.max(out.at(-1), b); else out.push(a, b); return out;
}
function upright(model, bodies, wasm, n, at, scale, meta) {
  const f = frameOf(n, [0, 0, 1]), items = [], ground = model.ground, outside = meta.kind === 'elevation';
  const r = projected(bodies, [meta.id, at].join('|'), () => project(byMat(bodies), f, wasm, { at })); const h = n[1] ? 0 : 1, s = n[1] ? -n[1] : n[0]; // paper x runs along the plan's x or y, one way or the other
  const O = model.levels.flatMap((l) => l.outlines).flat(), side = O.length ? (s * (n[1] ? -1 : 1) > 0 ? Math.max : Math.min)(...O.map((p) => p[1 - h])) : 0, line = meta.pos ?? side, turn = (P) => (s < 0 ? P.map(([t, z]) => [-t, z]).reverse() : P), reach = O.length ? [Math.min(...O.map((p) => p[h])) - 60 * scale, Math.max(...O.map((p) => p[h])) + 60 * scale] : [-1e5, 1e5], G = turn(profile(model, h, line, ...reach)); // the ground is taken along the cut, or along the face an elevation shows
  items.push(...seen(outside ? r.lines.flatMap((x) => aboveLine(x, G)) : r.lines), ...cutItems(r.cuts, scale, wasm));
  if (!items.length) return { ...meta, items, box: { min: [0, 0], max: [1000, 1000] }, scale };
  const B = boxOf(items), ends = [B.min[0] - 8 * scale, ...(outside ? [] : dugOut(model, meta.pos, h)), B.max[0] + 5.5 * scale]; for (let i = 0; i < ends.length; i += 2) items.push({ k: 'line', pts: [[ends[i], heightOn(G, ends[i])], ...G.filter(([t]) => t > ends[i] + 1 && t < ends[i + 1] - 1), [ends[i + 1], heightOn(G, ends[i + 1])]], w: 0.7, layer: 'GROUND' });
  const shaped = !!model.land?.surface, least = shaped ? Math.min(...G.map((p) => p[1])) : ground, marks = model.levels.filter((l) => !outside || l.elev > least - 1).map((l) => ({ name: l.name, elev: l.elev })); if (!shaped && !marks.some((l) => Math.abs(l.elev - ground) < 1)) marks.push({ name: 'Outside', elev: ground }); // ground with a slope has no one height to name
  for (const l of marks) { const x = B.max[0] + 6 * scale, y = l.elev; items.push({ k: 'line', pts: [[x - 2 * scale, y], [x + 16 * scale, y]], w: PEN.fine, layer: 'LEVEL', dash: [3, 1.2] }, { k: 'text', at: [x + 1 * scale, y + 0.9 * scale], s: `${l.name}  ${l.elev >= 0 ? '+' : ''}${(l.elev / 1000).toFixed(2)}`, size: 1.8, align: 'start', rot: 0, layer: 'LEVEL' }); }
  const top = B.max[1], o = [B.max[0] + 28 * scale, 0], hs = [...new Set([...marks.map((l) => l.elev), top].map(Math.round))]; items.push(...dimension(o, [0, 1], hs, model.doc.units, scale, 1));
  return { ...meta, items, box: boxOf(items), scale };
}
export const elevation = (model, bodies, wasm, side, { scale = 100 } = {}) => upright(model, bodies, wasm, SIDE[side], Infinity, scale, { id: 'elev-' + side, kind: 'elevation', title: `${side[0].toUpperCase() + side.slice(1)} elevation` });
/** A section on a plane across X or Y at `pos` (mm), looking along +Y or -X ('long' cuts along the building's X, 'cross' along its Y). */
export function section(model, bodies, wasm, which, pos, { scale = 100 } = {}) {
  const n = which === 'long' ? [0, -1, 0] : [1, 0, 0], at = which === 'long' ? -pos : pos;
  return upright(model, bodies, wasm, n, at, scale, { id: 'sect-' + which, kind: 'section', title: `Section ${which === 'long' ? 'A' : 'B'}`, pos });
}
/** Where a section says most: through a stair if there is one, else the middle, kept off the faces of parallel walls. */
export function sectionAt(model, which) {
  const k = which === 'long' ? 1 : 0, st = model.items.find((x) => x.type === 'stair'), O = model.levels.find((l) => l.outline)?.outline; if (!O) return 0;
  const b = bounds(O); let p = st ? (bounds(st.foot).min[k] * 0.75 + bounds(st.foot).max[k] * 0.25) : (b.min[k] + b.max[k]) / 2;
  for (let i = 0; i < 40; i++) { const w = model.levels.flatMap((l) => l.walls).find((w2) => !w2.path.arc && Math.abs(w2.u[k]) < 0.01 && Math.abs(w2.a[k] - p) < w2.t / 2 + 30); if (!w) break; p = w.a[k] + (w.t / 2 + 60) * (p >= w.a[k] ? 1 : -1); }
  return Math.round(p);
}
export const pickScale = (w, h, W, H) => SCALES.find((s) => w / s <= W && h / s <= H) || SCALES.at(-1);
/** The site from above: plot and setbacks, contours, neighbours, the building with its floor level, and the size of each side. */
export function sitePlan(model, bodies, wasm, { scale = 200 } = {}) {
  const items = [], L = model.land, units = model.doc.units, S = (pts, w, layer, more = {}) => items.push({ k: 'line', pts, w, layer, ...more }), T = (at, s, size, layer, more = {}) => items.push({ k: 'text', at, s, size, align: 'middle', rot: 0, layer, ...more }), low = model.levels.find((l) => l.outline);
  if (L.surface) { const lo = L.surface.box.min[2], hi = L.surface.box.max[2], step = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((v) => (hi - lo) / v <= 25) || 20; for (const c of L.surface.contours(step)) { const pts = c.line.map((p) => [p[0] * 1000, p[1] * 1000]), five = Math.abs(c.z / step / 5 - Math.round(c.z / step / 5)) < 1e-6; S(pts, five ? 0.25 : PEN.fine, 'CONTOUR', { closed: c.closed }); let i = 1, len = 0; for (let j = 1; j < pts.length; j++) { const d = dist(pts[j], pts[j - 1]); if (d > len) { len = d; i = j; } } if ((five || hi - lo < 6 * step) && pts.length > 1) { let a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) * 180 / Math.PI; if (a > 90) a -= 180; if (a <= -90) a += 180; T(along(mid(pts[i], pts[i - 1]), rot([0, 1], a), 0.5 * scale), c.z.toFixed(2), 1.5, 'CONTOUR', { rot: a }); } } }
  for (const n of L.neighbours) { S(n.outline, PEN.edge, 'NEIGHBOUR', { closed: true }); const b = bounds(n.outline); T(mid(b.min, b.max), n.name || 'Neighbour', 1.7, 'NEIGHBOUR'); T(along(mid(b.min, b.max), [0, 1], -2.4 * scale), `${fmtLen(n.z1 - n.z0, units)} high`, 1.5, 'NEIGHBOUR'); }
  if (low) { const fp = low.outlines; items.push({ k: 'fill', loops: fp, tone: 'cut', mat: 'plaster', layer: 'WALL' }); for (const o of fp) { for (const h of hatch([o], 45, 2.4 * scale)) S(h, PEN.fine, 'HATCH', { tone: 'hatch' }); S(o, PEN.cut, 'WALL', { closed: true }); } }
  const roofs = bodies.filter((b) => b.role === 'roof'); if (roofs.length) { const cs = roofs.map((b) => b.manifold.project()), one = wasm.CrossSection.union(cs); for (const q of one.toPolygons()) S(tidy(q.map((v) => [v[0], v[1]]), 1), PEN.sym, 'ROOF', { closed: true, dash: [4, 2] }); one.delete(); cs.forEach((c) => c.delete()); }
  if (low?.outline) { const b = bounds(low.outline), c = mid(b.min, b.max), w = 13 * scale, h = 6.4 * scale; items.push({ k: 'fill', color: '#ffffff', loops: [[[c[0] - w, c[1] - h / 2], [c[0] + w, c[1] - h / 2], [c[0] + w, c[1] + h / 2], [c[0] - w, c[1] + h / 2]]], layer: 'TEXT' }); T([c[0], c[1] + 0.5 * scale], model.doc.name.slice(0, 28), 2, 'TEXT', { bold: true }); T([c[0], c[1] - 2.3 * scale], `Floor ${low.elev >= 0 ? '+' : ''}${(low.elev / 1000).toFixed(2)}`, 1.8, 'TEXT'); }
  if (L.plot) {
    const P = L.plot.outline, sb = L.plot.limits.setbacks; if (L.plot.may) S(L.plot.may, PEN.sym, 'SETBACK', { closed: true, dash: [2, 1.5] }); S(P, 0.7, 'PLOT', { closed: true, dash: [8, 1.5, 1.5, 1.5] });
    P.forEach((p, i) => { const q = P[(i + 1) % P.length], u = unit(sub(q, p)), out = mul(left(u), -1), l = dist(p, q); let a = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (a > 90.1) a -= 180; if (a <= -89.9) a += 180; const n = rot([0, 1], a), side = dot(n, out) > 0 ? 1.2 : -3.4; if (l / scale > 9) T(along(mid(p, q), n, side * scale), fmtLen(l, units), 2, 'DIM', { rot: a }); if (sb?.[i] && L.plot.may) { const m = mid(p, q), e = along(m, out, -sb[i] * 1000); S([m, e], PEN.fine, 'DIM'); T(along(mid(m, e), u, 2.6 * scale), fmtLen(sb[i] * 1000, units), 1.5, 'DIM'); } });
  }
  if (!items.length) return { id: 'site', kind: 'plan', title: 'Site plan', items, box: { min: [0, 0], max: [1000, 1000] }, scale, north: model.doc.site.north }; return { id: 'site', kind: 'plan', title: 'Site plan', items, box: boxOf(items), scale, north: model.doc.site.north };
}
/** Everything worth drawing: [{ id, title }]. */
export function drawingList(model) {
  return [...(model.land && (model.land.plot || model.land.surface || model.land.neighbours.length) ? [{ id: 'site', title: 'Site plan' }] : []), ...model.levels.filter((l) => l.walls.length || model.items.some((o) => o.level === l.id && !o.empty)).map((l) => ({ id: 'plan-' + l.id, title: l.name + ' plan' })), ...Object.keys(SIDE).map((s) => ({ id: 'elev-' + s, title: s[0].toUpperCase() + s.slice(1) })), { id: 'sect-long', title: 'Section A' }, { id: 'sect-cross', title: 'Section B' }];
}
export function draw(model, bodies, wasm, id, opts = {}) {
  const [k, ...r] = id.split('-'), a = r.join('-');
  if (k === 'site') return sitePlan(model, bodies, wasm, opts); if (k === 'plan') return plan(model, bodies, wasm, a, opts); if (k === 'elev') return elevation(model, bodies, wasm, a, opts);
  return section(model, bodies, wasm, a, opts.pos ?? sectionAt(model, a), opts);
}
