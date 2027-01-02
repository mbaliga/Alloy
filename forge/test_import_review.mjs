// The import review, the STEP-as-model path, the containment guard and the bed label (headless, node --test). The device is the synthetic
// look-alike of tools/synth-device.mjs (built here with replicad, never a real model); the model calls are stubbed (no network).
//   - reviewSummary: numbers only (no mesh or STEP bytes), bounded in size, families with roles and how sure they are, the old case's wall and clearance
//   - quick-links: each checked with applyOps on a clone; failing ones are dropped and counted; role proposals are typed set_part_role ops
//   - the no-key rules card: comparison numbers, rule-based links (Slimmer body, Keep the clamp, Heat check ...) that all apply
//   - a STEP model read again as an assembly (several solids, and one solid wrapped as one kept part) designs and contains every kept part
//   - containment: a body that encloses the device passes, a too-short one and an open one fail and say where
//   - the bed: "too big for the print bed" only when it is; below the bed / off the plate otherwise, with a Drop to bed op that respects locks
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps, projectForAI, wizardProject } from '../packages/core/src/model.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags, applyGuess } from '../packages/core/src/assembly-design.js';
import { reviewSummary, reviewRequest, parseReview, rulesReview, validateLinks, validateLinksAsync, sortProposals, SUMMARY_MAX, REVIEW_MAX_TOKENS, modelToAssembly, stepModelImport, asksEnclosure } from './src/import-review.js';
import { containment, containmentApplies } from './src/containment.js';
import { bedState, bedLabel, bedDetail, dropToBedOps } from '../packages/core/src/bed.js';
import { runChecks } from '../packages/core/src/checks.js';
import { build } from '../packages/kernel/src/kernel.js';
import { callModel, systemPrompt } from '../packages/core/src/ai.js';
import { syntheticDeviceStep } from './tools/synth-device.mjs';
import Module from 'manifold-3d';

let k, occt, bytes, asset0, wasm;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); occt = await occtimportjs();
  bytes = await syntheticDeviceStep(R, { smalls: 40 });
  asset0 = readAssembly(occt, bytes, 'device').asset;
  wasm = await Module(); wasm.setup();
});
const fresh = () => { const a = JSON.parse(JSON.stringify(asset0)); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); return a; };
const projectOf = (a) => { const P = emptyProject(); P.assets.asm1 = a; return P; };
const b64 = (u) => Buffer.from(u).toString('base64');

test('summary: numbers only, no geometry or STEP bytes, bounded, with families, confidence, the old case wall and its clearance per side', () => {
  const P = projectOf(fresh()); P.assets.asm1.stepB64 = b64(bytes);
  const s = reviewSummary(P), j = JSON.stringify(s);
  assert.ok(j.length <= SUMMARY_MAX, `${j.length} characters`);
  assert.ok(!/stepB64|"pos"|"idx"|"preview"/.test(j), 'no mesh or STEP fields'); assert.ok(!/[A-Za-z0-9+/]{120,}/.test(j), 'no base64 run');
  assert.equal(s.kind, 'assembly'); assert.equal(s.solids, asset0.parts.length);
  assert.ok(s.families.find((f) => f.key === 'n:pin' && f.role === 'sticks' && f.confidence === 'high' && f.count === 4));
  assert.ok(s.families.some((f) => f.confidence === 'low' || f.confidence === 'medium'), 'generic names are less sure');
  assert.equal(s.board.chosen, 'OPEN_CASCADE_STEP_TRANSLATOR-1'); assert.ok(s.board.candidates.length >= 1);
  assert.equal(s.kept.envelope_mm.length, 3); assert.equal(s.old_case.envelope_mm.length, 3);
  assert.ok(s.old_case.wall_mm_estimate > 0.5 && s.old_case.wall_mm_estimate < 5, 'wall estimate ' + s.old_case.wall_mm_estimate);
  assert.deepEqual(Object.keys(s.old_case.clearance_mm).sort(), ['+x', '+y', '+z', '-x', '-y', '-z']);
  assert.ok(s.openings.sticks_out.some((o) => o.family === 'n:pin'));
  assert.deepEqual(s.print_volume_mm, [180, 180, 180]);
  // bounded with hundreds of families: a made-up assembly of 400 differently named parts
  const many = { kind: 'assembly', name: 'many', parts: Array.from({ length: 400 }, (_, i) => ({ i, name: `WIDGET_${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26) % 26)}ZZ_LONG_NAME_${i}`, bbox: { min: [i, 0, 0], max: [i + 2, 3, 4] }, vol: 24, tris: 12, tag: 'component' })) };
  const sm = JSON.stringify(reviewSummary(projectOf(many)));
  assert.ok(sm.length <= SUMMARY_MAX, 'still bounded: ' + sm.length);
  const req = reviewRequest(reviewSummary(P)); assert.equal(req.maxTokens, REVIEW_MAX_TOKENS); assert.match(req.system, /ONE JSON object/); assert.ok(req.text.length < SUMMARY_MAX + 200);
  // a model import alone: its size and solids
  const M = emptyProject(); M.assets.m1 = { name: 'gadget', tris: 10, bbox: { min: [0, 0, 0], max: [40, 20, 10] }, solids: 3, stepB64: b64(bytes), pos: 'AAAA', idx: 'AAAA' };
  M.features.push({ id: 'f1', type: 'import', name: 'gadget', body: 'gadget', op: 'add', asset: 'm1', scale: '1', pos: ['0', '0', '0'], rot: ['0', '0', '0'] });
  const ms = reviewSummary(M); assert.equal(ms.kind, 'model'); assert.deepEqual(ms.models[0].size_mm, [40, 20, 10]); assert.equal(ms.models[0].solids, 3);
  assert.ok(!/AAAA|stepB64/.test(JSON.stringify(ms)));
});

test('quick-links: each is checked with applyOps on a clone; failing, unlabeled, too long and duplicate links are dropped and counted', () => {
  const P = projectOf(fresh()), before = JSON.stringify(P);
  const v = validateLinks(P, [
    { label: 'Slimmer body', ops: [{ op: 'design_enclosure', asset: 'asm1', fit: 'tight' }] },
    { label: 'Open pogo pins', ops: [{ op: 'set_part_role', asset: 'asm1', family: 'n:pin', role: 'sticks' }] },
    { label: 'Broken one', ops: [{ op: 'design_enclosure', asset: 'asm1', style: 'spaceship' }] },
    { label: 'Unknown family', ops: [{ op: 'set_part_role', asset: 'asm1', family: 'n:nonsense', role: 'out' }] },
    { label: 'A label far too long here', ops: [{ op: 'design_enclosure', asset: 'asm1' }] },
    { label: 'Slimmer body', ops: [{ op: 'design_enclosure', asset: 'asm1' }] },
    { label: 'Nothing', ops: [] },
    { label: 'Heat check', ops: [], run: 'thermal' }, // no body yet: nothing to run it on
  ]);
  assert.deepEqual(v.links.map((l) => l.label), ['Slimmer body', 'Open pogo pins']);
  assert.equal(v.dropped, 6);
  assert.equal(JSON.stringify(P), before, 'the project is not touched');
  const many = Array.from({ length: 9 }, (_, i) => ({ label: `Fit ${i}`, ops: [{ op: 'set_part_role', asset: 'asm1', family: 'n:magnet', role: i % 2 ? 'out' : 'sticks' }] }));
  const m = validateLinks(P, many); assert.equal(m.links.length, 6, 'at most six'); assert.equal(m.dropped, 3);
});

test('the model answer: roles as checked set_part_role ops (never the board, never a no-op), claims tied to the numbers, links validated, a bad answer throws', async () => {
  const P = projectOf(fresh()), s = reviewSummary(P);
  const answer = JSON.stringify({
    comparison: 'The parts take 41.5 x 13.9 x 25 mm inside a 62 x 32 x 40 mm old case. A fitted body could be far smaller. A third sentence is cut.',
    claims: [{ text: 'Most room is wasted along x.', numbers: ['old_case.clearance_mm.-x', 'kept.envelope_mm'] }, { text: 'Invented.', numbers: ['volume_of_the_moon'] }],
    roles: [{ family: 'g:small', role: 'inside', why: 'already' }, { family: 'n:flexpart', role: 'sticks', why: 'flex tail' }, { family: 'board', role: 'out' }, { family: 'n:nothing', role: 'out' }, { family: 'n:magnet', role: 'huge' }],
    quick_links: [{ label: 'Slimmer body', ops: [{ op: 'design_enclosure', fit: 'tight' }] }, { label: 'Organic shell', ops: [{ op: 'design_enclosure', style: 'organic' }] }, { label: 'Bad', ops: [{ op: 'nope' }] }, { label: 'Heat check', ops: [{ op: 'design_enclosure' }], run: 'thermal' }],
  });
  const rv = parseReview('Here you go:\n```json\n' + answer + '\n```', P, s);
  assert.equal(rv.by, 'model'); assert.equal(rv.comparison.split(/(?<=\.)\s/).length, 2, 'two sentences at most');
  assert.deepEqual(rv.claims.map((c) => c.text), ['Most room is wasted along x.'], 'a claim must rest on numbers it was given');
  assert.deepEqual(rv.roles.map((r) => [r.family, r.to]), [['n:flexpart', 'sticks']]); assert.equal(rv.rolesDropped, 4);
  assert.deepEqual(rv.roles[0].op, { op: 'set_part_role', asset: 'asm1', family: 'n:flexpart', role: 'sticks' });
  assert.deepEqual(rv.links.map((l) => l.label), ['Slimmer body', 'Organic shell', 'Heat check']); assert.equal(rv.dropped, 1);
  assert.equal(rv.links[0].ops[0].asset, 'asm1', 'the asset is filled in');
  const lazy = parseReview(answer, P, s, { validate: false }), v = await validateLinksAsync(P, lazy.links, { pause: async () => {} });
  assert.deepEqual(v.links.map((l) => l.label), ['Slimmer body', 'Organic shell', 'Heat check']);
  assert.throws(() => parseReview('no json here', P, s), /valid JSON/);
});

test('no key: the rules card compares with the old case, offers checked quick-links, and Sort parts proposes what the rules give', () => {
  const P = projectOf(fresh()), rv = rulesReview(P);
  assert.equal(rv.by, 'rules');
  assert.match(rv.comparison, /^The kept parts take [\d.]+ x [\d.]+ x [\d.]+ mm; the old case is [\d.]+ x [\d.]+ x [\d.]+ mm\. A tight fitted body could be about \d+ % smaller \(estimate\)\.$/);
  const labels = rv.links.map((l) => l.label);
  for (const l of ['Slimmer body', 'Organic shell', 'Keep the clamp', 'Roomier for battery', 'Heat check']) assert.ok(labels.includes(l), l + ' in ' + labels);
  assert.ok(rv.links.length >= 3 && rv.links.length <= 6); assert.equal(rv.dropped, 0);
  for (const l of rv.links) assert.doesNotThrow(() => applyOps(P, l.ops, { actor: 'user' }), l.label);
  assert.equal(rv.links.find((l) => l.label === 'Heat check').run, 'thermal');
  assert.ok(rv.claims.every((c) => c.numbers.length));
  assert.deepEqual(rv.roles, [], 'right after the import the roles are the rules’ own');
  // the pins were set to inside by a guess that was not the rules': Sort parts proposes Sticks out; "Open the pins" appears
  const Q = projectOf(fresh()); for (const p of Q.assets.asm1.parts) if (/^PIN/.test(p.name)) p.role = 'inside';
  const sp = sortProposals(Q), pin = sp.find((r) => r.family === 'n:pin');
  assert.deepEqual([pin.from, pin.to], ['inside', 'sticks']);
  assert.ok(rulesReview(Q).links.some((l) => l.label === 'Open the pins'));
  assert.ok(rulesReview(Q).roles.some((r) => r.family === 'n:pin'), 'the card suggests the change');
  const after = applyOps(Q, [pin.op], { actor: 'user' }).project; assert.equal(sortProposals(after).find((r) => r.family === 'n:pin').from, 'sticks');
});

test('the one call: the bounded max_tokens reach the provider, nothing else is sent, and a stubbed endpoint is all there is', async () => {
  const sent = [], real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { sent.push({ url, body: JSON.parse(o.body) }); return { ok: true, json: async () => ({ content: [{ type: 'text', text: '{"comparison":"ok"}' }] }) }; };
  try {
    const req = reviewRequest(reviewSummary(projectOf(fresh())));
    await callModel({ provider: 'anthropic', base: 'http://127.0.0.1:9/mock', model: 'm', key: 'k' }, [{ role: 'user', content: req.text }], null, req.system, { maxTokens: req.maxTokens });
  } finally { globalThis.fetch = real; }
  assert.equal(sent.length, 1); assert.equal(sent[0].url, 'http://127.0.0.1:9/mock/v1/messages'); assert.equal(sent[0].body.max_tokens, REVIEW_MAX_TOKENS);
  assert.ok(!/stepB64/.test(JSON.stringify(sent[0].body)));
});

test('a STEP model asked to be enclosed is read again as an assembly and designed; one solid is wrapped as one kept part', async () => {
  // several solids: the look-alike imported as a model
  const M = emptyProject(); M.assets.m1 = { name: 'device', tris: 100, bbox: asset0.bbox, solids: asset0.parts.length, stepB64: b64(bytes), pos: '', idx: '' };
  M.features.push({ id: 'f1', type: 'import', name: 'device', body: 'device', op: 'add', asset: 'm1', scale: '1', pos: ['0', '0', '0'], rot: ['0', '0', '0'] });
  assert.ok(asksEnclosure('make a smaller enclosure')); assert.ok(!asksEnclosure('make the hole bigger'));
  assert.ok(stepModelImport(M)); assert.throws(() => applyOps(M, [{ op: 'design_enclosure' }]), /no imported PCB assembly/);
  const ai = projectForAI(M); assert.deepEqual(ai.imports[0].size_mm, asset0.bbox.max.map((v, i) => Math.round((v - asset0.bbox.min[i]) * 10) / 10)); assert.equal(ai.imports[0].step, true); assert.ok(!/stepB64|"pos":""/.test(JSON.stringify(ai.assets)));
  const a = readAssembly(occt, Buffer.from(M.assets.m1.stepB64, 'base64'), 'device').asset; a.orient = guessOrient(a); applyGuess(a, guessTags(a));
  const r = modelToAssembly(M, M.features[0], a, 'asm1');
  assert.match(r.note, /^Read device as an assembly of \d+ solids to design around it\.$/);
  assert.equal(r.project.features.length, 0); assert.equal(r.project.assets.m1, undefined); assert.equal(r.project.assets.asm1.kind, 'assembly');
  const D = applyOps(r.project, [{ op: 'design_enclosure', fit: 'tight' }]).project;
  const sess = createSession(k), b = await sess.build(D);
  try { const c = sess.check(b.id, {}), row = c.checks.find((x) => /^Every kept part is inside/.test(x.label)); assert.ok(row && row.pass, row && row.detail); } finally { sess.dispose(b.id); }
  // a moved or scaled import is said plainly
  const M2 = JSON.parse(JSON.stringify(M)); M2.features[0].scale = '2';
  assert.match(modelToAssembly(M2, M2.features[0], a, 'asm1').note, /at the file’s own size and place\.$/);
  M2.features[0].locked = true; assert.throws(() => modelToAssembly(M2, M2.features[0], a, 'asm1'), /locked/);
  // one solid: one kept part, the body is around it
  const one = new Uint8Array(await R.exportSTEP([{ shape: R.makeBaseBox(30, 18, 9), name: 'GADGET' }]).arrayBuffer());
  const a1 = readAssembly(occt, one, 'gadget').asset; a1.orient = guessOrient(a1); applyGuess(a1, guessTags(a1));
  assert.equal(a1.parts.length, 1);
  const D1 = applyOps(projectOf(a1), [{ op: 'design_enclosure' }]).project, s1 = createSession(k), b1 = await s1.build(D1);
  try { assert.ok(Object.values(b1.status).every((x) => x.ok), JSON.stringify(b1.status)); const c = s1.check(b1.id, {}), row = c.checks.find((x) => /^Every kept part is inside/.test(x.label)); assert.ok(row && row.pass, row && row.detail); } finally { s1.dispose(b1.id); }
});

// ── containment: meshes by hand (two boxes make a shell with a cavity; one box with its top missing is open)
const boxMesh = (mn, mx, flip = false, skipTop = false) => {
  const pos = [], idx = [];
  for (let c = 0; c < 8; c++) pos.push(c & 1 ? mx[0] : mn[0], c & 2 ? mx[1] : mn[1], c & 4 ? mx[2] : mn[2]);
  const q = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  for (const [i, f] of q.entries()) { if (skipTop && i === 1) continue; const t = flip ? [f[0], f[2], f[1], f[0], f[3], f[2]] : [f[0], f[1], f[2], f[0], f[2], f[3]]; idx.push(...t); }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
};
const merge = (...ms) => { const pos = [], idx = []; for (const m of ms) { const o = pos.length / 3; pos.push(...m.pos); idx.push(...[...m.idx].map((i) => i + o)); } return { pos: new Float32Array(pos), idx: new Uint32Array(idx) }; };
test('containment: a shell around the device passes; a too-short body and an open box fail and say where', () => {
  const dev = { name: 'device', pos: boxMesh([-20, -10, -5], [20, 10, 5]).pos };
  const shell = { name: 'Shell', ...merge(boxMesh([-23, -13, -8], [23, 13, 8]), boxMesh([-21, -11, -6], [21, 11, 6], true)) };
  const ok = containment([dev], [shell]); assert.equal(ok.pass, true, ok.detail); assert.match(ok.detail, /^all \d+ sampled points of the device are inside$/);
  const short = { name: 'Shell', ...merge(boxMesh([-15, -13, -8], [15, 13, 8]), boxMesh([-13, -11, -6], [13, 11, 6], true)) };
  const bad = containment([dev], [short]); assert.equal(bad.pass, false); assert.match(bad.detail, /are outside \(it reaches 5 mm past -x, 5 mm past \+x\)/); assert.deepEqual(bad.names, ['device']);
  const open = { name: 'Box', ...merge(boxMesh([-23, -13, -8], [23, 13, 8], false, true), boxMesh([-21, -11, -6], [21, 11, 9], true, true)) };
  const ob = containment([dev], [open]); assert.equal(ob.pass, false); assert.match(ob.detail, /open toward \+z/);
  assert.equal(containmentApplies({ min: [-20, -10, -5], max: [20, 10, 5] }, [{ min: [-15, -13, -8], max: [15, 13, 8] }]), true);
  assert.equal(containmentApplies({ min: [-20, -10, -5], max: [20, 10, 5] }, [{ min: [100, 0, 0], max: [120, 10, 10] }]), false, 'a body beside the device is not about it');
});

test('containment: a shell 0.4 times the device, inside the device box, is checked and fails saying where it falls short (round 14 Q10)', () => {
  // the acceptance case: kept parts [-35,-16,-22]..[35,10,22]; the model returned a centred box 40 % of that on every axis
  const devBox = { min: [-35, -16, -22], max: [35, 10, 22] }, small = { min: [-14, -8.2, -8.8], max: [14, 2.2, 8.8] };
  assert.equal(containmentApplies(devBox, [small]), true, 'a body inside the device box is about the device (no 30 % overlap gate)');
  assert.equal(containmentApplies(devBox, [{ min: [36, -16, -22], max: [60, 10, 22] }]), false, 'a body entirely beside the device box is not');
  assert.equal(containmentApplies(devBox, [{ min: [34, -16, -22], max: [60, 10, 22] }]), true, 'a body that overlaps the device box by any amount is');
  const dev = { name: 'MAIN_PCB', pos: boxMesh(devBox.min, devBox.max).pos };
  const shell = { name: 'Slim shell', ...boxMesh(small.min, small.max) };
  const c = containment([dev], [shell]);
  assert.equal(c.pass, false, 'a shell smaller than the device never passes');
  assert.match(c.detail, /of MAIN_PCB are outside \(it reaches 21 mm past -x, 21 mm past \+x, 7\.8 mm past -y, 7\.8 mm past \+y, 13\.2 mm past -z, 13\.2 mm past \+z\)/);
});

test('the assistant is told that an enclosure contains the device and what "smaller" means', () => {
  const sp = systemPrompt();
  assert.match(sp, /an enclosure must contain the device/); assert.match(sp, /"Smaller" means smaller than the current enclosure or the old case while still containing the device/);
});

test('bed: "too big for the print bed" only when it is; below the bed and off the plate otherwise; Drop to bed is a move op that respects locks', () => {
  const pv = [180, 180, 180];
  assert.equal(bedState({ min: [-10, -10, 0], max: [10, 10, 20] }, pv), 'ok');
  assert.equal(bedState({ min: [-10, -10, -3] , max: [10, 10, 17] }, pv), 'below');
  assert.equal(bedState({ min: [-100, -10, -3], max: [100, 10, 17] }, pv), 'big');
  assert.equal(bedState({ min: [150, -10, 0], max: [170, 10, 20] }, pv), 'off');
  assert.equal(bedLabel('big'), 'too big for the print bed'); assert.equal(bedLabel('below'), 'below the bed'); assert.equal(bedLabel('off'), 'off the plate');
  assert.match(bedDetail('Shell', { min: [-10, -10, -3], max: [10, 10, 17] }, pv), /fits but sits below the bed \(lowest z -3 mm\)/);
  // a real body under the bed: the stats would say "below the bed"; the op drops it; the scorecard row says the same; a locked body refuses
  let P = wizardProject({ name: 'Box' });
  P = applyOps(P, [{ op: 'add_feature', feature: { type: 'transform', name: 'sink', body: 'Base', mode: 'move', offset: ['0', '0', '-4'] } }], { actor: 'user' }).project;
  let r = build(P, wasm); const base = r.bodies.find((b) => b.name === 'Base'); assert.equal(bedState(base.bbox, pv), 'below');
  const row = runChecks(P, r).checks.find((c) => c.id === 'on_bed'); assert.equal(row.pass, false); assert.equal(row.label, 'Stands on the bed'); assert.equal(runChecks(P, r).checks.find((c) => c.id === 'print_volume').pass, true, 'it fits the printer'); assert.match(row.detail, /Base fits but sits below the bed/); assert.doesNotMatch(row.detail, /too big/);
  const ops = dropToBedOps('Base', base.bbox, pv); assert.equal(ops.length, 1); r.dispose();
  const Q = applyOps(P, ops, { actor: 'user' }).project; r = build(Q, wasm);
  assert.ok(Math.abs(r.bodies.find((b) => b.name === 'Base').bbox.min[2]) < 1e-3, 'on the bed'); r.dispose();
  const L = JSON.parse(JSON.stringify(P)); L.bodies.Base = { ...(L.bodies.Base || {}), locked: true };
  assert.throws(() => applyOps(L, ops, { actor: 'user' }), /locked/);
  const big = JSON.parse(JSON.stringify(P)); big.settings.printVolume = [20, 20, 20]; r = build(big, wasm);
  assert.match(runChecks(big, r).checks.find((c) => c.id === 'print_volume').detail, /too big for the 20×20×20 mm print volume/); r.dispose();
  assert.deepEqual(dropToBedOps('Base', { min: [-100, -10, -3], max: [100, 10, 17] }, pv), [], 'too big: nothing to drop');
});
