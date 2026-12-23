// Small made-up networks with known answers. Each measures one thing the literature gives a number for.
import { buildNetwork } from '../src/network.js';
import { Sim } from '../src/sim.js';

export { CARS, od, inFrom, outTo, road, crossroads, saturation } from '../src/bench.js';
import { CARS, od, inFrom, outTo, road, crossroads } from '../src/bench.js';
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const ci95 = (a) => { const m = mean(a), n = a.length, sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, n - 1)); const t = [0, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26][Math.min(9, n - 1)] || 2.1; return (t * sd) / Math.sqrt(n); };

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
