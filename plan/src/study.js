// One place that turns a plan into something measurable: network, demand, runs and the comparison of options. No page code, so it runs
// in the worker, in tests and on a command line alike.
import { buildNetwork } from './network.js';
import { buildDemand } from './demand.js';
import { Sim } from './sim.js';
import { resolve } from './doc.js';
import { plotFacts } from './zoning.js';

const TODAY = new WeakMap(); // today's network, kept while the same map is open: every option gets today's traffic
export function setUp(project, id, view = resolve(project, id)) {
  const make = (v) => buildNetwork(v.roads, { left: v.left, signals: v.signals, control: v.control, phasing: v.phasing, box: v.box }), net = make(view);
  let today = null; if (id !== 'today') { const k = JSON.stringify([view.left, view.phasing, project.counts]), was = TODAY.get(project.base); today = was?.k === k ? was.net : make(resolve(project, 'today')); TODAY.set(project.base, { k, net: today }); }
  const facts = view.plots.map((p) => [p, plotFacts(p, project.traffic.peak)]);
  const demand = buildDemand(net, project.traffic, facts.map(([p, f]) => ({ x: f.x, y: f.y, out: f.out, in: f.in, name: p.name })), today);
  return { view, net, facts, demand };
}
/** A repeatable run: `warm` seconds to fill the streets, then `minutes` measured. */
export function runOnce(project, id, { seed = 1, minutes = 30, warm = 600, onProgress } = {}) {
  const { net, demand } = setUp(project, id), s = new Sim(net, demand, project.drivers, { seed, warm }), total = warm + minutes * 60;
  s.run(total, 240, onProgress ? (q) => onProgress(q.t / total) : null); const r = s.result(); return { ...r, served: r.asked ? Math.min(100, (100 * r.arrived) / r.asked) : 100, demand: demand.total, through: demand.through };
}
/** The measures options are compared on. better: which way is good. */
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
    out[id].full = runs[id].some((r) => r.arrived < 0.85 * r.asked);
  }
  return out;
}
/** Green times shared out by the traffic each approach had (Webster 1958): cycle = (1.5 L + 5) / (1 − Y). */
export function webster(j, flows, { sat = 1730 } = {}) {
  const lost = (j.plan.amber + j.plan.red) * j.plan.phases.length, y = j.plan.phases.map((p) => Math.max(0.03, ...p.links.map((i) => flows[i].flow / (sat * flows[i].lanes)))), Y = y.reduce((a, b) => a + b, 0);
  const cycle = Y >= 0.92 ? 150 : Math.max(40, Math.min(150, Math.round((1.5 * lost + 5) / (1 - Y)))), g = cycle - lost; return { cycle, green: y.map((v) => Math.max(7, Math.round((g * v) / Y))), load: Y };
}
