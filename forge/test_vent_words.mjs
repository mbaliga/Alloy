/* Words about the vents change the vents, or say what can be done with them; they never start an airflow run in place of the change. Headless. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { sideOfFeature } from './src/remove-words.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';

const apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, CASE = Object.fromEntries(['sleeve', 'clamshell', 'slide'].map((a) => [a, apply(starterProject(), [{ op: 'design_enclosure', architecture: a }])]));
const rows = (P) => P.features.filter((f) => f.row).map((f) => `${sideOfFeature(P, f)} ${f.patN}`).sort(), say = (t, P) => { const r = localPlan(t, P, { bodies: [] }); assert.equal(r.say, r.say.trim(), `"${t}": the reply starts with a word`); return { ...r, P: r.ops.length ? apply(P, r.ops) : P }; };

test('one side only, or none on a side: the other rows go, and stay gone in later designs', () => {
  for (const P of Object.values(CASE)) {
    assert.deepEqual(rows(P), ['+y 6', '-y 6']);
    for (const t of ['vents only on the lid', 'vents on the lid only', 'only vents on top', 'no vents at the bottom', 'without vents at the bottom', 'close the bottom vents', 'keep the vents only on top', 'the vents should be only on top', 'I do not want vents at the bottom']) { const r = say(t, P); assert.deepEqual(rows(r.P), ['+y 6'], t); assert.equal(r.run, null, t); assert.match(r.say, /removed the vents on the bottom/, t); }
    for (const t of ['no vents on top', 'no vents on the lid', 'vents only at the bottom']) assert.deepEqual(rows(say(t, P).P), ['-y 6'], t);
    const both = say('snap fit case, no vents at the bottom', P); assert.deepEqual(rows(both.P), ['+y 6']); assert.equal(both.P.features.find((f) => f.type === 'enclosure').architecture, 'snap');
    assert.deepEqual(rows(apply(say('vents only on top', P).P, [{ op: 'design_enclosure', wall: 2 }])), ['+y 6']);
  }
});
test('a side with no vents, or a shape vents do not have: nothing changes, and the reply says what does work', () => {
  const P = CASE.sleeve, nothing = (t, re) => { const r = say(t, P); assert.deepEqual([r.ops.length, r.run], [0, null], t); assert.match(r.say, /^Nothing changed\. /, t); assert.match(r.say, re, t); };
  for (const t of ['make the vents round', 'round vents', 'make the vents rounded', 'make the air slots round', 'the vents should be round', 'hexagonal vents', 'make the vents diagonal', 'make the vents square', 'make the vents look nicer']) nothing(t, /Vents are straight slots with round ends\..*"8 vents", "wider vents"/);
  nothing('vents only on the side', /no vents on the side.*add vents here/); nothing('no vents on the sides', /no vents on the sides/);
  assert.match(say('can the vents be round?', P).say, /^Vents are straight slots/); assert.equal(say('can the vents be round?', P).run, null);
  const mixed = say('snap fit case, round vents', P); assert.equal(mixed.run, null); assert.match(mixed.say, /Vents are straight slots/); assert.equal(mixed.P.features.find((f) => f.type === 'enclosure').architecture, 'snap');
});
test('a first design makes the one row that was asked for, and it stays so at the next design', () => {
  const P = starterProject();
  for (const [t, on, re] of [['design a case with no vents at the bottom', '+y 6', /Vents in the top only/], ['a case with vents only on top', '+y 6', /Vents in the top only/], ['vents only on top', '+y 6', /Vents in the top only/], ['two-part case, 2.5 mm walls, vents on the bottom only', '-y', /two-part clamshell.*wall 2\.5 mm.*Vents in the bottom only/]]) {
    const r = say(t, P), now = rows(r.P); assert.match(r.say, re, t); assert.doesNotMatch(r.say, /Not done|Not used|The first design/, t); assert.equal(now.length, 1, t); assert.ok(now[0].startsWith(on), `${t}: ${now}`);
    const again = say('3 mm walls', r.P); assert.deepEqual(rows(again.P).map((x) => x.slice(0, 2)), [on.slice(0, 2)], `${t}, then 3 mm walls`);
  }
  const one = say('a case with vents only on top', P).P, other = say('a case with vents only at the bottom', one); assert.deepEqual(rows(other.P), ['-y 6'], 'the other side instead'); assert.match(other.say, /bottom only/);
  assert.match(say('a case with vents only on the left', P).say, /The first design puts vents in the top and the bottom\. For another side, tap that side/);
});
test('a first design says what it does with such a wish', () => {
  const P = starterProject(); for (const [t, re] of [['a case with round vents', /Vents are straight slots/]]) { const r = say(t, P); assert.match(r.say, re, t); assert.equal(r.run, null, t); assert.deepEqual(rows(r.P), ['+y 6', '-y 6'], t); }
});
test('a request that names a run, and a question about the vents, still runs the airflow', () => {
  for (const t of ['check the vents', 'are the vents enough', 'run airflow through the vents', 'is the airflow through the vents ok']) assert.equal(say(t, CASE.sleeve).run, 'airflow', t);
  assert.match(say('run the airflow analysis', CASE.sleeve).say, /^Running the airflow analysis\./);
});
