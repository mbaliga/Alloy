// The Undo beside a sentence takes back that step or nothing, and what no Undo can bring back is asked about first: over every such link and button in the app's own code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { takeStep, MAX_STEPS } from './src/undo-steps.js';
import { LATER, isLast, stepMark, undoLink } from './src/undo-link.js';

const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const SRC = files('src').map((f) => [f, fs.readFileSync(f, 'utf8')]);
const app = () => { let doc = 0; const S = { undo: [], undoL: [], redo: [], redoL: [] }, said = []; const h = (tag, a) => ({ ...a }); return { S, said, h, say: (t) => said.push(t), now: () => doc, change: (to) => { takeStep(S, { snapshot: () => `design ${doc}`, label: () => 'x', trim() {} }); doc = to; }, undo: () => { doc = +S.undo.pop().slice(7); S.undoL.pop(); S.redo.push(1); } }; };

test('an old Undo link never takes back a newer change', () => {
  const A = app(); A.change(1); const first = undoLink(A); A.change(2); const second = undoLink(A);
  first.onclick(); assert.equal(A.now(), 2, 'the newer change stays'); assert.deepEqual(A.said, [LATER]);
  second.onclick(); assert.equal(A.now(), 1); second.onclick(); assert.equal(A.now(), 1, 'pressed twice, it takes back one step'); first.onclick(); assert.equal(A.now(), 0, 'the older step is the last one again');
  first.onclick(); assert.equal(A.now(), 0, 'nothing left to take back');
});
test('it holds when the list of steps is full, and for a link made after a wait', () => {
  const A = app(); for (let i = 1; i <= MAX_STEPS + 5; i++) A.change(i); const l = undoLink(A); A.change(900); assert.equal(A.S.undo.length, MAX_STEPS); l.onclick(); assert.equal(A.now(), 900);
  const B = app(); B.change(1); const m = stepMark(B.S); B.change(2); const late = undoLink(B, m); late.onclick(); assert.equal(B.now(), 2, 'the mark is of the step, not of when the link was drawn'); assert.equal(isLast(B.S, m), false);
});
test('every Undo link in the app is made that way', () => {
  for (const [f, s] of SRC) for (const m of s.matchAll(/.{0,220}'Undo'\)/g)) { if (/undo-link\.js$/.test(f)) continue; assert.doesNotMatch(m[0], /undo\(\)/, `${f}: ${m[0].slice(-120)}`); }
  assert.ok(SRC.reduce((n, [, s]) => n + (s.match(/undoLink\(/g) || []).length, 0) >= 11);
});
test('what is deleted for good is asked about first', () => {
  let n = 0; const KEPT = /(?<![\w.])(?:lib\.(?:remove|clearHistory)|gallery\.remove|dev\.remove|registry\.remove|shelf\.(?:remove|drop)|keymap\.resetAll)\(/g; // things kept on this device outside the design, which Undo does not reach
  for (const [f, s] of SRC) for (const m of s.matchAll(KEPT)) { n++; const before = s.slice(Math.max(0, m.index - 700), m.index); assert.match(before, /await (?:confirmDialog|ask|askFirst)\(/, `${f}: ${s.slice(m.index - 60, m.index + 40)}`); assert.ok(before.lastIndexOf('await ') >= 0); }
  assert.ok(n >= 6, `${n} found`); assert.match(SRC.find(([f]) => /loop-pane/.test(f))[1], /canvas\.isDirty\(\) && !await confirmDialog\(/, 'changes to a loop that were not saved');
});
