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
const keyOf = (c) => `${c.from.id}|${c.to.id}`;
/** Runs today for a while and measures what a person with a sheet would: turns an hour and the queue as each green starts (or every 30 s). at: a junction, or several. */
export function measure(set, drivers, at, { seed = 1, minutes = 15, warm = 480 } = {}) {
  const { net, demand } = set, J = [].concat(at).map((k) => net.byKey.get(k)), s = new Sim(net, demand, drivers, { seed, warm }), Q = new Map(J.flatMap((j) => j.ins.map((l) => [l.id, []]))), was = new Map(); s.run(warm); let k = 0;
  while (s.t < warm + minutes * 60 - 1e-9) { s.step(); k++; for (const j of J) for (const l of j.ins) { if (j.control === 'signal' ? l.light === 'g' && was.get(l) !== 'g' && was.has(l) : k % 60 === 0) Q.get(l.id).push(queueOn(l)); was.set(l, l.light); } }
  const turns = {}; for (const j of J) for (const c of j.conns) turns[keyOf(c)] = (c.n * 60) / minutes; return { turns, queue: Object.fromEntries([...Q].map(([id, a]) => [id, a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0])) };
}

/** How a waypoint is remembered: by its street and the node it starts (or ends) at, so that it is still found when an option rebuilds the junction. */
const start = (l) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return m[2] === '>' ? m[1] : m[3]; }, end = (l) => { const m = /@(.+)([<>])(.+)$/.exec(l.id); return m[2] === '>' ? m[3] : m[1]; };
/**
 * Trips for each counted turn. The guessed trips that go through a counted junction are taken out, and for every turn new ones are put in that
 * must make it: from the ways in and to the ways out for which that turn is least of a detour. The rest of the area keeps its guess.
 * also: for each turn, the other counted turns its trips make on their way, as shares, so that nobody is counted in twice.
 */
function tripsFor(set, drivers, list) {
  const { net, demand } = set, S = [1, 2, 3].map((seed) => new Sim(net, demand, drivers, { seed })), here = new Set(list.flatMap((e) => e.j.conns)), cut = {}, ends = [];
  for (const o of demand.origins) for (const t of o.to) { let hit = 0; for (const s of S) for (let k = 0; k < 3; k++) { const next = s.tree(t.link, k); let l = o.link, n = 0; while (l !== t.link && next[l] >= 0 && n++ < 600) { const c = net.conns[next[l]]; if (here.has(c)) { hit++; break; } l = c.to.i; } } if (hit) (cut[o.key] = cut[o.key] || {})[t.key] = +(1 - hit / 9).toFixed(2); }
  for (const o of demand.origins) for (const t of o.to) if (o.gate && t.gate) ends.push({ o: o.key, a: o.link, d: t.key, b: t.link, w: (o.rate * t.w) / o.to.reduce((q, x) => q + x.w, 0) });
  const cost = (to, from) => { S[0].tree(to, 0); return S[0].trees.get(to * 4).cost[from]; }, all = list.flatMap((e) => e.keys.map((key) => ({ key, j: e.j, c: e.j.conns.find((q) => keyOf(q) === key) }))), at = new Map(all.map((q, i) => [q.c, i]));
  const turns = [], also = all.map(({ key, j, c }, i) => { const A = c.from.i, B = c.to.i, ways = ends.map((e) => ({ e, w: e.w * Math.exp(-(cost(A, e.a) + cost(B, A) + cost(e.b, B) - cost(e.b, e.a)) / 30) })).filter((q) => q.w > 0 && Number.isFinite(q.w)).sort((p, q) => q.w - p.w).slice(0, 12), sum = ways.reduce((q, x) => q + x.w, 0);
    turns.push({ key, from: { id: c.from.id, road: c.from.road, node: start(c.from) }, to: { id: c.to.id, road: c.to.road, node: end(c.to) }, x: Math.round(j.x), y: Math.round(j.y), rate: 0, ways: ways.map((q) => [q.e.o, q.e.d, +(q.w / sum).toFixed(3)]) });
    const M = Array(all.length).fill(0); if (list.length < 2) { M[i] = 1; return M; }
    for (const { e, w } of ways) { let l = e.a; for (const to of [A, B, e.b]) { const next = S[0].tree(to, 0); for (let n = 0; l !== to && next[l] >= 0 && n < 600; n++) { const q = net.conns[next[l]]; if (at.has(q)) M[at.get(q)] += w / sum; l = q.to.i; } } } return M; });
  return { cut, turns, also };
}
/** How many trips each turn needs of its own so that all the counts come out, with the ones that pass through more than one. */
function shareOut(counted, also) {
  let w = [...counted]; if (also.every((r, i) => r.every((v, k) => v === +(i === k)))) return w;
  for (let n = 0; n < 200; n++) { const got = counted.map((_, u) => w.reduce((s, x, i) => s + x * also[i][u], 0)); w = w.map((x, i) => { const m = also[i], sum = m.reduce((a, b) => a + b, 0); return sum ? (x * m.reduce((s, v, u) => s + (v ? (v * counted[u]) / Math.max(0.1, got[u]) : 0), 0)) / sum : x; }); } return w;
}
/** What of a count still fits the streets as they are: the turns and arms that a later correction took away are left out. */
function stillThere(net, at, c) { const j = net.byKey.get(at); if (!j) return null; const has = new Set(j.conns.map(keyOf)), arms = new Map(j.ins.map((l) => [l.id, l])), all = Object.keys(c.turns), keys = all.filter((k) => has.has(k)); return { at, j, c, keys, gone: all.length - keys.length, hour: 60 / c.minutes, flow: c.flow && arms.has(c.flow.from) ? { ...c.flow, l: arms.get(c.flow.from) } : null, queue: Object.entries(c.queue || {}).filter(([id]) => arms.has(id)) }; }

/**
 * Tunes today to the counts there are, all of them together. at: the junction it was asked at. Returns { drivers, fit } for set_fit: the mix and
 * pace of the drivers, the trips, and a report of what was counted against what the drivers then do.
 */
export function tune(project, at, { onProgress = () => {}, minutes = 20 } = {}) {
  const counts = project.counts || {}; if (!counts[at]) throw new Error('Put in a count first.'); if (Object.keys(counts[at].turns).length < 2) throw new Error('Count at least two turns.');
  const plain0 = { ...project, traffic: { ...project.traffic, level: 1, fit: null } }, now = setUp(plain0, 'today').net, there = Object.entries(counts).map(([k, c]) => [k, stillThere(now, k, c)]), first = there.find(([k]) => k === at)[1];
  if (!first) throw new Error('That junction is not on the map any more.'); if (first.keys.length < 2) throw new Error('The streets at this junction were corrected after it was counted, and fewer than two of the turns are still there. Count it again.');
  const use = [at, ...there.map(([k]) => k).filter((k) => k !== at && there.find(([q]) => q === k)[1]?.keys.length > 1)], left = there.filter(([k, e]) => !use.includes(k) || e.gone).map(([k]) => k);
  const by = {}; for (const { c, keys, hour } of use.map((k) => there.find(([q]) => q === k)[1])) for (const k of keys) for (const q in c.turns[k]) by[q] = (by[q] || 0) + c.turns[k][q] * (use.length > 1 ? hour : 1); const all = sumOf(by), preset = PRESETS[project.drivers.preset] || project.drivers;
  const drivers = { ...preset, ...project.drivers, mix: Object.fromEntries(Object.keys(TYPES).map((q) => [q, +((by[q] || 0) / all).toFixed(4)])), pace: 1, preset: 'own' }; delete drivers.label;
  // 1. how closely they follow, from how fast the queue left
  const plain = { ...plain0, drivers }, set = setUp(plain, 'today'), list = use.map((k) => stillThere(set.net, k, counts[k])), paces = [], F = list.filter((e) => e.flow); // a count is of the traffic as it is
  if (F.length) {
    const runs = F.map(({ at: k, flow: { l, n, sec } }, i) => { const want = (n * 3600) / sec, run = (pace) => saturation({ lanes: l.lanes, laneW: l.laneW, speed: l.speed * 3.6, left: set.net.left, drivers: { ...drivers, pace }, minutes: 8, seed: 2, load: 3 }).flow * l.lanes; let lo = 0.5, hi = 2; for (let r = 0; r < 6; r++) { const m = Math.sqrt(lo * hi); if (run(m) > want) lo = m; else hi = m; onProgress(0.05 + (0.3 * (i + r / 6)) / F.length); } return { k, want, run, pace: Math.sqrt(lo * hi) }; });
    drivers.pace = +Math.exp(runs.reduce((s, r) => s + Math.log(r.pace), 0) / runs.length).toFixed(2); for (const r of runs) paces.push({ at: r.k, want: Math.round(r.want), got: Math.round(r.run(drivers.pace)) }); // each arm alone, then the middle of them
  }
  // 2. who drives where: trips that make each counted turn, then put right by what the drivers do
  const keys = list.flatMap((e) => e.keys), of = list.flatMap((e) => e.keys.map(() => e.at)), counted = list.flatMap((e) => e.keys.map((k) => sumOf(e.c.turns[k]) * e.hour)), trips = tripsFor(set, drivers, list), lost = trips.turns.findIndex((t) => !t.ways.length); if (lost >= 0) throw new Error('One of the counted turns leads nowhere on this map. Open a larger area.');
  const fitOf = (want) => ({ at, ats: use, cut: trips.cut, turns: trips.turns.map((t, i) => ({ ...t, rate: Math.round(want[i]) })) }), run = (fit, seed) => measure(setUp({ ...plain, traffic: { ...plain.traffic, fit } }, 'today'), drivers, use, { seed, minutes }), aim = shareOut(counted, trips.also); let want = [...aim], best = null;
  for (let r = 0; r < 4; r++) {
    const fit = fitOf(want), m = run(fit, r + 11); onProgress(0.4 + 0.1 * r); const miss = keys.reduce((a, k, i) => a + geh(counted[i], m.turns[k] || 0), 0); if (!best || miss < best.miss) best = { miss, fit };
    want = want.map((w, i) => Math.max(aim[i] * 0.7, Math.min(aim[i] * 1.3, w * (counted[i] / Math.max(1, m.turns[keys[i]] || 0)) ** 0.5)));
  }
  // 3. the report, on drivers the fitting never saw
  const runs = [1, 2, 3].map((seed) => { const m = run(best.fit, seed); onProgress(0.8 + 0.06 * seed); return m; }), avg = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / runs.length;
  const turns = keys.map((k, i) => { const s = avg((r) => r.turns[k]); return { key: k, at: of[i], counted: Math.round(counted[i]), drivers: Math.round(s), geh: +geh(counted[i], s).toFixed(1) }; }), queue = list.flatMap((e) => e.queue.map(([id, m]) => ({ from: id, at: e.at, counted: m, drivers: Math.round(avg((r) => r.queue[id])) })));
  return { drivers, fit: { ...best.fit, report: { turns, queue, paced: paces.length ? { want: paces[0].want, got: paces[0].got } : null, ...(paces.length ? { paces } : {}), share: turns.filter((t) => t.geh < 5).length / turns.length, ...(left.length ? { gone: { ats: left, turns: there.reduce((s, [, e]) => s + (e ? e.gone : 0), 0) } } : {}) } } };
}
