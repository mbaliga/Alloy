// Test roads: small made-up networks that measure one thing at a time. The checks against published figures use them, and so does tuning.
import { buildNetwork } from './network.js';
import { Sim, PRESETS } from './sim.js';

export const CARS = { ...PRESETS.lanes, mix: { car: 1 }, moods: PRESETS.lanes.moods, free: 0, informed: 0 };
export const road = (id, pts, nodes, o = {}) => ({ id, cls: 'secondary', name: id, f: 1, b: 1, speed: 50, laneW: 3.5, nodes, pts, ...o });

/** A crossroads with arms of `arm` metres. */
export function crossroads({ arm = 500, main = {}, side = {}, left = false, ctl = null, tee = false } = {}) {
  const roads = [road('main', [[-arm, 0], [0, 0], [arm, 0]], ['W', 'C', 'E'], { edge0: true, edge1: true, ...main })];
  roads.push(tee ? road('side', [[0, -arm], [0, 0]], ['S', 'C'], { edge0: true, ...side }) : road('side', [[0, -arm], [0, 0], [0, arm]], ['S', 'C', 'N'], { edge0: true, edge1: true, ...side }));
  return buildNetwork(roads, { left, control: ctl ? { C: ctl } : {}, box: [-arm, -arm, arm, arm] });
}
export const inFrom = (net, k) => net.byKey.get(k).outs[0], outTo = (net, k) => net.byKey.get(k).ins[0];
export const od = (net, list) => ({ origins: list.map(([a, rate, to]) => ({ link: inFrom(net, a).i, s: 0, rate, to: Object.entries(to).map(([b, w]) => ({ link: outTo(net, b).i, s: Infinity, w })) })) });
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** Queue discharge at a signal, counted from the fifth vehicle on (the HCM field method): vehicles per hour of green per lane, and lost time. */
export function saturation({ lanes = 1, laneW = 3.5, speed = 50, drivers = CARS, left = false, seed = 1, dt, pcu = null, minutes = 40, load = 0 } = {}) {
  const net = crossroads({ arm: 700, left, main: { f: lanes, b: lanes, laneW, speed, cls: 'primary' }, side: { f: 1, b: 1 }, ctl: { type: 'signal', cycle: 100, green: [50, 40] } });
  const sim = new Sim(net, od(net, [['W', 2600 * lanes * (load || (pcu ? 2.2 : 1)), { E: 1 }]]), drivers, { seed, dt });
  const l = inFrom(net, 'W'), rows = []; let cur = null, was = 'r', seen = new Set(); const by = {};
  sim.run(300); const T0 = sim.t;
  while (sim.t < T0 + minutes * 60) {
    const before = new Set(l.veh.map((v) => v.id)); sim.step();
    if (l.light === 'g' && was !== 'g') { cur = { t0: sim.t, out: [] }; rows.push(cur); } was = l.light;
    if (cur) { const now = new Set(l.veh.map((v) => v.id)); for (const c of l.conns) for (const v of c.veh) if (before.has(v.id) && !now.has(v.id) && !seen.has(v.id)) { seen.add(v.id); cur.out.push({ t: sim.t - v.s / Math.max(0.5, v.v) - cur.t0, p: pcu ? pcu[v.type] : 1, w: c.i }); by[v.type] = (by[v.type] || 0) + 1; } }
  }
  const sat = [], lost = [];
  for (const r of rows.slice(1)) {
    const o = r.out.filter((q) => q.t <= 50).sort((a, b) => a.t - b.t), k = 4 * lanes; if (o.length < k + 6) continue;
    const n = o.length - 1, h = (o[n].t - o[k - 1].t) / o.slice(k, n + 1).reduce((s, q) => s + q.p, 0); // seconds per vehicle (or PCU) over all lanes
    sat.push(3600 / h); lost.push(o[k - 1].t - o.slice(0, k).reduce((s, q) => s + q.p, 0) * h);
  }
  return { flow: mean(sat) / lanes, perMetre: mean(sat) / (lanes * laneW), lost: mean(lost), cycles: sat.length, by };
}
