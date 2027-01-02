// What a sentence about a size may not do: lose its minus sign, give a false reason, round a case further than its two halves can join, or take "a battery" for the name of a part.
//   node --test test_signs_and_limits.mjs   (the builds run on the stand-in kernel)
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js'; import { caseSize, cornersThatJoin, fittedLength, stationsForAI } from '../packages/core/src/enclosure-stations.js';
import { caseScrews } from '../packages/core/src/clamshell-design.js'; import { localPlan } from './src/local-prompt.js'; import { readMinus } from './src/minus-words.js'; import { readWall, noSuchPart } from './src/case-words.js'; import { starterProject } from './src/starter.js'; import { standInSession } from './tools/standin/kernel.mjs';
const apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, design = (o = {}) => apply(starterProject(), [{ op: 'design_enclosure', ...o }]), CASE = design(), wallOf = (P) => +P.features.find((f) => f.type === 'enclosure').wall;

test('a minus sign turns the change round, and a size below zero is refused with what to say', () => {
  for (const [t, w] of [['make the walls 3 mm', 3], ['increase the walls by -0.3 mm', 1.3], ['make the walls -0.3 mm thicker', 1.3], ['reduce the walls by -1 mm', 2.6], ['add -0.2 mm to the walls', 1.4]]) { const r = localPlan(t, CASE); assert.equal(wallOf(apply(CASE, r.ops)), w, `${t}: ${r.say}`); }
  for (const [t, re] of [['walls -2 mm', /"2 mm thinner"/], ['make the walls −2 mm', /"2 mm thinner"/], ['clearance -1 mm', /"1 mm less clearance"/], ['corner radius -5', /"sharper corners"/], ['make it -20 mm long', /"20 mm smaller"/]]) { const r = localPlan(t, CASE); assert.deepEqual(r.ops, [], t); assert.equal(r.run, null); assert.match(r.say, /^Nothing changed\. A size can't be below zero/, t); assert.match(r.say, re, t); }
  const two = localPlan('make the lid black and the walls -2 mm', CASE); assert.deepEqual(two.ops.map((o) => o.op), ['set_body_color']); assert.match(two.say, /Cap black.*Not done: A size can't be below zero/);
});
test('a sign that belongs to a place, a turn, a temperature, a range or a name is left alone', () => {
  for (const t of ['move the sensor by -5 mm in x', 'rotate it -90 degrees', 'use it at -10 °C', 'it sits at -20 C outside', 'walls 2 - 3 mm', 'engrave "-5 V" on the lid', 'rename SW1 to SW-1', 'a two-part case, 2 mm walls', 'tolerance +-0.2 mm']) assert.deepEqual(readMinus(t), { text: t, no: null }, t);
});
test('a case that was made longer by hand may be made shorter, down to what its parts need, and that number is said', () => {
  const fit = caseSize(CASE).length, long = apply(CASE, localPlan('make it 80 mm long', CASE).ops); assert.equal(caseSize(long).length, 80);
  const less = localPlan('make it 75 mm long', long), P = apply(long, less.ops); assert.equal(caseSize(P).length, 75, less.say); assert.doesNotMatch(less.say, /parts set the length/);
  const back = localPlan(`make it ${fit} mm long`, P); assert.equal(caseSize(apply(P, back.ops)).length, fit);
  const no = localPlan('make it 60 mm long', long); assert.deepEqual(no.ops, []); assert.match(no.say, new RegExp(`The parts need a case ${String(fit).replace('.', '\\.')} mm long, so it cannot be 60 mm`)); assert.match(localPlan('make it 60 mm long', CASE).say, /The parts set the length/);
  assert.equal(fittedLength(CASE, () => { throw new Error('not asked for'); }), fit, 'no length was asked for: it is the one there is');
});
test('corners are rounded as far as the joint between the halves and their screws allow, and the built case passes its joint checks', async () => {
  const S = standInSession();
  for (const architecture of ['clamshell', 'snap']) {
    const P = design({ architecture }), r = localPlan('20 mm corner radius', P), got = Math.max(...stationsForAI(apply(P, r.ops)).stations.map((q) => q.radius_bottom_mm)); assert.match(r.say, architecture === 'snap' ? /the most the joint between the halves has room for/ : /the most its screws leave room for/, architecture); assert.ok(got >= (architecture === 'snap' ? 5 : 4) && got < 8.2, `${architecture}: ${got}`);
    const b = await S.build(apply(P, r.ops)), c = S.check(b.id); assert.deepEqual(c.checks.filter((x) => !x.pass && /lip|snap|halves/.test(x.label)).map((x) => `${x.label}: ${x.detail}`), [], architecture); S.dispose(b.id);
  }
  const one = localPlan('20 mm corner radius', CASE); assert.match(one.say, /the most this case has room for/, 'one piece has no such joint'); assert.doesNotMatch(one.say, /joint/);
  const P = design({ architecture: 'clamshell' }), st = stationsForAI(P).stations; assert.equal(cornersThatJoin(P, st, ['radius_bottom_mm', 'radius_top_mm'], 4).joint, false); assert.match(localPlan('corner radius 4 mm', P).say, /rounded to 4 mm \(was/);
});
test('rounder corners never take a screw of two halves away: the most that keeps them is made, or the corners stay and the reply says why', () => {
  const screws = (P) => caseScrews(P).reduce((n, s) => n + s.count, 0);
  for (const fastener of ['M2', 'M3']) { const P = design({ architecture: 'clamshell', fastener }); assert.equal(screws(P), 4);
    for (const t of ['round the corners', 'corner radius 5 mm', 'round the corners 6 mm', 'corner radius 12 mm']) { const r = localPlan(t, P), Q = apply(P, r.ops); assert.equal(screws(Q), 4, `${fastener}, ${t}: ${r.say}`); if (/[56]|12/.test(t)) assert.match(r.say, /the most its screws leave room for/, t); } }
  const round = apply(CASE, localPlan('corner radius 6 mm', CASE).ops), log = applyOps(round, [{ op: 'design_enclosure', architecture: 'clamshell', fastener: 'M3' }], { actor: 'user' }); assert.equal(screws(log.project), 4, 'a rounding from before gives way to them too'); assert.match(log.log.join(' '), /corners are not 6 mm round now: its screws need that room/);
});
test('a snap beam keeps its gap free above a large corner radius at the floor', async () => {
  const S = standInSession(), P = design({ architecture: 'snap' });
  for (const r of [4, 6]) { const Q = apply(P, [{ op: 'set_enclosure_stations', stations: stationsForAI(P).stations.map((q) => ({ i: q.i, radius_bottom_mm: r })) }]), b = await S.build(Q), row = S.check(b.id).checks.find((x) => /snap hooks engage/.test(x.label)); assert.equal(row.pass, true, `${r} mm: ${row.detail}`); S.dispose(b.id); }
});
test('a rounding that was asked for comes back with a new kind of case only as far as it joins', () => {
  const round = apply(CASE, localPlan('corner radius 8 mm', CASE).ops), log = applyOps(round, [{ op: 'design_enclosure', architecture: 'clamshell' }], { actor: 'user' }).log.join(' '), P = apply(round, [{ op: 'design_enclosure', architecture: 'clamshell' }]);
  assert.match(log, /corners are not 8 mm round now: (?:the joint between the halves needs straighter walls|its screws need that room)/); assert.ok(Math.max(...stationsForAI(P).stations.map((q) => q.radius_bottom_mm)) < 8);
});
test('a thing the board does not hold is named without its article or its size, and never as a part', () => {
  for (const [t, re] of [['add space for a 50 mm x 30 mm x 8 mm battery', /^Nothing changed\. The board has no battery, .*"add 8 mm space above the board"/], ['leave room for a battery', /The board has no battery/], ['leave 5 mm room for a fan', /The board has no fan/], ['add 2 mm clearance around the battery', /There is no part called "battery"/], ['more space for a cable', /The board has no cable/]]) { const r = localPlan(t, CASE); assert.deepEqual(r.ops, [], t); assert.match(r.say, re, t); assert.doesNotMatch(r.say, /called "(?:an?|the|\d)/, t); }
  assert.ok(localPlan('add 8 mm space above the board', CASE).ops.length, 'the way that is offered works'); assert.match(noSuchPart('the flux capacitor'), /no part called "flux capacitor"/);
  for (const t of ['put a button above a 5 mm hole', 'add a button for a switch', 'add a light pipe over an led']) assert.doesNotMatch(localPlan(t, CASE).say, /called "an?"/, t);
});
test('the wall of the whole case is changed whatever small word stands beside it, and one wall is named by its side', () => {
  for (const t of ['make the walls of it 3 mm', 'the walls around it 3 mm', 'walls by this case 3 mm']) assert.equal((readWall(t, 1.6) || {}).wall, 3, t);
  assert.match(readWall('make the wall at the back thicker by 1 mm', 1.6).no, /^The wall by the back was not changed on its own/); assert.match(readWall('the wall by the usb port 3 mm', 1.6).no, /by the usb port/);
  assert.equal(localPlan('walls -2 mm', emptyProject()).ops.length, 0);
});
