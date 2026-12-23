// Forge's side of the loop designer (the shared core is tested in Shared-Libraries-asoc web/loop-engine): the loops that ship, Forge's step
// kinds and profile, how loops fit this app, and a run of every shipped loop against a scripted model and the real Manifold build.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { wizardProject } from '../packages/core/src/model.js';
import { runDesignLoop } from './src/design-loop.js';
import { evaluateCompatibility } from './src/loop/index.js';
import { BUILTIN_LOOPS, FORGE_KINDS, FORGE_PROFILE, forgeProfile, fitsForge, OUTCOME_LABEL, validateLoop, openDraft, toDefinition, addStep, connect, disconnect, setWire, exportLoops, createLibrary, defaultsOf, nameOf, withoutUnavailable } from './src/loop-library.js';

let wasm;
before(async () => { wasm = await Module(); wasm.setup(); });
const mem = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };
const clone = (o) => JSON.parse(JSON.stringify(o));

test('every loop that ships is valid, named, has defaults, and each node carries the capabilities its step needs', () => {
  assert.ok(BUILTIN_LOOPS.length >= 6);
  for (const d of BUILTIN_LOOPS) { const v = validateLoop(d); assert.ok(v.ok, d.loopId + ': ' + v.errors.join('; ')); assert.ok(nameOf(d)); }
  const ids = BUILTIN_LOOPS.map((d) => d.loopId); assert.equal(new Set(ids).size, ids.length, 'unique ids');
  const cell = BUILTIN_LOOPS.find((d) => d.loopId === 'asoc.cell-enclosure'); assert.equal(nameOf(cell), 'Cell-structure external enclosure');
  const t = openDraft(cell, FORGE_KINDS).steps.map((s) => s.kind); for (const x of ['designer', 'build', 'check', 'review', 'critic', 'approve', 'export']) assert.ok(t.includes(x), x);
  assert.match(defaultsOf(cell).styleBrief, /System of Cells/); assert.equal(defaultsOf(cell).maxRounds, 4);
  const quick = BUILTIN_LOOPS.find((d) => d.loopId === 'asoc.quick-pass'); assert.ok(!openDraft(quick, FORGE_KINDS).steps.some((s) => ['critic', 'approve'].includes(s.kind)));
  assert.match(cell.nodes.find((n) => n.nodeId === 'designer').config.systemPrompt, /design_enclosure/);
  for (const d of BUILTIN_LOOPS) for (const n of d.nodes) { const k = FORGE_KINDS.ofSlot(n.implementation.slotId); assert.deepEqual(n.requestedCapabilities, k.capabilities || [], `${d.loopId}/${n.nodeId}`); assert.ok(n.requestedCapabilities.every((c) => /^fb\.forge\./.test(c))); }
  assert.equal(cell.nodes.find((n) => n.nodeId === 'review').config.optional, true); assert.ok(!cell.nodes.find((n) => n.nodeId === 'critic').config.optional, 'the critic decides where the loop goes: never optional');
  assert.ok(Object.keys(Object.fromEntries(FORGE_KINDS.list.map((k) => [k.id, k.tip]))).every((k) => FORGE_KINDS.get(k).tip));
});

test('how a loop fits this app: the shipped loops fit; no model needs one; another app\'s loop does not; a missing critic degrades', () => {
  for (const d of BUILTIN_LOOPS) { const r = fitsForge(d); assert.ok(['COMPATIBLE', 'COMPATIBLE_WITH_BINDINGS'].includes(r.outcome), d.loopId + ' ' + r.outcome + JSON.stringify(r.findings[0])); assert.ok(r.runnable); }
  assert.equal(fitsForge(BUILTIN_LOOPS[1], { models: false }).outcome, 'COMPATIBLE_WITH_BINDINGS'); assert.equal(OUTCOME_LABEL.COMPATIBLE_WITH_BINDINGS, 'Needs a model');
  // a loop made for the IDE: other steps, other capabilities
  const ide = clone(BUILTIN_LOOPS[5]); ide.nodes[1].implementation.slotId = 'ide-plan'; ide.nodes[1].requestedCapabilities = ['fb.repo.read'];
  const r = fitsForge(ide); assert.equal(r.outcome, 'UNSUPPORTED'); assert.equal(r.runnable, false); assert.equal(r.findings[0].remediationType, 'USE_OTHER_APP');
  // an app without the reviewer step: reviewers are optional, so the loop runs without it
  const noReview = { ...FORGE_PROFILE, slots: FORGE_PROFILE.slots.filter((s) => s !== 'forge-review') };
  const d = BUILTIN_LOOPS[1], rr = evaluateCompatibility(d, noReview); assert.equal(rr.outcome, 'DEGRADED'); assert.equal(rr.perNode.review, 'degraded');
  const run = withoutUnavailable(d, rr); assert.ok(!run.nodes.some((n) => n.nodeId === 'review')); assert.ok(run.edges.some((e) => e.fromNodeId === 'check' && e.toNodeId === 'critic'), 'check now leads to the critic'); assert.ok(validateLoop(run).ok, validateLoop(run).errors.join('; '));
  // an app without the critic cannot run it at all: the critic decides where the loop goes
  const noCritic = { ...FORGE_PROFILE, slots: FORGE_PROFILE.slots.filter((s) => s !== 'forge-critic') }; assert.equal(evaluateCompatibility(d, noCritic).outcome, 'UNSUPPORTED');
  // a capability a connected server provides
  const withMcp = forgeProfile({ servers: [{ id: 'repo-mcp', provides: ['fb.repo.read'] }] }); assert.ok(withMcp.capabilities.includes('fb.repo.read')); assert.deepEqual(withMcp.providers['fb.repo.read'], ['repo-mcp']);
});

test('Forge\'s library: the shared library over Forge\'s kinds; an imported loop is checked with them; a reviewer added to a draft validates', () => {
  const lib = createLibrary(mem()); const mine = lib.duplicate('asoc.rugged', 'Tough'); assert.ok(lib.get(mine.loopId));
  const bad = clone(BUILTIN_LOOPS[1]); bad.nodes[1].implementation.slotId = 'rm-rf'; const r = lib.importText(exportLoops([bad, BUILTIN_LOOPS[5]])); assert.equal(r.loops.length, 1); assert.match(r.rejected[0].errors.join(' '), /not a step this app can run/);
  let dr = openDraft(BUILTIN_LOOPS.find((x) => x.loopId === 'asoc.quick-pass'), FORGE_KINDS); dr = addStep(dr, 'review'); dr = disconnect(dr, dr.wires.find((w) => w.from === 'check' && w.to === 'export').id); dr = connect(dr, 'check', 'review'); dr = setWire(dr, dr.wires.find((w) => w.from === 'check' && w.to === 'designer').id, { cond: '!passed', label: 'fix' }); dr = setWire(dr, dr.wires.find((w) => w.from === 'check' && w.to === 'review').id, { cond: '', label: 'pass' }); dr = connect(dr, 'review', 'export');
  const out = toDefinition(dr); assert.ok(validateLoop(out).ok, validateLoop(out).errors.join('; '));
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
