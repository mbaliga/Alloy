// Removing a number that sizes something leaves the design as it is, and another document starts a conversation of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, emptyProject, paramUses, wizardProject } from '../packages/core/src/model.js';
import { forget, otherDocument } from './src/new-document.js';
import { starterProject } from './src/starter.js';

const wasm = await Module(); wasm.setup(); const user = { actor: 'user' }, run = (P, ops) => applyOps(P, ops, user);
const shape = (P) => { const b = build(P, wasm); return { ok: Object.values(b.status).every((s) => s.ok), bodies: b.bodies.map((x) => [x.name, +x.volume.toFixed(3), ...x.bbox.min.concat(x.bbox.max).map((v) => +v.toFixed(3))]) }; };

test('every parameter of the box can go, one at a time or all of them, and nothing about the box changes', () => {
  const W = wizardProject(), was = shape(W); assert.ok(was.ok && was.bodies.length >= 2);
  for (const p of W.params) { const { project: P, log } = run(W, [{ op: 'remove_param', name: p.name }]); assert.equal(P.params.some((x) => x.name === p.name), false); assert.deepEqual(shape(P), was, `without ${p.name}`); const n = paramUses(W, p.name).length; assert.equal(/keeps? its value/.test(log.join()), n > 0, log.join()); assert.deepEqual(paramUses(P, p.name), []); }
  assert.deepEqual(shape(run(W, W.params.map((p) => ({ op: 'remove_param', name: p.name }))).project), was, 'without any');
});
test('only sizes are read as expressions, a negative value keeps its sign, and one with no value stays', () => {
  const box = (o) => ({ op: 'add_feature', feature: { type: 'box', op: 'add', size: ['20', '20', '20'], ...o } });
  const P = run(emptyProject(), [{ op: 'set_param', name: 'top', expr: '-4' }, { op: 'set_param', name: 'Shell', expr: '2' }, box({ name: 'top', body: 'Shell', pos: ['3 - top', 'atop', '0'].map((x) => (x === 'atop' ? '0' : x)), anchor: 'center' })]).project;
  assert.deepEqual(paramUses(P, 'Shell'), [], 'the name of a body is not a use'); assert.deepEqual(paramUses(P, 'top'), [{ kind: 'step', name: 'top' }]); const was = shape(P), Q = run(P, [{ op: 'remove_param', name: 'top' }]).project; assert.equal(Q.features[0].pos[0], '3 - (-4)'); assert.equal(Q.features[0].name, 'top'); assert.deepEqual(shape(Q), was);
  const C = structuredClone(P); C.params[0].expr = 'gone + 1'; assert.throws(() => run(C, [{ op: 'remove_param', name: 'top' }]), /used by "top" and has no value/);
});
test('the bin beside a parameter says what uses it and goes through the same op', () => {
  const m = fs.readFileSync('src/main.js', 'utf8'); assert.doesNotMatch(m, /params\.splice/); assert.match(m, /paramUses\(S\.project, p\.name\);\s+if \(uses\.length && !await confirmDialog/);
});
test('another document starts with nothing said, picked or pointed at', () => {
  const S = { chat: [{ role: 'user', content: 'about the old one' }], sel: 'f1', selBody: 'Shell', pick: {}, focus: { kind: 'part' }, convertNote: 'x', solo: 'a', undo: [1] }, seen = [];
  forget(S, { set: (f) => seen.push(f) }); assert.deepEqual([S.chat, S.sel, S.selBody, S.pick, S.convertNote, S.solo], [[], null, null, null, '', null]); assert.deepEqual(seen, [null]); assert.deepEqual(S.undo, [1], 'Undo still brings the old one back');
  const A = starterProject(), W = wizardProject(); assert.equal(otherDocument(A, W), true); assert.equal(otherDocument(W, run(W, [{ op: 'set_param', name: 'wall', expr: '3' }]).project), false); assert.equal(otherDocument(emptyProject(), W), true);
});
test('every place that opens, starts or imports a document does that first', () => {
  const m = fs.readFileSync('src/main.js', 'utf8'), at = [...m.matchAll(/emptyProject\(\);|openUnits\(migrate\(p\)\)|openUnits\(p\)\)|= wizardProject\(\{ \.\.\.w|= piZeroProject\(\)|= pcbEnclosureProject\(\)|keepUnits\(starterProject\(\)\)|commit\(project\);/g)].filter((x) => !/S\.project = proj/.test(m.slice(x.index - 200, x.index)));
  assert.ok(at.length >= 9, `${at.length} places`); for (const x of at) { const line = m.slice(Math.max(0, x.index - 420), x.index + 900); assert.match(line, /forget\(S, askFocus\)/, m.slice(x.index - 80, x.index + 80)); }
  assert.match(m, /function undo\(\)[^\n]*turnTo\(/); assert.match(m, /function redo\(\)[^\n]*turnTo\(/);
});
