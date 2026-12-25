// Tuning Plan to a count made at a real junction. It uses the turns, the mix, the greens and the rate at which a queue leaves. It never uses
// the queue lengths, so those are left as an honest test of whether the drivers behave like the real ones.
import { Sim, TYPES, PRESETS } from './sim.js';
import { saturation } from './bench.js';
import { setUp } from './study.js';
import { geh, sumOf } from './count.js';

/** Metres of standing queue on a link, followed back through plain joints in the street. */
export function queueOn(l) {
  let add = 0; for (let k = 0; k < 6; k++) { let q = 0; for (const v of l.veh) if (v.v < 1.4) q = Math.max(q, l.len - v.s + v.len); if (q < l.len - 12) return add + q; add += l.len; const up = l.from.control === 'none' ? l.from.conns.filter((c) => c.to === l && c.kind !== 'back') : []; if (up.length !== 1) return add; l = up[0].from; }
  return add;
}
/** Runs today for a while and measures what a person with a sheet would: turns an hour and the queue as each green starts (or every 30 s). */
export function measure(set, drivers, at, { seed = 1, minutes = 15, warm = 480 } = {}) {
  const { net, demand } = set, j = net.byKey.get(at), s = new Sim(net, demand, drivers, { seed, warm }), Q = new Map(j.ins.map((l) => [l.id, []])), was = new Map(); s.run(warm); let k = 0;
  while (s.t < warm + minutes * 60 - 1e-9) { s.step(); k++; for (const l of j.ins) { if (j.control === 'signal' ? l.light === 'g' && was.get(l) !== 'g' && was.has(l) : k % 60 === 0) Q.get(l.id).push(queueOn(l)); was.set(l, l.light); } }
  const turns = {}; for (const c of j.conns) turns[`${c.from.id}|${c.to.id}`] = (c.n * 60) / minutes; return { turns, queue: Object.fromEntries([...Q].map(([id, a]) => [id, a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0])) };
}

/** How a waypoint is remembered: by its street and the node it starts (or ends) at, so that it is still found when an option rebuilds the junction. */
const start = (l) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return m[2] === '>' ? m[1] : m[3]; }, end = (l) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return m[2] === '>' ? m[3] : m[1]; };
/**
 * Trips for each counted turn. The guessed trips that go through the junction are taken out, and for every turn new ones are put in that
 * must make it: from the ways in and to the ways out for which that turn is least of a detour. The rest of the area keeps its guess.
 */
function tripsFor(set, drivers, j, keys) {
  const { net, demand } = set, S = [1, 2, 3].map((seed) => new Sim(net, demand, drivers, { seed })), here = new Set(j.conns), cut = {}, ends = [];
  for (const o of demand.origins) for (const t of o.to) { let hit = 0; for (const s of S) for (let k = 0; k < 3; k++) { const next = s.tree(t.link, k); let l = o.link, n = 0; while (l !== t.link && next[l] >= 0 && n++ < 600) { const c = net.conns[next[l]]; if (here.has(c)) { hit++; break; } l = c.to.i; } } if (hit) (cut[o.key] = cut[o.key] || {})[t.key] = +(1 - hit / 9).toFixed(2); }
  for (const o of demand.origins) for (const t of o.to) if (o.gate && t.gate) ends.push({ o: o.key, a: o.link, d: t.key, b: t.link, w: (o.rate * t.w) / o.to.reduce((q, x) => q + x.w, 0) });
  const cost = (to, from) => { S[0].tree(to, 0); return S[0].trees.get(to * 4).cost[from]; };
  const turns = keys.map((key) => { const c = j.conns.find((q) => `${q.from.id}|${q.to.id}` === key), A = c.from.i, B = c.to.i, ways = ends.map((e) => ({ e, w: e.w * Math.exp(-(cost(A, e.a) + cost(B, A) + cost(e.b, B) - cost(e.b, e.a)) / 30) })).filter((q) => q.w > 0 && Number.isFinite(q.w)).sort((p, q) => q.w - p.w).slice(0, 12), sum = ways.reduce((q, x) => q + x.w, 0); return { key, from: { id: c.from.id, road: c.from.road, node: start(c.from) }, to: { id: c.to.id, road: c.to.road, node: end(c.to) }, x: Math.round(j.x), y: Math.round(j.y), rate: 0, ways: ways.map((q) => [q.e.o, q.e.d, +(q.w / sum).toFixed(3)]) }; });
  return { cut, turns };
}

/**
 * Tunes today to the count at one junction. Returns { drivers, fit } for set_fit: the mix and pace of the drivers, the trips, and a report
 * of what was counted against what the drivers then do.
 */
export function tune(project, at, { onProgress = () => {}, minutes = 20 } = {}) {
  const count = project.counts?.[at]; if (!count) throw new Error('Put in a count first.'); const keys = Object.keys(count.turns), hour = 60 / count.minutes; if (keys.length < 2) throw new Error('Count at least two turns.');
  const by = {}; for (const k of keys) for (const q in count.turns[k]) by[q] = (by[q] || 0) + count.turns[k][q]; const all = sumOf(by), preset = PRESETS[project.drivers.preset] || project.drivers;
  const drivers = { ...preset, ...project.drivers, mix: Object.fromEntries(Object.keys(TYPES).map((q) => [q, +((by[q] || 0) / all).toFixed(4)])), pace: 1, preset: 'own' }; delete drivers.label;
  // 1. how closely they follow, from how fast the queue left
  const plain = { ...project, drivers, traffic: { ...project.traffic, level: 1, fit: null } }; // a count is of the traffic as it is
  const set = setUp(plain, 'today'); const j = set.net.byKey.get(at); if (!j) throw new Error('That junction is not on the map any more.'); let paced = null;
  if (count.flow) { const l = j.ins.find((q) => q.id === count.flow.from), want = (count.flow.n * 3600) / count.flow.sec, run = (pace) => { const r = saturation({ lanes: l.lanes, laneW: l.laneW, speed: l.speed * 3.6, left: set.net.left, drivers: { ...drivers, pace }, minutes: 8, seed: 2, load: 3 }); return r.flow * l.lanes; }; let lo = 0.5, hi = 2; for (let k = 0; k < 6; k++) { const m = Math.sqrt(lo * hi); if (run(m) > want) lo = m; else hi = m; onProgress(0.05 + 0.05 * k); } drivers.pace = +Math.sqrt(lo * hi).toFixed(2); paced = { want: Math.round(want), got: Math.round(run(drivers.pace)) }; }
  // 2. who drives where: trips that make each counted turn, then put right by what the drivers do
  const counted = keys.map((k) => sumOf(count.turns[k]) * hour), trips = tripsFor(set, drivers, j, keys), lost = trips.turns.findIndex((t) => !t.ways.length); if (lost >= 0) throw new Error('One of the counted turns leads nowhere on this map. Open a larger area.');
  const fitOf = (want) => ({ at, cut: trips.cut, turns: trips.turns.map((t, i) => ({ ...t, rate: Math.round(want[i]) })) }), run = (fit, seed) => measure(setUp({ ...plain, traffic: { ...plain.traffic, fit } }, 'today'), drivers, at, { seed, minutes }); let want = [...counted], best = null;
  for (let r = 0; r < 4; r++) {
    const fit = fitOf(want), m = run(fit, r + 11); onProgress(0.4 + 0.1 * r); const miss = keys.reduce((a, k, i) => a + geh(counted[i], m.turns[k] || 0), 0); if (!best || miss < best.miss) best = { miss, fit };
    want = want.map((w, i) => Math.max(counted[i] * 0.7, Math.min(counted[i] * 1.3, w * (counted[i] / Math.max(1, m.turns[keys[i]] || 0)) ** 0.5)));
  }
  // 3. the report, on drivers the fitting never saw
  const runs = [1, 2, 3].map((seed) => { const m = run(best.fit, seed); onProgress(0.8 + 0.06 * seed); return m; }), avg = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / runs.length;
  const turns = keys.map((k, i) => { const s = avg((r) => r.turns[k]); return { key: k, counted: Math.round(counted[i]), drivers: Math.round(s), geh: +geh(counted[i], s).toFixed(1) }; }), queue = Object.entries(count.queue).map(([id, m]) => ({ from: id, counted: m, drivers: Math.round(avg((r) => r.queue[id])) }));
  return { drivers, fit: { ...best.fit, report: { turns, queue, paced, share: turns.filter((t) => t.geh < 5).length / turns.length } } };
}
