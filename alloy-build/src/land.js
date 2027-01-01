// The site under and round the building. The document keeps it in the family's shared format (packages/site, in metres); here it becomes
// millimetres on the plan. Neighbours and the ground are context: they shade and are drawn, and are never counted as building.
import { readSite, emptySite, surfaceOf, buildable, measure, groundFor, areaOf, ears, insideOf, GRADES, SiteError } from '../../packages/site/src/index.js';
export { SiteError, GRADES, groundFor };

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

/** The plot in numbers: what the building uses against the limits, and the digging for its ground floor. Null without a plot. A level more than half under the ground is a basement and not in the ratio; height is taken from the average ground at the walls. */
export function plotRows(model) {
  const L = model.land; if (!L?.plot) return null; const low = model.levels.find((l) => l.walls.length), m = (o) => o.map((p) => [p[0] / K, p[1] / K]), mean = (o) => o.reduce((s, p) => s + model.groundAt(p), 0) / o.length, ground = model.levels.filter((l) => !l.outline || mean(l.outline) - l.elev < l.height / 2), area = (l) => l.tops.reduce((t, o) => t + Math.abs(areaOf(m(o))), 0), yard = (l) => (l === ground[0] ? l.rooms.reduce((t, r) => t + (r.open === 'sky' ? r.area : 0), 0) : 0), wide = ground.reduce((a, l) => (!a || area(l) - yard(l) > area(a) - yard(a) ? l : a), null), foot = wide ? wide.tops.map(m) : []; // a courtyard is not covered, and it is no floor area, nor is a void (totals in schedule.js)
  const built = ground.reduce((s, l) => s + area(l) - l.rooms.reduce((t, r) => t + (r.open ? r.area : (r.gross ?? r.area) - r.area), 0), 0);
  const top = model.items.reduce((z, o) => (o.type === 'roof' && !o.empty ? Math.max(z, o.top ?? o.z0 + o.t + (o.parapet || 0)) : o.type === 'wall' ? Math.max(z, o.z1) : z), -Infinity), base = low?.outline ? mean(low.outline) : model.ground;
  return { area: L.plot.area, none: L.plot.none, rows: measure({ outline: L.site.plot.outline, limits: L.site.plot.limits }, { footprint: foot, floor: built, height: Number.isFinite(top) ? (top - base) / K : 0 }).map((x) => { if (x.what !== 'coverage' || !wide) return x; const value = x.value - yard(wide) / L.plot.area; return { ...x, value, ok: x.limit == null ? null : value <= x.limit + 1e-6 }; }), dig: dig(model, low) };
}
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
      if (op.pts === null) { s.plot = null; said = 'Removed the plot'; break; } const old = s.plot, L = { ...(old?.limits || {}) }; if (op.pts) { s.plot = { id: old?.id || 'plot1', outline: pts(op.pts, 'pts'), source: String(op.source || old?.source || ''), limits: L }; if (Array.isArray(L.setbacks)) L.setbacks = L.setbacks.length === op.pts.length ? L.setbacks : null; } if (!s.plot) fail('There is no plot yet. Give its corners in pts'); s.plot.limits = L;
      if (op.setbacks !== undefined) L.setbacks = op.setbacks == null ? null : Array.isArray(op.setbacks) ? op.setbacks.map((v) => limit('setback', mm(v, 'A setback')) / K) : limit('setback', mm(op.setbacks, 'setbacks')) / K; for (const k of ['height', 'coverage', 'far']) if (op[k] !== undefined) L[k] = op[k] == null || op[k] === '' ? null : limit(k, mm(op[k], k)) / (k === 'height' ? K : 1); said = old ? 'Changed the plot' : 'Drew the plot'; break;
    }
    case 'set_ground': { if (op.points === null) { s.terrain = []; said = 'Removed the ground'; break; } if (!GRADES[op.grade]) fail('The ground needs a grade: A site survey, B laser or drone, C satellite'); if (actor !== 'user' && op.grade !== 'C') fail('Only the person can say that heights were surveyed. Use grade C'); s.terrain = [{ id: 'ground1', grade: op.grade, source: String(op.source || ''), date: String(op.date || ''), points: (op.points || []).map(pt3), breaks: (op.breaks || []).map((l) => l.map(pt3)) }]; if (s.terrain[0].points.length + s.terrain[0].breaks.flat().length < 3) fail('The ground needs 3 or more points'); if (op.frame) s.frame = op.frame; said = `Laid the ground from ${s.terrain[0].points.length} points`; break; }
    case 'add_neighbour': { let n = (d.last?.by || 0) + 1; while (s.neighbours.some((x) => x.id === 'by' + n)) n++; d.last = { ...d.last, by: n }; const h = mm(op.h, 'h'); if (!(h > 0)) fail('A neighbour needs a height'); s.neighbours.push({ id: 'by' + n, name: String(op.name || ''), outline: pts(op.pts, 'pts'), base: mm(op.base ?? 0, 'base') / K, height: h / K, source: String(op.source || '') }); said = `Added a neighbour ${n}`; break; }
    case 'remove_neighbour': { if (!s.neighbours.some((n) => n.id === op.id)) fail('There is no such neighbour'); s.neighbours = s.neighbours.filter((n) => n.id !== op.id); said = 'Removed a neighbour'; break; }
    case 'set_land': { if (actor !== 'user') fail('Only the person can bring in a site'); if (op.site === null) { d.land = null; return 'Removed the site'; } Object.assign(s, op.site); said = `Brought in ${s.name}`; }
  }
  const was = d.land; try { d.land = readSite(s); if (was && !['set_ground', 'set_land'].includes(op.op)) d.land.terrain = was.terrain; if (d.land.plot?.limits.setbacks) buildable(d.land.plot); if (d.land.terrain.length) surfaceOf(d.land.terrain[0]); } catch (e) { fail(e.message); } return said;
}

/** A number as surveys write it, with a point or a comma before the decimals, and the other one between the thousands. NaN when it is none. */
const numIn = (t) => { const v = t.trim().replace(/^"|"$/g, ''), c = v.lastIndexOf(','), p = v.lastIndexOf('.'), s = c < 0 ? v : p < 0 ? v.replace(',', '.') : c > p ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, ''); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN; };
/** The lines of a text in columns. One thing parts the columns all through a file: a tab, else a semicolon, else a comma, else spaces. Only where it is not the comma can a comma stand before the decimals. */
function columns(text) {
  const L = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean), cut = { '\t': /\t/, ';': /;/, ',': /,/, ' ': /\s+/ };
  for (const [k, re] of Object.entries(cut)) { const rows = L.map((l) => l.split(re).map((t) => t.trim())), good = rows.filter((r) => r.map(numIn).filter(Number.isFinite).length > 2); if (good.length && good.length >= L.length / 2) return rows.filter((r) => r.length > 2); }
  return [];
}
/**
 * Survey points from a text file: lines of x y z, or number, northing, easting, height, code. swap: east and north the other way round. Returns
 * { points (mm on the sheet), shift, count, order: how the columns were read, size: [metres east, metres north], heights: [lowest, highest] } or throws a SiteError.
 */
export function readSurvey(text, { swap = false } = {}) {
  const rows = columns(text), isN = (v) => Number.isFinite(numIn(v)), head = rows[0] && !rows[0].slice(0, 4).some(isN) ? rows.shift().map((x) => x.toLowerCase().replace(/^"|"$/g, '').replace(/\s*[[(].*$/, '')) : null, find = (re) => (head ? head.findIndex((x) => re.test(x)) : -1); let e = find(/^(e|x|east.*)$/), n = find(/^(n|y|north.*)$/), z = find(/^(z|h|elev.*|height|level|rl)$/), order = null; const world = find(/^(lat|lon|lng).*$/) >= 0;
  if (e < 0 || n < 0 || z < 0) { const four = rows.length && rows.filter((r) => r.length > 3 && r.slice(0, 4).every(isN)).length > rows.length / 2; [e, n, z] = four ? [2, 1, 3] : [0, 1, 2]; order = four ? ['number', 'northing', 'easting', 'height'] : ['easting', 'northing', 'height']; }
  order ||= [[e, 'easting'], [n, 'northing'], [z, 'height']].sort((p, q) => p[0] - q[0]).map((p) => p[1]); if (swap) { [e, n] = [n, e]; order = order.map((w) => ({ easting: 'northing', northing: 'easting' })[w] || w); }
  const P = rows.map((r) => [e, n, z].map((i) => numIn(r[i] ?? ''))).filter((p) => p.every(Number.isFinite)); if (P.length < 3) throw new SiteError('This file has no survey points. It needs lines of east, north and height');
  const span = (k) => P.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]), E = span(0), N = span(1), H = span(2), wide = Math.max(E[1] - E[0], N[1] - N[0]); if (world || wide < 1) throw new SiteError('These look like degrees. Export them in metres'); if (wide > 5000) throw new SiteError('These points are more than 5 km apart. Build takes the ground round one plot'); if (P.length > 20000) throw new SiteError('This file has more than 20,000 points. Thin it first');
  const o = Math.max(...[...E, ...N].map(Math.abs)) > 5000 ? [E[0], N[0]].map((v) => Math.floor(v / 10) * 10) : [0, 0], hs = P.map((p) => p[2]).sort((a, b) => a - b), h0 = Math.abs(hs[0]) > 30 ? Math.round(hs[hs.length >> 1]) : 0;
  return { points: P.map((p) => [(p[0] - o[0]) * K, (p[1] - o[1]) * K, (p[2] - h0) * K]), shift: [o[0], o[1], h0], count: P.length, order: order.join(', '), size: [E[1] - E[0], N[1] - N[0]], heights: H };
}
