// "Safe to believe": what a planning team tried on Plan, and the answers that misled them. Each of these once came back as fine.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { area } from '../src/geo.js';
import { readOsm } from '../src/osm.js';
import { newProject, applyOps, resolve } from '../src/doc.js';
import { setUp, runOnce, lighten, streetShift, streetFlows } from '../src/study.js';
import { runChecks } from '../src/checks.js';
import { walkReport } from '../src/access.js';
import { overlap, inside, landUse } from '../src/land.js';
import { living, livingIn, blocks } from '../src/people.js';
import { readByRules, planPrompt } from '../src/ask.js';
import { toCsv } from '../src/output.js';

const base = readOsm(JSON.parse(fs.readFileSync(new URL('../samples/sample-district.json', import.meta.url))), { name: 'Sample district', sample: true }), fresh = () => newProject(base), today = setUp(fresh(), 'today');
const ok = (p, ops) => { const r = applyOps(p, ops); assert.deepEqual(r.errors, []); return r.project; }, checks = (p) => { const u = setUp(p); return Object.fromEntries(runChecks(u.view, u.net, u.facts, today).map((c) => [c.id, c])); };
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], lake = base.areas.find((a) => a.name === 'Mill Lake'), park = base.areas.find((a) => a.name === 'Lake Park'), plot = (ring, o = {}) => ({ op: 'add_plot', ring, use: 'homes', far: 2, ...o }), station = base.roads.find((r) => r.name === 'Station Road').id;

test('shared land is measured right, whatever the shape', () => {
  assert.ok(Math.abs(overlap(box(0, 0, 100, 100), box(50, 50, 100, 100)) - 2500) < 1); assert.equal(overlap(box(0, 0, 10, 10), box(20, 0, 10, 10)), 0); assert.ok(Math.abs(overlap(box(0, 0, 300, 300), box(10, 10, 20, 30)) - 600) < 1);
  const U = [[0, 0], [90, 0], [90, 60], [60, 60], [60, 20], [30, 20], [30, 60], [0, 60]]; assert.ok(Math.abs(overlap(U, box(0, 30, 90, 10)) - 600) < 1, 'a bay is not counted'); assert.ok(Math.abs(inside([[-10, 40], [100, 40]], U) - 60) < 1e-6);
});
test('homes in a lake are caught, and so are homes too near the shore', () => {
  const c = checks(ok(fresh(), [plot(lake.ring)])).water; assert.equal(c.status, 'fail'); assert.match(c.value, /ha on Mill Lake/); assert.equal(c.where.length, 1);
  const x = Math.max(...lake.ring.map((p) => p[0])), y = lake.ring.find((p) => p[0] === x)[1], near = checks(ok(fresh(), [plot(box(x + 1, y - 20, 40, 40), { setback: 1, cover: 0.9 })])).water; assert.equal(near.status, 'warn', near.value); assert.match(near.value, /Mill Lake, 9 m asked/);
  assert.equal(checks(ok(fresh(), [plot(box(215, -120, 100, 80))])).water.status, 'ok');
});
test('a stream through a plot and a street through a lake are caught; a street over a stream is a warning, a bridge is neither', () => {
  const b = { ...base, areas: [...base.areas, { id: 'st', kind: 'stream', line: [[260, -300], [260, 100]], name: 'Nala' }] }, S = (ops) => { const p = ok(newProject(b), ops), u = setUp(p); return runChecks(u.view, u.net, u.facts, today).find((c) => c.id === 'water'); };
  assert.equal(S([plot(box(215, -120, 100, 80))]).status, 'fail'); const over = { op: 'add_street', pts: [[230, -70], [290, -70]], cls: 'residential' }; assert.equal(S([over]).status, 'warn'); assert.equal(S([{ ...over, over: true }]).status, 'ok');
  const xs = lake.ring.map((p) => p[0]), ys = lake.ring.map((p) => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2; assert.equal(S([{ op: 'add_street', pts: [[Math.min(...xs) - 20, y], [Math.max(...xs) + 20, y]], cls: 'tertiary' }]).status, 'fail');
});
test('a park that is built on is flagged, counted as lost, and no longer a park to walk to', () => {
  const p = ok(fresh(), [plot(park.ring)]), c = checks(p), had = walkReport(today.view).kinds.park; assert.equal(c.parks.status, 'fail'); assert.match(c.parks.value, /of Lake Park built on/); assert.match(c.green.value, /less than today/); assert.equal(c.green.status, 'fail');
  assert.equal(resolve(p).places.filter((q) => q.kind === 'park').length, resolve(fresh()).places.filter((q) => q.kind === 'park').length - 1); assert.ok(walkReport(resolve(p), setUp(p).facts).kinds.park.share10 < had.share10); assert.equal(checks(ok(fresh(), [plot(park.ring, { use: 'park' })])).parks.status, 'ok');
});
test('the same land drawn twice is flagged and holds its homes once', () => {
  const ring = box(215, -120, 100, 80), one = setUp(ok(fresh(), [plot(ring)])), p = ok(fresh(), [plot(ring), plot(ring)]), two = setUp(p), n = (u) => u.facts.reduce((s, [, f]) => s + f.homes, 0); assert.equal(checks(p).twice.status, 'fail'); assert.ok(n(one) > 0); assert.equal(n(two), n(one)); assert.ok(Math.abs(two.demand.total - one.demand.total) < 1);
  assert.equal(checks(ok(fresh(), [plot(ring), plot(box(316, -120, 60, 80))])).twice.status, 'ok');
});

test('the buildings that stand today hold people, jobs and trips', () => {
  const t = livingIn(base.buildings); assert.ok(t.people > 1000 && t.jobs > 100); const b = { id: 'x', ring: box(0, 0, 10, 9), levels: 4, use: 'homes' }; assert.deepEqual([living(b).homes, living(b).people], [4, 16]); assert.equal(living({ ...b, use: 'minor' }).people, 0); assert.equal(living({ ...b, use: 'shops' }).homes, 3, 'homes above the shop');
  assert.ok(today.demand.total > today.demand.gates.reduce((s, g) => s + g.in, 0)); const sum = (l, k) => l.reduce((s, q) => s + q[k], 0), a = blocks(base, base.buildings), c = blocks(base, base.buildings.slice(500)); assert.deepEqual(a.map((q) => [q.key, q.x, q.y]), c.map((q) => [q.key, q.x, q.y]), 'the same places in every option'); assert.ok(sum(c, 'out') < sum(a, 'out')); assert.ok(a.length < 160);
  const none = setUp({ ...fresh(), traffic: { ...fresh().traffic, drive: 0 } }, 'today').demand; assert.equal(Math.round(none.total), Math.round(none.through), 'with nobody driving, only through traffic is left');
});
test('a worker that gets no buildings makes the same run', () => { const p = ok(fresh(), [plot(box(215, -120, 100, 80), { far: 4 })]), o = { seed: 2, minutes: 3, warm: 120 }, a = runOnce(p, 'o1', o), l = lighten(p), b = runOnce(l, 'o1', o); assert.equal(l.base.buildings.length, 0); assert.equal(a.km, b.km); assert.deepEqual(a.links, b.links); });
test('shares of a walk count people, not buildings', () => {
  const S = (far) => { const p = ok(fresh(), [plot(box(-560, -420, 140, 110), { far })]), u = setUp(p); return { w: walkReport(u.view, u.facts), id: u.facts[0][0].id, f: u.facts[0][1] }; }, a = S(0.2), b = S(8); assert.ok(b.f.people > 5 * a.f.people);
  const t = b.w.kinds.school.time.get(b.id) <= 600, d = b.w.kinds.school.share10 - a.w.kinds.school.share10; assert.ok(t ? d > 0.001 : d < -0.001, `${d}`); assert.match(checks(fresh())['walk-school'].value, /% of people/);
});

test('closing a street: the ones that take its traffic are named, the ones it spares too', () => {
  const p = ok(fresh(), [{ op: 'set_street', id: station, set: { closed: true } }]), runs = {}; for (const id of ['today', 'o1']) runs[id] = [1, 2, 3].map((seed) => runOnce(p, id, { seed, minutes: 8, warm: 240 }));
  const roads = [...resolve(p, 'today').source, ...resolve(p, 'o1').source], l = streetShift(runs, 'o1', roads), g = (n) => l.find((q) => q.name === n); assert.equal(g('Station Road').verdict, 'less'); assert.equal(g('Station Road').now, 0); const more = l.filter((q) => q.verdict === 'more'); assert.ok(more.length >= 2, more.map((q) => q.name).join()); for (const q of more) assert.ok(q.diff > q.ci && q.now > q.was);
  assert.equal(new Set(l.map((q) => q.key)).size, l.length); const same = streetShift({ today: runs.today, o1: runs.today }, 'o1', roads); assert.ok(same.every((q) => q.verdict === '' && q.diff === 0)); assert.ok(streetShift({ today: runs.today.slice(0, 2), o1: runs.o1.slice(0, 2) }, 'o1', roads).every((q) => q.verdict === ''), 'two runs are too few');
  const csv = toCsv(p, { today: Object.fromEntries(['door', 'delayKm', 'speed', 'served', 'stopsKm', 'km'].map((k) => [k, { mean: 1, ci: 1 }])), o1: Object.fromEntries(['door', 'delayKm', 'speed', 'served', 'stopsKm', 'km'].map((k) => [k, { mean: 1, ci: 1, diff: 0, verdict: '' }])) }, { o1: l }).split('\r\n'); assert.ok(csv.some((r) => /^"Vehicles on Station Road","an hour","\d+","\d+","0","0","-\d+","\d+","less"$/.test(r)), csv.find((r) => /Station/.test(r))); assert.equal(new Set(csv.filter(Boolean).map((r) => r.split('","').length)).size, 1, 'every row has the same columns');
});
test('the flow on a street in pieces is the mean over its length, both ways together', () => { const l = (id, len, alias) => ({ id: `${id}@a>b`, road: id, len, alias }), back = { id: 'w1@a<b', road: 'w1', len: 100 }, S = streetFlows({ links: [l('w1', 100), back, l('w1', 300, ['w2'])] }, [{ flow: 40 }, { flow: 10 }, { flow: 80 }]); assert.equal(S.w1, 80); assert.equal(S.w2, 80); });

test('what Plan cannot do is refused in plain words, and what it can do still works', () => {
  const v = { ...resolve(fresh()), level: 1 }, R = (t, s = null) => readByRules(t, v, s), no = (t, re, s) => { const r = R(t, s); assert.ok(r?.no, `${t}: ${JSON.stringify(r)}`); assert.match(r.no, re, t); assert.deepEqual(r.ops, []); };
  no('show me the contours', /height of the ground/); no('where does the rain go', /rain/); no('widen the drain on Canal Road', /drains/); no('lay a sewer along Station Road', /pipes/); no('add a bus lane on Stadium Road', /bus lanes/); no('add 500 homes', /Draw a plot/); no('close Station Road on Sundays', /one busy hour/); no('close Station Road to trucks', /all vehicles/); no('close Station Road between Canal Road and Temple Street', /^Plan changes Station Road as a whole, not a part of it\./); no('do not close Station Road', /Say only what should change/); no('how close is Station Road to the metro', /questions/); no('30 % more traffic on Station Road', /not for one street/); no('zone the north side residential', /whole zone/); no('close MG Road', /No street on this map/, { kind: 'street', ids: [station] });
  const w = (r) => (r.f + r.b) * r.laneW + 2 * (r.foot ?? 1.5), p = ok(fresh(), R('widen Stadium Road to 24 m').ops), r = resolve(p).source.find((q) => q.name === 'Stadium Road'); assert.ok(Math.abs(w(r) - 24) < 0.11, `${w(r)}`); no('widen Stadium Road to 12 m', /already 17 m/); no('narrow Stadium Road to 3 m', /narrow/); assert.match(R('widen Stadium Road to 24 m').say, /24 m wide, 6 lanes/);
  assert.equal(R('close Station Road and Canal Road').ops[0].ids.length, base.roads.filter((q) => ['Station Road', 'Canal Road'].includes(q.name)).length); assert.equal(R('30 km/h zone on Station Road').ops[0].set.speed, 30); assert.equal(R('offices with 10 floors', { kind: 'plot', ids: ['p1'] }).ops[0].set.use, 'offices'); no('open space on Station Road', /did not understand “space”/); assert.match(planPrompt(), /CANNOT/);
});
test('a scorecard says when the traffic is a guess', () => { const S = (p) => { const u = setUp(p, 'today'); return runChecks(u.view, u.net, u.facts, today, undefined, u.demand).find((c) => c.id === 'counts'); }; assert.deepEqual([S(fresh()).status, S(fresh()).value], ['warn', 'a guess']); const g = {}; for (const q of today.demand.gates) g[q.key] = { in: 100, out: 100 }; assert.equal(S({ ...fresh(), traffic: { ...fresh().traffic, gates: g } }).status, 'ok'); });
test('a plot on an empty map asks for nothing that is not there', () => { const l = landUse({ areas: [], source: [] }, []); assert.deepEqual([l.wet, l.parks, l.twice], [[], [], []]); assert.ok(area(lake.ring)); });
