// Plans, elevations and sections as display lists. One list feeds every output (screen, SVG, PDF, DXF), so they cannot disagree.
//   { k: 'fill', loops, tone, layer }  { k: 'line', pts, closed, w (pen, mm on paper), dash, layer }  { k: 'text', at, s, size (mm on paper), align, rot, bold, layer }
// Coordinates are millimetres in the building. A drawing: { id, title, items, box: { min, max }, scale (chosen), north }.
import { MATERIALS } from './doc.js';
import { compass, missing, OPEN } from './resolve.js';
import { frameOf, project, toView } from './project.js';
import { profile, along as groundOn, standing } from './land.js';
import { add, sub, mul, along, dist, dot, cross, unit, left, mid, bounds, hatch, rot, tidy, inside, offset } from './geom.js';

export const PEN = { cut: 0.5, edge: 0.18, fine: 0.13, sym: 0.25 };
export const SCALES = [20, 50, 100, 200, 500, 1000]; // the ones on a scale rule
const INCH_SCALES = { 24: '1/2" = 1\'-0"', 48: '1/4" = 1\'-0"', 96: '1/8" = 1\'-0"', 192: '1/16" = 1\'-0"', 384: '1/32" = 1\'-0"', 600: '1" = 50\'', 1200: '1" = 100\'' };
/** The scales of a building: round ones, or those of an architect's rule in feet and inches. */
export const scalesOf = (units) => (units === 'ft' ? Object.keys(INCH_SCALES).map(Number) : SCALES);
/** The scale of that list nearest to one of another. */
export const scaleNear = (s, units) => scalesOf(units).reduce((a, b) => (Math.abs(Math.log(b / s)) < Math.abs(Math.log(a / s)) ? b : a));
export const scaleWords = (s, units) => (units === 'ft' && INCH_SCALES[s]) || `1:${s}`;
const LAYER = { wall: 'WALL', plinth: 'WALL', slab: 'FLOOR', roof: 'ROOF', parapet: 'ROOF', stair: 'STAIR', column: 'COLUMN', volume: 'VOLUME', window: 'WINDOW', glass: 'GLASS', door: 'DOOR', leaf: 'DOOR', railing: 'RAILING', dormer: 'DORMER', 'dormer-roof': 'ROOF' };
export const fmtLen = (mm, units = 'm') => { if (units === 'mm') return String(Math.round(mm) || 0); if (units === 'ft') { let n = Math.round(Math.abs(mm) / 25.4 * 16); const s = mm < 0 && n ? '-' : '', f = Math.floor(n / 192), i = Math.floor(n % 192 / 16); let a = n % 16, b = 16; while (a && a % 2 === 0) { a /= 2; b /= 2; } const inch = [i || '', a ? `${a}/${b}` : ''].filter(Boolean).join(' '); return `${s}${f}'${inch ? ` ${inch}"` : ''}`; } const r = Math.round(mm) || 0; return (r / 1000).toFixed(r % 10 ? 3 : 2); }; // to the millimetre, or to a sixteenth of an inch, and no third figure where it says nothing
/** A volume given in m³, in the building's own unit. */
export const fmtVol = (m3, units = 'm') => (units === 'ft' ? `${(m3 * 35.3147).toFixed(m3 < 0.3 ? 1 : 0)} cu ft` : `${m3.toFixed(2)} m³`);
export const fmtArea = (m2, units = 'm') => (units === 'ft' ? `${Math.round(m2 * 10.7639)} sq ft` : `${m2.toFixed(1)} m²`);

const FT = 0.3048;
/** The steps contours are drawn at, in metres: round ones in the building's unit. */
export const contourSteps = (units) => (units === 'ft' ? [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].map((v) => v * FT) : [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200]);
/** A height of the survey, given in metres: in decimal feet where the building is in feet, as surveyors there write it. step: how far the lines are apart. */
export const surveyHeight = (m, units, step = 0) => (units === 'ft' ? `${(m / FT).toFixed(step ? (step / FT < 1 ? 1 : 0) : 2).replace(/^-(?=[0.]*$)/, '')}` : fmtLen(m * 1000, units));
/** What height of the survey the 0 of the plan stands for, as a line to write on a drawing, or ''. */
export const zeroIs = (model) => { const h = model.land?.site.frame?.height, u = model.doc.units; return h ? `${u === 'm' ? '±0.00' : u === 'ft' ? "±0'" : '±0'} = ${surveyHeight(h, u)}${u === 'ft' ? "'" : ''}` : ''; };
/** The same as a text under the lower left corner of a drawing. */
const zeroItem = (model, items, scale) => { const s = zeroIs(model), b = s && items.length && boxOf(items); return b ? [{ k: 'text', at: [b.min[0], b.min[1] - 4 * scale], s, size: 2, align: 'start', rot: 0, layer: 'LEVEL' }] : []; };
const WIDE = 'WMmw@%', SLIM = "iljtfI.,:;'|! ()/";
/** How wide a line of Helvetica is, near enough, in mm at a size. */
export const wideOf = (s, z) => [...s].reduce((a, c) => a + (c > '\u2e7f' ? 1 : WIDE.includes(c) ? 0.85 : SLIM.includes(c) ? 0.28 : /[A-Z]/.test(c) ? 0.68 : 0.556), 0) * z;
/** The line, cut short where it would run on past a width. */
export function cutTo(s, W, z) { s = String(s); if (wideOf(s, z) <= W) return s; const C = [...s]; while (C.length && wideOf(C.join('').trimEnd() + '…', z) > W) C.pop(); return C.join('').trimEnd() + '…'; }

const byMat = (bodies) => { const g = new Map(); for (const b of bodies) { const k = LAYER[b.role] + '|' + b.mat; if (!g.has(k)) g.set(k, []); g.get(k).push(b.manifold); } return [...g].map(([key, solids]) => ({ key, solids })); };
/** Join end-to-end pieces of the same straight line (drawing tools and DXF readers prefer whole lines). */
function chain(lines) {
  const by = new Map(); for (const l of lines) { const u = unit(sub(l.b, l.a)), s = u[0] < -1e-6 || (Math.abs(u[0]) <= 1e-6 && u[1] < 0) ? -1 : 1, v = mul(u, s), n = left(v), k = `${l.key}|${Math.round(v[0] * 500)},${Math.round(v[1] * 500)}|${Math.round(dot(l.a, n))}`; if (!by.has(k)) by.set(k, { v, n, o: dot(l.a, n), key: l.key, iv: [] }); const t = [dot(l.a, v), dot(l.b, v)].sort((a, b) => a - b); by.get(k).iv.push(t); }
  const out = []; for (const g of by.values()) { g.iv.sort((a, b) => a[0] - b[0]); let c = null; const put = () => out.push({ key: g.key, a: add(mul(g.v, c[0]), mul(g.n, g.o)), b: add(mul(g.v, c[1]), mul(g.n, g.o)) }); for (const t of g.iv) { if (c && t[0] <= c[1] + 1) c[1] = Math.max(c[1], t[1]); else { if (c) put(); c = [...t]; } } if (c) put(); } return out;
}
/** What a view of these bodies shows. Kept for as long as the bodies are, since a change of scale draws the same lines again. */
const shown = new WeakMap();
function projected(bodies, key, make) { let m = shown.get(bodies); if (!m) shown.set(bodies, m = new Map()); if (!m.has(key)) m.set(key, make()); return m.get(key); }
const boxOf = (items) => (!items.length ? { min: [0, 0], max: [1000, 1000] } : bounds(items.flatMap((i) => (i.k === 'fill' ? i.loops.flat() : i.k === 'text' ? [i.at] : i.pts))));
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

/** A dimension string through points p (positions along direction u) on the line through o. reach: how far its strokes go towards what it measures. */
function dimension(o, u, ps, units, scale, flip = 1, reach = 2.6) {
  const n = mul(left(u), flip), out = [], T = (d) => ({ w: PEN.fine, layer: 'DIM', ...d }), P = [...ps].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 15); if (P.length < 2) return out;
  out.push(T({ k: 'line', pts: [along(o, u, P[0]), along(o, u, P.at(-1))] }));
  for (const v of P) { const c = along(o, u, v), t = unit(add(u, left(u))); out.push(T({ k: 'line', pts: [along(c, t, -1.1 * scale), along(c, t, 1.1 * scale)], w: PEN.sym }), T({ k: 'line', pts: [along(c, n, -1.2 * scale), along(c, n, reach * scale)] })); }
  let a = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (a > 90.1 || a <= -89.9) a += 180; const upn = rot([0, 1], a);
  const end = [-Infinity, -Infinity, -Infinity], rows = dot(upn, n) > 0 ? [0.9, -2.5, -4.2] : [0.9, 2.6, 4.3]; // how far along each row is taken: a size wider than its space stands in a row of its own, on the side away from the building, clear of the one before it
  for (let i = 0; i + 1 < P.length; i++) {
    const w = (P[i + 1] - P[i]) / scale, m = (P[i] + P[i + 1]) / 2 / scale, s = fmtLen(P[i + 1] - P[i], units), size = w < s.length * 1.5 ? 1.5 : 2, half = wideOf(s, size) / 2; if (w < 2) continue;
    const row = half * 2 + 0.8 <= w ? 0 : m - half > end[1] + 0.6 ? 1 : m - half > end[2] + 0.6 ? 2 : -1; if (row < 0) continue; end[row] = m + half; out.push({ k: 'text', at: along(along(o, u, m * scale), upn, rows[row] * scale), s, size, align: 'middle', rot: a, layer: 'DIM' });
  }
  return out;
}

/** How far a wall that leans has moved to its left at a height. */
const leanAt = (w, z) => (w.lean ? Math.tan(w.lean * Math.PI / 180) * (z - w.z0) : 0), heightOn = (o, z) => Math.min(o.z1, Math.max(o.z0, z));
/** The way a level is laid out, in degrees from the page, from -45 to 45: the direction most of its outside walls run in. */
function layAngle(l) {
  const by = []; for (const w of l.walls) if (w.outer.length && !w.path.arc) { let a = Math.atan2(w.u[1], w.u[0]) * 180 / Math.PI; a -= Math.round(a / 90) * 90; const g = by.find((x) => Math.min(Math.abs(x.a - a), 90 - Math.abs(x.a - a)) < 0.6); if (g) { g.len += w.len; if (w.len > g.best) Object.assign(g, { best: w.len, a }); } else by.push({ a, len: w.len, best: w.len }); }
  by.sort((x, y) => y.len - x.len || Math.abs(x.a) - Math.abs(y.a)); const a = by[0]?.a || 0; return Math.abs(a) < 0.5 ? 0 : a;
}
/** Doors with their swing, and windows, as lines on a plan cut at height z. */
export function symbols(l, z) {
  const items = [], S = (pts, w = PEN.sym, layer = 'DOOR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  for (const w of l.walls) if (w.kind === 'curtain' && w.z0 < z && w.z1 > z) { // glass between the frames, broken at doors
    const gaps = w.openings.map((o) => [o.at - o.w / 2, o.at + o.w / 2]).sort((a, b) => a[0] - b[0]); let s = 0; for (const [a, b] of [...gaps, [w.len, w.len]]) { if (a - s > 5) { const N = w.path.arc ? Math.max(2, Math.ceil((a - s) / 150)) : 1; for (const [d, pen, ly] of [[w.t / 2, PEN.edge, 'WINDOW'], [-w.t / 2, PEN.edge, 'WINDOW'], [6, PEN.fine, 'GLASS'], [-6, PEN.fine, 'GLASS']]) S(Array.from({ length: N + 1 }, (_, i) => { const q = w.path.at(s + (a - s) * i / N); return along(q.p, q.n, d + leanAt(w, z)); }), pen, ly); } s = Math.max(s, b); }
  }
  for (const w of l.walls) for (const o of w.openings) {
    const h = o.w / 2, t = w.t / 2, off = leanAt(w, heightOn(o, z)), at = (x, y) => add(o.c, add(mul(o.u, x), mul(o.n, y + off))), cutIt = o.z0 < z && o.z1 > z;
    if (o.type === 'window') {
      const dash = cutIt ? null : [2, 1.5]; S([at(-h, t), at(h, t)], PEN.edge, 'WINDOW', { dash }); S([at(-h, -t), at(h, -t)], PEN.edge, 'WINDOW', { dash }); if (!cutIt) S([at(-h, 0), at(h, 0)], PEN.edge, 'WINDOW', { dash }); if (cutIt) { S([at(-h, 25), at(h, 25), at(h, -25), at(-h, -25)], PEN.sym, 'WINDOW', { closed: true }); S([at(-h, 0), at(h, 0)], PEN.fine, 'GLASS'); } continue;
    }
    if (o.kind === 'opening') { S([at(-h, t), at(-h, -t)], PEN.edge); S([at(h, t), at(h, -t)], PEN.edge); S([at(-h, t), at(h, t)], PEN.fine, 'DOOR', { dash: [2, 1.5] }); S([at(-h, -t), at(h, -t)], PEN.fine, 'DOOR', { dash: [2, 1.5] }); continue; }
    if (o.kind === 'sliding') { S([at(-h, 5), at(60, 5), at(60, 45), at(-h, 45)], PEN.sym, 'DOOR', { closed: true }); S([at(-60, -45), at(h, -45), at(h, -5), at(-60, -5)], PEN.sym, 'DOOR', { closed: true }); continue; }
    const s = o.side === 'left' ? 1 : -1, leaf = (x0, dir, W) => { // leaf open at 90°, with its swing
      const p = at(x0, s * t), arc = []; for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI / 2; arc.push(at(x0 + dir * W * Math.cos(a), s * (t + W * Math.sin(a)))); }
      S([p, at(x0, s * (t + W)), at(x0 + dir * 40, s * (t + W)), at(x0 + dir * 40, s * t)], PEN.sym, 'DOOR', { closed: true }); S(arc, PEN.fine, 'DOOR', { hinge: p }); };
    if (o.kind === 'double') { leaf(-h, 1, h); leaf(h, -1, h); } else if (o.hinge === 'start') leaf(-h, 1, o.w); else leaf(h, -1, o.w);
  }
  return items;
}
const shares = (p, q) => touches([...bounds(p).min, ...bounds(p).max], q), arrow = (S, line) => { const tip = line.at(-1), b = unit(sub(line.at(-2), tip)); S(line, PEN.sym); S([along(along(tip, b, 180), left(b), 70), tip, along(along(tip, b, 180), left(b), -70)], PEN.sym); };
/** A line of walking in two at the point of it nearest to p. */
function parted(line, p) { let best = null; for (let i = 0; i + 1 < line.length; i++) { const u = unit(sub(line[i + 1], line[i])), t = Math.max(0, Math.min(dist(line[i], line[i + 1]), dot(sub(p, line[i]), u))), q = along(line[i], u, t), d = dist(p, q); if (!best || d < best.d - 1) best = { d, i, q }; } return [[...line.slice(0, best.i + 1), best.q], [best.q, ...line.slice(best.i + 1)]]; }
/** The line without its last bit, so that two arrows that meet at a cut stand apart. */
const short = (line, by) => { const [p, q] = line.slice(-2), d = dist(p, q); return [...line.slice(0, -1), along(q, unit(sub(p, q)), Math.min(by, d / 2))]; };
/** Where a stair of this level passes the height of the cut, and the steps and landings of it that stand under that. */
function belowCut(s, cut) {
  const n = Math.floor(cut / s.r), W = s.w / 2, run = s.runs.find((k) => n < k.from + k.n) || s.runs.at(-1), at = along(run.p, run.u, Math.max(0, Math.min(run.n - 1, n - run.from)) * s.tread), solid = s.runs.filter((k) => k.from < n).map((k) => { const e = along(k.p, k.u, Math.min(k.n - 1, n - k.from) * s.tread), v = left(k.u); return [along(k.p, v, -W), along(e, v, -W), along(e, v, W), along(k.p, v, W)]; });
  return { at, solid: [...solid, ...s.lands.filter((x) => x.z < n).map((x) => x.pts)] };
}
/** Stairs on a plan: the part above the cut dashed, and the arrow that climbs. Where another stair comes up under it, the plan shows that one from the cut on. */
export function stairMarks(model, l, cut = 1200, scale = 100) {
  const items = [], S = (pts, w = PEN.sym, layer = 'STAIR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  for (const s of model.items.filter((x) => x.type === 'stair' && x.level === l.id)) { // the part above the cut is dashed; the arrow climbs
    const W = s.w / 2, D = { dash: [2, 1.5] }, cutN = Math.floor(cut / s.r), under = model.items.some((t) => t.type === 'stair' && t.to === l.id && t.foot && shares(t.foot, s.foot));
    if (!under) for (const k of s.runs) for (let i = Math.max(0, cutN - k.from); i < k.n; i++) { const c = along(k.p, k.u, i * s.tread), n = left(k.u); S([along(c, n, -W), along(c, n, W)], PEN.fine, 'STAIR', D); }
    if (!under) S(s.foot, PEN.fine, 'STAIR', { closed: true, ...D });
    arrow(S, under ? parted(s.way, belowCut(s, cut).at)[0] : s.way); items.push({ k: 'text', at: along(s.at, s.u, -2.2 * scale), s: 'UP', size: 1.8, align: 'middle', rot: 0, layer: 'TEXT' });
  }
  return items;
}
/** A stair on the level it comes up to: every step seen through its opening, and the arrow that goes down. A stair of this level that stands over it hides it up to the cut. */
function stairsBelow(model, l, cut, scale) {
  const items = [], S = (pts, w = PEN.edge, layer = 'STAIR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more });
  for (const s of model.items.filter((x) => x.type === 'stair' && x.to === l.id && x.foot)) {
    const W = s.w / 2, over = model.items.find((x) => x.type === 'stair' && x.level === l.id && x.foot && shares(x.foot, s.foot)), C = over && belowCut(over, cut), hid = (p) => !!C && C.solid.some((q) => inside(p, q)), seen = [], show = (a, b) => { if (dist(a, b) > 1 && !hid(mid(a, b))) seen.push({ key: '', a, b }); };
    for (const k of s.runs) { const v = left(k.u), side = (i, d) => along(along(k.p, k.u, i * s.tread), v, d); for (let i = 0; i < k.n; i++) show(side(i, -W), side(i, W)); if (s.runs.length > 1) for (let i = 0; i + 1 < k.n; i++) for (const d of [-W, W]) show(side(i, d), side(i + 1, d)); }
    for (const x of s.lands) x.pts.forEach((p, i) => show(p, x.pts[(i + 1) % x.pts.length])); for (const x of chain(seen)) S([x.a, x.b]);
    const way = [...s.way].reverse(), down = C ? short(parted(s.way, C.at)[1].reverse(), 1.5 * s.tread) : way, u = unit(sub(way[0], way[1])); if (down.length > 1 && dist(down[0], down.at(-1)) > 200) arrow(S, down); items.push({ k: 'text', at: along(along(way[0], u, 2.2 * scale), [0, 1], -0.6 * scale), s: 'DN', size: 1.8, align: 'middle', rot: 0, layer: 'TEXT' });
  }
  return items;
}
/** The mark of each door and window of a level in a ring beside it: outside the building, or on the side a door does not open to. */
function openingMarks(l, scale, z) {
  const out = []; for (const w of l.walls) for (const o of w.openings) {
    const s = o.out || (o.kind === 'swing' || o.kind === 'double' ? (o.side === 'left' ? -1 : 1) : 1), m = o.src.mark; if (!m) continue; const c = along(o.c, o.n, s * (w.t / 2 + 3.1 * scale) + leanAt(w, heightOn(o, z))), r = 2.1 * scale;
    out.push({ k: 'line', pts: Array.from({ length: 24 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 12), c[1] + r * Math.sin(i * Math.PI / 12)]), closed: true, w: PEN.fine, layer: 'MARK' }, { k: 'text', at: [c[0], c[1] - 0.6 * scale], s: m, size: m.length > 2 ? 1.3 : 1.7, align: 'middle', rot: 0, layer: 'MARK' });
  } return out;
}
/** Where the sections are cut: a heavy stroke at both ends of each line, its letter, and an arrow the way it looks. */
function sectionMarks(model, B, scale) {
  const out = [], T = (d) => ({ layer: 'SECTION', ...d }); if (!model.levels.some((l) => l.outline)) return out;
  for (const [which, k, look, s] of [['long', 0, [0, 1], 'A'], ['cross', 1, [-1, 0], 'B']]) {
    const pos = sectionAt(model, which), P = (x) => (k ? [pos, x] : [x, pos]); if (pos < B.min[1 - k] || pos > B.max[1 - k]) continue;
    for (const e of [-1, 1]) { const at = (d) => P((e < 0 ? B.min[k] : B.max[k]) + e * d * scale), m = at(24), tip = along(m, look, 3 * scale), v = sub(at(25.2), m);
      out.push(T({ k: 'line', pts: [at(19.5), m], w: 0.7 }), T({ k: 'line', pts: [m, tip], w: PEN.sym }), T({ k: 'line', pts: [tip, add(along(tip, look, -1.8 * scale), mul(v, 0.7)), add(along(tip, look, -1.8 * scale), mul(v, -0.7))], closed: true, w: PEN.sym }), T({ k: 'text', at: k ? [m[0] + 2.2 * scale, m[1] - 0.9 * scale] : [m[0], m[1] - 3.6 * scale], s, size: 2.8, bold: true, align: 'middle', rot: 0 })); }
  }
  return out;
}
/** Whether a level box [x0, y0, x1, y1] and an outline share anything: a side of one runs through the other, or one holds the other. */
function touches([x0, y0, x1, y1], poly) {
  if (inside([x0, y0], poly) || (poly[0][0] > x0 && poly[0][0] < x1 && poly[0][1] > y0 && poly[0][1] < y1)) return true;
  return poly.some((p, i) => { const q = poly[(i + 1) % poly.length], d = sub(q, p); let a = 0, b = 1; for (const [k, lo, hi] of [[0, x0, x1], [1, y0, y1]]) { if (Math.abs(d[k]) < 1e-9) { if (p[k] <= lo || p[k] >= hi) return false; continue; } const s = (lo - p[k]) / d[k], t = (hi - p[k]) / d[k]; a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t)); } return a < b; });
}
/** Where the words of a room go: at its label point when they are clear of walls, stairs and columns there, else the nearest place that is, with fewer or smaller words when there is none. Clear of the marks and the swings of doors too, wherever that can be. Returns text items. */
function roomWords(o, sets, solid, scale, swings, rings) {
  const b = bounds(o.poly), w = (l) => Math.max(...l.map((t) => t.s.length * t.size * (t.bold ? 0.6 : 0.54))) / 2 * scale, close = (list) => list.filter((p) => touches([...b.min, ...b.max], p)), near = close(solid), spots = [o.at]; for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) spots.push([b.min[0] + (b.max[0] - b.min[0]) * i / 24, b.min[1] + (b.max[1] - b.min[1]) * j / 24]); spots.sort((p, q) => dist(p, o.at) - dist(q, o.at));
  const put = (l, at) => l.map(({ y, ...t }) => ({ k: 'text', at: along(at, [0, 1], y * scale), align: 'middle', rot: 0, layer: 'ROOM', ...t }));
  for (const off of [[...near, ...close(rings), ...close(swings)], [...near, ...close(rings)], near]) for (const l of sets) { const h = w(l) + 0.4 * scale, up = Math.max(...l.map((t) => t.y + t.size * 0.8)) * scale, lo = Math.min(...l.map((t) => t.y - 0.4)) * scale, at = spots.find((p) => { const r = [p[0] - h, p[1] + lo, p[0] + h, p[1] + up]; return inside(p, o.poly) && inside([r[0], r[1]], o.poly) && !o.poly.some((q, i) => touches(r, [q, o.poly[(i + 1) % o.poly.length]])) && ![...o.holes, ...off].some((q) => touches(r, q)); }); if (at) return put(l, at); }
  return put(sets.at(-1), o.at);
}
/** A closed line with gaps where it would run through rings: [{ pts, closed }]. rings: [{ c, r }]. */
function gapped(loop, rings) {
  const out = []; let run = null; loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length], L = dist(p, q), u = unit(sub(q, p)), cut = []; if (L < 1e-6) return;
    for (const { c, r } of rings) { const s = dot(sub(c, p), u), h = r * r - cross(u, sub(c, p)) ** 2; if (h > 0) { const k = Math.sqrt(h); if (s + k > 0 && s - k < L) cut.push([s - k, s + k]); } } cut.sort((a, b) => a[0] - b[0]); let at = 0;
    const go = (a, b) => { if (b - a < 1e-6) return; if (run && a < 1e-6) run.push(along(p, u, b)); else out.push(run = [along(p, u, a), along(p, u, b)]); }; for (const [a, b] of cut) { go(at, Math.max(at, a)); at = Math.max(at, b); run = null; } if (at < L) go(at, L); else run = null; });
  if (out.length === 1 && out[0].length === loop.length + 1 && dist(out[0][0], out[0].at(-1)) < 1e-3) return [{ pts: loop, closed: true }]; if (out.length > 1 && run && dist(run.at(-1), out[0][0]) < 1e-3) { run.push(...out[0].slice(1)); out.shift(); } return out.map((pts) => ({ pts, closed: false }));
}
const CUT = 1200; // how far over its floor a plan is cut
export function plan(model, bodies, wasm, levelId, { scale = 100, cut = CUT, notes = true } = {}) {
  const l = model.level(levelId), z = l.elev + cut, units = model.doc.units, items = [], f = frameOf([0, 0, 1], [0, 1, 0]);
  const vis = bodies.filter((b) => !['window', 'glass', 'door', 'leaf'].includes(b.role) && !(b.role === 'roof' && b.bbox.min[2] > z) && !(b.role === 'stair' && b.el.to === l.id) && b.bbox.min[2] < z);
  const r = projected(bodies, `plan|${levelId}|${cut}`, () => project(byMat(vis), f, wasm, { at: z, far: l.elev - 400 })); items.push(...seen(r.lines), ...cutItems(r.cuts, scale, wasm));
  const S = (pts, w = PEN.sym, layer = 'DOOR', more = {}) => items.push({ k: 'line', pts, w, layer, ...more }), doors = symbols(l, z), swings = doors.filter((i) => i.hinge).map((i) => [i.hinge, ...i.pts]);
  items.push(...doors.map(({ hinge, ...i }) => i));
  items.push(...stairMarks(model, l, cut, scale));
  items.push(...stairsBelow(model, l, cut, scale));
  const marks = notes ? openingMarks(l, scale, z) : [], rings = marks.filter((i) => i.k === 'line').map((i) => i.pts), round = rings.map((p) => { const b = bounds(p); return { c: mid(b.min, b.max), r: (b.max[0] - b.min[0]) / 2 + 0.3 * scale }; });
  if (l.roof && !l.roof.empty && l.roof.overhang) for (const b of bodies.filter((x) => x.id === l.roof.id && x.role === 'roof')) { const p = b.manifold.project(), loops = p.toPolygons(); p.delete(); for (const q of loops) for (const g of gapped(q.map((v) => [v[0], v[1]]), round)) S(g.pts, PEN.fine, 'ROOF', { closed: g.closed, dash: [4, 2] }); }
  const lay = l.outline ? layAngle(l) : 0, X = rot([1, 0], lay), Y = rot([0, 1], lay), F = (p) => (lay ? [dot(p, X), dot(p, Y)] : p), back = (p) => (lay ? add(mul(X, p[0]), mul(Y, p[1])) : p); // sizes are taken along the walls, also where the building stands at an angle on the page
  const solid = [...l.walls.filter((w) => w.z1 > l.elev).map((w) => w.poly), ...model.items.filter((x) => x.type === 'stair' && x.foot && (x.level === l.id || x.to === l.id)).map((x) => x.foot), ...model.items.filter((x) => x.type === 'column' && x.lv === l).map((x) => { const c = Math.cos((x.dir || 0) * Math.PI / 180), s = Math.sin((x.dir || 0) * Math.PI / 180), k = [x.w / 2, (x.shape === 'round' ? x.w : x.d) / 2]; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x.at[0] + i * k[0] * c - j * k[1] * s, x.at[1] + i * k[0] * s + j * k[1] * c]); })];
  if (notes) for (const o of l.rooms) {
    const b = bounds(o.poly.map(F)), w = b.max[0] - b.min[0], sq = o.poly.length === 4 && Math.abs(w * (b.max[1] - b.min[1]) / 1e6 - o.area) < 0.05, narrow = (lay ? bounds(o.poly).max[0] - bounds(o.poly).min[0] : w) / scale < 22;
    const words = (a, c) => [{ s: o.name, size: a, bold: true, y: 1.4 }, { s: o.open ? OPEN[o.open] : fmtArea(o.area, units), size: c, y: -1.6 }], full = words(2.6, 2), small = [words(2, 1.7), words(1.5, 1.5)];
    items.push(...roomWords(o, narrow ? small : [...(sq ? [[...full, { s: `${fmtLen(w, units)} × ${fmtLen(b.max[1] - b.min[1], units)}`, size: 1.7, y: -4.4 }]] : []), full, ...small], solid, scale, swings, rings));
  }
  items.push(...marks);
  if (l.outline) { // two strings on each side: openings and corners, then the whole
    const B = bounds(l.blocks.flat().map(F)), bits = items.filter((i) => i.k !== 'text' && ['ROOF', 'FLOOR', 'WALL', 'VOLUME', 'STAIR', 'COLUMN'].includes(i.layer)).flatMap((i) => (i.k === 'fill' ? i.loops.flatMap((o) => o.map((p, n) => [p, o[(n + 1) % o.length]])) : i.pts.slice(i.closed ? 0 : 1).map((p, n) => (i.closed ? [p, i.pts[(n + 1) % i.pts.length]] : [i.pts[n], p])))).map((e) => bounds(e.map(F))), own = bounds(l.blocks.flat().map(F)), clear = 16 * scale;
    for (const k of [0, 1]) for (const e of ['min', 'max']) { // past the eaves, and past a lower roof, a stair or anything else drawn where the strings would stand
      const g = e === 'min' ? -1 : 1, edge = own[e][k], wide = (l.roof && !l.roof.empty ? l.roof.overhang : 0) + 10 * scale, near = bits.filter((b) => b.min[1 - k] < own.max[1 - k] + wide && b.max[1 - k] > own.min[1 - k] - wide).map((b) => (g > 0 ? [b.min[k] - edge, b.max[k] - edge] : [edge - b.max[k], edge - b.min[k]])).sort((a, b) => a[0] - b[0]); let past = l.roof && !l.roof.empty ? l.roof.overhang : 0; for (const [from, to] of near) if (to > past && from < past + 18 * scale) past = to; B[e][k] = edge + g * past; }
    if (notes) { const E = bounds([[B.min[0] - clear, B.min[1] - clear], [B.max[0] + clear, B.min[1] - clear], [B.max[0] + clear, B.max[1] + clear], [B.min[0] - clear, B.max[1] + clear]].map(back)); items.push(...sectionMarks(model, { min: E.min.map((v) => v + clear), max: E.max.map((v) => v - clear) }, scale)); } // clear of the strings
    const walls = l.walls.map((w) => ({ w, u: F(w.u), a: F(w.a), b: F(w.b) })), rings = l.blocks.map((O) => O.map(F));
    /** Whether a corner can be seen from outside the building on one side: nothing of the outline stands before it, just to one side of it or just to the other. */
    const seenFrom = (p, ax, s) => [-2, 2].some((e) => { const x = p[ax] + e, k = 1 - ax; let far = -Infinity, any = false; for (const O of rings) O.forEach((a, i) => { const b = O[(i + 1) % O.length]; if ((a[ax] > x) === (b[ax] > x)) return; any = true; far = Math.max(far, s * (a[k] + (x - a[ax]) * (b[k] - a[k]) / (b[ax] - a[ax]))); }); return any && far < s * p[k] + 5; });
    for (const [u, ax, lo, flip] of [[X, 0, true, 1], [X, 0, false, -1], [Y, 1, true, -1], [Y, 1, false, 1]]) {
      const k = 1 - ax, edge = lo ? B.min[k] : B.max[k], s = lo ? -1 : 1, ps = l.blocks.flatMap((O) => O.map(F).filter((p, i, a) => { const q = a[(i + a.length - 1) % a.length], r = a[(i + 1) % a.length]; return Math.abs(cross(unit(sub(p, q)), unit(sub(r, p)))) > 0.2 || p[ax] === own.min[ax] || p[ax] === own.max[ax]; })).filter((p) => p[ax] === own.min[ax] || p[ax] === own.max[ax] || seenFrom(p, ax, s)).map((p) => p[ax]), near = []; // corners, not the chords of a curve
      for (const w of walls) if (w.w.outer.length && !w.w.path.arc && Math.abs(w.u[k]) < 0.01) { const f0 = w.a[k], hid = walls.some((x) => x !== w && Math.abs(x.u[k]) < 0.01 && s * (x.a[k] - f0) > 1 && Math.min(x.a[ax], x.b[ax]) < Math.max(w.a[ax], w.b[ax]) - 300 && Math.max(x.a[ax], x.b[ax]) > Math.min(w.a[ax], w.b[ax]) + 300); if (!hid) for (const o of w.w.openings) { const c = F(o.c)[ax]; near.push(c - o.w / 2, c + o.w / 2); } }
      const at = (d) => back(ax === 0 ? [0, edge + s * d * scale] : [edge + s * d * scale, 0]); const inner = [...ps, ...near];
      if (new Set(inner.map(Math.round)).size > 2) items.push(...dimension(at(9), u, inner, units, scale, flip)); items.push(...dimension(at(16), u, [own.min[ax], own.max[ax]], units, scale, flip, 1.5));
    }
  }
  return { id: 'plan-' + l.id, kind: 'plan', level: l.id, title: planTitle(l.name), items, box: boxOf(items), scale, north: model.doc.site.north };
}

const SIDE = { south: [0, -1, 0], east: [1, 0, 0], north: [0, 1, 0], west: [-1, 0, 0] }; // the sides of the page. What each faces depends on where north is
const FACE = { N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west' }, sideName = (model, side) => FACE[compass(SIDE[side], model.doc.site.north)];
/** The parts of a line of an elevation that stand above the ground, whose profile is [[t, z], ...]. */
function aboveLine(x, G) {
  const [p, q] = [x.a, x.b], d = [q[0] - p[0], q[1] - p[1]], at = [0, 1], out = []; if (Math.abs(d[0]) > 0.5) for (const [t] of G) { const s = (t - p[0]) / d[0]; if (s > 0 && s < 1) at.push(s); } at.sort((a, b) => a - b); const P = (s) => [p[0] + d[0] * s, p[1] + d[1] * s], over = (s) => P(s)[1] - groundOn(G, P(s)[0]) - 0.5;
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
  const B = boxOf(items), ends = [B.min[0] - 8 * scale, ...(outside ? [] : dugOut(model, meta.pos, h)), B.max[0] + 5.5 * scale]; for (let i = 0; i < ends.length; i += 2) items.push({ k: 'line', pts: [[ends[i], groundOn(G, ends[i])], ...G.filter(([t]) => t > ends[i] + 1 && t < ends[i + 1] - 1), [ends[i + 1], groundOn(G, ends[i + 1])]], w: 0.7, layer: 'GROUND' });
  const shaped = !!model.land?.surface, least = shaped ? Math.min(...G.map((p) => p[1])) : ground, marks = model.levels.filter((l) => !outside || l.elev > least - 1).map((l) => ({ name: l.name, elev: l.elev })); if (!shaped && !marks.some((l) => Math.abs(l.elev - ground) < 1)) marks.push({ name: 'Outside', elev: ground }); // ground with a slope has no one height to name
  for (const l of marks) { const x = B.max[0] + 6 * scale, y = l.elev, at = `  ${l.elev >= 0 ? '+' : ''}${fmtLen(l.elev, model.doc.units)}`; items.push({ k: 'line', pts: [[x - 2 * scale, y], [x + 16 * scale, y]], w: PEN.fine, layer: 'LEVEL', dash: [3, 1.2] }, { k: 'text', at: [x + 1 * scale, y + 0.9 * scale], s: cutTo(l.name, 19 - wideOf(at, 1.8), 1.8) + at, size: 1.8, align: 'start', rot: 0, layer: 'LEVEL' }); }
  const top = B.max[1], o = [B.max[0] + 28 * scale, 0], hs = [...new Set([...marks.map((l) => l.elev), top].map(Math.round))]; items.push(...dimension(o, [0, 1], hs, model.doc.units, scale, 1)); items.push(...zeroItem(model, items, scale));
  return { ...meta, items, box: boxOf(items), scale };
}
export const elevation = (model, bodies, wasm, side, { scale = 100 } = {}) => upright(model, bodies, wasm, SIDE[side], Infinity, scale, { id: 'elev-' + side, kind: 'elevation', title: `${sideName(model, side)} elevation` });
/** A section on a plane across X or Y at `pos` (mm), looking along +Y or -X ('long' cuts along the building's X, 'cross' along its Y). */
export function section(model, bodies, wasm, which, pos, { scale = 100 } = {}) {
  const n = which === 'long' ? [0, -1, 0] : [1, 0, 0], at = which === 'long' ? -pos : pos;
  return upright(model, bodies, wasm, n, at, scale, { id: 'sect-' + which, kind: 'section', title: `Section ${which === 'long' ? 'A' : 'B'}`, pos });
}
/** From where to where the building reaches across a section: what it can be cut at. Null without one. */
export function sectionReach(model, which) { const k = which === 'long' ? 1 : 0, O = model.levels.flatMap((l) => l.outlines).flat(); if (!O.length) return null; const b = bounds(O); return [b.min[k], b.max[k]]; }
/** Where a section is cut: where somebody said, or where it says most: through a stair if there is one, else the middle, kept off the faces of parallel walls. */
export function sectionAt(model, which) {
  const k = which === 'long' ? 1 : 0, st = model.items.find((x) => x.type === 'stair'), O = model.levels.find((l) => l.outline)?.outline; if (!O) return 0;
  const own = model.doc.sections?.[which], [lo, hi] = sectionReach(model, which); if (own != null && own > lo && own < hi) return own; // a building that has become smaller than that gets one that goes through it
  const b = bounds(O); let p = st ? (bounds(st.foot).min[k] * 0.75 + bounds(st.foot).max[k] * 0.25) : (b.min[k] + b.max[k]) / 2;
  for (let i = 0; i < 40; i++) { const w = model.levels.flatMap((l) => l.walls).find((w2) => !w2.path.arc && Math.abs(w2.u[k]) < 0.01 && Math.abs(w2.a[k] - p) < w2.t / 2 + 30); if (!w) break; p = w.a[k] + (w.t / 2 + 60) * (p >= w.a[k] ? 1 : -1); }
  return Math.round(p);
}
export const pickScale = (w, h, W, H, list = SCALES) => list.find((s) => w / s <= W && h / s <= H) || list.at(-1);
/** The ground a line of text covers on the drawing, as an outline. */
const lies = (t, scale, low = 0.9) => { const w = wideOf(t.s, t.size) * (t.bold ? 1.07 : 1), x = t.align === 'middle' ? -w / 2 : t.align === 'end' ? -w : 0; return [[x - 0.6, -low], [x + w + 0.6, -low], [x + w + 0.6, t.size], [x - 0.6, t.size]].map((p) => add(t.at, rot(mul(p, scale), t.rot || 0))); };
/** The parts of a line of points that lie outside all of these outlines. */
function outsideOf(pts, polys) {
  const B = polys.map((p) => bounds(p)), out = []; let run = null;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], v = sub(b, a), near = polys.filter((_, k) => Math.min(a[0], b[0]) <= B[k].max[0] && Math.max(a[0], b[0]) >= B[k].min[0] && Math.min(a[1], b[1]) <= B[k].max[1] && Math.max(a[1], b[1]) >= B[k].min[1]), at = [0, 1];
    for (const o of near) o.forEach((p, k) => { const d = sub(o[(k + 1) % o.length], p), c = cross(v, d); if (Math.abs(c) < 1e-9) return; const s = cross(sub(p, a), d) / c, t = cross(sub(p, a), v) / c; if (s > 0 && s < 1 && t >= 0 && t <= 1) at.push(s); }); at.sort((x, y) => x - y);
    for (let k = 0; k + 1 < at.length; k++) { if (at[k + 1] - at[k] < 1e-9) continue; const p = add(a, mul(v, at[k])), q = add(a, mul(v, at[k + 1])); if (near.some((o) => inside(mid(p, q), o))) { run = null; continue; } if (!run) out.push(run = [p]); run.push(q); }
  }
  return out;
}
/** The site from above: plot and setbacks, contours, neighbours, the building with its floor level, and the size of each side. */
export function sitePlan(model, bodies, wasm, { scale = 200 } = {}) {
  const items = [], L = model.land, units = model.doc.units, S = (pts, w, layer, more = {}) => items.push({ k: 'line', pts, w, layer, ...more }), T = (at, s, size, layer, more = {}) => items.push({ k: 'text', at, s, size, align: 'middle', rot: 0, layer, ...more }), low = model.levels.find((l) => l.outline), tags = [], contours = [];
  if (L.surface) { const lo = L.surface.box.min[2], hi = L.surface.box.max[2], sea = L.site.frame?.height || 0, step = contourSteps(units).find((v) => (hi - lo) / v <= 25) || 20; for (const c of L.surface.contours(step, sea)) { const pts = c.line.map((p) => [p[0] * 1000, p[1] * 1000]), q = (c.z + sea) / step / 5, five = Math.abs(q - Math.round(q)) < 1e-4; // at whole steps of the survey's own heights, which is what they say
    contours.push([c.closed ? [...pts, pts[0]] : pts, five ? 0.25 : PEN.fine]); if ((five || hi - lo < 6 * step) && pts.length > 1) tags.push([pts, surveyHeight(c.z + sea, units, step)]); } }
  for (const n of L.neighbours) { S(n.outline, PEN.edge, 'NEIGHBOUR', { closed: true }); const b = bounds(n.outline); T(mid(b.min, b.max), n.name || 'Neighbour', 1.7, 'NEIGHBOUR'); T(along(mid(b.min, b.max), [0, 1], -2.4 * scale), `${fmtLen(n.z1 - n.z0, units)} high`, 1.5, 'NEIGHBOUR'); }
  if (low) { const fp = low.outlines; items.push({ k: 'fill', loops: fp, tone: 'cut', mat: 'plaster', layer: 'WALL' }); for (const o of fp) { for (const h of hatch([o], 45, 2.4 * scale)) S(h, PEN.fine, 'HATCH', { tone: 'hatch' }); S(o, PEN.cut, 'WALL', { closed: true }); } }
  { const at = (low?.outlines || []).map((o) => offset(o, 2)); for (const o of standing(model).loops) for (const q of outsideOf([...o, o[0]], at)) S(q, PEN.edge, 'FLOOR'); } // what stands out of the lowest floor: upper floors, balconies, porches, stairs outside
  const roofs = bodies.filter((b) => b.role === 'roof'); if (roofs.length) { const cs = roofs.map((b) => b.manifold.project()), one = wasm.CrossSection.union(cs); for (const q of one.toPolygons()) S(tidy(q.map((v) => [v[0], v[1]]), 1), PEN.sym, 'ROOF', { closed: true, dash: [4, 2] }); one.delete(); cs.forEach((c) => c.delete()); }
  const under = items.length;
  if (L.plot) {
    const P = L.plot.outline, sb = L.plot.limits.setbacks; if (L.plot.may) S(L.plot.may, PEN.sym, 'SETBACK', { closed: true, dash: [2, 1.5] }); S(P, 0.7, 'PLOT', { closed: true, dash: [8, 1.5, 1.5, 1.5] });
    const words = items.filter((t) => t.k === 'text').map((t) => lies(t, scale)), barred = [...items.filter((i) => i.k === 'line' && ['ROOF', 'FLOOR', 'WALL', 'PLOT', 'SETBACK', 'NEIGHBOUR'].includes(i.layer)).flatMap((i) => i.pts.slice(i.closed ? 0 : 1).map((p, k) => (i.closed ? [p, i.pts[(k + 1) % i.pts.length]] : [i.pts[k], p])))];
    P.forEach((p, i) => { const q = P[(i + 1) % P.length], u = unit(sub(q, p)), out = mul(left(u), -1), l = dist(p, q); let a = Math.atan2(u[1], u[0]) * 180 / Math.PI; if (a > 90.1) a -= 180; if (a <= -89.9) a += 180; const n = rot([0, 1], a), side = dot(n, out) > 0 ? 1.2 : -3.4; if (l / scale > 9) T(along(mid(p, q), n, side * scale), fmtLen(l, units), 2, 'DIM', { rot: a }); if (sb?.[i] && L.plot.may) { // the size of a setback slides along its side, and in or out of its middle, until no line runs through it
        const s = fmtLen(sb[i] * 1000, units), deep = sb[i] * 1000, spot = (t, k) => { const m = along(p, u, l * t); return { m, t: { at: along(along(m, out, -deep * k), u, 2.6 * scale), s, size: 1.5, align: 'middle' } }; }, struck = (x) => { const b = bounds(lies(x.t, scale)), z = [...b.min, ...b.max]; return barred.some((a) => touches(z, a)) || words.some((w) => touches(z, w)); }, tries = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88, 0.06, 0.94].flatMap((t) => [0.5, 0.3, 0.7].map((k) => spot(t, k))), { m, t } = tries.find((x) => !struck(x)) || tries[0];
        S([m, along(m, out, -deep)], PEN.fine, 'DIM'); T(t.at, s, t.size, 'DIM'); words.push(lies(t, scale)); } });
  }
  { // the height of a contour stands on its longest straight piece that is clear of the building, the plot and other words
    const solid = [...(low?.outlines || []), ...L.neighbours.map((n) => n.outline)], lines = [...(low?.outlines || []), ...L.neighbours.map((n) => n.outline), ...[L.plot?.outline, L.plot?.may].filter(Boolean)], words = items.filter((t) => t.k === 'text').map((t) => lies(t, scale)), hit = (q) => { const b = bounds(q), x = [...b.min, ...b.max]; return lines.some((o) => o.some((p, i) => touches(x, [p, o[(i + 1) % o.length]]))) || solid.some((o) => inside(mid(b.min, b.max), o)) || words.some((w) => touches(x, w)); };
    for (const [pts, s] of tags) {
      const at = (i) => { let a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) * 180 / Math.PI; if (a > 90) a -= 180; if (a <= -90) a += 180; return { at: along(mid(pts[i], pts[i - 1]), rot([0, 1], a), 0.5 * scale), s, size: 1.5, align: 'middle', rot: a }; }, by = [...pts.keys()].slice(1).sort((i, j) => dist(pts[j], pts[j - 1]) - dist(pts[i], pts[i - 1])).slice(0, 40), i = by.find((k) => !hit(lies(at(k), scale))) ?? by[0], t = at(i); words.push(lies(t, scale)); T(t.at, s, t.size, 'CONTOUR', { rot: t.rot });
    }
  }
  if (low?.outline) { // the name stands in the building where it fits there with room to spare, else in the nearest place beside it that is free of outlines and of other words
    const said = model.doc.name, name = said.length > 28 ? said.slice(0, 27).trimEnd() + '…' : said, b = bounds(low.outline), B = bounds([...low.outline, ...items.filter((i) => i.layer === 'ROOF' || i.layer === 'FLOOR').flatMap((i) => i.pts)]), c0 = mid(b.min, b.max), w = (Math.max(name.length, 11) * 2 * 0.6 / 2 + 1) * scale, h = 6.4 * scale, box = ([x, y]) => [x - w, y - h / 2, x + w, y + h / 2], run = (o, x) => o.some((p, i) => touches(x, [p, o[(i + 1) % o.length]])), plot = [L.plot?.outline, L.plot?.may].filter(Boolean), fits = inside(c0, low.outline) && !low.outlines.some((o) => run(o, [box(c0)[0] - 2 * scale, box(c0)[1] - 2 * scale, box(c0)[2] + 2 * scale, box(c0)[3] + 2 * scale])), g = 2 * scale;
    const M = mid(B.min, B.max), spots = [0, 6, 12, 18, 24, 32, 40, 50, 60].flatMap((k) => [[M[0], B.min[1] - g - h / 2 - k * scale], [M[0], B.max[1] + g + h / 2 + k * scale], [B.max[0] + g + w + k * scale, M[1]], [B.min[0] - g - w - k * scale, M[1]]]), words = items.filter((t) => t.k === 'text').map((t) => [t, lies(t, scale)]), clear = (p, some) => !words.some(([t, q]) => (!some || t.layer !== 'CONTOUR') && touches(box(p), q)), open = (p) => !L.neighbours.some((n) => touches(box(p), n.outline)) && !plot.some((o) => run(o, box(p))), c = fits ? c0 : spots.find((p) => open(p) && clear(p)) || spots.find((p) => open(p) && clear(p, true)) || spots.find((p) => clear(p, true)) || spots[0];
    { const x = box(c); items.splice(under, 0, { k: 'fill', color: '#ffffff', loops: [[[x[0], x[1]], [x[2], x[1]], [x[2], x[3]], [x[0], x[3]]]], layer: 'TEXT' }); } T([c[0], c[1] + 0.5 * scale], name, 2, 'TEXT', { bold: true }); T([c[0], c[1] - 2.3 * scale], `Floor ${low.elev >= 0 ? '+' : ''}${fmtLen(low.elev, units)}`, 1.8, 'TEXT'); }
  { // contours stop at the building and the neighbours, and leave room for every word; what says a height stands on its own line
    const off = [...(low?.outlines || []), ...L.neighbours.map((n) => n.outline), ...items.filter((t) => t.k === 'text').map((t) => lies(t, scale, t.layer === 'CONTOUR' ? 0.2 : 0.9))]; items.unshift(...contours.flatMap(([pts, w]) => outsideOf(pts, off).map((q) => { const closed = q.length > 3 && dist(q[0], q.at(-1)) < 0.5; return { k: 'line', pts: closed ? q.slice(0, -1) : q, w, layer: 'CONTOUR', closed }; })));
  }
  items.push(...zeroItem(model, items, scale));
  return { id: 'site', kind: 'plan', title: 'Site plan', items, box: boxOf(items), scale, north: model.doc.site.north };
}
/** What the plan of a level is called: “First floor plan”, but “Roof terrace plan”. */
export const planTitle = (name) => (/\b(floor|level|basement|cellar|roof|terrace|store?y|attic|loft|mezzanine|deck|podium)\b/i.test(name) ? `${name} plan` : `${name} floor plan`);
/** Whether the plan of a level has anything in it: walls, or a part that is not all above the height it is cut at. */
const planned = (model, l) => !!l.outline || l.walls.some((w) => w.z0 < l.elev + CUT) || model.items.some((o) => o.level === l.id && !o.empty && (o.type === 'roof' ? o === l.roof && o.overhang > 0 : o.type !== 'wall' && !(o.type === 'volume' && o.mode === 'cut') && !(o.z0 >= l.elev + CUT)));
/** Everything worth drawing: [{ id, title }]. An elevation's id is the side of the page, its title what it faces. */
export function drawingList(model) {
  return [...(model.land && (model.land.plot || model.land.surface || model.land.neighbours.length) ? [{ id: 'site', title: 'Site plan' }] : []), ...model.levels.filter((l) => planned(model, l)).map((l) => ({ id: 'plan-' + l.id, title: planTitle(l.name) })), ...Object.keys(SIDE).map((s) => ({ id: 'elev-' + s, title: sideName(model, s) })), { id: 'sect-long', title: 'Section A' }, { id: 'sect-cross', title: 'Section B' }];
}
/** One drawing. Its `note` names the parts that could not be built and so are not in it. */
export function draw(model, bodies, wasm, id, opts = {}) { return { ...drawn(model, bodies, wasm, id, opts), units: model.doc.units, note: missing(model) }; }
function drawn(model, bodies, wasm, id, opts) {
  const [k, ...r] = id.split('-'), a = r.join('-');
  if (k === 'site') return sitePlan(model, bodies, wasm, opts); if (k === 'plan') return plan(model, bodies, wasm, a, opts); if (k === 'elev') return elevation(model, bodies, wasm, a, opts);
  return section(model, bodies, wasm, a, opts.pos ?? sectionAt(model, a), opts);
}
