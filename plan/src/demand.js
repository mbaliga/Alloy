// Who drives where. Traffic through the area enters and leaves at its edges; traffic from homes and work comes from plots and buildings.
// Every number here is an assumption until the user puts in a count, and is reported as one.
import { CLASSES, kindOf } from './osm.js';
import { nearest, centroid, bounds, apart } from './geo.js';
import { placeable } from './network.js';

/** Vehicle trips in the busiest hour where nearly everyone drives. Starting guesses; `drive` brings them down to the place. */
export const RATES = { home: 0.45, job: 0.22, shop: 2.2 }; // per home, per job, per 100 m² of shop floor
export const PEAKS = { am: { label: 'Morning peak', homeOut: 0.8, workIn: 0.86 }, pm: { label: 'Evening peak', homeOut: 0.36, workIn: 0.18 } };

/** "evening": which busy hour a count is of, in words. */
export const hourOf = (peak) => (peak === 'am' ? 'morning' : 'evening');

/** Vehicle trips an hour made and drawn by some homes, jobs and shop floor. */
export function tripsOf({ homes = 0, jobs = 0, shop = 0 }, peak = 'pm', drive = 1) { const K = PEAKS[peak] || PEAKS.pm, hv = homes * RATES.home * drive, jv = jobs * RATES.job * drive, sv = (shop / 100) * RATES.shop * drive; return { out: hv * K.homeOut + jv * (1 - K.workIn) + sv / 2, in: hv * (1 - K.homeOut) + jv * K.workIn + sv / 2 }; }

/** Edge traffic for each way in and out as it is now: a count if the user gave one, else a figure for the class of road. The traffic level is put on in buildDemand, on all trips alike. */
export function gateFlows(net, traffic = {}) {
  const out = [];
  for (const j of net.gates) {
    const i = j.outs.find((l) => l.canStart), o = j.ins.find((l) => l.canEnd); if (!i && !o) continue;
    const l = i || o, C = CLASSES[l.cls], base = C.flow * Math.min(1.6, l.lanes / C.lanes), key = j.key, set = traffic.gates?.[key];
    out.push({ key, name: l.name || kindOf(l), x: j.x, y: j.y, inLink: i ? i.i : -1, outLink: o ? o.i : -1, in: i ? (set?.in ?? base) : 0, out: o ? (set?.out ?? base) : 0, guessIn: i ? base : 0, guessOut: o ? base : 0, counted: !!set && (!i || set.in != null) && (!o || set.out != null), part: !!set, countedIn: !!i && set?.in != null, countedOut: !!o && set?.out != null, road: l.road, cls: l.cls });
  }
  return out;
}

/**
 * The same traffic for every option. Closing or narrowing a street does not make its drivers disappear, and a wider one does not make new
 * ones: what comes to a way in that an option takes away goes to the ways in that are left, most to the nearest and busiest. A way in that
 * is new draws its share from the others. `ref` is gateFlows() of today. Returns what has no way in, or no way out, to go to any more: [{ g, in, out }].
 * A gate also gets movedIn and movedOut: what of its traffic comes in, or goes out, by another street today.
 */
export function carryOver(ref, gates) {
  const R = new Map(ref.map((g) => [g.key, g])), stray = new Map();
  for (const [k, link] of [['in', 'inLink'], ['out', 'outLink']]) {
    const guess = new Map(gates.map((g) => [g, g[k]])), able = gates.filter((g) => g[link] >= 0), total = ref.reduce((a, g) => a + g[k], 0), had = (g) => { const r = R.get(g.key); return r && r[link] >= 0; };
    let fresh = 0, by = k === 'in' ? 'movedIn' : 'movedOut'; for (const g of able) if (had(g)) g[k] = R.get(g.key)[k]; else { fresh += g[k]; g[by] = g[k]; }
    if (fresh > 0) { const open = able.filter((g) => had(g) && !g[k === 'in' ? 'countedIn' : 'countedOut']), sum = open.reduce((a, g) => a + g[k], 0), f = sum > 0 ? Math.max(0.2, 1 - fresh / sum) : 1; for (const g of open) g[k] *= f; }
    for (const r of ref) {
      if (!(r[k] > 0) || r[link] < 0 || able.some((g) => g.key === r.key)) continue;
      const w = able.map((g) => (guess.get(g) + 1) * Math.exp(-Math.hypot(g.x - r.x, g.y - r.y) / 400)), sw = w.reduce((a, b) => a + b, 0); if (!sw) { if (!stray.has(r.key)) stray.set(r.key, { g: r, in: 0, out: 0 }); stray.get(r.key)[k] = r[k]; continue; }
      const move = r[k] * (fresh > 0 ? Math.max(0, Math.min(1, (total - able.reduce((a, g) => a + g[k], 0)) / Math.max(1, r[k]))) : 1); able.forEach((g, i) => { const m = (move * w[i]) / sw; g[k] += m; g.moved = (g.moved || 0) + m; g[by] = (g[by] || 0) + m; });
    }
  }
  return [...stray.values()];
}

/** The nearest link a trip can start or end on, from a point or from the edge of a plot: { d, link, s }, or null with none within `max` metres. */
export function nearestLink(net, x, y, want = 'canStart', max = 250, ring = null) {
  let best = null; const B = ring ? bounds(ring) : [x, y, x, y];
  for (const l of net.links) {
    if (!l[want] || !l.core || !placeable(l)) continue; const c = (l.bb = l.bb || bounds(l.pts)), far = Math.max(c[0] - B[2], B[0] - c[2], c[1] - B[3], B[1] - c[3]); if (far > (best ? best.d : max)) continue;
    const q = nearest(l.pts, x, y), d = ring ? apart(ring, l.pts) : q; if (!(d.d < max) || (best && d.d >= best.d - 1e-6)) continue;
    best = { d: d.d, link: l.i, s: Math.max(8, Math.min(l.len - 5, !ring || nearest([...ring, ring[0]], q.x, q.y).d < d.d + 15 ? q.s : d.s)) }; // the gate is in the middle of the side along the street
  }
  return best;
}

const keyOf = (e) => (e.kind === 'gate' ? e.g.key : e.key || `${Math.round(e.x)},${Math.round(e.y)}`);
/**
 * What is guessed is stretched so that as many trips set out as arrive, and what is counted is left alone. One factor for all guessed
 * starts and one for all guessed ends, as close to no change as the counts allow (least information added); with no count, starts stay as guessed.
 */
function evenOut(gates, gen) {
  let co = 0, go = 0, cd = 0, gd = 0; for (const g of gates) { if (g.countedIn) co += g.in; else go += g.in; if (g.countedOut) cd += g.out; else gd += g.out; } for (const p of gen) { go += Math.max(0, p.out); gd += Math.max(0, p.in); }
  if (!gates.some((g) => g.countedIn || g.countedOut)) return { a: 1, b: gd > 0 ? go / gd : 1 }; if (!(go > 0)) return { a: 1, b: gd > 0 ? Math.max(0, (co - cd) / gd) : 1 }; if (!(gd > 0)) return { a: Math.max(0, (cd - co) / go), b: 1 };
  const base = (k) => gates.reduce((s, g) => s + (g[k] || 0), 0) + gen.reduce((s, p) => s + Math.max(0, k === 'guessIn' ? p.out : p.in), 0), r = base('guessIn') / (base('guessOut') || 1), x = (cd - co + Math.sqrt((co - cd) ** 2 + 4 * go * gd * r)) / (2 * go); return { a: x, b: r / (x || 1) };
}
/** Trips between every start and every end, so that rows and columns come to what is asked (Furness). Rows are met exactly, columns as near as the streets allow. */
function furness(W, rows, cols) {
  const T = W.map((r) => Float64Array.from(r)), n = cols.length, sum = () => { const c = new Float64Array(n); for (const r of T) for (let k = 0; k < n; k++) c[k] += r[k]; return c; }, fill = () => T.forEach((r, i) => { let s = 0; for (const v of r) s += v; const f = s > 0 ? rows[i] / s : 0; for (let k = 0; k < n; k++) r[k] *= f; });
  T.forEach((r) => { for (let k = 0; k < n; k++) r[k] *= cols[k]; }); fill(); for (let t = 0; t < 60; t++) { const c = sum(); let off = 0; for (let k = 0; k < n; k++) if (c[k] > 0) off = Math.max(off, Math.abs(c[k] - cols[k]) / Math.max(1, cols[k])); if (off < 0.002) break; for (const r of T) for (let k = 0; k < n; k++) if (c[k] > 0) r[k] *= cols[k] / c[k]; fill(); }
  return T;
}
/** Where trips start and end on these streets: every way in and out, then the places. A place that no street is near enough to has nowhere to start from. */
function endsOn(net, gates, gen, ka, kb) {
  const other = (q) => { const t = net.links[q.link].twin; if (t < 0) return [q]; const l = net.links[t]; return [q, { link: t, s: Math.max(8, Math.min(l.len - 5, l.len - q.s)) }]; }, local = new Map(), known = (net.spots = net.spots || new Map()), at = (p, want) => { const k = `${want} ${p.ring || `${p.x},${p.y}`}`; if (!known.has(k)) known.set(k, nearestLink(net, p.x, p.y, want, 250, p.ring)); return known.get(k); }, or = (l, p) => { if (net.links[l[0].link].loop) return l; const q = at(p, 'loop'); return q && !l.some((e) => e.link === q.link) ? [...l, ...other(q)] : l; }; // the same spot on the other side of the street, and as a last way out the nearest street that leads everywhere
  for (const p of gen) {
    if (!(p.out > 0 || p.in > 0)) continue; const a = at(p, 'canStart'), b = at(p, 'canEnd'), on = a && b, id = p.key || (on ? a.link + ':' + b.link + ':' + Math.round(a.s / 40) : `${Math.round(p.x)},${Math.round(p.y)}`), e = local.get(id);
    if (e) { e.out += p.out * ka; e.in += p.in * kb; } else local.set(id, { kind: 'local', id, x: p.x, y: p.y, out: p.out * ka, in: p.in * kb, from: on ? or(other(a), p) : [], to: on ? or(other(b), p) : [], name: p.name || '', key: p.key });
  }
  return [...gates.map((g) => ({ kind: 'gate', id: 'gate:' + g.key, g, x: g.x, y: g.y, out: g.in, in: g.out, from: g.inLink < 0 ? [] : [{ link: g.inLink, s: 0 }], to: g.outLink < 0 ? [] : [{ link: g.outLink, s: Infinity }], name: g.name })), ...local.values()];
}
/** How one gets from e to f: from this side of the street, or else from the other, or from the next one. Null when no street leads there. */
const way = (net, e, f) => { for (const p of e.from) for (const q of f.to) if (p.link === q.link ? q.s > p.s + 20 : net.reach(p.link)[q.link]) return [p, q]; return null; };
/**
 * gen: [{ x, y, ring, out, in, name }] vehicles per hour made and drawn by places inside the area; a plot gives its ring, so that it is reached from its edge.
 * today: { net, gen } of today, when net is an option's, so that both get the same traffic: who goes where is settled on today's streets, and a trip
 * that an option leaves no way for is left out and counted, never turned into a shorter one next door.
 * Every trip is then taken times traffic.level, counted or not. A gate also has ownIn and ownOut: what comes and goes there today, before
 * the level and before an option moves traffic about, which is what a count is; and goesIn and goesOut: what the trips come to there.
 * Returns { origins, total, through, gates, lost, joins, fit } for the simulation. lost: trips that no street can take, { out, in, cut, places: [{ key, name, out, in }] }:
 * out and in from and to places that lead nowhere at all, cut those with both ends on the map and no way between them any more. joins: the option
 * links parts of the map that had no way to each other; nobody is added for that. moved: trips that come in or go out by another street than today, each
 * counted once; how they get there is not on this map. fit: the share of the counted turns that the tuned drivers meet, or null with no tuning, and tuned: at
 * how many junctions. known: the share of the trips that rests on a count. elsewhere: the other peak, when that is the one that was counted.
 */
export function buildDemand(net, traffic = {}, gen = [], today = null) {
  const gates = gateFlows(net, traffic), ref = today ? gateFlows(today.net, traffic) : null, level = traffic.level ?? 1, { a: ka, b: kb } = evenOut(ref || gates, today?.gen || gen);
  for (const g of [...gates, ...(ref || [])]) { if (!g.countedIn) g.in *= ka; if (!g.countedOut) g.out *= kb; } for (const g of gates) { const q = ref?.find((r) => r.key === g.key) || g; g.ownIn = q.in; g.ownOut = q.out; } const stray = ref ? carryOver(ref, gates) : [];
  const lost = { out: 0, in: 0, cut: 0, places: [] }, note = (e, out, into) => { const key = e.kind === 'gate' ? e.id : e.key, q = lost.places.find((x) => x.key === key); if (q) { q.out += out; q.in += into; } else lost.places.push({ key, name: e.name, out, in: into }); }, miss = (e, out, into) => { if (!(out > 0.05 || into > 0.05)) return; lost.out += out; lost.in += into; note(e, out, into); };
  const ends = [...endsOn(net, gates, gen, ka, kb), ...stray.map(({ g, in: into, out }) => ({ kind: 'gate', id: 'gate:' + g.key, g, x: g.x, y: g.y, out: into, in: out, from: [], to: [], name: g.name }))], was = today && new Map(endsOn(today.net, ref, gen, ka, kb).map((e) => [e.id, e])), had = (e, k) => { const q = was?.get(e.id); return q?.[k].length ? q : null; }, starts = [], stops = [];
  for (const e of ends) { if (e.out > 0) { if (e.from.length || had(e, 'from')) starts.push(e); else miss(e, e.out / (e.kind === 'gate' ? 1 : ka), 0); } if (e.in > 0) { if (e.to.length || had(e, 'to')) stops.push(e); else miss(e, 0, e.in / (e.kind === 'gate' ? 1 : kb)); } }
  let fresh = 0; const draw = stops.reduce((s, f) => s + f.in, 0) || 1, pairs = starts.map((e) => { const e0 = had(e, 'from'); return stops.map((f) => {
    if (f.id === e.id || (e.kind === 'gate' && f.kind === 'gate' && e.g.road === f.g.road && Math.hypot(e.x - f.x, e.y - f.y) < 120)) return null; const f0 = e0 && had(f, 'to'), w = way(net, e, f); if (!(f0 ? way(today.net, e0, f0) : w)) { if (w) fresh += (e.out * f.in) / draw; return null; }
    const d = Math.hypot(e.x - f.x, e.y - f.y); let k = 1; if (e.kind === 'gate' && f.kind === 'gate') { k = Math.min(1, d / 400); if (e.g.cls === f.g.cls) k *= 1.6; if (e.g.name && e.g.name === f.g.name) k *= 2.5; } else k = Math.exp(-d / 2500) * (e.kind === 'local' && f.kind === 'local' ? 0.5 : 1); return { w, k };
  }); });
  const able = pairs.map((r) => r.some((q) => q?.k > 0)), met = stops.map((_, k) => pairs.some((r) => r[k]?.k > 0)); starts.forEach((e, i) => { if (!able[i]) miss(e, e.out, 0); }); stops.forEach((f, k) => { if (!met[k]) miss(f, 0, f.in); });
  const rows = starts.map((e, i) => (able[i] ? e.out : 0)), all = rows.reduce((a, b) => a + b, 0), wanted = stops.reduce((s, f, k) => s + (met[k] ? f.in : 0), 0), T = furness(pairs.map((r) => r.map((q) => q?.k || 0)), rows, stops.map((f, k) => (met[k] && wanted > 0 ? (f.in * all) / wanted : 0)));
  const origins = []; let total = 0, through = 0;
  starts.forEach((e, i) => {
    const by = new Map(); stops.forEach((f, k) => { const v = T[i][k]; if (!(v > 1e-9)) return; const { w } = pairs[i][k]; if (!w) { lost.cut += v; note(e, v, 0); note(f, 0, v); return; } const [p, q] = w, l = by.get(p); (l || by.set(p, []).get(p)).push({ key: keyOf(f), link: q.link, s: q.s, w: v, gate: f.kind === 'gate' }); total += v; if (e.kind === 'gate' && f.kind === 'gate') through += v; });
    for (const [p, to] of by) origins.push({ key: keyOf(e) + '~'.repeat(e.from.indexOf(p)), gate: e.kind === 'gate', counted: !!e.g?.countedIn, link: p.link, s: p.s, rate: to.reduce((s, t) => s + t.w, 0), name: e.name, to });
  });
  if (traffic.fit) { const { more, cut } = fitted(net, traffic.fit, origins, gates, today?.net); total += more; through += more; lost.cut += cut; }
  const G = new Map(gates.map((g) => [g.key, g])), { moved, known } = tally(origins, G); for (const g of gates) g.goesIn = g.goesOut = 0; for (const o of origins) { if (o.gate) G.get(o.key).goesIn += o.rate; const sw = o.to.reduce((s, t) => s + t.w, 0); for (const t of o.to) if (t.gate && sw > 0) G.get(t.key).goesOut += (o.rate * t.w) / sw; }
  const joins = fresh > 0.01 * all; if (level !== 1) { for (const o of origins) o.rate *= level; for (const g of gates) for (const k of ['in', 'out', 'moved', 'now', 'goesIn', 'goesOut']) if (g[k] != null) g[k] *= level; total *= level; through *= level; for (const k of ['out', 'in', 'cut']) lost[k] *= level; for (const q of lost.places) { q.out *= level; q.in *= level; } }
  const { fit, other } = traffic; return { origins, total, through, gates, lost, joins, moved: moved * level, fit: fit ? fit.report?.share ?? 1 : null, tuned: fit ? (fit.ats || [fit.at]).length : 0, known, elsewhere: other && (other.fit || Object.keys(other.gates).length) ? other.peak : null };
}
/** Trips that changed the street they come in or go out by, and the share that rests on a count: made for a counted turn, or through a way in or out that was counted. */
function tally(origins, G) {
  const part = (v, of) => (of > 0 ? Math.min(1, (v || 0) / of) : 0); let moved = 0, sure = 0, all = 0; for (const o of origins) { const g = o.gate ? G.get(o.key) : null, a = g ? part(g.movedIn, g.in) : 0, sw = o.to.reduce((s, t) => s + t.w, 0); if (!(sw > 0)) continue; for (const t of o.to) { const v = (o.rate * t.w) / sw, e = t.gate ? G.get(t.key) : null; all += v; moved += v * (t.turn ? +t.away : 1 - (1 - a) * (1 - (e ? part(e.movedOut, e.out) : 0))); if (t.turn || o.counted || e?.countedOut) sure += v; } }
  return { moved, known: all > 0 ? sure / all : 0 };
}
/** The share of the trips that rests on a count, in words: "17 %". */
export const knownText = (d) => (d.known < 0.01 ? 'under 1 %' : `${Math.floor(d.known * 100)} %`);
/** Trips an hour that no street takes, in all. */
export const leftOut = (d) => d.lost.out + d.lost.in + d.lost.cut;
/** Where a count cannot be met by the trips there are: { asked, goes } for 'In' or 'Out' of a gate, or null. */
export function gapAt(g, k) { const asked = k === 'In' ? g.in : g.out, goes = g['goes' + k]; return g['counted' + k] && g.now == null && Math.abs(asked - goes) > Math.max(10, 0.05 * asked) ? { asked, goes } : null; }

/**
 * Tuned to a count (tune.js): the guessed trips through that junction come out and the counted ones go in, each told to pass the two
 * streets of its turn on its way. Where an option has closed one of them the trip still runs, by the best way that is left; with none left it
 * is left out. Returns { more: trips added, cut: trips left out }.
 */
function fitted(net, fit, origins, gates, today) {
  let more = 0, cut = 0; const by = new Map(origins.map((o) => [o.key, o]));
  for (const o of origins) { const c = fit.cut[o.key]; if (!c) continue; const sw = o.to.reduce((s, t) => s + t.w, 0), was = o.rate; for (const t of o.to) t.w *= c[t.key] ?? 1; o.rate *= o.to.reduce((s, t) => s + t.w, 0) / sw; more -= was - o.rate; }
  const old = today ? new Map(today.gates.map((j) => [j.key, j])) : null, gate = (key, link) => { const g = gates.find((q) => q.key === key && q[link] >= 0); if (g) return g; const p = old?.get(key); if (!p) return null; let best = null; for (const q of gates) if (q[link] >= 0) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (!best || d < best.d) best = { d, q }; } return best?.q; };
  const on = (l, road) => l.road === road || l.alias?.includes(road), node = (l, first) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return (m[2] === '>') === first ? m[1] : m[3]; }, find = (w, first, t) => { let best = net.links.find((l) => l.id === w.id); if (best) return best; let bd = 60; for (const l of net.links) if (on(l, w.road) && node(l, first) === w.node) { const p = l.pts[first ? l.pts.length - 1 : 0], d = Math.hypot(p[0] - t.x, p[1] - t.y); if (d < bd) { bd = d; best = l; } } return best; }; // the piece of that street that reaches the junction
  for (const t of fit.turns) {
    const a = find(t.from, true, t), b = find(t.to, false, t), stops = a && b ? [a.i, b.i] : null;
    for (const [ok, dk, share] of t.ways) {
      const o = gate(ok, 'inLink'), d = gate(dk, 'outLink'), rate = t.rate * share; if (!(rate > 0) || o === d) continue; if (today && (!o || !d || ![o.inLink, ...(stops || []), d.outLink].every((l, i, L) => !i || l === L[i - 1] || net.reach(L[i - 1])[l]))) { cut += rate; continue; } if (!o || !d) continue;
      let q = by.get(o.key); if (!q) { q = { key: o.key, gate: true, counted: o.counted, link: o.inLink, s: 0, rate: 0, name: o.name, to: [] }; by.set(o.key, q); origins.push(q); }
      const sw = q.to.reduce((s, x) => s + x.w, 0); if (q.rate > 0 && sw > 0) for (const x of q.to) x.w *= q.rate / sw; q.to.push({ key: d.key, link: d.outLink, s: Infinity, w: rate, gate: true, stops, turn: true, away: o.key !== ok || d.key !== dk }); q.rate += rate; more += rate;
    }
  }
  for (const g of gates) { const q = by.get(g.key); if (q) g.now = q.rate; } return { more, cut };
}
