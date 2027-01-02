// The site under and round the building. The document keeps it in the family's shared format (packages/site, in metres); here it becomes
// millimetres on the plan. Neighbours and the ground are context: they shade and are drawn, and are never counted as building.
import { readSite, emptySite, surfaceOf, buildable, groundFor, areaOf, ears, toMap, GRADES, SiteError } from '../../packages/site/src/index.js';
import { partName } from './doc.js';
import { compass } from './resolve.js';
import { ENCLOSES } from './names.js';
import { sub, cross, dist, inside, onSegment, offset } from './geom.js';
export { SiteError, GRADES, groundFor };
export { readSurvey, standsOn } from './survey.js';

const K = 1000, up = (p) => p.map((v) => v * K), down = (p) => p.map((v) => Math.round(v * 100) / 100 / K);

/** What the drawings and the model need of a document's site, or null. Heights are absolute, like levels. */
export function landOf(doc) {
  const s = doc.land; if (!s) return null; const t = groundFor(s, 'view').terrain || null, S = t && surfaceOf(t), plot = s.plot, may = plot && plot.limits.setbacks ? buildable(plot) : null;
  return { site: s, grade: t?.grade || null, surface: S, plot: plot && { outline: plot.outline.map(up), may: may && may.map(up), none: !!plot.limits.setbacks && !may, limits: plot.limits, area: areaOf(plot.outline) }, neighbours: s.neighbours.map((n) => ({ id: n.id, name: n.name, outline: n.outline.map(up), z0: n.base * K, z1: (n.base + n.height) * K })),
    heightAt: (p) => { const h = S?.heightAt([p[0] / K, p[1] / K]); return h == null ? null : h * K; } };
}
/** A neighbour as a closed mesh, the shape the sun test and the view take. */
export function massMesh(n) {
  const o = n.outline, N = o.length, pos = []; for (const z of [n.z0, n.z1]) for (const p of o) pos.push(p[0], p[1], z); const at = new Map(o.map((p, i) => [p, i])), idx = []; for (const t of ears(o)) { const [a, b, c] = t.map((p) => at.get(p)); idx.push(a + N, b + N, c + N, a, c, b); } o.forEach((_, i) => { const j = (i + 1) % N; idx.push(i, j, j + N, i, j + N, i + N); });
  const x = o.map((p) => p[0]), y = o.map((p) => p[1]); return { id: 'site/' + n.id, role: 'neighbour', bbox: { min: [Math.min(...x), Math.min(...y), n.z0], max: [Math.max(...x), Math.max(...y), n.z1] }, mesh: { pos, idx } };
}

/** The ground along a line on plan as [[t, z], ...], t measured along `k` (0 = x, 1 = y) at `pos` on the other axis. Flat where nothing is known. */
export function profile(model, k, pos, from, to, step = 250) {
  const at = (t) => model.groundAt(k ? [pos, t] : [t, pos]); if (!model.land?.surface) return [[from, model.ground], [to, model.ground]];
  const n = Math.max(2, Math.min(2000, Math.ceil((to - from) / step))), P = Array.from({ length: n + 1 }, (_, i) => { const t = from + (to - from) * i / n; return [t, at(t)]; }), out = [P[0]]; for (let i = 1; i < n; i++) { const a = out.at(-1), b = P[i], c = P[i + 1]; if (Math.abs(a[1] + (c[1] - a[1]) * (b[0] - a[0]) / (c[0] - a[0]) - b[1]) > 0.5) out.push(b); } out.push(P[n]); return out;
}
export const along = (P, x) => { if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const [a, b] = [P[i - 1], P[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0] || 1); } return P.at(-1)[1]; };

const PAVED = 300, NEAR = 0.5; // mm: what stands no higher than this over the ground is paving, and how close to a line still keeps it
const mean = (model, o) => { let s = 0, n = 0; o.forEach((a, i) => { const b = o[(i + 1) % o.length], l = dist(a, b), k = Math.max(1, Math.ceil(l / 1000)); for (let j = 0; j < k; j++) { s += model.groundAt(along2(a, b, (j + 0.5) / k)) * l / k; n += l / k; } }); return n ? s / n : model.ground; }, along2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const seenAs = new WeakMap(), floorName = (n) => (/\b(floor|level|basement|cellar|roof|terrace|store?y|attic|loft|mezzanine|deck|podium)\b/i.test(n) ? n : `${n} floor`);
/**
 * What of the building covers the ground, seen from straight above, out of the solids as they stand: every floor with its walls, and what stands out
 * of them: balconies, roofs on posts, outside stairs, columns and free shapes. { parts: [{ name, z, loops }], eaves: the same for whole roofs, loops and
 * area (mm²) of it all together, floor: m² of floor with something over it }. Basements, paving, garden walls and courtyards are not in it.
 */
export function standing(model) {
  const key = model.solid; if (!key) return { parts: [], eaves: [], loops: [], area: 0, floor: 0 }; if (seenAs.has(key)) return seenAs.get(key);
  const { bodies, wasm } = key, made = [], keep = (c) => { made.push(c); return c; }, cs = (l) => keep(new wasm.CrossSection(l.map((p) => p.map((q) => [q[0], q[1]])), 'NonZero')), less = (a, l) => (l.length ? keep(a.subtract(cs(l))) : a), all = (l) => (l.length ? keep(wasm.CrossSection.union(l)) : null);
  const parts = [], eaves = [], put = (list, name, c, z, lid) => { const loops = c.toPolygons().map((p) => p.map((q) => [q[0], q[1]])); if (c.area() > 100) list.push({ name, z, loops, lid, c }); }, sky = (l) => l.rooms.filter((r) => r.open === 'sky' && !r.air).flatMap((r) => [r.poly, ...r.holes.map((h) => [...h].reverse())]);
  const slabs = (l) => model.items.filter((o) => o.type === 'slab' && o.lv === l && !o.empty), sunk = (l) => { const o = l.outline || slabs(l)[0]?.pts; return !!o && mean(model, o) - l.elev >= l.height / 2; }, above = model.levels.filter((l) => !sunk(l)), first = above.find((l) => l.walls.length || slabs(l).length);
  for (const l of model.levels) if (l.outline && Math.max(...l.walls.filter((w) => w.h >= ENCLOSES).map((w) => w.z1)) > mean(model, l.outline) + PAVED) put(parts, floorName(l.name), less(cs(l.shell), sky(l)), l.elev, true);
  for (const b of bodies) {
    const o = b.el, top = b.bbox.max[2] - model.groundAt([0, 1].map((k) => (b.bbox.min[k] + b.bbox.max[k]) / 2)), name = partName(o), seen = () => keep(b.manifold.project());
    if (b.role === 'roof') { const c = seen(); put(eaves, name, c, o.z0, true); put(parts, name, keep(c.intersect(cs(o.all))), o.z0, true); } else if (b.role === 'dormer-roof') put(eaves, name, seen(), b.bbox.min[2], false);
    else if (b.role === 'slab' ? top > PAVED : ['stair', 'column', 'volume', 'dormer'].includes(b.role) ? top > PAVED : b.role === 'wall' && (o.lean || o.hMax < ENCLOSES) && top > ENCLOSES) put(parts, name, b.role === 'slab' && o.lv === first ? less(seen(), sky(first)) : seen(), b.bbox.min[2], b.role === 'slab' || b.role === 'volume');
  }
  let floor = 0; for (const l of above) { // inside the walls, and the floors outside them, of porches too, that are roofed
    floor += l.shell.reduce((t, o) => t + areaOf(o), 0) / 1e6 - l.rooms.reduce((t, r) => t + (r.only || r.air ? 0 : r.open ? r.area : (r.gross ?? r.area) - r.area), 0);
    const S = bodies.filter((b) => b.role === 'slab' && b.el.lv === l), lids = S.length && parts.filter((p) => p.lid && p.z > Math.min(...S.map((b) => b.bbox.max[2])) + 1).map((p) => p.c); if (lids?.length) floor += keep(less(all(S.map((b) => keep(b.manifold.project()))), l.shell).intersect(all(lids))).area() / 1e6;
  }
  const one = all(parts.map((p) => p.c)), out = { parts, eaves, loops: one ? one.toPolygons().map((p) => p.map((q) => [q[0], q[1]])) : [], area: one ? one.area() : 0, floor }; for (const c of made) c.delete(); for (const p of [...parts, ...eaves]) delete p.c; seenAs.set(key, out); return out;
}
/** Which way a side of the plot looks, as N or SW. */
export const sideFaces = (P, i, north) => { const d = sub(P[(i + 1) % P.length], P[i]); return compass([d[1], -d[0]], north); };
/** From some outlines to each side of the plot, in mm: what is over a side counts as less than nothing. */
function toSides(loops, plot) {
  const S = plot.map((a, i) => ({ a, b: plot[(i + 1) % plot.length] })), D = S.map(() => Infinity), gap = (p, q, a, b) => { const k = (u, v, w) => cross(sub(v, u), sub(w, u)); return k(p, q, a) * k(p, q, b) < 0 && k(a, b, p) * k(a, b, q) < 0 ? 0 : Math.min(onSegment(p, a, b).d, onSegment(q, a, b).d, onSegment(a, p, q).d, onSegment(b, p, q).d); };
  for (const o of loops) o.forEach((p, i) => { const q = o[(i + 1) % o.length]; S.forEach((s, k) => { D[k] = Math.min(D[k], gap(p, q, s.a, s.b)); }); if (inside(p, plot)) return; const d = S.map((s) => onSegment(p, s.a, s.b).d), least = Math.min(...d); if (least > NEAR) d.forEach((x, k) => { if (x < least + 1) { const { a, b } = S[k], by = cross(sub(b, a), sub(p, a)) / dist(a, b); D[k] = Math.min(D[k], by < 0 ? by : -x); } }); }); return D;
}
/** The rule behind every figure of the plot, as the page, the file and the model are told it. */
export const plotRule = (units) => [
  'Height goes from the average ground along the outside walls to the highest point there is: ridge, parapet, railing or chimney',
  `Ground covered is the building seen from straight above: every floor with its walls, and the balconies, porches, outside stairs, columns and free shapes that stand out. Left out are eaves, courtyards, garden walls under ${units === 'ft' ? "6'" : units === 'mm' ? '1800' : '1.80 m'}, and paving up to ${units === 'ft' ? "1'" : units === 'mm' ? '300' : '0.30 m'} high`,
  'Distances go from each side of the plot, counted from its first corner, to the nearest of those parts. Eaves that come nearer are named',
  'Floor space is every floor with a roof or a floor over it, walls included. Left out are voids, open terraces, stairs outside, free shapes, and levels more than half under the ground',
];
/**
 * The plot in numbers, all of them from the whole building as it stands (see plotRule), and the digging for its ground floor. Null without a plot.
 * rows: [{ what: 'coverage' | 'far' | 'height' | 'side', value, limit, ok, part: what reaches furthest }]; a side has its number, which way it `faces` and, in `eaves`, how near
 * a roof edge comes that is nearer than allowed. `unset`: only other sides have a setback. unsure: parts that cannot be built and so are in no figure; then nothing is said to be kept.
 */
export function plotRows(model) {
  const L = model.land; if (!L?.plot) return null; const low = model.levels.find((l) => l.walls.length), up = standing(model), bodies = model.solid?.bodies || [], A = L.plot.area, lim = L.plot.limits, base = low?.outline ? mean(model, low.outline) : up.loops[0] ? mean(model, up.loops[0]) : model.ground, high = bodies.reduce((a, b) => (!a || b.bbox.max[2] > a.bbox.max[2] + NEAR ? b : a), null);
  const unsure = (model.unbuilt || []).filter((u) => { const o = model.byId.get(u.id); return !o.empty && ['wall', 'slab', 'roof', 'stair', 'column', 'volume', 'dormer'].includes(o.type); }).map((u) => u.label), says = (ok) => (ok && unsure.length ? null : ok), row = (what, value, limit, more) => ({ what, value, limit: limit ?? null, ok: limit == null ? null : says(value <= limit + 1e-6), ...more });
  const rows = [row('coverage', up.area / 1e6 / A, lim.coverage), row('far', up.floor / A, lim.far), row('height', high ? (high.bbox.max[2] - base) / K : 0, lim.height, { part: high && partName(high.el) })];
  if (up.parts.length) {
    const P = L.plot.outline, near = (list) => { const D = list.map((p) => [p.name, toSides(p.loops, P)]); return P.map((_, i) => D.reduce((a, [name, d]) => (d[i] < a.d - NEAR ? { d: d[i], name } : a), { d: Infinity, name: '' })); }, at = near(up.parts), roof = near(up.eaves), sb = lim.setbacks;
    const S = P.map((_, i) => { const limit = (sb && sb[i]) || null, least = (limit || 0) * K - NEAR, in_ = at[i].d < least; return { what: 'side', side: i + 1, faces: sideFaces(P, i, model.doc.site.north), value: at[i].d / K, limit, ok: in_ ? false : limit == null ? null : says(true), unset: !!sb && !limit, part: at[i].name, eaves: !in_ && roof[i].d < least ? roof[i].d / K : null }; });
    if (L.plot.may && S.every((s) => s.ok !== false) && spills(model.solid.wasm, up.loops, L.plot.may)) S.reduce((a, s) => (s.value - s.limit < a.value - a.limit ? s : a)).ok = false; rows.push(...S); // in an inward corner the line stands further off than either of its sides
  }
  return { area: A, none: L.plot.none, rows, unsure, dig: dig(model, low) };
}
function spills(wasm, loops, may) { const cs = (l) => new wasm.CrossSection(l, 'NonZero'), a = cs(loops), b = cs([offset(may, 1)]), c = a.subtract(b), v = c.area(); [a, b, c].forEach((x) => x.delete()); return v > 100; }
/**
 * The figure and the limit of a row of plotRows as they are written: k times as much, both with as many decimals (from `least`, and more where the limit itself has them, up to `most`), and
 * rounded so that a limit that is kept never reads as broken, nor one that is broken as kept. { value, limit, d }
 */
export function inRow(x, k, least = 2, most = 3) {
  const L = x.limit == null ? null : x.limit * k, V = x.value * k; let d = least; while (L != null && d < most && Math.abs(L * 10 ** d - Math.round(L * 10 ** d)) > 1e-4) d++;
  const f = 10 ** d, side = x.what === 'side' ? -1 : 1; let v = Math.round(V * f); if (L == null) return { value: v / f, limit: null, d };
  const l = Math.round(L * f), over = side < 0 ? x.value < x.limit - NEAR / K : x.value > x.limit + 1e-6; if (over ? (v - l) * side <= 0 : (v - l) * side > 0) v = over ? l + side : l; return { value: v / f, limit: l / f, d };
}
/** What is said beside a figure of the plot, or ''. len: how a size in mm is written. */
export function plotNote(x, len) {
  if (x.what === 'side') return x.ok === false ? `${x.part} stands ${x.value * K < -NEAR ? 'over the boundary' : 'in the setback'}` : x.eaves == null ? '' : x.eaves * K < -NEAR ? 'The eaves reach over the boundary' : `The eaves come to ${len(Math.max(0, x.eaves) * K)}. They are not counted`;
  return x.ok === false ? `Over the limit${x.part ? ` at ${x.part}` : ''}` : '';
}
/** Said under the figures when a part is in none of them, or ''. */
export const plotUnsure = (P) => (P.unsure.length ? `${P.unsure.join(', ')} cannot be built, so ${P.unsure.length > 1 ? 'they are' : 'it is'} in no figure here` : '');
/** Cut and fill to the underside of the lowest floor, inside its walls. Refused on ground that is not known well enough. */
function dig(model, low) {
  const L = model.land; if (!L.surface || !low?.outline) return null; const g = groundFor(L.site, 'earthwork'); if (!g.ok) return { why: g.why }; const s = model.items.find((o) => o.type === 'slab' && o.lv === low && !o.empty), z = (s ? s.z0 : low.elev) / K, r = low.tops.map((o) => L.surface.against(o.map((p) => [p[0] / K, p[1] / K]), z)); const all = r.reduce((a, b) => ({ cut: a.cut + b.cut, fill: a.fill + b.fill, area: a.area + b.area }), { cut: 0, fill: 0, area: 0 }), want = low.tops.reduce((t, o) => t + Math.abs(areaOf(o)) / 1e6, 0); return { ...all, z: z * K, short: all.area < want - 0.1 };
}

// ── the ops of the site, called from applyOps with the document's copy. `P` checks a point, `mm` a number or a formula.
export const LAND_OPS = ['set_plot', 'set_ground', 'add_neighbour', 'remove_neighbour', 'set_land'];
export function landOp(d, op, { P, mm, fail, actor }) {
  const s = d.land ? JSON.parse(JSON.stringify(d.land)) : emptySite((d.site.sure && d.site.place) || 'Site'), pts = (l, k) => (Array.isArray(l) && l.length > 2 ? l.map((q) => down(P(q, k))) : fail(`${k} needs 3 or more [x, y] points`)), pt3 = (q) => (Array.isArray(q) && q.length > 2 && q.slice(0, 3).every(Number.isFinite) ? down(q.slice(0, 3)) : fail('A ground point is [x, y, height] in millimetres')); let said; const limit = (k, v) => (v >= 0 && !(k === 'height' && !v) && !(k === 'coverage' && v > 1) ? v : fail({ setback: 'A setback is 0 or more', height: 'A height limit is more than 0', coverage: 'Coverage is a share of the plot: 0 to 1, or 2 to 100 for per cent', far: 'A floor space ratio is 0 or more' }[k]));
  switch (op.op) {
    case 'set_plot': {
      if (op.pts === null) { s.plot = null; said = 'Removed the plot'; break; } const old = s.plot, L = { ...(old?.limits || {}) }, drawn = op.pts && pts(op.pts, 'pts'), turned = drawn && areaOf(drawn) < 0; /* drawn clockwise, it is turned round its first corner, which stays the first */ if (drawn) { s.plot = { id: old?.id || 'plot1', outline: turned ? [drawn[0], ...drawn.slice(1).reverse()] : drawn, source: String(op.source || old?.source || ''), limits: L }; if (Array.isArray(L.setbacks)) L.setbacks = L.setbacks.length === op.pts.length ? L.setbacks : null; } if (!s.plot) fail('There is no plot yet. Give its corners in pts'); s.plot.limits = L;
      if (op.setbacks !== undefined) L.setbacks = op.setbacks == null ? null : Array.isArray(op.setbacks) ? (turned ? [...op.setbacks].reverse() : op.setbacks).map((v) => limit('setback', mm(v, 'A setback')) / K) : limit('setback', mm(op.setbacks, 'setbacks')) / K; for (const k of ['height', 'coverage', 'far']) if (op[k] !== undefined) L[k] = op[k] == null || op[k] === '' ? null : limit(k, mm(op[k], k)) / (k === 'height' ? K : 1); said = old ? 'Changed the plot' : 'Drew the plot'; break;
    }
    case 'set_ground': {
      if (op.points === null) { s.terrain = []; if (s.frame?.unread) s.frame = null; said = 'Removed the ground'; break; }
      if (op.by) { const t = s.terrain[0], [x, y, z] = pt3(op.by), go = (p) => [p[0] + x, p[1] + y, p[2] + z], tidy = (v) => Math.round(v * 1e4) / 1e4; if (!t) fail('There is no ground to move'); if (actor !== 'user') fail('Only the person can move a survey'); Object.assign(t, { points: t.points.map(go), breaks: t.breaks.map((l) => l.map(go)), edge: t.edge?.map(([a, b]) => [a + x, b + y]) ?? null }); const F = s.frame || { epsg: 0, e: 0, n: 0, north: 0, height: 0, datum: '' }, [e, n] = toMap(F, [-x, -y]); s.frame = { ...F, e: tidy(e), n: tidy(n), height: tidy(F.height - z) }; said = 'Moved the ground'; break; } // the plan's zero is another point of the survey from then on
      if (!GRADES[op.grade]) fail('The ground needs a grade: A site survey, B laser or drone, C satellite'); if (actor !== 'user' && op.grade !== 'C') fail('Only the person can say that heights were surveyed. Use grade C'); s.terrain = [{ id: 'ground1', grade: op.grade, source: String(op.source || ''), date: String(op.date || ''), points: (op.points || []).map(pt3), breaks: (op.breaks || []).map((l) => l.map(pt3)) }]; if (s.terrain[0].points.length + s.terrain[0].breaks.flat().length < 3) fail('The ground needs 3 or more points'); if (op.frame !== undefined) s.frame = op.frame; said = `Laid the ground from ${s.terrain[0].points.length} points`; break; }
    case 'add_neighbour': { let n = (d.last?.by || 0) + 1; while (s.neighbours.some((x) => x.id === 'by' + n)) n++; d.last = { ...d.last, by: n }; const h = mm(op.h, 'h'); if (!(h > 0)) fail('A neighbour needs a height'); s.neighbours.push({ id: 'by' + n, name: String(op.name || ''), outline: pts(op.pts, 'pts'), base: mm(op.base ?? 0, 'base') / K, height: h / K, source: String(op.source || '') }); said = `Added a neighbour ${n}`; break; }
    case 'remove_neighbour': { if (!s.neighbours.some((n) => n.id === op.id)) fail('There is no such neighbour'); s.neighbours = s.neighbours.filter((n) => n.id !== op.id); said = 'Removed a neighbour'; break; }
    case 'set_land': { if (actor !== 'user') fail('Only the person can bring in a site'); if (op.site === null) { d.land = null; return 'Removed the site'; } Object.assign(s, op.site); said = `Brought in ${s.name}`; }
  }
  const was = d.land; try { d.land = readSite(s); if (was && !['set_ground', 'set_land'].includes(op.op)) d.land.terrain = was.terrain; if (d.land.plot?.limits.setbacks) buildable(d.land.plot); if (d.land.terrain.length) surfaceOf(d.land.terrain[0]); } catch (e) { fail(e.message); } return said;
}
