// Headless tests of the plan document, the map reader, the network, zoning, walking and the prompt rules.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { area, inset, projector, degree, gridOf, offsetLine } from '../src/geo.js';
import { readOsm, parseOsmXml, parseOsmText, overpassQuery, keepsLeft } from '../src/osm.js';
import { buildNetwork, lightsAt, place } from '../src/network.js';
import { newProject, applyOps, resolve, readProject, optionOf } from '../src/doc.js';
import { plotFacts } from '../src/zoning.js';
import { walkReport } from '../src/access.js';
import { setUp, compare, webster, stats } from '../src/study.js';
import { runChecks } from '../src/checks.js';
import { readByRules, planPrompt, planState } from '../src/ask.js';
import { toGeoJSON, toCsv } from '../src/output.js';
import { tripsOf } from '../src/demand.js';
import { living } from '../src/people.js';

const J = JSON.parse(fs.readFileSync(new URL('../samples/sample-district.json', import.meta.url))), base = readOsm(J, { name: 'Sample district', sample: true }), fresh = () => newProject(base), square = [[0, 0], [100, 0], [100, 60], [0, 60]];
const ok = (p, ops) => { const r = applyOps(p, ops); assert.deepEqual(r.errors, []); return r.project; };

test('projection goes there and back', () => { const P = projector(17.42, 78.45), [x, y] = P.to(17.43, 78.46), [a, b] = P.from(x, y); assert.ok(Math.abs(a - 17.43) < 1e-9 && Math.abs(b - 78.46) < 1e-9); assert.ok(Math.abs(y - 1106.7) < 0.5); });
test('lengths are right both ways: WGS 84 metres in a degree, as published', () => { // Bowring's series, the one in the usual tables
  for (const la of [0, 17.4, 51.5, -33.9, 60.2]) { const p = (la * Math.PI) / 180, y = 111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), x = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p), d = degree(la); assert.ok(Math.abs(d.y / y - 1) < 2e-6 && Math.abs(d.x / x - 1) < 2e-6, `${la}: ${d.y} ${y}, ${d.x} ${x}`); }
  assert.ok(Math.abs(degree(17.4, true).y / degree(17.4).y - 1.0058) < 1e-4);
});
test('a plan opened before the length was put right still goes back to the same place on the map', () => {
  const old = { ...base }; delete old.earth; const at = [120, 480], way = { ...old, roads: [{ ...base.roads[0], pts: [at, [220, 480]] }] }, p = newProject(way), v = resolve(p), c = toGeoJSON(p, v, []).features[0].geometry.coordinates[0], w = projector(...base.origin, true).from(...at); assert.ok(Math.abs(c[1] - w[0]) < 1e-6 && Math.abs(c[0] - w[1]) < 1e-6); assert.equal(base.earth, 'wgs84'); assert.ok(Math.abs(gridOf(base).from(...at)[0] - w[0]) > 2e-5, 'a new map uses the right length');
});
test('a setback pulls a plot in by the same distance on every side, and says when nothing is left', () => { assert.equal(Math.round(area(inset(square, 10))), 80 * 40); assert.equal(inset(square, 31), null); assert.ok(Math.abs(area(inset([[0, 0], [100, 0], [50, 80]], 5))) < 4000); });
test('a street moved sideways keeps its distance at a bend', () => { const o = offsetLine([[0, 0], [50, 0], [50, 50]], 5); assert.deepEqual(o[1].map(Math.round), [45, 5]); });

test('the sample district reads as a real file would', () => { assert.ok(base.roads.length > 15 && base.buildings.length > 1000); assert.equal(base.left, true); assert.equal(base.source.credit, ''); assert.ok(base.quality.lanes > 0 && base.quality.lanes < 1); });
test('.osm XML and Overpass JSON give the same map', () => {
  const xml = `<?xml version="1.0"?><osm version="0.6"><bounds minlat="51.0" minlon="0.0" maxlat="51.01" maxlon="0.01"/><node id="1" lat="51.001" lon="0.001"/><node id="2" lat="51.005" lon="0.005"><tag k="highway" v="traffic_signals"/></node><node id="3" lat="51.009" lon="0.009"/><way id="9"><nd ref="1"/><nd ref="2"/><nd ref="3"/><tag k="highway" v="primary"/><tag k="name" v="King&apos;s &amp; Queen&#39;s Road"/><tag k="maxspeed" v="30 mph"/><tag k="lanes" v="3"/></way></osm>`;
  const a = readOsm(parseOsmText(xml)), b = readOsm({ elements: parseOsmXml(xml).elements }); assert.equal(a.roads[0].name, "King's & Queen's Road"); assert.equal(a.roads[0].speed, 48); assert.deepEqual([a.roads[0].f, a.roads[0].b], [2, 1]); assert.equal(a.source.credit, '© OpenStreetMap contributors'); assert.deepEqual(a.signals, ['2']); assert.equal(b.roads.length, 1); assert.equal(a.left, true);
});
test('files that are not maps are refused in plain words', () => { assert.throws(() => parseOsmText('<gpx></gpx>'), /holds no OpenStreetMap streets/); assert.throws(() => parseOsmText('{"a":1}'), /holds no OpenStreetMap streets\. Export the area/); assert.throws(() => readOsm({ elements: [{ type: 'node', id: 1, lat: 1, lon: 1 }] }), /no streets/); });
test('one-way, reversed one-way and private roads', () => {
  const N = [1, 2, 3].map((i) => ({ type: 'node', id: i, lat: 51 + i / 1000, lon: 0 })), w = (id, tags) => ({ type: 'way', id, nodes: [1, 2, 3], tags });
  const r = readOsm({ elements: [...N, w(1, { highway: 'residential', oneway: '-1' }), w(2, { highway: 'residential', access: 'private' }), w(3, { highway: 'motorway' }), w(4, { highway: 'footway' })] }); assert.deepEqual(r.roads.map((q) => q.id), ['w1', 'w3']); assert.equal(r.roads[0].b, 0); assert.ok(r.roads[0].pts[0][1] > r.roads[0].pts[2][1]); assert.equal(r.roads[1].b, 0); assert.equal(r.walks.length, 1);
});
test('the map query asks for one box and nothing else', () => { const q = overpassQuery([17.4, 78.4, 17.41, 78.41]); assert.match(q, /17\.400000,78\.400000,17\.410000,78\.410000/); assert.doesNotMatch(q, /user|email/i); });
test('which side traffic keeps', () => { assert.ok(keepsLeft(17.4, 78.4) && keepsLeft(51.5, -0.1) && keepsLeft(-33.8, 151)); assert.ok(!keepsLeft(60.17, 24.9) && !keepsLeft(40.7, -74) && !keepsLeft(48.8, 2.3)); });

test('the network: every turn joins real lanes, and nobody turns against the traffic side', () => {
  const { net } = setUp(fresh(), 'today'); assert.ok(net.links.length > 100); assert.ok(net.junctions.some((j) => j.control === 'signal') && net.junctions.some((j) => j.control === 'priority'));
  for (const c of net.conns) { assert.ok(c.lo >= 0 && c.hi < c.from.lanes && c.lo <= c.hi); for (let k = c.lo; k <= c.hi; k++) assert.ok(c.map[k] >= 0 && c.map[k] < c.to.lanes); assert.ok(c.len > 0 && c.v > 0); }
  const l = net.links.find((q) => q.twin >= 0 && q.lanes > 1), p = place(l, 5, 0, net.side), t = net.links[l.twin], q = place(t, t.len - 5, 0, net.side); assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 6, 'the two kerbs are on opposite sides');
});
test('signals: one green group at a time, with amber and all-red between', () => { const { net } = setUp(fresh(), 'today'), j = net.junctions.find((q) => q.plan); for (let t = 0; t < j.plan.cycle * 2; t++) { const on = new Set(); for (const [l, s] of lightsAt(j, t)) if (s.st !== 'r') on.add(j.plan.phases.findIndex((p) => p.links.includes(l))); assert.ok(on.size <= 1); } });

test('changing a street on Today starts an option and leaves Today alone', () => { const p = fresh(), id = base.roads[0].id, r = applyOps(p, [{ op: 'set_street', id, set: { speed: 20 } }]); assert.equal(p.options.length, 1); assert.equal(r.project.options.length, 2); assert.equal(resolve(r.project).roads.find((q) => q.id === id).speed, 20); assert.equal(resolve(r.project, 'today').roads.find((q) => q.id === id).speed, base.roads[0].speed); assert.equal(r.project.base, base, 'the imported map is never touched'); });
test('bad ops are refused one by one and the rest still land', () => { const r = applyOps(fresh(), [{ op: 'set_street', id: 'nope', set: { speed: 30 } }, { op: 'set_street', id: base.roads[0].id, set: { speed: 900 } }, { op: 'set_street', id: base.roads[0].id, set: { f: 0, b: 0 } }, { op: 'fly' }, { op: 'set_street', id: base.roads[0].id, set: { speed: 30 } }]); assert.equal(r.errors.length, 4); assert.equal(optionOf(r.project).ops.length, 1); });
test('locks hold for everyone, and only the user can lift them', () => { const id = base.roads[0].id; let p = ok(fresh(), [{ op: 'lock', id }]); assert.match(applyOps(p, [{ op: 'set_street', id, set: { closed: true } }], { by: 'ai' }).errors[0], /locked/); assert.match(applyOps(p, [{ op: 'unlock', id }], { by: 'ai' }).errors[0], /Only you/); p = ok(p, [{ op: 'unlock', id }]); ok(p, [{ op: 'set_street', id, set: { closed: true } }]); });
test('a new street joins what it touches and crosses', () => {
  const p = ok(fresh(), [{ op: 'add_street', pts: [[-500, -220], [-100, -210]], cls: 'tertiary', name: 'Link' }]), v = resolve(p), s = v.roads.find((r) => r.id === 's1'), shared = s.nodes.filter((n) => v.roads.some((r) => r !== s && r.nodes.includes(n))); assert.ok(shared.length >= 1); const net = buildNetwork(v.roads, { left: true, box: v.box }); assert.ok(net.links.some((l) => l.road === 's1' && l.core));
  const over = resolve(ok(fresh(), [{ op: 'add_street', pts: [[-500, -220], [-100, -210]], cls: 'tertiary', over: true }])).roads.find((r) => r.id === 's1'); assert.ok(over.nodes.length < s.nodes.length + 1 && over.bridge);
});
test('closing a street takes it off the network; reopening brings it back', () => { const r = base.roads.find((q) => q.name === 'Station Road'); let p = ok(fresh(), [{ op: 'set_street', id: r.id, set: { closed: true } }]); assert.ok(!setUp(p).net.links.some((l) => l.road === r.id)); p = ok(p, [{ op: 'set_street', id: r.id, set: { closed: false } }]); assert.ok(setUp(p).net.links.some((l) => l.road === r.id)); });
test('a roundabout replaces the junction with a one-way ring that every arm meets', () => {
  const { net } = setUp(fresh(), 'today'), j = net.junctions.find((q) => q.control === 'signal' && q.ways === 4), p = ok(fresh(), [{ op: 'set_junction', at: j.key, type: 'roundabout' }]), n = setUp(p).net, ring = n.links.filter((l) => l.round); assert.equal(ring.length, 4); assert.equal(n.junctions.filter((q) => q.control === 'roundabout').length, 4); assert.ok(ring.every((l) => l.twin < 0 && l.core));
  const c = ring[0], m = c.pts[Math.floor(c.pts.length / 2)], a = c.pts[0], z = (a[0] - j.x) * (m[1] - j.y) - (a[1] - j.y) * (m[0] - j.x); assert.ok(z < 0, 'clockwise where traffic keeps left');
});
test('undo is exact: the project before an op is still whole', () => { const p = fresh(), s = JSON.stringify(p.options); applyOps(p, [{ op: 'add_plot', ring: square, use: 'homes' }]); assert.equal(JSON.stringify(p.options), s); });
test('a plan survives being saved and opened; other files do not pass for one', () => { const p = ok(fresh(), [{ op: 'add_plot', ring: square, use: 'mixed', far: 3 }]), q = readProject(JSON.stringify(p)); assert.deepEqual(resolve(q).plots, resolve(p).plots); assert.throws(() => readProject('{"format":"x"}'), /not an Alloy Plan/); assert.throws(() => readProject('{"format":"alloy-plan","version":99}'), /newer/); });

test('zoning sums: floor space, floors, homes, height limit', () => {
  const f = plotFacts({ ring: square, use: 'homes', far: 2, cover: 0.4, setback: 4 }); assert.equal(f.area, 6000); assert.equal(Math.round(f.gfa), 12000); assert.equal(f.floors, 5); assert.equal(f.homes, 133); assert.ok(Math.abs(area(f.ring) - 2400) < 30);
  const h = plotFacts({ ring: square, use: 'homes', far: 6, cover: 0.4, setback: 4, maxH: 15 }); assert.equal(h.floors, 4); assert.ok(h.gfa < 6 * 6000); assert.match(h.notes.join(), /height limit/); assert.equal(plotFacts({ ring: square, use: 'homes', setback: 31 }).gfa, 0); assert.equal(plotFacts({ ring: square, use: 'park' }).park, 6000);
});
test('homes send cars out in the morning and offices draw them in', () => { const h = plotFacts({ ring: square, use: 'homes' }, 'am'), o = plotFacts({ ring: square, use: 'offices' }, 'am'); assert.ok(h.out > h.in && o.in > o.out); assert.ok(plotFacts({ ring: square, use: 'homes' }, 'pm').in > plotFacts({ ring: square, use: 'homes' }, 'pm').out); });
test('every option gets the same traffic: closing, widening, one-way and new streets move it, they do not lose or make it', () => {
  const sum = (d, k) => Math.round(d.gates.reduce((a, g) => a + g[k], 0)), t = setUp(fresh(), 'today').demand, r = base.roads.find((q) => q.name === 'Station Road'), g = t.gates.filter((q) => q.road === r.id);
  assert.ok(g.length, 'the street reaches the edge'); const edge = Math.max(...t.gates.map((q) => q.x)), side = t.gates.filter((q) => q.x > edge - 5).sort((a, b) => a.y - b.y), y = (side[0].y + side[1].y) / 2;
  for (const op of [{ op: 'set_street', id: r.id, set: { closed: true } }, { op: 'set_street', id: r.id, set: { f: 4, b: 4 } }, { op: 'set_street', id: r.id, set: { b: 0 } }, { op: 'add_street', pts: [[edge - 260, y], [edge + 40, y]], cls: 'primary' }]) { const d = setUp(ok(fresh(), [op])).demand; assert.ok(Math.abs(sum(d, 'in') - sum(t, 'in')) <= 1, `${JSON.stringify(op)}: in ${sum(d, 'in')} against ${sum(t, 'in')}`); assert.ok(Math.abs(sum(d, 'out') - sum(t, 'out')) <= 1, `${JSON.stringify(op)}: out ${sum(d, 'out')} against ${sum(t, 'out')}`); assert.ok(Math.abs(d.total - t.total) < 0.02 * t.total); }
});
test('a new plot adds its trips and takes away those of the buildings it replaces', () => { const p = ok(fresh(), [{ op: 'add_plot', ring: [[215, -120], [330, -118], [332, -22], [214, -20]], use: 'homes', far: 4 }]), a = setUp(p, 'today').demand.total, b = setUp(p).demand.total, f = setUp(p).facts[0][1], left = new Set(resolve(p).buildings.map((q) => q.id)), gone = base.buildings.filter((q) => !left.has(q.id)).reduce((s, q) => s + tripsOf(living(q), 'pm', 0.35).out, 0); assert.ok(gone > 0 && f.out > 0); assert.ok(Math.abs(b - a - (f.out - gone)) < 2, `${b - a} against ${f.out - gone}`); });

test('walking times follow the paths, and a new stop shortens them', () => { const p = fresh(), v = resolve(p), a = walkReport(v).kinds.school, w = walkReport(resolve(ok(p, [{ op: 'add_place', kind: 'school', x: 500, y: -300 }]))).kinds.school; assert.ok(w.share10 > a.share10); for (const [id, t] of a.time) assert.ok(w.time.get(id) <= t + 1e-6); const b = v.buildings.find((q) => a.time.get(q.id) < Infinity), s = v.places.find((q) => q.kind === 'school'), d = Math.hypot(b.ring[0][0] - s.x, b.ring[0][1] - s.y); assert.ok(a.time.get(b.id) * 1.33 > d * 0.8, 'never faster than a straight line'); });
test('the scorecard catches a street that is too wide, a plot on a street and a plot with none', () => {
  const r = base.roads.find((q) => q.name === 'Neem Street'), today = setUp(fresh(), 'today'), S = (p) => { const u = setUp(p); return Object.fromEntries(runChecks(u.view, u.net, u.facts, today).map((c) => [c.id, c.status])); };
  assert.equal(S(ok(fresh(), [{ op: 'set_street', id: r.id, set: { f: 3, b: 3 } }])).fit, 'fail'); assert.equal(S(ok(fresh(), [{ op: 'add_plot', ring: [[-60, -60], [60, -60], [60, 60], [-60, 60]] }])).over, 'fail'); assert.equal(S(fresh()).reach, 'ok');
});
test('the difference between options counts only when it stands clear of the noise', () => {
  const R = (a) => a.map((v) => ({ delayKm: v, speed: 30, door: 100, served: 90, stopsKm: 1, km: 100, trips: 90, arrived: 90, asked: 100 })); const t = compare({ today: R([50, 52, 48, 51]), a: R([40, 42, 38, 41]), b: R([49, 54, 47, 52]) }); assert.equal(t.a.delayKm.verdict, 'better'); assert.equal(t.b.delayKm.verdict, 'no clear change'); assert.equal(compare({ today: R([50, 51]), a: R([10, 11]) }).a.delayKm.verdict, 'too few runs'); assert.ok(Math.abs(stats([1, 2, 3]).mean - 2) < 1e-9);
});
test('green time goes to the busier road', () => { const j = { plan: { amber: 3, red: 2, phases: [{ links: [0] }, { links: [1] }] } }, w = webster(j, [{ flow: 900, lanes: 2 }, { flow: 150, lanes: 1 }]); assert.ok(w.green[0] > w.green[1] * 2 && w.cycle >= 40 && w.cycle <= 150); });

test('the prompt works with no model', () => {
  const v = resolve(fresh()), id = v.roads.find((r) => r.name === 'Station Road').id, R = (t, s) => readByRules(t, v, s); assert.deepEqual(R('Close Station Road to cars').ops, [{ op: 'set_street', ids: [id], set: { closed: true } }]); assert.equal(R('make it one way', { kind: 'street', ids: [id] }).ops[0].set.b, 0); assert.equal(R('30 km/h zone', { kind: 'street', ids: [id] }).ops[0].set.speed, 30); assert.equal(R('roundabout here', { kind: 'junction', at: '5' }).ops[0].type, 'roundabout'); assert.ok(Math.abs(R('20 % more traffic').ops[0].level - 1.2) < 1e-9); assert.equal(R('offices with fsi 3.5', { kind: 'plot', ids: ['p1'] }).ops[0].set.far, 3.5); assert.equal(R('compare the options').run, 'compare'); assert.equal(R('write me a poem'), null);
  for (const t of ['Close Station Road to cars', '20 % more traffic']) ok(fresh(), R(t).ops);
});
test('what a model is told names real streets and carries no key', () => { const u = setUp(fresh(), 'today'), s = JSON.stringify(planState(fresh(), u.view, u.net, null, null)); assert.match(s, /Station Road/); assert.ok(s.length < 60000); assert.match(planPrompt(), /"op":"set_street"/); assert.doesNotMatch(s, /api|key/i); });
test('exports carry the map credit and licence', () => { const osm = { ...base, source: { ...base.source, credit: '© OpenStreetMap contributors', licence: 'ODbL 1.0' } }, p = ok(newProject(osm), [{ op: 'add_plot', ring: square }]), u = setUp(p), g = toGeoJSON(p, u.view, u.facts); assert.match(g.licence, /ODbL/); assert.match(g.attribution, /OpenStreetMap/); assert.ok(g.features.some((f) => f.properties.layer === 'plot')); const r = Array.from({ length: 3 }, (_, i) => ({ delayKm: 50 + i, speed: 30, time: 100, served: 90, stopsKm: 1, km: 100 })), c = toCsv(p, compare({ today: r, o1: r })); assert.match(c.split('\r\n')[0], /Option A verdict/); });
