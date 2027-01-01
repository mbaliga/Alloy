// @alloy/doc on its own, with a small made-up document (a list of named things) so nothing here belongs to one app.
//   node --test packages/doc/test/doc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineOps, applyOps, tryOps, OpError, actorOf, createHistory, newId, isId, nextMark, seedMarks, canonical, stringify, readFile, checkFormat } from '../src/index.js';

const empty = () => ({ format: 'alloy-test', version: 1, name: 'Test', things: [], locks: [], marks: {} });
const OPS = defineOps({
  add_thing: {
    clean(op, doc, ctx) { const name = String(op.name || '').trim(); if (!name) throw new Error('A thing needs a name.'); return { op: 'add_thing', id: ctx.newId('t'), mark: ctx.mark('t'), name, size: Number(op.size) || 1 }; },
    apply(doc, op) { doc.things.push({ id: op.id, mark: op.mark, name: op.name, size: op.size }); },
    say: (op) => `${op.name} added`,
  },
  set_size: {
    clean(op, doc) { const t = doc.things.find((x) => x.id === op.id || x.mark === op.id); if (!t) throw new Error('No such thing.'); const size = Number(op.size); if (!(size > 0 && size <= 100)) throw new Error('A size is between 0 and 100.'); return { op: 'set_size', id: t.id, size }; },
    apply(doc, op) { doc.things.find((x) => x.id === op.id).size = op.size; },
    say: (op, doc) => `${doc.things.find((x) => x.id === op.id).name}: size ${op.size}`,
    targets: (op) => [op.id],
  },
  remove_thing: {
    clean(op, doc) { const t = doc.things.find((x) => x.id === op.id || x.mark === op.id); if (!t) throw new Error('No such thing.'); return { op: 'remove_thing', id: t.id }; },
    apply(doc, op) { doc.things = doc.things.filter((x) => x.id !== op.id); },
    say: (op, doc) => `${doc.things.find((x) => x.id === op.id).name} removed`,
    targets: (op) => [op.id],
  },
  lock: { by: ['person'], clean: (op) => ({ op: 'lock', id: String(op.id) }), apply(doc, op) { if (!doc.locks.includes(op.id)) doc.locks.push(op.id); }, say: () => 'Locked' },
  unlock: { by: ['person'], clean: (op) => ({ op: 'unlock', id: String(op.id) }), apply(doc, op) { doc.locks = doc.locks.filter((x) => x !== op.id); }, say: () => 'Unlocked' },
}, { label: (doc, id) => { const t = doc.things.find((x) => x.id === id); return t ? `"${t.name}"` : id; } });
const person = { actor: 'person', now: () => '2026-12-24T10:00:00.000Z' };

test('applyOps applies to a copy, returns the new document with a log, and never changes its input', () => {
  const d0 = empty(), before = JSON.stringify(d0);
  const r = applyOps(OPS, d0, [{ op: 'add_thing', name: 'Lamp', size: 3 }, { op: 'add_thing', name: 'Desk' }], person);
  assert.equal(JSON.stringify(d0), before, 'the input is untouched');
  assert.deepEqual(r.doc.things.map((t) => [t.mark, t.name, t.size]), [['t1', 'Lamp', 3], ['t2', 'Desk', 1]]);
  assert.deepEqual(r.log, ['Lamp added', 'Desk added']);
  assert.equal(r.steps.length, 2);
  assert.ok(r.doc.things.every((t) => isId(t.id) && t.id.startsWith('t_')));
});

test('all or nothing: one refused step refuses the list, names the step and the reason, and changes nothing', () => {
  const d1 = applyOps(OPS, empty(), [{ op: 'add_thing', name: 'Lamp' }], person).doc;
  const ops = [{ op: 'set_size', id: 't1', size: 5 }, { op: 'set_size', id: 't1', size: 500 }];
  assert.throws(() => applyOps(OPS, d1, ops, person), (e) => e instanceof OpError && e.index === 1 && e.op === 'set_size' && /between 0 and 100/.test(e.message));
  assert.equal(d1.things[0].size, 1);
  const t = tryOps(OPS, d1, ops, person);
  assert.equal(t.ok, false); assert.equal(t.doc, d1); assert.equal(t.index, 1);
  assert.throws(() => applyOps(OPS, d1, [{ op: 'set_size', id: 't1', size: 2 }, { op: 'paint' }], person), (e) => e.index === 1 && /no "paint" step/.test(e.message), 'unknown steps are found before any step runs');
  assert.throws(() => applyOps(OPS, d1, [{ name: 'x' }], person), /has no name/);
});

test('locks: a locked id refuses the step with a plain reason; only a person may lock or unlock', () => {
  let d = applyOps(OPS, empty(), [{ op: 'add_thing', name: 'Lamp' }], person).doc; const id = d.things[0].id;
  d = applyOps(OPS, d, [{ op: 'lock', id }], person).doc;
  assert.throws(() => applyOps(OPS, d, [{ op: 'set_size', id: 't1', size: 2 }], person), /"Lamp" is locked\. Unlock it first\./);
  assert.throws(() => applyOps(OPS, d, [{ op: 'remove_thing', id }], { actor: { kind: 'model', request: 'tidy up' } }), /locked/);
  assert.throws(() => applyOps(OPS, d, [{ op: 'unlock', id }], { actor: { kind: 'model', request: 'unlock it' } }), /Only a person can do that/);
  assert.throws(() => applyOps(OPS, d, [{ op: 'unlock', id }], { actor: 'rules' }), /Only a person/);
  d = applyOps(OPS, d, [{ op: 'unlock', id }], person).doc;
  assert.equal(applyOps(OPS, d, [{ op: 'set_size', id, size: 2 }], person).doc.things[0].size, 2);
});

test('authorship: each step records who (person, rules or model), when, and for a model the request that caused it', () => {
  const r = applyOps(OPS, empty(), [{ op: 'add_thing', name: 'Lamp' }], { actor: { kind: 'model', name: 'claude-sonnet-5-5', request: 'add a lamp' }, now: () => '2026-12-24T10:01:00.000Z' });
  assert.deepEqual(r.steps[0].by, { kind: 'model', name: 'claude-sonnet-5-5', request: 'add a lamp' });
  assert.equal(r.steps[0].at, '2026-12-24T10:01:00.000Z');
  assert.equal(r.steps[0].say, 'Lamp added');
  assert.equal(r.steps[0].op.name, 'Lamp');
  assert.ok(isId(r.steps[0].id) && r.steps[0].id.startsWith('s_'), 'a step has a permanent id of its own');
  assert.throws(() => applyOps(OPS, empty(), [{ op: 'add_thing', name: 'x' }], { actor: { kind: 'model' } }), /keep the request that caused it/);
  assert.throws(() => applyOps(OPS, empty(), [{ op: 'add_thing', name: 'x' }], {}), /a person, the rules or a model/);
  assert.deepEqual(actorOf('rules'), { kind: 'rules' });
  assert.deepEqual(applyOps(OPS, empty(), [{ op: 'add_thing', name: 'x' }], { actor: 'rules' }).steps[0].by, { kind: 'rules' });
});

test('recorded steps replay to the same document (ids are made once, in clean, and kept in the step)', () => {
  const r = applyOps(OPS, empty(), [{ op: 'add_thing', name: 'Lamp' }, { op: 'add_thing', name: 'Desk' }, { op: 'set_size', id: 't2', size: 7 }], person);
  let d = empty(); for (const s of r.steps) { const def = OPS.defs[s.op.op]; const c = structuredClone(d); def.apply(c, s.op); if (s.op.mark) c.marks = seedMarks([s.op.mark], c.marks); d = c; }
  assert.deepEqual(d, r.doc);
});

test('ids stay unique: removing t1 and adding another never reuses its id or its mark, and two branches never make the same id', () => {
  let d = applyOps(OPS, empty(), [{ op: 'add_thing', name: 'A' }], person).doc; const first = d.things[0];
  d = applyOps(OPS, d, [{ op: 'remove_thing', id: 't1' }, { op: 'add_thing', name: 'B' }], person).doc;
  assert.notEqual(d.things[0].id, first.id); assert.equal(d.things[0].mark, 't2');
  const base = d, a = applyOps(OPS, base, [{ op: 'add_thing', name: 'C' }], person).doc, b = applyOps(OPS, base, [{ op: 'add_thing', name: 'C' }], person).doc;
  assert.notEqual(a.things[1].id, b.things[1].id, 'two branches adding "the same" thing get different ids');
  assert.equal(a.things[1].mark, b.things[1].mark, 'marks may match across branches: they are only for people');
  const many = new Set(Array.from({ length: 20000 }, () => newId())); assert.equal(many.size, 20000);
  assert.ok([...many].every((x) => x.length === 16 && isId(x)));
  assert.equal(newId('w', (n) => new Uint8Array(n)), 'w_0000000000000000', 'the random source can be fixed for tests');
  assert.equal(newId('', (n) => new Uint8Array(n).fill(255)), 'zzzzzzzzzzzzzzzz');
  assert.ok(!isId('n16') && !isId('W_0000000000000000') && !isId('w_000000000000000i'));
  assert.deepEqual(nextMark({ n: 16 }, 'n'), ['n17', { n: 17 }]);
  assert.deepEqual(seedMarks(['n3', 'n16', 'w2', 'Lamp']), { n: 16, w: 2 });
  assert.throws(() => newId('Bad prefix'), /prefix/);
});

test('undo and redo: snapshots with labels, a cap, redo cleared by a new change, and merged typing', () => {
  const h = createHistory({ cap: 3 }); let cur = { n: 0 };
  const change = (n, label, merge) => { h.record(cur, label, { merge }); cur = { n }; };
  change(1, 'one'); change(2, 'two'); change(3, 'three'); change(4, 'four');
  assert.equal(h.size(), 3, 'the cap drops the oldest'); assert.deepEqual(h.labels(), ['two', 'three', 'four']);
  let u = h.undo(cur); assert.deepEqual([u.doc, u.label], [{ n: 3 }, 'four']); cur = u.doc;
  u = h.undo(cur); cur = u.doc; assert.deepEqual(cur, { n: 2 });
  assert.ok(h.canRedo()); const r = h.redo(cur); assert.deepEqual([r.doc, r.label], [{ n: 3 }, 'three']); cur = r.doc;
  change(9, 'nine'); assert.equal(h.canRedo(), false, 'a new change clears redo');
  change(10, 'name', 'name'); change(11, 'name', 'name'); change(12, 'name', 'name');
  u = h.undo(cur); assert.deepEqual(u.doc, { n: 9 }, 'typing a name is one undo');
  h.clear(); assert.equal(h.undo(cur), null); assert.equal(h.redo(cur), null);
  assert.throws(() => createHistory({ cap: 0 }), /cap/);
});

test('the serialiser gives the same text for the same document, whatever order its keys were made in, one step a line', () => {
  const a = { version: 1, format: 'alloy-test', steps: [{ op: 'b', z: 1, a: [1, 2] }, { a: 0, op: 'a' }], name: 'X', meta: { zeta: 1, alpha: { y: 2, x: undefined } }, n: -0 };
  const b = { meta: { alpha: { y: 2 }, zeta: 1 }, n: 0, name: 'X', steps: [{ a: [1, 2], z: 1, op: 'b' }, { op: 'a', a: 0 }], format: 'alloy-test', version: 1 };
  const ta = stringify(a, { lines: ['steps'] });
  assert.equal(ta, stringify(b, { lines: ['steps'] }));
  assert.equal(ta, '{\n  "format": "alloy-test",\n  "version": 1,\n  "name": "X",\n  "meta": {\n    "alpha": {\n      "y": 2\n    },\n    "zeta": 1\n  },\n  "n": 0,\n  "steps": [\n    {"a":[1,2],"op":"b","z":1},\n    {"a":0,"op":"a"}\n  ]\n}\n');
  assert.deepEqual(JSON.parse(ta), canonical(a, []), 'plain JSON that reads back');
  assert.equal(stringify(JSON.parse(ta), { lines: ['steps'] }), ta, 'stable round trip');
  assert.throws(() => stringify({ x: NaN }), /Infinity or NaN/);
  const big = { format: 'f', version: 1, steps: Array.from({ length: 50 }, (_, i) => ({ op: 'x', i })) };
  const t1 = stringify(big, { lines: ['steps'] }); big.steps[25].i = 99; const t2 = stringify(big, { lines: ['steps'] });
  const diff = t1.split('\n').filter((l, i) => l !== t2.split('\n')[i]); assert.equal(diff.length, 1, 'changing one step changes one line');
});

test('file checks say plainly when a file is not ours, is damaged, or is from a newer version', () => {
  const o = { format: 'alloy-plan', version: 2, name: 'Alloy Plan', thing: 'plan' };
  assert.equal(readFile('{"format":"alloy-plan","version":1}', o).version, 1);
  assert.throws(() => readFile('not json', o), /This is not an Alloy Plan file/);
  assert.throws(() => readFile('{"format":"alloy-build","version":1}', o), /^Error: This is not an Alloy Plan file\.$/);
  assert.throws(() => readFile('[1]', o), /not an Alloy Plan file/);
  assert.throws(() => readFile('{"format":"alloy-plan","version":3}', o), /This plan was made with a newer version of Alloy Plan/);
  assert.throws(() => readFile('{"format":"alloy-plan"}', o), /This plan is damaged/);
  assert.equal(checkFormat({ app: 'alloy-build', v: 2 }, { format: 'alloy-build', version: 2, name: 'Alloy Build', formatKey: 'app', versionKey: 'v' }), 2);
});

test('defineOps refuses an op that cannot work', () => {
  assert.throws(() => defineOps({ x: { clean() {}, apply() {} } }), /needs say/);
  assert.throws(() => defineOps({ 'Bad Name': { clean() {}, apply() {}, say() {} } }), /lower-case/);
  assert.throws(() => defineOps({ x: { clean() {}, apply() {}, say() {}, by: ['admin'] } }), /who may take it/);
  const bad = defineOps({ x: { clean: () => ({ op: 'y' }), apply() {}, say: () => '' } });
  assert.throws(() => applyOps(bad, {}, [{ op: 'x' }], person), /same name/);
  const bug = defineOps({ x: { clean: (op) => op, apply(doc) { doc.a.b.c = 1; }, say: () => '' } });
  assert.throws(() => applyOps(bug, {}, [{ op: 'x' }], person), TypeError, 'a bug in an op shows as the bug, not as a refusal');
});

test('undo keeps as much as it may weigh, and always the last step', () => {
  const h = createHistory({ cap: 50, most: 100 }); for (let i = 0; i < 6; i++) h.record({ n: i }, `step ${i}`, { size: 30 }); assert.deepEqual(h.labels(), ['step 3', 'step 4', 'step 5']);
  h.record({ n: 6 }, 'a large one', { size: 500 }); assert.deepEqual(h.labels(), ['a large one']); assert.deepEqual(h.undo({ n: 7 }), { doc: { n: 6 }, label: 'a large one' }); assert.equal(h.redo({ n: 6 }).doc.n, 7); assert.equal(h.size(), 1);
});
test('an app may say how its document is copied before the steps run', () => {
  const ops = defineOps({ put: { clean: (op) => ({ op: 'put', k: op.k, v: op.v }), apply(doc, op) { doc.things = { ...doc.things, [op.k]: op.v }; }, say: () => 'put' } }, { copy: (d) => ({ ...d }) }), was = { things: { a: { deep: 1 } } }, { doc } = applyOps(ops, was, [{ op: 'put', k: 'b', v: 2 }], { actor: 'person' });
  assert.equal(doc.things.a, was.things.a, 'what no step touched is the very same'); assert.equal(was.things.b, undefined);
});
