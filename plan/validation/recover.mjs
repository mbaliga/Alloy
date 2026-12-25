// Can tuning find drivers it was never told about? A hidden truth (other traffic at every way in, another mix, drivers who follow closer) is
// simulated and counted as a person would count it. Tuning gets the count alone. Then the two are compared, queues included, which tuning
// never sees. This shows that the method works, not that the drivers match a real street.
// node validation/recover.mjs [map.json] [junctions]
import fs from 'node:fs';
import { readOsm } from '../src/osm.js';
import { newProject, applyOps } from '../src/doc.js';
import { setUp } from '../src/study.js';
import { armsOf, geh } from '../src/count.js';
import { tune, measure } from '../src/tune.js';
import { saturation } from '../src/bench.js';
import { rng } from '../src/geo.js';

const file = process.argv[2] || new URL('../samples/sample-district.json', import.meta.url), many = +(process.argv[3] || 3);
const p = newProject(readOsm(JSON.parse(fs.readFileSync(file)), { name: 'map', sample: true })), guess = setUp(p, 'today'), r = rng(5), gates = {};
for (const g of guess.demand.gates) gates[g.key] = { in: Math.round(g.in * (0.5 + 1.5 * r())), out: Math.round(g.out * (0.5 + 1.5 * r())) };
const drivers = { ...p.drivers, mix: { car: 0.6, two: 0.25, auto: 0.05, bus: 0.04, truck: 0.06 }, pace: 0.85 }, truth = setUp({ ...p, drivers, traffic: { ...p.traffic, gates } }, 'today');
const busy = truth.net.junctions.filter((j) => j.control === 'signal' && j.ways === 4).sort((a, b) => b.conns.length - a.conns.length).slice(0, many), pct = (v) => `${Math.round(v * 100)} %`, fits = (turns, other) => Object.keys(turns).filter((k) => geh(turns[k], other[k] || 0) < 5).length / Object.keys(turns).length;
console.log('| Junction | Turns that fit before | after | Pace (0.85) | Queues, m: true / tuned |\n| --- | --- | --- | --- | --- |');
for (const j of busy) {
  const at = j.key, m = measure(truth, drivers, at, { seed: 77, minutes: 30 }), l = j.ins[0], sat = saturation({ lanes: l.lanes, laneW: l.laneW, speed: l.speed * 3.6, left: truth.net.left, drivers, minutes: 10, seed: 9, load: 3 }).flow * l.lanes;
  const turns = Object.fromEntries(Object.entries(m.turns).map(([k, v]) => [k, Object.fromEntries(Object.entries(drivers.mix).map(([q, s]) => [q, Math.round((v / 2) * s)]))])), count = { minutes: 30, turns, queue: m.queue, green: j.plan.phases.map((x) => x.green), flow: { from: l.id, n: Math.round(sat / 60), sec: 60 } };
  const { project, errors } = applyOps(p, [{ op: 'set_count', at, count }]); if (errors.length) throw new Error(errors[0]);
  const before = measure(guess, p.drivers, at, { seed: 1, minutes: 20 }), z = tune(project, at), q = z.fit.report;
  console.log(`| ${armsOf(truth.net, j).map((a) => a.name).filter((n, i, a) => n && a.indexOf(n) === i).join(' / ')} | ${pct(fits(m.turns, before.turns))} | ${pct(q.share)} | ${z.drivers.pace} | ${q.queue.map((x) => `${Math.round(x.counted)} / ${x.drivers}`).join(', ')} |`);
}
