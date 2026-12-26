// Small made-up networks with known answers. Each measures one thing the literature gives a number for.
import { buildNetwork } from '../src/network.js';
import { Sim } from '../src/sim.js';
import { newProject, applyOps, resolve } from '../src/doc.js';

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
export function minorCapacity(vc, move = 'cross', { seed = 1, hours = 0.75, equal = false } = {}) { // equal: two streets of one kind, one of them told to go first
  const net = crossroads({ arm: 500, main: { cls: 'primary', f: 1, b: 1 }, side: { cls: equal ? 'primary' : 'residential', speed: 50 }, ctl: { type: 'priority', ...(equal ? { main: 'main' } : {}) } });
  const s = new Sim(net, od(net, [['W', vc / 2, { E: 1 }], ['E', vc / 2, { W: 1 }], ['S', 1500, move === 'cross' ? { N: 1 } : move === 'near' ? { E: 1 } : { W: 1 }]]), CARS, { seed, warm: 300 }); s.run(300 + hours * 3600);
  return inFrom(net, 'S').st.out / hours;
}
/** What one kind of junction lets through with the same traffic from four sides, two thirds of it straight on: [vehicles an hour that arrive, seconds a trip]. No figure to hold it against. */
export function fourSides(total, type, { seed = 1, hours = 0.5, lanes = 1 } = {}) {
  const net = crossroads({ arm: 500, main: { f: lanes, b: lanes }, side: { f: lanes, b: lanes }, ctl: { type } }), on = { W: 'E', E: 'W', N: 'S', S: 'N' }, s = new Sim(net, od(net, Object.keys(on).map((a) => [a, total / 4, Object.fromEntries(Object.keys(on).filter((b) => b !== a).map((b) => [b, b === on[a] ? 4 : 1]))])), CARS, { seed, warm: 600 }); s.run(600 + hours * 3600); const r = s.result(); return [r.arrived, r.door];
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
/** A crossroads made into a roundabout the way the app does it. Arms N, E, S and W with `lanes` each way. */
export function roundabout({ lanes = 1, left = false, arm = 400 } = {}) {
  const roads = [road('main', [[-arm, 0], [0, 0], [arm, 0]], ['W', 'C', 'E'], { edge0: true, edge1: true, f: lanes, b: lanes }), road('side', [[0, -arm], [0, 0], [0, arm]], ['S', 'C', 'N'], { edge0: true, edge1: true, f: lanes, b: lanes })];
  const p = newProject({ name: 'roundabout', sample: true, origin: [0, 0], box: [-arm, -arm, arm, arm], roads, walks: [], buildings: [], areas: [], places: [], signals: [], left }), v = resolve(applyOps(p, [{ op: 'set_junction', at: 'C', type: 'roundabout' }]).project); return buildNetwork(v.roads, { left, control: v.control, box: v.box });
}
const ARMS = ['N', 'E', 'S', 'W'];
/** The same traffic from all four arms, a third to each of the others. `total` vehicles an hour in all. */
export function roundaboutRun(total, { lanes = 1, left = false, drivers = CARS, seed = 1, hours = 0.5, warm = 600 } = {}) {
  const net = roundabout({ lanes, left }), s = new Sim(net, od(net, ARMS.map((a) => [a, total / 4, Object.fromEntries(ARMS.filter((b) => b !== a).map((b) => [b, 1]))])), drivers, { seed, warm }); s.run(warm + hours * 3600); return s.result();
}
/** Most that one arm can put in while about `vc` vehicles an hour pass in front of it. Returns both as they came out. */
export function roundaboutEntry(vc, { lanes = 1, seed = 1, hours = 0.5 } = {}) {
  const net = roundabout({ lanes }), s = new Sim(net, od(net, [['N', vc, { E: 1 }], ['W', 1700 * lanes, { S: 1 }]]), CARS, { seed, warm: 300 }); s.run(300 + hours * 3600); return { round: inFrom(net, 'N').st.out / hours, in: inFrom(net, 'W').st.out / hours };
}
/** What one lane can put into a roundabout with one lane round, cars an hour: HCM 2010 (from 2003 counts) and HCM 6 (2012 counts). */
export const ringEntry = { hcm2010: (vc) => 1130 * Math.exp(-0.001 * vc), hcm6: (vc) => 1380 * Math.exp(-0.00102 * vc) };
/** Four equal arms, a third each way: as many pass in front of an arm as come in from it, so this is where the curve meets that. */
export const ringMost = (c) => { let q = 600; for (let k = 0; k < 60; k++) q = (q + c(q)) / 2; return 4 * q; };
