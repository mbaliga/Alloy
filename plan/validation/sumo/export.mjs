// Writes one Plan network, its signal plans and an exact list of trips (same departures, same routes) for SUMO, and runs Plan on the same trips.
// Used by compare.py. node export.mjs <area.json|crossroads|sample> <outdir> <level> <seed> <minutes>
import fs from 'node:fs'; import path from 'node:path';
import { readOsm } from '../../src/osm.js'; import { buildNetwork, place } from '../../src/network.js'; import { Sim, PRESETS, TYPES } from '../../src/sim.js'; import { buildDemand } from '../../src/demand.js'; import { crossroads, od } from '../cases.mjs';
const [, , src, out, level = '0.4', seed = '1', minutes = '40'] = process.argv; fs.mkdirSync(out, { recursive: true });
let net, demand; const L = +level;
if (src === 'crossroads') { net = crossroads({ arm: 500, main: { cls: 'primary', f: 2, b: 2 }, side: { f: 1, b: 1 }, ctl: { type: 'signal', cycle: 90, green: [45, 35] } }); demand = od(net, [['W', 1500 * L, { E: 8, N: 1, S: 1 }], ['E', 1500 * L, { W: 8, N: 1, S: 1 }], ['S', 700 * L, { N: 6, E: 2, W: 2 }], ['N', 700 * L, { S: 6, E: 2, W: 2 }]]); }
else if (src === 'priority') { net = crossroads({ arm: 500, main: { cls: 'primary' }, side: { cls: 'residential', speed: 50 }, ctl: { type: 'priority' } }); demand = od(net, [['W', 700 * L, { E: 8, N: 1, S: 1 }], ['E', 700 * L, { W: 8, N: 1, S: 1 }], ['S', 250 * L, { N: 4, E: 3, W: 3 }], ['N', 250 * L, { S: 4, E: 3, W: 3 }]]); }
else { const j = JSON.parse(fs.readFileSync(src, 'utf8')); const b = j.elements ? readOsm(j, { name: 'area' }) : j; net = buildNetwork(b.roads, { left: b.left, signals: b.signals, signs: b.signs, box: b.box }); demand = buildDemand(net, { level: L }); }
const drivers = { ...PRESETS.lanes, mix: { car: 1 }, informed: 0 }, warm = 600, secs = warm + minutes * 60;
const x = (s) => String(s).replace(/[&<>"]/g, ''), W = (f, s) => fs.writeFileSync(path.join(out, f), s), R = (v) => v.toFixed(2);
const sim = new Sim(net, demand, drivers, { seed: +seed, warm });
// the exact trips
const trips = [], make = sim.make.bind(sim); sim.make = (o, to) => { const v = make(o, to), route = [o.link]; let l = o.link; const t = sim.tree(v.dest, v.k); while (l !== v.dest && route.length < 500) { const c = t[l]; if (c < 0) break; l = net.conns[c].to.i; route.push(l); } trips.push({ id: v.id, t: sim.t, route, ok: l === v.dest, vf: v.vf }); return v; };
const t0 = Date.now(); sim.run(secs); const r = sim.result();
const loop = (l) => l.from === l.to; // a street that comes back to its own start: SUMO has no such edge
const side = net.side; // SUMO: right-hand traffic unless told; lane 0 is the kerb lane, as here
W('n.nod.xml', '<nodes>\n' + net.junctions.map((j) => `<node id="J${j.i}" x="${R(j.x)}" y="${R(j.y)}" type="${j.control === 'signal' ? 'traffic_light' : j.control === 'allway' ? 'allway_stop' : 'priority'}"/>`).join('\n') + '\n</nodes>');
W('n.edg.xml', '<edges>\n' + net.links.filter((l) => !loop(l)).map((l) => `<edge id="E${l.i}" from="J${l.from.i}" to="J${l.to.i}" numLanes="${l.lanes}" speed="${R(l.speed)}" priority="${Math.max(1, Math.round(l.rank * 2) + 2)}" width="${l.laneW}" spreadType="center" shape="${[0, ...l.cum.slice(1, -1), l.len].map((s) => { const p = place(l, s, l.W / 2, side); return R(p.x) + ',' + R(p.y); }).join(' ')}" length="${R(l.len)}"/>`).join('\n') + '\n</edges>');
W('n.con.xml', '<connections>\n' + net.conns.filter((c) => !loop(c.from) && !loop(c.to)).flatMap((c) => c.map.map((t, k) => (t === undefined ? null : `<connection from="E${c.from.i}" to="E${c.to.i}" fromLane="${k}" toLane="${t}"/>`)).filter(Boolean)).join('\n') + '\n</connections>');
W('plans.json', JSON.stringify(net.junctions.filter((j) => j.control === 'signal').map((j) => ({ id: 'J' + j.i, ...j.plan, phases: j.plan.phases.map((p) => ({ green: p.green, links: p.links.map((i) => 'E' + i) })), far: j.conns.filter((c) => c.rank === 0).map((c) => [`E${c.from.i}`, `E${c.to.i}`]) }))));
W('r.rou.xml', '<routes>\n<vType id="car" length="4.4" minGap="2.0" speedFactor="normc(1,0.08,0.8,1.2)"/>\n' + trips.filter((t) => t.ok && !t.route.some((i) => loop(net.links[i]))).map((t) => `<vehicle id="v${t.id}" type="car" depart="${R(t.t)}" departLane="best" departSpeed="max"><route edges="${t.route.map((i) => 'E' + i).join(' ')}"/></vehicle>`).join('\n') + '\n</routes>');
W('plan.json', JSON.stringify({ warm, secs, left: net.left, ms: Date.now() - t0, asked: r.asked, trips: r.trips, time: r.time, speed: r.speed, length: r.length, delayKm: r.delayKm, waiting: r.waiting, onRoad: r.onRoad, gaveUp: r.gaveUp, flows: r.links.map((l) => l.flow), speeds: r.links.map((l) => l.speed) }));
