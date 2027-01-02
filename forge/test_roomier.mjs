// "Make it bigger", "roomier" and the card's own Roomier never make a case smaller, and never take back a clearance, a wall or a size that is larger than the next step's own.   node --test test_roomier.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { compactState } from '../packages/core/src/compact.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { starterProject } from './src/starter.js';
import { boardProject } from './tools/synth-boards.mjs';
import { localPlan } from './src/local-prompt.js';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, type = (P, t) => { const r = localPlan(t, P, { bodies: [] }); return { P: r.ops.length ? run(P, r.ops) : P, r }; }, size = (P) => { const s = caseSize(P); return [s.length, s.width, s.height]; };
const BOARDS = { 'Pi Zero': starterProject(), 'large board': boardProject('large board (100 x 60) with a tall capacitor') }, chip = (P) => ({ P: run(P, [{ op: 'design_enclosure', asset: Object.keys(P.assets)[0], step: -1 }]), r: { say: 'chip' } });
const WAYS = ['make it bigger', 'less compact', 'it is too tight'];

test('every step and everything set on it: a growth word and the chip only ever grow the case', () => {
  for (const [name, P0] of Object.entries(BOARDS)) for (const step of name === 'Pi Zero' ? ['compact case', 'super compact case', 'design a case', 'snap-fit case, compact'] : ['super compact case']) for (const set of ['', '2 mm clearance', 'walls 3 mm', 'make it 130 mm long', 'make it 10 mm taller']) {
    const made = type(P0, step).P, P = set ? type(made, set).P : made; if (!compactState(P) || set && P === made) continue; const was = size(P), st = compactState(P);
    for (const [how, go] of [['the chip', chip], ...(name === 'Pi Zero' ? WAYS : []).map((t) => [t, (Q) => type(Q, t)])]) { const { P: Q, r } = go(P), now = size(Q), s1 = compactState(Q), at = `${name}, ${step}, ${set || 'nothing set'}, ${how}: ${was} -> ${now}. ${r.say}`; assert.ok(now.every((v, k) => v > was[k] - 0.05) && now.some((v, k) => v > was[k] + 0.05), at); assert.ok(s1.wall > st.wall - 1e-9 && s1.clearance > st.clearance - 1e-9, at); assert.doesNotMatch(r.say, /Replaced: the (?:clearance|wall|size)/, at); }
  }
});
test('what is larger than the next step stays: the length, the wall and the space that were set', () => {
  let P = type(type(starterProject(), 'compact case').P, 'make it 90 mm long').P; let Q = type(P, 'make it bigger').P; assert.equal(size(Q)[0], 90); assert.equal(compactState(Q).level, 0);
  P = type(type(starterProject(), 'compact case').P, '2 mm clearance').P; Q = type(P, 'roomier').P; assert.equal(compactState(Q).clearance, 2); P = type(type(starterProject(), 'compact case').P, 'walls 3 mm').P; Q = type(P, 'roomier').P; assert.equal(compactState(Q).wall, 3);
  const plain = type(type(starterProject(), 'compact case').P, 'roomier').P, st = compactState(plain); assert.deepEqual([st.level, st.wall, st.clearance], [0, 1.6, 0.3], 'with nothing set it is the next step as it comes'); assert.ok(compactState(type(type(starterProject(), 'design a case, 5 mm clearance').P, 'make it roomy').P).clearance >= 5);
});
test('walls said of a board that has no case yet make the case with those walls', () => {
  for (const [t, k, v] of [['make the walls 2 mm', 'wall', 2], ['make the wall 2 mm thick', 'wall', 2], ['walls 2.5 mm', 'wall', 2.5]]) { const { P, r } = type(starterProject(), t); assert.ok(compactState(P), `${t}: ${r.say}`); assert.equal(compactState(P)[k], v, t); assert.doesNotMatch(r.say, /Not used/, t); }
});
