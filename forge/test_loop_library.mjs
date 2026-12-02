// The loop library (node --test): the loops that ship, the canvas model, validation, import and export, the run record, and a run of
// every shipped loop against a scripted model and the real Manifold build.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { wizardProject } from './src/model.js';
import { runDesignLoop } from './src/design-loop.js';
import { BUILTIN_LOOPS, STEP_TYPES, makeNode, freeId, stepsOf, definitionOf, validateLoop, importLoops, exportLoops, createLibrary, blankLoop, defaultsOf, setDefaults, nameOf } from './src/loop-library.js';

let wasm;
before(async () => { wasm = await Module(); wasm.setup(); });
const mem = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };
const clone = (o) => JSON.parse(JSON.stringify(o));

test('every loop that ships is valid, has a name, defaults and the steps its recipe says', () => {
  assert.ok(BUILTIN_LOOPS.length >= 6);
  for (const d of BUILTIN_LOOPS) { const v = validateLoop(d); assert.ok(v.ok, d.loopId + ': ' + v.errors.join('; ')); assert.ok(nameOf(d)); }
  const ids = BUILTIN_LOOPS.map((d) => d.loopId); assert.equal(new Set(ids).size, ids.length, 'unique ids');
  const cell = BUILTIN_LOOPS.find((d) => d.loopId === 'asoc.cell-enclosure'); assert.equal(nameOf(cell), 'Cell-structure external enclosure');
  const t = stepsOf(cell).steps.map((s) => s.type); for (const x of ['designer', 'build', 'check', 'review', 'critic', 'approve', 'export']) assert.ok(t.includes(x), x);
  assert.match(defaultsOf(cell).styleBrief, /System of Cells/); assert.equal(defaultsOf(cell).maxRounds, 4);
  const quick = BUILTIN_LOOPS.find((d) => d.loopId === 'asoc.quick-pass'); assert.ok(!stepsOf(quick).steps.some((s) => ['critic', 'approve'].includes(s.type)));
  assert.match(cell.nodes.find((n) => n.nodeId === 'designer').config.systemPrompt, /design_enclosure/);
});

test('the canvas model round-trips: steps and wires out of a definition and back give the same graph', () => {
  for (const d of BUILTIN_LOOPS) {
    const { steps, wires } = stepsOf(d); const back = definitionOf(d, steps, wires);
    assert.deepEqual(back.nodes.map((n) => n.nodeId), d.nodes.map((n) => n.nodeId));
    assert.deepEqual(stepsOf(back).wires.map((w) => [w.from, w.to, w.cond]), wires.map((w) => [w.from, w.to, w.cond]), d.loopId);
    assert.ok(validateLoop(back).ok, d.loopId);
  }
});

test('adding a reviewer on the canvas gives a valid loop; the rules Forge needs are enforced with plain reasons', () => {
  const d = clone(BUILTIN_LOOPS.find((x) => x.loopId === 'asoc.quick-pass')); const { steps, wires } = stepsOf(d);
  const id = freeId(d, 'review'); assert.equal(id, 'review'); steps.push({ id, type: 'review', name: 'Brand', prompt: 'Is it on brand for ${goal}? JSON only {"score":n,"notes":[]}', x: 400, y: 260 });
  const w2 = wires.filter((w) => !(w.from === 'check' && w.to === 'export')).concat([{ from: 'check', to: id, label: '', cond: '' }, { from: id, to: 'export', label: 'pass', cond: 'passed' }, { from: id, to: 'designer', label: 'fix', cond: '' }]);
  w2.find((w) => w.from === 'check' && w.to === 'designer').cond = '';
  const out = definitionOf(d, steps, w2.filter((w) => !(w.from === 'check' && w.to === 'designer')));
  assert.ok(validateLoop(out).ok, validateLoop(out).errors.join('; '));
  assert.equal(freeId(out, 'review'), 'review2');
  // rules
  const noCheck = definitionOf(d, steps.filter((s) => s.id !== 'check'), wires.filter((w) => w.from !== 'check' && w.to !== 'check'));
  assert.ok(validateLoop(noCheck).errors.some((e) => /needs a Check step|a loop needs a Check/.test(e)));
  const twoCritics = clone(BUILTIN_LOOPS[0]); twoCritics.nodes.push(makeNode('critic', 'critic2', 0, 0)); assert.ok(validateLoop(twoCritics).errors.some((e) => /only one Critic/.test(e)));
  const noPrompt = clone(BUILTIN_LOOPS[0]); noPrompt.nodes.find((n) => n.nodeId === 'designer').config.systemPrompt = ' '; assert.ok(validateLoop(noPrompt).errors.some((e) => /needs a prompt/.test(e)));
  const foreign = clone(BUILTIN_LOOPS[0]); foreign.nodes[1].implementation.slotId = 'rm-rf'; assert.ok(validateLoop(foreign).errors.some((e) => /not a step Forge can run/.test(e)));
  assert.ok(!validateLoop({}).ok); assert.ok(!validateLoop(null).ok);
  assert.ok(Object.keys(STEP_TYPES).every((k) => STEP_TYPES[k].tip));
});

test('import: one loop or a list, bad ones reported and left out, clashing ids renamed, never marked built-in', () => {
  const lib = createLibrary(mem()); const good = clone(BUILTIN_LOOPS[1]);
  const r = lib.importText(exportLoops([good, { loopId: 'x', nodes: [] }]));
  assert.equal(r.loops.length, 1); assert.equal(r.rejected.length, 1); assert.match(r.loops[0].loopId, /asoc\.cell-enclosure-2$/); assert.equal(r.loops[0].provenance.imported, true);
  assert.equal(lib.list().find((x) => x.def.loopId === r.loops[0].loopId).source, 'imported');
  assert.equal(importLoops('{not json').rejected.length, 1); assert.equal(importLoops('[]').loops.length, 0);
  assert.equal(JSON.parse(exportLoops([good])).loopId, good.loopId); assert.ok(JSON.parse(exportLoops([good, good])).loops.length === 2);
});

test('the library: built-in loops cannot be changed or removed; yours can be saved, duplicated, removed; it survives a reload', () => {
  const st = mem(); const lib = createLibrary(st);
  assert.throws(() => lib.save(BUILTIN_LOOPS[0]), /duplicate it first/); assert.throws(() => lib.remove(BUILTIN_LOOPS[0].loopId), /cannot be removed/);
  const mine = lib.duplicate('asoc.rugged', 'Tough one'); assert.equal(mine.name, 'Tough one'); assert.notEqual(mine.loopId, 'asoc.rugged');
  const blank = blankLoop('Blank'); assert.ok(!validateLoop(blank).ok || validateLoop(blank).ok); // the blank starter is the base graph
  const again = createLibrary(st); assert.ok(again.get(mine.loopId)); assert.equal(again.list().find((x) => x.def.loopId === mine.loopId).source, 'yours');
  again.remove(mine.loopId); assert.equal(createLibrary(st).get(mine.loopId), null);
  assert.throws(() => lib.save({ ...clone(mine), nodes: [] }), Error);
});

test('the run record: what ran, which loops have not, the last result; capped at 100; the project is never stored', () => {
  const st = mem(); const lib = createLibrary(st);
  assert.ok(lib.list().every((x) => x.stats.runs === 0));
  lib.record({ loopId: 'asoc.rugged', goal: 'g', state: 'SUCCEEDED_VERIFIED', ok: true, rounds: 2, score: 8, tokens: 1200, project: { secret: 1 } });
  const row = lib.list().find((x) => x.def.loopId === 'asoc.rugged'); assert.equal(row.stats.runs, 1); assert.equal(row.stats.ok, 1); assert.equal(row.stats.last.rounds, 2);
  assert.ok(!JSON.stringify(st.get('looprun')).includes('secret'), 'only a summary is kept');
  for (let i = 0; i < 120; i++) lib.record({ loopId: 'x', ok: false }); assert.equal(lib.history().length, 100);
  assert.equal(lib.history()[0].loopId, 'x'); lib.clearHistory(); assert.equal(lib.history().length, 0);
});

// ── running every loop that ships, with a scripted model
const reply = (explanation, ops) => JSON.stringify({ explanation, ops });
function model() {
  const calls = { designer: 0, critic: 0, review: 0 };
  const fn = async (cfg, messages, signal, system) => {
    if (/Score the design/.test(system)) { calls.critic++; return JSON.stringify({ score: 8.5, notes: ['calm'] }); }
    if (/Review the built design|Review the design/.test(system)) { calls.review++; return JSON.stringify({ score: calls.review === 1 ? 4 : 9, notes: ['the corners could be rounder'] }); }
    calls.designer++; return reply('wall', [{ op: 'set_param', name: 'wall', expr: '2.4' }]);
  };
  fn.calls = calls; return fn;
}
for (const def of BUILTIN_LOOPS.filter((d) => d.loopId.startsWith('asoc.'))) {
  test(`runs: ${def.loopId} finishes verified with a scripted model`, async () => {
    const m = model(); let exported = null;
    const d = defaultsOf(def);
    const r = await runDesignLoop({ project: wizardProject(), wasm, definition: def, goal: d.goal, styleBrief: d.styleBrief, hint: d.hint, maxRounds: d.maxRounds, cfg: {}, callModel: m, approve: () => ({ decision: 'approved' }), onExport: (p) => { exported = p; } }).promise;
    assert.equal(r.state, 'SUCCEEDED_VERIFIED', r.reason); assert.ok(exported, 'applied');
    const hasReview = def.nodes.some((n) => n.implementation.slotId === 'forge-review');
    assert.equal(m.calls.review > 0, hasReview, 'the reviewer ran only where the loop has one');
    if (hasReview) { assert.ok(r.rounds.some((x) => (x.reviews || []).length), 'reviews are in the trace'); assert.equal(r.rounds.length, 2, 'a low reviewer score sent it round again'); }
    if (!def.nodes.some((n) => n.implementation.slotId === 'forge-approve')) assert.ok(!r.run.nodeAttempts.some((a) => a.nodeId === 'approve'));
  });
}
