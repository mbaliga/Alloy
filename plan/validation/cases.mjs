// Small made-up networks with known answers. Each measures one thing the literature gives a number for.
import { buildNetwork } from '../src/network.js';
import { Sim, PRESETS } from '../src/sim.js';

const CARS = { ...PRESETS.lanes, mix: { car: 1 }, moods: PRESETS.lanes.moods, free: 0, informed: 0 };
const road = (id, pts, nodes, o = {}) => ({ id, cls: 'secondary', name: id, f: 1, b: 1, speed: 50, laneW: 3.5, nodes, pts, ...o });

/** A crossroads with arms of `arm` metres. */
export function crossroads({ arm = 500, main = {}, side = {}, left = false, ctl = null, tee = false } = {}) {
  const roads = [road('main', [[-arm, 0], [0, 0], [arm, 0]], ['W', 'C', 'E'], { edge0: true, edge1: true, ...main })];
  roads.push(tee ? road('side', [[0, -arm], [0, 0]], ['S', 'C'], { edge0: true, ...side }) : road('side', [[0, -arm], [0, 0], [0, arm]], ['S', 'C', 'N'], { edge0: true, edge1: true, ...side }));
  return buildNetwork(roads, { left, control: ctl ? { C: ctl } : {}, box: [-arm, -arm, arm, arm] });
}
const inFrom = (net, k) => net.byKey.get(k).outs[0], outTo = (net, k) => net.byKey.get(k).ins[0];
const od = (net, list) => ({ origins: list.map(([a, rate, to]) => ({ link: inFrom(net, a).i, s: 0, rate, to: Object.entries(to).map(([b, w]) => ({ link: outTo(net, b).i, s: Infinity, w })) })) });
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const ci95 = (a) => { const m = mean(a), n = a.length, sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, n - 1)); const t = [0, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26][Math.min(9, n - 1)] || 2.1; return (t * sd) / Math.sqrt(n); };

/** Queue discharge at a signal, counted from the fifth vehicle on (the HCM field method): vehicles per hour of green per lane, and lost time. */
export function saturation({ lanes = 1, laneW = 3.5, speed = 50, drivers = CARS, left = false, seed = 1, dt, pcu = null, minutes = 40 } = {}) {
  const net = crossroads({ arm: 700, left, main: { f: lanes, b: lanes, laneW, speed, cls: 'primary' }, side: { f: 1, b: 1 }, ctl: { type: 'signal', cycle: 100, green: [50, 40] } });
  const sim = new Sim(net, od(net, [['W', 2600 * lanes * (pcu ? 2.2 : 1), { E: 1 }]]), drivers, { seed, dt });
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
/** Average delay at a signal for a given flow (one lane, through traffic only). */
export function signalDelay(q, { seed = 1, green = 40, cycle = 90, hours = 1 } = {}) {
  const net = crossroads({ arm: 600, main: { cls: 'primary' }, side: {}, ctl: { type: 'signal', cycle, green: [green, cycle - green - 10] } });
  const s = new Sim(net, od(net, [['W', q, { E: 1 }]]), CARS, { seed, warm: 600 }); s.run(600 + hours * 3600);
  const open = new Sim(crossroads({ arm: 600, main: { cls: 'primary' }, ctl: { type: 'priority' } }), null, CARS, { seed, warm: 600 }), o2 = new Sim(open.net, od(open.net, [['W', q, { E: 1 }]]), CARS, { seed, warm: 600 }); o2.run(600 + hours * 3600); // the same drivers with no signal
  return { delay: s.result().time - o2.result().time, out: s.result().trips };
}
/** HCM 2000 control delay for a pre-timed signal, random arrivals, one hour. */
export function hcmDelay(q, s, g, C, T = 1) { const c = (s * g) / C, X = q / c, d1 = (0.5 * C * (1 - g / C) ** 2) / (1 - Math.min(1, X) * (g / C)), d2 = 900 * T * (X - 1 + Math.sqrt((X - 1) ** 2 + (8 * 0.5 * X) / (c * T))); return d1 + d2; }
/** Most a side road can put across a main road carrying `vc` vehicles an hour (both directions together). */
export function minorCapacity(vc, move = 'cross', { seed = 1, hours = 0.75 } = {}) {
  const net = crossroads({ arm: 500, main: { cls: 'primary', f: 1, b: 1 }, side: { cls: 'residential', speed: 50 }, ctl: { type: 'priority' } });
  const s = new Sim(net, od(net, [['W', vc / 2, { E: 1 }], ['E', vc / 2, { W: 1 }], ['S', 1500, move === 'cross' ? { N: 1 } : move === 'near' ? { E: 1 } : { W: 1 }]]), CARS, { seed, warm: 300 }); s.run(300 + hours * 3600);
  return inFrom(net, 'S').st.out / hours;
}
/** Most that can turn off a main road across `vo` oncoming vehicles an hour, from a lane of their own. */
export function turnCapacity(vo, { seed = 1, hours = 0.75 } = {}) {
  const net = crossroads({ arm: 500, main: { cls: 'primary', f: 2, b: 2 }, side: { cls: 'residential', speed: 50 }, ctl: { type: 'priority' } });
  const s = new Sim(net, od(net, [['E', vo, { W: 1 }], ['W', 1800, { S: 0, N: 1 }]]), CARS, { seed, warm: 300 }); s.run(300 + hours * 3600);
  return inFrom(net, 'W').st.out / hours;
}
/** HCM potential capacity of a stop-controlled movement from gap acceptance (critical gap tc, follow-up tf). */
export const gapCapacity = (vc, tc, tf) => (vc * Math.exp((-vc * tc) / 3600)) / (1 - Math.exp((-vc * tf) / 3600));
/** Flow and speed on one lane of open road for a given demand. */
export function openRoad(q, { speed = 50, seed = 1, lanes = 1 } = {}) {
  const net = buildNetwork([road('r', [[0, 0], [2500, 0]], ['A', 'B'], { edge0: true, edge1: true, speed, cls: 'primary', f: lanes, b: 0 })], { box: [0, -10, 2500, 10] });
  const s = new Sim(net, od(net, [['A', q, { B: 1 }]]), CARS, { seed, warm: 300 }); s.run(1500); const l = net.links[0]; return { flow: (l.st.out * 3600) / 1200, speed: (l.st.dist / l.st.present) * 3.6 };
}
export { CARS, od, inFrom, outTo, road };
