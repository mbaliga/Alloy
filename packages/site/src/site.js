// One site, as Alloy Plan and Alloy Build both read it: where it is, the ground, the plot and its limits, the neighbours, and what meets it at the
// boundary. Metres on the sheet (x right, y up the page), heights above the sheet's 0. Plan owns what is outside the plot line, Build what is
// inside. Every number that came from somewhere says so: { value, low, high, basis, source, date }.
import { utmOf } from './map.js';
import { areaOf, insideOf, surface } from './terrain.js';

export const FORMAT = 'alloy-site', VERSION = 1;
export class SiteError extends Error {}
const fail = (m) => { throw new SiteError(m); };

/** How well heights are known, and what they are good for. A check names the grade it needs and refuses a worse one. */
export const GRADES = {
  A: { label: 'Site survey', vertical: 0.03, tip: 'Levelled or total station, on the ground' },
  B: { label: 'Laser or drone', vertical: 0.2, tip: 'Airborne survey with ground points' },
  C: { label: 'Satellite', vertical: 4, tip: 'Free elevation models. For a catchment, never for a floor level or a drain' },
};
export const NEEDS = { plinth: 'A', drain: 'A', earthwork: 'B', view: 'C', catchment: 'C' };
export const BASIS = ['measured', 'computed', 'published', 'assumed'];
export const LINKS = { road: 'Road', water: 'Water main', sewer: 'Sewer', storm: 'Storm drain', power: 'Power', gas: 'Gas', data: 'Data' };

export const emptySite = (name = 'Site') => ({ format: FORMAT, v: VERSION, name, frame: null, terrain: [], plot: null, neighbours: [], links: [], water: {}, credits: [] });

const num = (v, what) => (Number.isFinite(v) ? v : fail(`${what} must be a number`)), text = (v, n = 200) => (v == null ? '' : String(v).slice(0, n)), xy = (p, what) => (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : fail(`${what} needs [x, y] in metres`)), xyz = (p, what) => { const q = xy(p, what); return [...q, num(p[2], `${what} height`)]; };
function ring(l, what) {
  if (!Array.isArray(l)) fail(`${what} needs an outline`); let p = l.map((q) => xy(q, what)).filter((q, i, a) => !i || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 1e-3); if (p.length > 1 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 1e-3) p.pop(); if (p.length < 3 || Math.abs(areaOf(p)) < 0.01) fail(`${what} encloses no area`);
  const s = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); for (let i = 0; i < p.length; i++) for (let j = i + 2; j < p.length; j++) { if (!i && j === p.length - 1) continue; const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % p.length]]; if (s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0) fail(`${what} crosses itself`); }
  return areaOf(p) < 0 ? { pts: p.reverse(), turned: true } : { pts: p, turned: false };
}
/** A number with where it came from. A bare number becomes an assumed one, so nothing passes for measured by accident. */
export function known(v, what = 'A value') {
  if (v == null) return null; const o = typeof v === 'number' ? { value: v } : v; if (typeof o !== 'object') fail(`${what} must be a number`); const basis = o.basis ?? 'assumed'; if (!BASIS.includes(basis)) fail(`${what}: basis is one of ${BASIS.join(', ')}`);
  const r = { value: num(o.value, what), basis, source: text(o.source), date: text(o.date, 20) }; for (const k of ['low', 'high']) if (o[k] != null) r[k] = num(o[k], `${what}, ${k}`); if (r.low > r.value || r.high < r.value) fail(`${what} lies outside its own range`); return r;
}
const idOf = (o, i, pre, seen) => { let id = text(o.id, 40) || pre + (i + 1); if (!/^[\w-]+$/.test(id)) fail(`"${id}" cannot be an id`); if (seen.has(id)) fail(`Two things on the site are called ${id}`); seen.add(id); return id; };

/** A site from a file or another app, checked and completed, or a SiteError that says what is wrong. Never changes its input. */
export function readSite(s) {
  if (!s || typeof s !== 'object' || s.format !== FORMAT) fail('This is not an Alloy site'); if (!(s.v >= 1 && s.v <= VERSION)) fail('This site was made by a newer Alloy'); const seen = new Set(), out = emptySite(text(s.name, 80) || 'Site'); if (s.id) out.id = text(s.id, 60);
  if (s.frame) { const f = s.frame; out.frame = { epsg: num(f.epsg, 'The grid code'), e: num(f.e, 'Easting'), n: num(f.n, 'Northing'), north: num(f.north ?? 0, 'North'), height: num(f.height ?? 0, 'The height of 0'), datum: text(f.datum, 80), ...(f.accuracy != null ? { accuracy: num(f.accuracy, 'Accuracy') } : {}) }; if (!utmOf(out.frame.epsg)) out.frame.unread = true; else delete out.frame.unread; }
  out.terrain = (s.terrain || []).map((t, i) => { const id = idOf(t, i, 'ground', seen), what = `Ground ${id}`; if (!GRADES[t.grade]) fail(`${what} needs a grade: A, B or C`); return { id, name: text(t.name, 80), grade: t.grade, source: text(t.source), date: text(t.date, 20), licence: text(t.licence), vertical: num(t.vertical ?? GRADES[t.grade].vertical, `${what}, accuracy`), points: (t.points || []).map((p) => xyz(p, what)), breaks: (t.breaks || []).map((l) => l.map((p) => xyz(p, what))).filter((l) => l.length > 1), edge: t.edge ? ring(t.edge, what).pts : null }; });
  if (s.plot) {
    const p = s.plot, r = ring(p.outline, 'The plot'), n = r.pts.length, e = p.limits || {}, sb = e.setbacks; let set = null; if (sb != null) { set = Array.isArray(sb) ? sb.map((v) => num(v, 'A setback')) : Array(n).fill(num(sb, 'The setback')); if (set.length !== n) fail(`The plot has ${n} sides and ${set.length} setbacks`); if (set.some((v) => v < 0)) fail('A setback is 0 or more'); if (r.turned && Array.isArray(sb)) set = [...set.slice(0, -1).reverse(), set.at(-1)]; } // side i runs from corner i to the next
    out.plot = { id: idOf(p, 0, 'plot', seen), name: text(p.name, 80), outline: r.pts, source: text(p.source), limits: { setbacks: set, ...Object.fromEntries(['height', 'coverage', 'far'].map((k) => [k, e[k] == null ? null : num(e[k], `The limit on ${k}`)])), rules: (e.rules || []).map((q) => ({ what: text(q.what, 80), value: q.value ?? null, clause: text(q.clause), date: text(q.date, 20) })) } };
  }
  out.neighbours = (s.neighbours || []).map((b, i) => { const id = idOf(b, i, 'by', seen); return { id, name: text(b.name, 80), outline: ring(b.outline, `Neighbour ${id}`).pts, base: num(b.base ?? 0, `Neighbour ${id}, base`), height: num(b.height, `Neighbour ${id}, height`), source: text(b.source) }; });
  out.links = (s.links || []).map((l, i) => { const id = idOf(l, i, 'link', seen); if (!LINKS[l.kind]) fail(`${id}: a connection is one of ${Object.keys(LINKS).join(', ')}`); return { id, kind: l.kind, at: xy(l.at, id), level: known(l.level, `${id}, level`), size: known(l.size, `${id}, size`), capacity: known(l.capacity, `${id}, capacity`), pressure: known(l.pressure, `${id}, pressure`), source: text(l.source) }; });
  for (const k of ['groundwater', 'flood', 'soakage']) if (s.water?.[k] != null) out.water[k] = known(s.water[k], k); if (s.water?.storm) out.water.storm = { name: text(s.water.storm.name, 80), source: text(s.water.storm.source), minutes: num(s.water.storm.minutes, 'The storm, minutes'), depth: (s.water.storm.depth || []).map((v) => num(v, 'The storm')) };
  out.credits = (s.credits || []).map((c) => text(c)); return out;
}

/** The best ground a site has for a use, or a plain reason why there is none. */
export function groundFor(site, use) {
  const need = NEEDS[use] || fail(`Unknown use "${use}"`), have = site.terrain.filter((t) => t.points.length + t.breaks.flat().length > 2).sort((a, b) => (a.grade < b.grade ? -1 : a.grade > b.grade ? 1 : 0)); if (!have.length) return { ok: false, why: 'This site has no ground yet' };
  const t = have[0]; return t.grade <= need ? { ok: true, terrain: t } : { ok: false, terrain: t, why: `This needs ${GRADES[need].label.toLowerCase()} heights. The ground here is ${GRADES[t.grade].label.toLowerCase()}, good to about ${t.vertical} m` };
}
const kept = new WeakMap(); /** The surface of a terrain, worked out once. */
export const surfaceOf = (t) => { if (!kept.has(t)) kept.set(t, surface(t)); return kept.get(t); };

/** Where one may build: the plot less its setbacks, or null when nothing is left. Sides that vanish let their neighbours meet. */
export function buildable(plot) {
  const s = plot.limits.setbacks || plot.outline.map(() => 0); let L = plot.outline.map((a, i) => { const b = plot.outline[(i + 1) % plot.outline.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; return { u, o: [a[0] - u[1] * s[i], a[1] + u[0] * s[i]] }; });
  for (;;) {
    if (L.length < 3) return null; const c = L.map((q, i) => { const p = L[(i + L.length - 1) % L.length], k = p.u[0] * q.u[1] - p.u[1] * q.u[0]; if (Math.abs(k) < 1e-9) { const d = (p.o[0] - q.o[0]) * q.u[0] + (p.o[1] - q.o[1]) * q.u[1]; return [[q.o[0] + q.u[0] * Math.min(0, d), q.o[1] + q.u[1] * Math.min(0, d)]][0]; } const t = ((q.o[0] - p.o[0]) * q.u[1] - (q.o[1] - p.o[1]) * q.u[0]) / k; return [p.o[0] + p.u[0] * t, p.o[1] + p.u[1] * t]; });
    const len = L.map((q, i) => { const a = c[i], b = c[(i + 1) % c.length]; return (b[0] - a[0]) * q.u[0] + (b[1] - a[1]) * q.u[1]; }), bad = len.indexOf(Math.min(...len)); if (len[bad] > 1e-6) return areaOf(c) > 0.01 && c.every((p) => insideOf(p, plot.outline) || s.every((v) => v === 0) || onEdge(p, plot.outline)) ? c : null; if (len.filter((v) => v <= 1e-6).length === len.length) return null; L = L.filter((_, i) => i !== bad);
  }
}
const onEdge = (p, o) => o.some((a, i) => { const b = o[(i + 1) % o.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l; return t > -1e-6 && t < 1 + 1e-6 && Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l < 1e-6; });
/** What a building uses of its plot, against the limits: [{ what, value, limit, ok }]. `b` = { footprint: [outlines], floor (m²), height (m) }. */
export function measure(plot, b) {
  const A = areaOf(plot.outline), L = plot.limits, cover = b.footprint.reduce((s, o) => s + Math.abs(areaOf(o)), 0) / A, row = (what, value, limit) => ({ what, value, limit, ok: limit == null ? null : value <= limit + 1e-6 }), out = [row('coverage', cover, L.coverage), row('far', b.floor / A, L.far), row('height', b.height, L.height)];
  const may = buildable(plot), over = b.footprint.flat().filter((p) => !may || !(insideOf(p, may) || onEdge(p, may))).length; out.push({ what: 'setbacks', value: over, limit: 0, ok: over === 0 }); return out;
}

/** What Plan sends for one plot: a site cut down to what its designer needs. `reach` metres round the plot come along. */
export function plotBrief(site, reach = 40) {
  if (!site.plot) fail('The site has no plot'); const o = site.plot.outline, x = o.map((p) => p[0]), y = o.map((p) => p[1]), near = ([a, b]) => a > Math.min(...x) - reach && a < Math.max(...x) + reach && b > Math.min(...y) - reach && b < Math.max(...y) + reach;
  return readSite({ ...site, terrain: site.terrain.map((t) => ({ ...t, points: t.points.filter(near), breaks: t.breaks.filter((l) => l.some(near)), edge: null })), neighbours: site.neighbours.filter((n) => n.outline.some(near)), links: site.links.filter((l) => near(l.at)) });
}
/** What Build sends back for one plot. Flow is litres a second leaving the plot at each step of the storm, not only its peak. */
export function readAnswer(a) {
  if (!a || a.format !== 'alloy-plot-answer') fail('This is not a plot answer'); if (a.v !== 1) fail('This plot answer was made by a newer Alloy'); const flow = a.storm?.flow || []; if (flow.length && !(a.storm.step > 0)) fail('The flow needs its time step in minutes');
  return { format: a.format, v: 1, plot: text(a.plot, 40), design: text(a.design, 80), floors: (a.floors || []).map((f) => ({ use: text(f.use, 40), area: num(f.area, 'Floor area') })), masses: (a.masses || []).map((m) => ({ outline: ring(m.outline, 'A mass').pts, base: num(m.base, 'Its base'), height: num(m.height, 'Its height') })), ...Object.fromEntries(['homes', 'people', 'parking', 'roof', 'paved', 'storage', 'recharge', 'demand', 'sewage'].map((k) => [k, known(a[k], k)])), storm: { step: a.storm?.step || 0, flow: flow.map((v) => num(v, 'Flow')) }, ground: a.ground ? { points: (a.ground.points || []).map((p) => xyz(p, 'Ground')), breaks: (a.ground.breaks || []).map((l) => l.map((p) => xyz(p, 'Ground'))) } : null };
}
