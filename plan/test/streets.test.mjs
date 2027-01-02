// What stops at a line, which junction a signal belongs to, what is one street, and what the words and the lists make of its name.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { readOsm } from '../src/osm.js'; import { newProject, applyOps, resolve } from '../src/doc.js'; import { setUp, streetShift } from '../src/study.js'; import { Sim } from '../src/sim.js'; import { crossroads, od, inFrom } from '../src/bench.js';
import { armsOf } from '../src/count.js'; import { countForm } from '../src/ui/counts.js'; import { findable, search } from '../src/find.js'; import { oneWay, widerBy } from '../src/street.js'; import * as street from '../src/street.js'; import { readByRules, planState } from '../src/ask.js'; import { plotFacts, PLOT_DEFAULTS } from '../src/zoning.js';
const m = 1 / 110574, k = 1 / (111320 * Math.cos((17.4 * Math.PI) / 180)), N = (id, x, y, tags) => ({ type: 'node', id, lat: 17.4 + y * m, lon: 78.4 + x * k, ...(tags ? { tags } : {}) }), W = (id, nodes, tags) => ({ type: 'way', id, nodes, tags }), read = (...elements) => readOsm({ elements }, {});
const base = readOsm(JSON.parse(fs.readFileSync(new URL('../samples/sample-district.json', import.meta.url))), { name: 'S', sample: true }), ok = (p, ops, o) => { const r = applyOps(p, ops, o); assert.deepEqual(r.errors, []); return r.project; }, ids = (n) => base.roads.filter((r) => r.name === n).map((r) => r.id), say = (p, text, sel) => { const D = setUp(p); return readByRules(text, { ...D.view, net: D.net, level: 1 }, sel); };

// ── the line at a red light and at a give way
for (const [mood, free] of [['calm', 0], ['usual', 0.5], ['pushy', 0.9]]) test(`${mood} two-wheelers stop at a red light, in a lane or between lanes`, () => {
  const net = crossroads({ arm: 300, left: true, main: { f: 1, b: 1, cls: 'primary' }, ctl: { type: 'signal', cycle: 100, green: [45, 45] } }), s = new Sim(net, od(net, [['W', 300, { E: 1 }]]), { mix: { two: 1 }, moods: { [mood]: 1 }, free, informed: 0 }, { seed: 4 }), l = inFrom(net, 'W'); let red = 0, all = 0;
  while (s.t < 1800) { const was = new Set(l.veh); s.step(); for (const c of l.conns) for (const v of c.veh) if (was.has(v)) { all++; if (l.light === 'r' && l.redFor > 1.5) red++; } } assert.ok(all > 80, `${all} crossed`); assert.equal(red, 0, `${red} of ${all} crossed on red`);
});
for (const type of ['priority', 'allway']) test(`two-wheelers from the side road go in only when there is room (${type})`, () => {
  const net = crossroads({ arm: 300, left: true, main: { f: 1, b: 1, cls: 'primary' }, side: { cls: 'residential' }, ctl: { type } }), S = inFrom(net, 'S').i; let side = 0, rolled = 0;
  class Seen extends Sim { pass(v, rec) { if (v.path.conns !== undefined && v.nc && v.path.to.key === 'C' && v.nc.from.i === S) { side++; if (!v.commit) rolled++; } super.pass(v, rec); } }
  new Seen(net, od(net, [['W', 900, { E: 1 }], ['S', 150, { N: 1 }]]), { mix: { two: 1 }, moods: { usual: 1 }, free: 0, informed: 0 }, { seed: 4 }).run(3600); assert.ok(side > 60, `${side} crossed`); assert.equal(rolled, 0, `${rolled} of ${side} were never let in`);
});

// ── signals on the map
for (const d of [20, 28, 36, 39]) test(`a lane that joins ${d} m from a signal gets no lights of its own`, () => {
  const b = read(N(1, -300, 0), N(2, 0, 0, { highway: 'traffic_signals' }), N(3, d, 0), N(4, 300, 0), N(5, 0, -300), N(6, 0, 300), N(7, d, -200), W(1, [1, 2, 3, 4], { highway: 'primary', name: 'Main' }), W(2, [5, 2, 6], { highway: 'secondary', name: 'Cross' }), W(3, [3, 7], { highway: 'residential', name: 'Lane' }));
  const { net } = setUp(newProject(b)), J = net.junctions.filter((j) => j.ways > 2); assert.deepEqual(J.map((j) => [j.nodes.join(), j.control]).sort(), [['2', 'signal'], ['3', 'priority']]);
});
test('signals drawn on the approaches, before the crossing, still belong to it', () => {
  const b = read(N(1, -300, 0), N(11, -25, 0, { highway: 'traffic_signals' }), N(2, 0, 0), N(12, 25, 0, { highway: 'traffic_signals' }), N(4, 300, 0), N(5, 0, -300), N(6, 0, 300), W(1, [1, 11, 2, 12, 4], { highway: 'primary', name: 'Main' }), W(2, [5, 2, 6], { highway: 'secondary', name: 'Cross' })); assert.equal(setUp(newProject(b)).net.byKey.get('2').control, 'signal');
});

// ── lanes and rules as they are written on the map
const lanes = (tags) => { const r = read(N(1, 0, 0), N(2, 0, 400), N(3, 400, 0), W(1, [1, 2], { highway: 'secondary', name: 'A', ...tags }), W(2, [1, 3], { highway: 'residential' })).roads.find((q) => q.name === 'A'); return r && [r.f, r.b, !!r.gl]; };
test('lanes given for one direction leave the rest to the other, and a street closed to cars but open to buses is no street for cars', () => {
  assert.deepEqual(lanes({ lanes: '3', 'lanes:backward': '2' }), [1, 2, false]); assert.deepEqual(lanes({ lanes: '3', 'lanes:forward': '2' }), [2, 1, false]); assert.deepEqual(lanes({ lanes: '4', 'lanes:backward': '1' }), [3, 1, false]); assert.deepEqual(lanes({ 'lanes:forward': '2', 'lanes:backward': '1' }), [2, 1, false]);
  assert.equal(lanes({ motorcar: 'no' }), undefined); assert.ok(lanes({ motorcar: 'yes', motor_vehicle: 'no' })); assert.ok(lanes({}));
});
test('one-way keeps the lanes a street has', () => { const p = newProject(base), l = resolve(p).source.filter((r) => r.name === 'Stadium Road'), v = resolve(ok(p, oneWay(l))); assert.deepEqual(v.source.filter((r) => r.name === 'Stadium Road').map((r) => [r.f + r.b, r.f * r.b]), l.map((r) => [r.f + r.b, 0])); });

// ── one street, and two that share a name
const two = () => ok(newProject(base), [{ op: 'add_street', pts: [[-500, -400], [-440, -400]], cls: 'tertiary', name: 'New street' }, { op: 'add_street', pts: [[400, 400], [460, 400]], cls: 'tertiary', name: 'New street' }]);
test('two streets apart from each other are two streets, though they have one name', () => {
  const p = two(), D = setUp(p), l = D.view.source.filter((r) => r.name === 'New street'); assert.equal(l.length, 2); assert.equal(findable(D).filter((e) => e.group === 'Street' && e.name === 'New street').length, 2); assert.deepEqual(street.piecesOf(D.view.source, l[1].id).map((r) => r.id), [l[1].id]);
  assert.match(say(p, 'close New street').no, /2 separate streets here are called New street\. Tap the one you mean/); assert.deepEqual(say(p, 'close New street', { kind: 'street', ids: [l[1].id], name: 'New street' }).ops, [{ op: 'set_street', ids: [l[1].id], set: { closed: true } }]);
  assert.equal(planState(p, D.view, D.net, null).streets.filter((s) => s.name === 'New street').length, 2); const run = (v) => ({ streets: { [l[0].id]: v, [l[1].id]: 0 } }), g = streetShift({ today: [run(0), run(0), run(0)], o1: [run(100), run(101), run(99)] }, 'o1', D.view.source).filter((q) => q.name === 'New street'); assert.deepEqual(g.map((q) => [q.ids.join(), q.verdict]).sort(), [[l[0].id, 'more'], [l[1].id, '']].sort(), 'traffic on one is not shared out over the other');
});
test('the pieces of one street stay one, over a divided road and a missing block', () => {
  const v = resolve(newProject(base)).source; for (const n of new Set(base.roads.map((r) => r.name).filter(Boolean))) { const l = v.filter((r) => r.name === n); assert.equal(street.piecesOf(v, l[0].id).length, l.length, n); }
});
test('a street that is drawn has a name of its own, and can be given another', () => {
  const v = resolve(two()).source; assert.equal(street.freshName(v), 'New street 2'); assert.equal(street.freshName(base.roads), 'New street'); const p = two(), id = resolve(p).source.find((r) => r.name === 'New street').id, q = resolve(ok(p, [{ op: 'set_street', id, set: { name: 'Lake Road' } }])).source; assert.equal(q.find((r) => r.id === id).name, 'Lake Road'); assert.equal(q.filter((r) => r.name === 'New street').length, 1);
});
test('a street with “&” in its name can be named in a request', () => {
  const p = ok(newProject(base), [{ op: 'add_option' }, { op: 'set_street', ids: ids('Neem Street'), set: { name: 'J&K Road' } }, { op: 'set_street', ids: ids('Gulmohar Street'), set: { name: 'Prof. Rao Street' } }]), done = (t) => say(p, t).ops.map((o) => [...new Set(o.ids.map((id) => resolve(p).source.find((r) => r.id === id).name)), ...Object.keys(o.set)]);
  for (const t of ['close J&K Road', 'close J & K road', 'close J and K Road', 'close j k road']) assert.deepEqual(done(t), [['J&K Road', 'closed']], t); assert.deepEqual(done('close Prof. Rao Street'), [['Prof. Rao Street', 'closed']]); assert.deepEqual(done('close J&K Road & Stadium Road').flat().sort(), ['J&K Road', 'Stadium Road', 'closed']);
});
test('the list has the stops and places, and each piece of a street', () => {
  const D = setUp(newProject(base)), l = findable(D), places = D.view.places.filter((q) => !q.id.startsWith('park:')); assert.ok(places.length); assert.equal(l.filter((e) => e.group === 'Place').length, places.length); assert.deepEqual(l.find((e) => e.group === 'Place').sel.kind, 'place'); assert.equal(l.filter((e) => e.group === 'Piece' && e.name === 'Neem Street').length, ids('Neem Street').length); assert.ok(l.every((e) => e.name && !/undefined/.test(e.name + e.note)));
  assert.equal(search(l, 'station road street')[0].group, 'Street', 'the whole street comes first'); assert.equal(new Set(l.map((e) => e.key)).size, l.length);
});

// ── counting where five roads meet
test('two ways to the right are told apart in a count', () => {
  const b = read(N(1, -300, 0), N(2, 0, 0, { highway: 'traffic_signals' }), N(4, 300, 0), N(5, 0, -300), N(6, 0, 300), N(7, 250, -200), W(1, [1, 2, 4], { highway: 'primary', name: 'Main Road' }), W(2, [5, 2, 6], { highway: 'secondary', name: 'Cross Road' }), W(3, [2, 7], { highway: 'tertiary', name: 'Diagonal Road' })), D = setUp(newProject(b)), list = armsOf(D.net, D.net.byKey.get('2'));
  for (const a of list) assert.equal(new Set(a.turns.map((t) => t.say)).size, a.turns.length, `${a.side}: ${a.turns.map((t) => t.say)}`); const html = countForm('2', list, null, null, [], String), labels = [...html.matchAll(/aria-label="([^"]+)"/g)].map((q) => q[1]).filter((t) => /from the/.test(t)); assert.equal(new Set(labels).size, labels.length); assert.match(html, /Diagonal Road/);
});
test('a school says that the children brought to it are not in the trips', () => { const f = plotFacts({ ...PLOT_DEFAULTS, id: 'p1', use: 'school', ring: [[0, 0], [100, 0], [100, 100], [0, 100]] }); assert.match(f.notes.join(' '), /children brought by car, van or bus are not in these trips/); });
test('a width stepped on all pieces goes from each piece’s own width, and a piece at the end of what is possible stays there', () => {
  const P = [{ id: 'a', foot: 1.5, laneW: 3, park: 6 }, { id: 'b', foot: 3.5, laneW: 3.25, park: 2 }, { id: 'c', laneW: 3, park: 0 }], to = (k, by) => widerBy(P, k, by).map((o) => [o.ids.join(), o.set[k]]);
  assert.deepEqual(to('foot', 0.5), [['a,c', 2], ['b', 4]]); assert.deepEqual(to('foot', -2), [['a,c', 0], ['b', 1.5]]); assert.deepEqual(to('laneW', 0.25), [['a,c', 3.25], ['b', 3.5]]); assert.deepEqual(to('park', 0.5), [['b', 2.5], ['c', 0.5]]); assert.deepEqual(to('park', -0.5), [['a', 5.5], ['b', 1.5]]); assert.deepEqual(to('cycle', -0.5), []);
  assert.deepEqual(widerBy([P[0]], 'park', 0.5), [{ op: 'set_street', ids: ['a'], set: { park: 6.5 } }], 'the step is refused with its reason');
});
