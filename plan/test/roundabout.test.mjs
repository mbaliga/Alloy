// Roundabouts carry what published curves say, never lock up, can be taken out again, and stuck traffic is said and never reads as a result.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { roundabout, roundaboutRun, roundaboutEntry, ringEntry, ringMost, road, od, CARS } from '../validation/cases.mjs'; import { Sim, PRESETS } from '../src/sim.js'; import { buildNetwork } from '../src/network.js';
import { readOsm } from '../src/osm.js'; import { newProject, applyOps, resolve } from '../src/doc.js'; import { setUp, compare, headline, stuckNote, runOnce, planKey, liveRuns } from '../src/study.js'; import { toCsv } from '../src/output.js';
const base = readOsm(JSON.parse(fs.readFileSync(new URL('../samples/sample-district.json', import.meta.url))), { name: 'S', sample: true }), ok = (p, ops) => { const r = applyOps(p, ops); assert.deepEqual(r.errors, []); return r.project; };

test('ordinary traffic gets through a roundabout, whatever the arms, the side and the drivers, and nobody is stuck', () => {
  for (const [lanes, left, drivers] of [[1, false, CARS], [2, false, CARS], [2, true, PRESETS.mixed], [3, false, PRESETS.lanes]]) for (const total of [800, 1400, 2000]) { const r = roundaboutRun(total, { lanes, left, drivers, hours: 0.4 }); assert.equal(r.gaveUp, 0, `${lanes} lanes, ${total}: ${r.gaveUp} stuck`); assert.ok(r.arrived > 0.93 * r.asked, `${lanes} lanes, ${total}: ${r.arrived} of ${r.asked}`); }
});
test('the most a roundabout carries is near the published curves, and more traffic than that does not lock it', () => {
  const lo = ringMost(ringEntry.hcm2010), hi = ringMost(ringEntry.hcm6); assert.ok(lo > 2400 && hi < 2800); for (const lanes of [1, 2]) for (const total of [2800, 3600, 5000]) { const r = roundaboutRun(total, { lanes, hours: 0.4 }); assert.equal(r.gaveUp, 0); assert.ok(r.arrived > 0.8 * lo && r.arrived < 1.1 * hi, `${lanes} lanes, ${total}: ${r.arrived}`); }
  for (const vc of [0, 300, 600]) { const r = roundaboutEntry(vc), a = ringEntry.hcm2010(r.round), b = ringEntry.hcm6(r.round); assert.ok(r.in > 0.8 * a && r.in < 1.2 * b, `${r.round} round, ${r.in} in, ${a} to ${b}`); }
});
test('a mapped ring with two short lanes does not lock up either', () => {
  for (const R of [14, 22, 40]) { const pts = [], ids = []; for (let i = 0; i <= 24; i++) { const a = (2 * Math.PI * i) / 24; pts.push([R * Math.cos(a), R * Math.sin(a)]); ids.push('r' + (i % 24)); }
    const net = buildNetwork([road('ring', pts, ids, { f: 2, b: 0, round: true, speed: 30 }), ...[['E', 0, 1, 0], ['N', 6, 0, 1], ['W', 12, -1, 0], ['S', 18, 0, -1]].map(([k, i, x, y]) => road(k, [[x * 400, y * 400], [x * R, y * R]], [k, 'r' + i], { edge0: true, f: 2, b: 2 }))], { box: [-400, -400, 400, 400] }), A = ['N', 'E', 'S', 'W'];
    for (const drivers of [CARS, PRESETS.mixed]) { const s = new Sim(net, od(net, A.map((a) => [a, 600, Object.fromEntries(A.filter((b) => b !== a).map((b) => [b, 1]))])), drivers, { seed: 1, warm: 600 }); s.run(2000); assert.equal(s.T.gaveUp, 0, `radius ${R}`); assert.ok(s.result().arrived > 1900, `radius ${R}: ${s.result().arrived}`); } }
});
test('on a full roundabout the same seed gives the same run, nobody is lost and nobody drives through anybody', () => {
  const run = () => roundaboutRun(3600, { lanes: 2, drivers: PRESETS.lanes, hours: 0.1, seed: 4 }); assert.deepEqual(run(), run());
  const net = roundabout({ lanes: 1 }), A = ['N', 'E', 'S', 'W'], s = new Sim(net, od(net, A.map((a) => [a, 800, Object.fromEntries(A.filter((b) => b !== a).map((b) => [b, 1]))])), PRESETS.lanes, { seed: 3 }); let hits = 0, looks = 0; s.run(300);
  for (let k = 0; k < 1500; k++) { s.step(); for (const l of net.links) if (l.round || l.to.control === 'roundabout') for (let i = 1; i < l.veh.length; i++) { const f = l.veh[i - 1], b = l.veh[i]; looks++; if (Math.abs(f.y - b.y) < (f.w + b.w) / 2 - 0.05 && b.s > f.s - f.len + 0.3) hits++; } } assert.ok(looks > 5000 && hits / looks < 0.002, `${hits} overlaps in ${looks} looks`);
  assert.equal(s.T.made, s.T.done + s.T.gaveUp + [...s.vehicles()].length + s.result().waiting);
});
test('a roundabout can be made signals, give way or what it was again, and the streets under it can still be changed', () => {
  const p = newProject(base), j = setUp(p, 'today').net.junctions.find((q) => q.control === 'signal' && q.ways === 4), at = j.key, q = ok(p, [{ op: 'set_junction', at, type: 'roundabout' }]);
  for (const type of ['signal', 'priority', 'allway', null]) { const net = setUp(ok(q, [{ op: 'set_junction', at, type }])).net; assert.equal(net.junctions.filter((x) => x.control === 'roundabout').length, 0); assert.equal(net.byKey.get(at).control, type || 'signal'); }
  for (const id of new Set(j.ins.map((l) => l.road))) ok(q, [{ op: 'set_street', id, set: { speed: 30 } }]); assert.match(applyOps(ok(q, [{ op: 'lock', id: 'j' + at }]), [{ op: 'set_junction', at, type: 'signal' }]).errors[0], /locked/);
});

const R = (o) => [1, 2, 3, 4].map((k) => ({ door: 100 + k, delayKm: 50, speed: 30, served: 95, stopsKm: 1, km: 100, arrived: 950, asked: 1000, hours: 0.5, gaveUp: 0, ...o, ...(o.served ? { served: o.served + k / 10 } : {}) })), nm = (id) => (id === 'today' ? 'Today' : `Option ${id}`);
test('an option where traffic locks up is said to, and nothing in it reads as better', () => {
  const T = compare({ today: R({}), a: R({ door: 60, delayKm: 20, served: 30, arrived: 300, gaveUp: 55 }) }); assert.equal(T.a.locked, true); assert.equal(T.a.stuck, 55); assert.match(headline(T, nm).text, /Traffic locks up in Option a/); assert.match(stuckNote(T, nm), /about 55 a run in Option a/); for (const k in T.a) assert.notEqual(T.a[k]?.verdict, 'better', k); assert.equal(T.a.door.verdict, 'traffic locks up');
  const p = ok(newProject(base), [{ op: 'add_option' }]), csv = toCsv(p, { today: T.today, o1: T.a }); assert.match(csv, /"Vehicles taken off after being stuck","a run","0.0","","55.0","","55.0","","traffic locks up"/);
  const back = compare({ today: R({ gaveUp: 55, served: 30, arrived: 300 }), a: R({}) }); assert.match(headline(back, nm).text, /locks up today, and gets through in Option a/); assert.equal(stuckNote(compare({ today: R({}), a: R({}) }), nm), '');
});
test('the headline never says there is no difference while clearly fewer trips get through', () => {
  const T = compare({ today: R({}), a: R({ served: 80, arrived: 800 }) }); assert.equal(T.a.door.verdict, 'no clear change'); assert.match(headline(T, nm).text, /Fewer trips get through in Option a: 80 % against 95 % today/);
  const two = compare({ today: R({}), a: R({ served: 60, arrived: 600, door: 50 }), b: R({ door: 90 }) }); assert.match(headline(two, nm).text, /less time in Option b/, 'the option that serves everyone is named, not the one that turned them away'); assert.match(headline(compare({ today: R({}), a: R({}) }), nm).text, /no clear difference/); assert.match(headline(compare({ today: R({ served: 70 }), a: R({}) }), nm).text, /More trips get through/);
});
test('stuck vehicles are counted in a real run', () => { const p = newProject(base), r = runOnce(p, 'today', { seed: 1, minutes: 5, warm: 200 }); assert.equal(r.gaveUp, 0); assert.ok('gaveUp' in r); });
test('a comparison holds only for the plan it was made on', () => {
  const p = ok(newProject(base), [{ op: 'set_street', id: base.roads[0].id, set: { speed: 25 } }]), key = planKey(p, 20), res = Object.fromEntries(p.options.map((o) => [o.id, { key: JSON.stringify(o.ops), runs: [1] }])), live = (q, k = key) => Object.keys(liveRuns(q, res, k, planKey(q, 20))); assert.deepEqual(live(p), ['today', 'o1']);
  assert.deepEqual(live(ok(p, [{ op: 'set_street', id: base.roads[1].id, set: { speed: 25 } }])), ['today'], 'the changed option falls out'); assert.deepEqual(live(ok(p, [{ op: 'set_traffic', level: 1.1 }])), []); assert.deepEqual(live({ ...p, base: { ...base, origin: [1, 2] } }), [], 'another place'); assert.deepEqual(live({ ...p, name: 'Other' }), ['today', 'o1'], 'a plan given another name is the same plan');
});
