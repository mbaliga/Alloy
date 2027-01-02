// One place that turns a plan into something measurable: network, demand, runs and the comparison of options. No page code, so it runs
// in the worker, in tests and on a command line alike.
import { buildNetwork, CHECKED } from './network.js';
import { buildDemand, leftOut, hourOf, knownText } from './demand.js';
import { Sim } from './sim.js';
import { resolve, optionOf, netOpts } from './doc.js';
import { plotFacts } from './zoning.js';
import { blocks, livingIn, driveOf } from './people.js';
import { countOnce } from './land.js';
import { lineLength, cumLength, along, nearest } from './geo.js';
import { streetKeys } from './street.js';
import { FIT } from './count.js';

const TODAY = new WeakMap(); // today's network, kept while the same map is open: every option gets today's traffic
export function setUp(project, id = project.active, view = resolve(project, id)) {
  const make = (v) => buildNetwork(v.roads, netOpts(v)), net = make(view);
  let today = null; if (id !== 'today') { const k = JSON.stringify([view.left, view.phasing, project.counts, optionOf(project, 'today').ops]), was = TODAY.get(project.base); today = was?.k === k ? was.net : make(resolve(project, 'today')); TODAY.set(project.base, { k, net: today }); }
  const peak = project.traffic.peak, drive = driveOf(project), facts = countOnce(view.plots.map((p) => [p, plotFacts(p, peak, drive)])), homes = (which, list) => (project.blocks?.[which] || blocks(project.base, list, peak)).map((b) => ({ ...b, out: b.out * drive, in: b.in * drive })), here = homes(id, view.buildings);
  const demand = buildDemand(net, project.traffic, [...facts.map(([p, f]) => ({ key: 'plot:' + p.id, x: f.x, y: f.y, ring: p.ring, out: f.out, in: f.in, name: p.name })), ...here], today && { net: today, gen: homes('today', project.base.buildings) }), living = livingIn(view.buildings); for (const [, f] of facts) for (const k in living) living[k] += f[k];
  return { view, net, facts, demand, living };
}
/** The plan with only what the drivers need, to hand to a worker: the trips of the buildings stay, their outlines do not. */
export function lighten(p) { return { ...p, blocks: Object.fromEntries(p.options.map((o) => [o.id, blocks(p.base, resolve(p, o.id).buildings, p.traffic.peak)])), base: { ...p.base, ground: null, buildings: [], walks: [], areas: [], places: [] } }; }
/** Vehicles an hour on each street of the map, both ways together. A street cut into pieces by its junctions gets the mean over its length. */
export function streetFlows(net, links) {
  const S = new Map(); net.links.forEach((l, i) => { for (const id of new Set([l.road, ...(l.alias || [])])) { let e = S.get(id); if (!e) S.set(id, e = { '>': [0, 0], '<': [0, 0] }); const d = e[l.id.includes('>') ? '>' : '<']; d[0] += links[i].flow * l.len; d[1] += l.len; } });
  return Object.fromEntries([...S].map(([id, e]) => [id, ['>', '<'].reduce((a, k) => a + (e[k][1] ? e[k][0] / e[k][1] : 0), 0)]));
}
/**
 * The length each piece of one street stands for, by id. A divided road is drawn as two one-way lines side by side: where they run together
 * each stands for half the street, so that the flow on the street is the two carriageways added up and not the mean of them.
 */
export function carries(pieces) {
  const one = pieces.filter((r) => !r.ring && !r.round && (r.half || (r.f === 0) !== (r.b === 0))).map((r) => { const pts = r.f === 0 ? [...r.pts].reverse() : r.pts; return { r, pts, c: cumLength(pts) }; });
  return new Map(pieces.map((r) => {
    const L = lineLength(r.pts), me = one.find((q) => q.r === r); if (!me || one.length < 2) return [r.id, L]; let n = 0, with2 = 0;
    for (let s = Math.min(5, L / 2); s < L; s += 10) { n++; const p = along(me.pts, me.c, s); if (one.some((q) => { if (q === me) return false; const h = nearest(q.pts, p.x, p.y); if (h.d > 45) return false; const e = along(q.pts, q.c, h.s), dx = h.x - p.x, dy = h.y - p.y, k = e.ux * p.ux + e.uy * p.uy; return (k < -0.7 || (k > 0.7 && me.r.half?.of.includes(q.r.id))) && Math.abs(dx * p.ux + dy * p.uy) < 12; })) with2++; } // the other side: near, straight across, the other way, unless an option has turned it round
    return [r.id, L * (1 - (n ? with2 / n : 0) / 2)];
  }));
}
/** Vehicles an hour on one street, both ways together. pieces: [{ id, pts, f, b }], flow(id): vehicles an hour on that piece. */
export function streetMean(pieces, flow, span = carries(pieces)) { const S = pieces.reduce((a, r) => a + span.get(r.id), 0); return S > 0 ? pieces.reduce((a, r) => a + flow(r.id) * lineLength(r.pts), 0) / S : 0; }
/** A repeatable run: `warm` seconds to fill the streets, then `minutes` measured. */
export function runOnce(project, id, { seed = 1, minutes = 30, warm = 600, onProgress } = {}) {
  const { net, demand } = setUp(project, id), s = new Sim(net, demand, project.drivers, { seed, warm }), total = warm + minutes * 60;
  s.run(total, 240, onProgress ? (q) => onProgress(q.t / total) : null); const r = s.result(); return { ...r, streets: streetFlows(net, r.links), served: r.asked ? Math.min(100, (100 * r.arrived) / r.asked) : 100, demand: demand.total, through: demand.through, left: leftOut(demand), moved: demand.moved, joins: demand.joins };
}
/** The measures options are compared on. better: which way is good. */
/** MOVED: the share of trips that come and go by other streets from which it is said, FAR: and from which the time they seem to save counts as no gain, since their way round is outside the map. */
export const LOCKED = 0.01, LEFT = 0.01, MOVED = 0.02, FAR = 0.05, STUCK = 'Vehicles that stood still for four minutes with nothing but the traffic itself in their way. Plan takes them off the road, or nothing behind them would move again. On a real street they would still be there, so an option with many of them does not work as drawn.';
export const MEASURES = {
  door: { label: 'Time per trip', unit: 's', better: -1, d: 0, tip: 'From wanting to leave to arriving, detours and waiting to get into the area included. Trips that arrived in the measured time.' },
  delayKm: { label: 'Time lost per km', unit: 's', better: -1, d: 0, tip: 'Seconds lost for every kilometre driven, against driving at one’s own free speed. Waiting to get into the area counts.' },
  speed: { label: 'Average speed', unit: 'km/h', better: 1, d: 1, tip: 'All distance driven over all time spent driving, stops included.' },
  served: { label: 'Trips that get through', unit: '%', better: 1, d: 0, tip: 'Trips that arrived against trips that set out in the measured time. Well under 100 % means queues are growing: the streets are full.' },
  stopsKm: { label: 'Stops per km', unit: '', better: -1, d: 1, tip: 'How often a vehicle has to stop.' },
  km: { label: 'Distance driven an hour', unit: 'km', better: -1, d: 0, tip: 'All vehicles together. Detours and new traffic push it up.' },
};
const TQ = [0, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13];
export function stats(a) { const n = a.length, m = a.reduce((s, x) => s + x, 0) / (n || 1), sd = n > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1)) : 0; return { mean: m, ci: n > 1 ? ((TQ[Math.min(15, n - 1)] || 2) * sd) / Math.sqrt(n) : Infinity, n }; }
/**
 * runs: { optionId: [result for seed 1, seed 2, ...] }. The same seeds give the same drivers in each option, so the difference is taken
 * run by run, and it only counts as a difference when the 95 % range leaves out zero.
 */
export function compare(runs, ref = 'today') {
  const out = {}; const R = runs[ref] || [];
  for (const id in runs) {
    out[id] = {};
    for (const k in MEASURES) {
      const a = runs[id].map((r) => r[k]), s = stats(a), o = (out[id][k] = { ...s });
      if (id !== ref && R.length) { const n = Math.min(a.length, R.length), d = stats(a.slice(0, n).map((x, i) => x - R[i][k])), base = stats(R.map((r) => r[k])).mean; o.diff = d.mean; o.diffCi = d.ci; o.pct = base ? d.mean / base : 0; o.verdict = n < 3 ? 'too few runs' : Math.abs(d.mean) <= d.ci || Math.abs(o.pct) < 0.01 ? 'no clear change' : Math.sign(d.mean) === MEASURES[k].better ? 'better' : 'worse'; }
    }
    out[id].full = runs[id].some((r) => r.arrived < 0.85 * r.asked); const n = runs[id].length || 1, stuck = runs[id].reduce((s, r) => s + (r.gaveUp || 0), 0) / n, set = runs[id].reduce((s, r) => s + (r.asked || 0) * (r.hours || 0), 0) / n;
    out[id].stuck = stuck; out[id].locked = stuck > 0 && stuck > LOCKED * set; out[id].left = runs[id].reduce((s, r) => s + (r.left || 0), 0) / n; out[id].joins = runs[id].some((r) => r.joins); out[id].moved = runs[id].reduce((s, r) => s + (r.moved || 0), 0) / n; out[id].nobody = runs[id].length > 0 && runs[id].every((r) => r.arrived === 0); out[id].empty = runs[id].length > 0 && runs[id].every((r) => r.demand === 0 && !r.left);
  }
  // trips an option leaves no way for are in none of its means, so what is left can look quicker than it is
  for (const id in out) { const all = runs[id].reduce((s, r) => s + (r.demand || 0) + (r.left || 0), 0) / (runs[id].length || 1); out[id].cut = id === ref ? 0 : Math.max(0, out[id].left - (out[ref]?.left || 0)); out[id].short = out[id].cut > LEFT * all; out[id].away = id !== ref && out[id].moved > MOVED * all; out[id].far = id !== ref && out[id].moved > FAR * all; if (id !== ref && R.length && (out[id].short || out[id].nobody)) for (const k in MEASURES) if (out[id].nobody ? out[id][k].verdict !== 'too few runs' : /^(better|no clear change)$/.test(out[id][k].verdict)) out[id][k].verdict = out[id].short ? 'trips left out' : 'nobody arrived'; }
  // where traffic locks up, the few trips that do arrive say nothing about the rest: nothing there may read as better
  for (const id in out) if (out[id].locked || out[ref]?.locked) for (const k in MEASURES) if (out[id].locked ? out[id][k].verdict === 'better' || out[id][k].verdict === 'no clear change' : k !== 'served' && out[id][k].verdict === 'worse') out[id][k].verdict = out[id].locked ? 'traffic locks up' : 'today locks up'; // fewer that get through than today is worse all the same
  // fewer kilometres are no gain where they are the kilometres of trips that no longer arrive
  for (const id in out) if (id !== ref && R.length && out[id].km.verdict === 'better' && (out[id].served.verdict === 'worse' || out[id].served.pct <= -0.01)) out[id].km.verdict = 'fewer trips get through';
  // where the streets are full, only the lucky trips arrive: the ones still waiting are in no mean, so a shorter time is no gain unless more get through
  for (const id in out) if (id !== ref && (out[id].full || out[ref]?.full)) for (const k of ['door', 'speed']) if (out[id][k].verdict === 'better' && out[id].served.verdict !== 'better') out[id][k].verdict = 'streets are full';
  // what comes and goes by other streets may drive further outside the map than it saves on it
  for (const id in out) if (out[id].far) for (const k in MEASURES) if (k !== 'served' && out[id][k].verdict === 'better') out[id][k].verdict = 'way round not counted';
  return out;
}
/**
 * Which streets an option brings traffic to and takes it from. Pieces with one name that hang together are one street. roads: the streets of today and of the
 * option (view.source). As in compare(), the difference is taken run by run and has to stand clear of the noise.
 * wasCi, nowCi and ci are the 95 % ranges of was, now and diff.
 * Returns [{ key, name, cls, ids, was, wasCi, now, nowCi, diff, ci, verdict: 'more' | 'less' | '' }], the largest change first.
 */
export function streetShift(runs, id, roads, ref = 'today') {
  const R = runs[ref] || [], A = runs[id] || [], n = Math.min(R.length, A.length), G = new Map(); if (!n) return []; const all = [...new Map([...roads].reverse().map((r) => [r.id, r])).values()].reverse(), keys = streetKeys(all);
  for (const r of all) { if (r.ring) continue; const key = keys.get(r.id); let g = G.get(key); if (!g) G.set(key, g = { key, name: r.name || '', cls: r.cls, ...(r.slip ? { slip: true } : {}), ids: [], pieces: [], fresh: true }); g.ids.push(r.id); g.pieces.push(r); if (!r.added) g.fresh = false; }
  return [...G.values()].map(({ pieces, ...g }) => { const span = carries(pieces), mean = (run) => streetMean(pieces, (id) => run.streets?.[id] || 0, span), a = R.slice(0, n).map(mean), b = A.slice(0, n).map(mean), d = stats(b.map((v, i) => v - a[i])), { mean: was, ci: wasCi } = stats(a), { mean: now, ci: nowCi } = stats(b); return { ...g, was, wasCi, now, nowCi, diff: d.mean, ci: d.ci, verdict: n < 3 || Math.abs(d.mean) <= d.ci || Math.abs(d.mean) < Math.max(10, 0.05 * was) ? '' : d.mean > 0 ? 'more' : 'less' }; }).sort((p, q) => Math.abs(q.diff) - Math.abs(p.diff));
}
/** Green times shared out by the traffic each approach had (Webster 1958): cycle = (1.5 L + 5) / (1 − Y). */
export function webster(j, flows, { sat = 1730 } = {}) {
  const lost = (j.plan.amber + j.plan.red) * j.plan.phases.length, y = j.plan.phases.map((p) => Math.max(0.03, ...p.links.map((i) => flows[i].flow / (sat * flows[i].lanes)))), Y = y.reduce((a, b) => a + b, 0);
  const cycle = Y >= 0.92 ? 150 : Math.max(40, Math.min(150, Math.round((1.5 * lost + 5) / (1 - Y)))), g = cycle - lost; return { cycle, green: y.map((v) => Math.max(7, Math.round((g * v) / Y))), load: Y };
}

/** All that the running drivers depend on. While it stays the same they drive on: a lock, a name, a footpath, a survey or a note is no reason to clear the streets. */
const unnamed = (ops) => ops.filter((o) => o.op !== 'set_street' || Object.keys(o.set).some((k) => !/^(name|foot|cycle|park)$/.test(k)));
export const driveKey = (p, { view: v, facts, net, living }) => JSON.stringify([v.roads.map(({ name, two, half, _c, foot, cycle, park, ...r }) => r), v.signals, v.signs, v.turns, v.blocks, v.control, v.left, v.phasing, v.box, net.junctions.map((j) => j.main?.id), facts.map(([q, f]) => [q.ring, f.out, f.in]), v.buildings.length, living, p.traffic, p.drivers, p.counts || {}, unnamed(optionOf(p, 'today').ops)], (k, q) => (k === 'name' ? undefined : q));
/** Keeps the network and trips that are being driven and gives them the names of the new ones. */
export function driveOn(was, next) {
  was.net.links.forEach((l, i) => { l.name = next.net.links[i].name; });
  was.net.junctions.forEach((j, i) => { const q = next.net.junctions[i]; j.signs = q.signs; for (const g of [...(j.streets || []), ...(j.main ? [j.main] : [])]) g.name = (q.streets || []).find((s) => s.id === g.id)?.name ?? g.name; });
  was.demand.gates.forEach((g, i) => { g.name = next.demand.gates[i].name; }); return { ...next, net: was.net, demand: was.demand };
}
/** What the runs depend on besides the steps of an option. A comparison made under another key is about another plan. */
export const planKey = (p, minutes) => JSON.stringify([p.base.origin, p.base.box, p.base.roads.length, p.base.buildings.length, p.traffic, p.drivers, p.settings, p.counts || {}, optionOf(p, 'today').ops, minutes]);
/** The runs that still belong to the plan as it is, by option. results: { optionId: { key, runs } }, made under `madeKey`. */
export const liveRuns = (p, results, madeKey, key) => (madeKey === key ? Object.fromEntries(p.options.filter((o) => results[o.id]?.runs.length && results[o.id].key === JSON.stringify(o.ops)).map((o) => [o.id, results[o.id].runs])) : {});
const COUNT = [0, 1, 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/**
 * The one line a comparison comes to. T: compare(). Trips that never get through come before the time of those that do, because time is
 * only measured on trips that arrived. Returns { id, kind, text } for the option worth naming, or null with nothing to compare.
 */
export function headline(T, name) {
  const ids = Object.keys(T).filter((id) => id !== 'today'); if (!T.today || !ids.length) return null; if (Object.values(T).every((m) => m.empty)) return { id: ids[0], kind: 'empty', text: 'Nobody is on the road, so there is nothing to compare' }; const pc = (v) => Math.round(v), fails = (id) => T[id].locked || T[id].short || T[id].served.verdict === 'worse', round = (id) => T[id].door.verdict === 'way round not counted', order = ids.sort((a, b) => fails(a) - fails(b) || T[a].locked - T[b].locked || !!T[a].short - !!T[b].short || round(a) - round(b) || T[a].full - T[b].full || (T[a].full ? T[b].served.mean - T[a].served.mean : 0) || T[a].door.mean - T[b].door.mean), id = order[0], m = T[id], d = m.door, s = m.served, by = Math.abs(pc(d.pct * 100)), out = (kind, text) => ({ id, kind, text });
  if (m.locked) return out('locked', T.today.locked ? 'Traffic locks up today and in every option' : `Traffic locks up in ${name(id)}${T.today.stuck >= 1 ? `: ${pc(m.stuck)} vehicles stuck a run against ${pc(T.today.stuck)} today` : ''}`);
  if (m.short) return out('cut', `${Math.round(m.cut).toLocaleString('en')} trips an hour have no way left in ${name(id)}`); if (d.verdict === 'too few runs') return out('few', 'Too few runs to tell');
  if (s.verdict === 'worse') return out('worse', `Fewer trips get through in ${name(id)}: ${pc(s.mean)} % against ${pc(T.today.served.mean)} % today`);
  if (T.today.locked && !m.full) return out('better', `Traffic locks up today, and gets through in ${name(id)}`); if (T.today.locked && s.verdict === 'better' && m.stuck < T.today.stuck) return out('better', `Less traffic is stuck in ${name(id)}: ${pc(s.mean)} % of trips get through against ${pc(T.today.served.mean)} % today`);
  if (d.verdict === 'streets are full' || (T.today.locked && s.verdict !== 'better')) return out('full', `The streets are full in this test, and ${name(id)} gets no more trips through`);
  if (round(id)) return out('away', `${Math.round(m.moved).toLocaleString('en')} vehicles an hour come or go by other streets in ${name(id)}`);
  if (d.verdict === 'better') return out('better', `Trips take ${by} % less time in ${name(id)}`); if (d.verdict === 'worse') return out('worse', `Trips take ${by} % more time in ${name(id)}`);
  return s.verdict === 'better' ? out('better', `More trips get through in ${name(id)}: ${pc(s.mean)} % against ${pc(T.today.served.mean)} % today`) : out('none', ids.length > 1 && ids.every((q) => T[q].door.verdict === 'no clear change' && !fails(q)) ? `${ids.length === 2 ? 'Neither' : 'None'} of the ${COUNT[ids.length] || ids.length} options makes a clear difference to trip times` : `${name(id)} makes no clear difference to trip times`);
}
/** Says it when an option has a kind of junction that nobody has checked Plan's drivers at: what it saves there may not be real. nets: { optionId: net }. */
export function uncheckedNote(nets, name) {
  const at = (net) => new Set((net?.junctions || []).filter((j) => j.ways > 2 && CHECKED[j.control]?.ok === false).map((j) => j.key)), was = at(nets.today), l = Object.keys(nets).filter((id) => id !== 'today' && [...at(nets[id])].some((k) => !was.has(k)));
  return l.length ? `${l.map(name).join(' and ')} ${l.length > 1 ? 'have' : 'has'} junctions where all give way. How drivers behave there has not been checked against real streets, so do not count on the time ${l.length > 1 ? 'they save' : 'it saves'}.` : '';
}
/** Says it when an option leaves trips with no way to go, and what that means for the figures. Empty when none does. */
export function leftNote(T, name) {
  const l = Object.keys(T).filter((id) => T[id].cut >= 0.5); if (!l.length) return ''; const n = (id) => Math.round(T[id].cut).toLocaleString('en'), some = l.some((id) => T[id].short), one = l.length === 1 && n(l[0]) === '1';
  return `Left out, with no street on this map to take ${one ? 'it' : 'them'}: ${l.map((id) => `${n(id)} trip${n(id) === '1' ? '' : 's'} an hour in ${name(id)}`).join(', ')}.${some ? ' The figures cover only the trips that are left, so none of them counts as better. On the real streets some would go round outside this map: open a larger area to see where.' : ''}`;
}
/** Says it when an option sends traffic in and out by other streets: how it gets to them is outside the map. Empty when hardly any is. */
export function movedNote(T, name) {
  const l = Object.keys(T).filter((id) => T[id].away); if (!l.length) return ''; const n = (id) => `${Math.round(T[id].moved).toLocaleString('en')} vehicles an hour`, some = l.some((id) => ['door', 'delayKm', 'speed'].some((k) => T[id][k].verdict === 'way round not counted'));
  return `${l.map((id, i) => (i ? `${n(id)} in ${name(id)}` : `${n(id)} now come or go by other streets in ${name(id)}`)).join(', ')}. The way there is not counted${some ? ', so the time saved here is no gain yet' : ''}: open a larger area.`;
}
/** Says it when an option links parts of the map that have no way to each other today: that brings nobody new here, so a new link looks emptier than it would be. */
export function joinsNote(T, name) { const l = Object.keys(T).filter((id) => T[id].joins); return l.length ? `${l.map(name).join(' and ')} ${l.length > 1 ? 'link' : 'links'} streets that have no way to each other on this map today. Plan adds no new trips between them, so the new link shows less traffic than it would get.` : ''; }
/** What the traffic rests on, in a sentence; empty when next to every trip rests on a count. */
export function trafficNote(d) {
  if (d.fit != null) return d.fit < FIT ? `The traffic is tuned to a count, but only ${Math.floor(d.fit * 100)} % of the turns fit, so it is still a guess.` : d.known >= 0.95 ? '' : `The traffic is tuned to ${d.tuned > 1 ? `counts at ${d.tuned} junctions` : 'a count at one junction'}, and ${knownText(d)} of the trips are counted. The rest is a guess.`; const n = d.gates.filter((g) => g.counted).length, all = d.gates.length;
  return d.known >= 0.95 ? '' : n === all && n ? `All ways in are counted, ${knownText(d)} of the trips. What the buildings make is a guess.` : n ? `${n} of ${all} ways in ${n === 1 ? 'is' : 'are'} counted, ${knownText(d)} of the trips. The rest is a guess.` : d.known > 0 ? `${knownText(d)} of the trips are counted. The rest is a guess.` : d.elsewhere ? `Your counts are of the ${hourOf(d.elsewhere)} peak, so the traffic here is a guess.` : 'The traffic is a guess until you put in a count.';
}
/** Says it when vehicles had to be taken off the road, for every option where that happened. Empty when it did not. */
export function stuckNote(T, name) { const l = Object.keys(T).filter((id) => T[id].stuck > 0).map((id) => { const v = T[id].stuck, k = v < 1 ? 'less than one' : `about ${Math.round(v)}`; return `${k} a run ${id === 'today' ? 'today' : `in ${name(id)}`}`; }); return l.length ? `Vehicles that stood stuck for four minutes were taken off the road: ${l.join(', ')}.` : ''; }
