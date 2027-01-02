// Ordinary wishes put in the words the readers know (src/everyday-asks.js), and no number or half sentence given back as the name of a part. Headless. node --test test_everyday_asks.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { everydayAsk, canBeName } from './src/everyday-asks.js';

const board = starterProject(), P = applyOps(board, [{ op: 'design_enclosure' }], { actor: 'user' }).project;
test('the words the readers know', () => {
  const t = (x, p = P) => everydayAsk(x, p).text;
  assert.equal(t('20 mm corner radius'), 'corner radius 20 mm'); assert.equal(t('split it into two halves with screws'), 'two halves with screws'); assert.equal(t('use less plastic'), 'thinner walls');
  assert.match(t('will it overheat at 5 watts in a 40 degree room'), /5 watts, ambient 40 c$/); assert.match(t('5 W at 95 F'), /ambient 95 f$/);
  for (const same of ['make it a lighter blue', 'Move U1 by 2 mm', 'engrave "less plastic" on the top', 'a 40 mm fan at 12 V', 'sketch a circle and split it']) assert.equal(t(same), same);
});
test('a board is never resized, and an empty project says what comes first', () => {
  assert.match(everydayAsk('make the board bigger', P).say, /keeps the size it came with/); assert.match(everydayAsk('make the board bigger', emptyProject('a')).say, /Import one first/);
  for (const w of ['make the board bigger', 'make it lighter', 'less plastic']) { const r = localPlan(w, emptyProject('a')); assert.deepEqual(r.ops, []); assert.match(r.say, /^There is nothing to change yet\. Start with a board/); assert.ok(r.choices.length, 'and the ways to begin'); }
});
test('the corners are read back from the change, not from the sentence', () => {
  for (const [w, mm] of [['round the corners 90 mm', 8.25], ['20 mm corner radius', 8.25], ['5 mm corner radius', 5]]) {
    const r = localPlan(w, P), built = Math.max(...caseSize(applyOps(P, r.ops, { actor: 'user' }).project).stations.flatMap((q) => [q.radius_top_mm, q.radius_bottom_mm])); assert.equal(built, mm); assert.ok(r.say.includes(`${mm} mm`), r.say); if (!w.includes(` ${mm} `)) assert.doesNotMatch(r.say, /rounded to (?:90|20) mm/);
  }
  const full = applyOps(P, localPlan('round the corners 90 mm', P).ops, { actor: 'user' }).project, again = localPlan('round the corners 50 mm', full); assert.deepEqual(again.ops, []); assert.match(again.say, /8\.25 mm already, the most this case has room for/);
});
test('a size or a half sentence is never given back as the name of a part', () => {
  for (const no of ['0.2 mm', 'a 40 degree room', '40 c', 'the left for a battery', '5']) assert.equal(canBeName(no), false, no); for (const yes of ['J1', 'the soc', 'usb port', 'u-blox module', '2.4 GHz antenna']) assert.equal(canBeName(yes), true, yes);
  for (const w of ['leave 2 mm of space by the left for a battery', '3 mm room for the 9 mm', 'put 2 W in a 30 degree corner']) assert.doesNotMatch(localPlan(w, P).say, /no part called "(?:the left for|the 9|a 30)/, w);
  assert.match(localPlan('2 mm more room around the flux capacitor', P).say, /no part called "the flux capacitor"|no part called "flux capacitor"/);
});
