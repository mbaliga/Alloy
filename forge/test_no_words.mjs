// What a sentence says no to, which body a material is for, which side a drop lands on, which of an opening and its part is moved (src/negated-words.js, direct-words.js, local-prompt.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { hasScrews } from './src/negated-words.js';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, B = starterProject(), D = run(B, [{ op: 'design_enclosure', asset: 'asm-starter' }]), V = run(D, [{ op: 'design_enclosure', vents: 4 }]);
const say = (t, P = D) => localPlan(t, P, {}), vents = (P) => P.features.filter((f) => /^Vents/.test(f.name || '')).length, caseOf = (P) => P.features.find((f) => f.type === 'enclosure');
const mats = (t, P = D) => Object.fromEntries(say(t, P).ops.filter((o) => o.op === 'set_body_material').map((o) => [o.body, o.material]));

test('a no to something the case has takes it away', () => {
  assert.ok(hasScrews(D)); assert.ok(vents(V) > 0);
  for (const t of ["don't use screws", 'do not use screws', 'never use screws', 'stop using screws', "I don't want screws", 'we do not want any screws, thanks', "make it red but don't use screws"]) assert.equal(hasScrews(run(D, say(t).ops)), false, t);
  for (const t of ["I don't want vents", "don't use vents", 'stop using vents']) { const r = say(t, V); assert.equal(r.run, null, `${t} runs nothing`); assert.equal(vents(run(V, r.ops)), 0, t); }
  const top = run(V, say("don't put vents on top", V).ops); assert.equal(vents(top), vents(V) - 1); assert.ok(!top.features.some((f) => f.row === 'top'));
  for (const t of ["don't open the microSD", "please don't leave the microSD open", "don't make an opening for the microSD"]) assert.equal((run(D, say(t).ops).pcb.portOverrides.MICRO_SD_SOCKET || {}).remove, true, t);
});
test('a no to a change, or to something that is not there, changes nothing and says so', () => {
  for (const t of ["don't open the lid", "don't move the ports", "don't make it bigger", "don't make it organic", "don't run the heat analysis", "don't make the vents bigger"]) { const r = say(t, V); assert.deepEqual(r.ops, [], t); assert.equal(r.run, null, t); assert.match(r.say, /Nothing changed, as you asked/, t); }
  const none = run(D, say('without screws').ops); assert.match(say("don't use screws", none).say, /Nothing changed, as you asked/);
  assert.deepEqual(say("don't use screws", B).ops, [], 'no case was asked for');
  const more = say('never add screws'); assert.deepEqual(more.ops, []); assert.match(more.say, /Nothing changed\. The case has screws now\. Say "without screws" to take them off/);
  assert.equal(hasScrews(run(B, say("design a case but don't use screws", B).ops)), false);
});
test('two materials: each goes to the body it is said of', () => {
  const want = { Shell: 'petg', Cap: 'pla' };
  for (const t of ['PETG for the shell and PLA for the cap', 'shell in PETG and cap in PLA', 'make the shell PETG and the cap PLA', 'lid in PLA, the rest in PETG', 'a petg case with a pla lid', 'case out of petg and lid out of pla', 'red PETG shell and black PLA cap']) assert.deepEqual(mats(t), want, t);
  assert.deepEqual(mats('print it in petg'), { Shell: 'petg', Cap: 'petg' }); assert.deepEqual(mats('cap in PLA'), { Cap: 'pla' }); assert.deepEqual(mats('make it petg, not pla'), { Shell: 'petg', Cap: 'petg' });
  assert.deepEqual(mats('make the case in petg, it goes on my pc'), { Shell: 'petg', Cap: 'petg' }); { const r = say('a case for my pc in petg'); assert.deepEqual(r.ops, []); assert.match(r.say, /holds the Pi Zero 2 W\b.*not round your pc/); } assert.deepEqual(mats('PETG case with nylon screws'), { Shell: 'petg', Cap: 'petg' });
  const r = say('PETG and PLA'); assert.deepEqual(r.ops, []); assert.match(r.say, /Which body is PETG and which is PLA\?/);
});
test('a drop lands on the side that was said, wherever in the sentence it stands, and the reply names the side', () => {
  const dir = (t) => { const r = say(t), o = r.ops.find((x) => x.op === 'ext_set'); assert.equal(r.run, 'structural', t); return [o.value.drop_m, o.value.preset_dir, r.say]; };
  for (const [t, m, d, word] of [['drop onto the top from 1 m', 1, '+y', 'top'], ['drop it on the front from 2 m', 2, '-x', 'front'], ['drop it from 2 m on the front', 2, '-x', 'front'], ['drop from 1 m on its left side', 1, '-z', 'left side'], ['drop from 1.5 m', 1.5, '-y', 'bottom']]) { const [a, b, s] = dir(t); assert.deepEqual([a, b], [m, d], t); assert.ok(s.includes(`onto its ${word}`), `${t}: ${s}`); }
  assert.match(say('drop it from 1 m onto a corner').say, /Not used: "corner"\. A drop is worked out flat/); assert.match(say('drop it onto its side from 1 m').say, /Say which side/);
});
test('an opening is moved, not the part behind it', () => {
  const r = say('Move the hdmi opening left by 2 mm'); assert.deepEqual(r.ops, [{ op: 'set_port', part: 'MINI_HDMI', shift: [-2, 0, 0] }]);
  assert.equal(say('shift the usb data opening up 1 mm').ops[0].op, 'set_port'); assert.equal(say('move the hdmi left by 2 mm').ops[0].op, 'move_part');
  assert.deepEqual(say('move the vga opening left 2 mm').ops, []);
});
test('snaps are sized for the plastic said in the same sentence, on a new case and on one that is there', () => {
  for (const [P, t] of [[D, 'Make it snap fit in ABS'], [B, 'a snap fit case in ABS']]) {
    const r = say(t, P), done = applyOps(P, r.ops, { actor: 'user' }), last = done.log.filter((l) => /cantilever snaps/.test(l)).pop();
    assert.match(last, /sized for ABS/, t); assert.match(r.say, /sized for ABS/, t); assert.doesNotMatch(r.say, /PLA assumed/); assert.equal(done.project.bodies.Shell.material, 'abs'); assert.equal(caseOf(done.project).architecture, 'snap');
  }
});
