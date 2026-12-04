// keep_from (headless, real replicad + Open CASCADE): a region of the old case survives in the new shell, the exact checks still
// pass, the keep-outs still subtract inside it, undo removes it and the lock holds.   node --test test_keep.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from './src/occt/ops.js';
import { createSession } from './src/occt/session.js';
import { emptyProject, applyOps } from './src/model.js';
import { readAssembly, orientOf, orientBox } from './src/assembly.js';
import { syntheticCaseWithHookStep, KEEP_BOX_STEP, HOOK } from './tools/synth-case.mjs';

let k, S, asset;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); S = createSession(k);
  const occt = await occtimportjs();
  asset = readAssembly(occt, await syntheticCaseWithHookStep(R), 'synthetic case').asset;
});
const fresh = () => { const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asset)); return P; };
const designed = () => applyOps(fresh(), [{ op: 'design_enclosure', style: 'monolith', clearance: 0.5, wall: 1.6 }]).project;
const boxInFrame = (P, b) => { const o = orientBox({ min: [b[0], b[2], b[4]], max: [b[1], b[3], b[5]] }, orientOf(P.assets.asm1)); return [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]]; };
const shellOf = (r) => r.bodies.find((b) => b.name === 'Shell');
const near = (a, b, t = 0.02) => a.every((v, i) => Math.abs(v - b[i]) <= t);

test('the old case is found and tagged', () => {
  const P = designed();
  assert.deepEqual(P.assets.asm1.parts.filter((p) => p.tag === 'case').map((p) => p.name).sort(), ['CASE_BOTTOM', 'CASE_TOP']);
});

test('validation: part and box are checked, the feature is locked and in the features list', () => {
  const P = designed(), box = boxInFrame(P, KEEP_BOX_STEP);
  assert.throws(() => applyOps(P, [{ op: 'keep_from', part: 'NOPE', box }]), /no part "NOPE"/);
  assert.throws(() => applyOps(P, [{ op: 'keep_from', part: 'CASE_TOP', box: [0, 1, 2] }]), /box must be/);
  assert.throws(() => applyOps(P, [{ op: 'keep_from', part: 'CASE_TOP', box: [0, 0, 0, 1, 0, 1] }]), /x0<x1/);
  assert.throws(() => applyOps(emptyProject(), [{ op: 'keep_from', part: 'a', box }]), /no imported assembly/);
  const Q = applyOps(P, [{ op: 'keep_from', part: 'CASE_TOP', box }]).project, f = Q.features.find((x) => x.type === 'keep_from');
  assert.equal(f.locked, true); assert.equal(f.body, 'Shell'); assert.equal(f.part, 'CASE_TOP'); assert.equal(f.asset, 'asm1');
  const byIndex = applyOps(P, [{ op: 'keep_from', part: [P.assets.asm1.parts.findIndex((p) => p.name === 'CASE_TOP')], box }]).project.features.at(-1);
  assert.equal(byIndex.part, 'CASE_TOP');
});

test('the hook of the old case survives in the new shell; checks pass; the keep-outs still subtract', async () => {
  const P0 = designed(), box = boxInFrame(P0, KEEP_BOX_STEP);
  const plain = await S.build(P0);
  const P1 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box }]).project;
  const r = await S.build(P1);
  try {
    const f = P1.features.find((x) => x.type === 'keep_from');
    assert.equal(r.status[f.id].ok, true, JSON.stringify(r.status[f.id]));
    const s0 = shellOf(plain), s1 = shellOf(r);
    assert.ok(s1.valid && s1.solids === 1, `valid single solid (${s1.solids})`);
    assert.ok(s1.volume > s0.volume + 50, `kept material added: ${s0.volume} -> ${s1.volume}`);
    // the hook's top is where the STEP has it, in the enclosure frame
    const topY = boxInFrame(P0, [HOOK.stem[0], HOOK.stem[1], HOOK.stem[2], HOOK.stem[3], HOOK.stem[4], HOOK.stem[5]])[3];
    assert.ok(Math.abs(s1.bbox.max[1] - topY) < 0.05 && s0.bbox.max[1] < topY - 3, `the shell now reaches the hook top (${s0.bbox.max[1]} -> ${s1.bbox.max[1]}, hook ${topY})`);
    const c = S.check(r.id);
    assert.equal(c.passed, true, JSON.stringify(c.checks.filter((x) => !x.pass)));
    // the interference check ran on the shell WITH the kept region: every keep-out is clear of it
    assert.ok(c.checks.filter((x) => /no interference/.test(x.label)).every((x) => x.pass));
    assert.ok(r.status[f.id].kept_mm3 > 50);
    // the lid's locating post dips into the USB connector's space: the region is cut by the part's keep-out, so the checks pass
    const P2 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box: boxInFrame(P0, [10, 20, -3, 3, 3, 7]) }]).project;
    const r2 = await S.build(P2);
    try {
      const f2 = P2.features.find((x) => x.type === 'keep_from');
      assert.equal(r2.status[f2.id].ok, true, JSON.stringify(r2.status[f2.id]));
      const c2 = S.check(r2.id);
      assert.equal(c2.passed, true, JSON.stringify(c2.checks.filter((x) => !x.pass)));
      assert.ok(r2.status[f2.id].kept_mm3 < 4 * 2 * 3.1 + 40 * 6 && r2.status[f2.id].kept_mm3 > 5, 'kept ' + r2.status[f2.id].kept_mm3);
    } finally { S.dispose(r2.id); }
  } finally { S.dispose(r.id); S.dispose(plain.id); }
});

test('a box that holds nothing of the part is a clear error on the feature, not a crash', async () => {
  const P0 = designed();
  const P1 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box: boxInFrame(P0, [100, 110, 100, 110, 100, 110]) }]).project;
  const r = await S.build(P1);
  try { const f = P1.features.find((x) => x.type === 'keep_from'); assert.equal(r.status[f.id].ok, false); assert.match(r.status[f.id].error, /holds no material/); assert.ok(shellOf(r)); } finally { S.dispose(r.id); }
});

test('it survives a redesign (design_enclosure again) and is built after later cuts', async () => {
  const P0 = designed(), box = boxInFrame(P0, KEEP_BOX_STEP);
  const P1 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box }, { op: 'design_enclosure', clearance: 0.6 }]).project;
  assert.ok(P1.features.some((f) => f.type === 'keep_from'));
  const r = await S.build(P1);
  try { const f = P1.features.find((x) => x.type === 'keep_from'); assert.equal(r.status[f.id].ok, true, JSON.stringify(r.status[f.id])); assert.equal(S.check(r.id).passed, true); } finally { S.dispose(r.id); }
});

test('undo removes it (the document before the op has no keep_from and builds as before); the lock holds for the AI', () => {
  const P0 = designed(), box = boxInFrame(P0, KEEP_BOX_STEP);
  const P1 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box }]).project;
  assert.equal(P0.features.some((f) => f.type === 'keep_from'), false, 'applyOps clones: the earlier document is the undo state');
  const f = P1.features.find((x) => x.type === 'keep_from');
  assert.throws(() => applyOps(P1, [{ op: 'remove_feature', id: f.id }]), /locked/);
  assert.throws(() => applyOps(P1, [{ op: 'update_feature', id: f.id, set: { max: ['1', '1', '1'] } }]), /locked/);
  assert.throws(() => applyOps(P1, [{ op: 'design_enclosure', wall: 2 }].concat([{ op: 'update_feature', id: f.id, set: { part: 'x' } }])), /locked/);
  // the user unlocks it, then it can go
  const U = JSON.parse(JSON.stringify(P1)); U.features.find((x) => x.id === f.id).locked = false;
  assert.equal(applyOps(U, [{ op: 'remove_feature', id: f.id }]).project.features.some((x) => x.type === 'keep_from'), false);
});

test('the system prompt teaches keep_from (clamp, bosses, rail interface) and the station op', async () => {
  const { systemPrompt } = await import('./src/ai.js'), s = systemPrompt();
  assert.match(s, /"op":"keep_from"/); assert.match(s, /mounting clamp, bosses/); assert.match(s, /rail/); assert.match(s, /set_enclosure_stations/);
  assert.match(s, /keep_from: Keeps a region/, 'the feature type is listed with its fields');
});

test('a kept region that does not touch the shell is built but reported as a separate piece', async () => {
  const P0 = designed();
  const P1 = applyOps(P0, [{ op: 'keep_from', part: 'CASE_TOP', box: boxInFrame(P0, [-6.5, 6.5, 7.5, 13, 9, 13.5]) }]).project; // only the top of the hook, floating above the shell
  const r = await S.build(P1);
  try { assert.ok(r.warnings.some((w) => /separate piece/.test(w)), JSON.stringify(r.warnings)); assert.equal(shellOf(r).solids, 2); } finally { S.dispose(r.id); }
});

test('keep region: default box is the whole part when small, the wall band of the new shell when big; presets', async () => {
  const { defaultKeepBox, presetKeepBox } = await import('./src/keep-region-ui.js');
  const mk = (min, max) => ({ orient: [1, 0, 0, 0, 1, 0, 0, 0, 1], parts: [{ name: 'P', bbox: { min, max } }] });
  assert.deepEqual(defaultKeepBox(mk([0, 0, 0], [10, 8, 6]), 0, null), [0, 10, 0, 8, 0, 6], 'small part: all of it');
  const big = mk([-5, 0, 0], [80, 10, 40]), ctx = { shell: { min: [0, 0, 0], max: [70, 30, 40] }, wall: 2 };
  const d = defaultKeepBox(big, 0, ctx);
  assert.ok(d[0] >= -1 && d[1] <= 71 && d[1] > d[0], 'clipped to the shell plus 1 mm overlap: ' + d);
  assert.ok(d[1] - d[0] <= 3 + 1e-9 || d[3] - d[2] <= 3 + 1e-9 || d[5] - d[4] <= 3 + 1e-9, 'thin along the wall axis (wall 2 + 1 mm): ' + d);
  const whole = presetKeepBox(big, 0, 'whole', ctx), end = presetKeepBox(big, 0, 'end', ctx);
  assert.deepEqual(whole, [-5, 80, 0, 10, 0, 40]); assert.ok(end[1] - end[0] <= 20 && end[0] >= whole[0] && end[1] <= whole[1], 'the end is a short piece of the longest direction: ' + end);
});

test('"Keep just the clamp end" picks the end of the part that holds the clamp, not the end nearer the shell wall', async () => {
  const { presetKeepBox, clampEnd } = await import('./src/keep-region-ui.js');
  const { assemblyFromMeshes } = await import('./src/assembly.js');
  const occt = await occtimportjs();
  const box = (b) => R.makeBaseBox(b[1] - b[0], b[3] - b[2], b[5] - b[4]).translate((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[4]);
  const stepOf = async (shapes) => { const w = process.stdout.write; process.stdout.write = () => true; try { return new Uint8Array(await R.exportSTEP(shapes).arrayBuffer()); } finally { process.stdout.write = w; } };
  // a lid 80 x 30 x 4 (z up) with a hook-like block standing 10 mm up at ONE end; mirrored for the other end
  const lid = R.makeBaseBox(80, 30, 4).cut(R.makeBaseBox(76, 26, 3).translate(0, 0, -0.5));
  for (const sign of [1, -1]) {
    const hook = box([sign > 0 ? 28 : -36, sign > 0 ? 36 : -28, -6, 6, 4, 14]);
    const bytes = await stepOf([{ shape: lid.fuse(hook), name: 'LID' }]);
    const r = occt.ReadStepFile(bytes, null); const { asset: a, preview: pv } = assemblyFromMeshes(r.meshes, null, 'lid');
    const ce = clampEnd(a, 0, pv); assert.ok(ce && ce.side === (sign > 0 ? 1 : 0), 'clamp end found: ' + JSON.stringify(ce));
    const pb = [a.parts[0].bbox.min[0], a.parts[0].bbox.max[0]];
    // a shell whose wall on the clamp-free side is the nearer one: the old rule would keep the wrong end
    const ctx = sign > 0 ? { shell: { min: [pb[0] - 1, -20, -20], max: [pb[1] + 20, 20, 20] }, wall: 2 } : { shell: { min: [pb[0] - 20, -20, -20], max: [pb[1] + 1, 20, 20] }, wall: 2 };
    const wrong = presetKeepBox(a, 0, 'end', ctx, null), right = presetKeepBox(a, 0, 'end', ctx, pv);
    assert.ok(sign > 0 ? wrong[1] < 0 : wrong[0] > 0, 'without the mesh the wall rule picks the other end: ' + wrong);
    assert.ok(sign > 0 ? right[0] > 10 : right[1] < -10, 'with the mesh the clamp end: ' + right);
    // the kept end box really contains the clamp block
    const hb = sign > 0 ? [28, 36] : [-36, -28]; assert.ok(right[0] <= hb[0] + 1e-6 && right[1] >= hb[1] - 1e-6, `box ${right} holds the clamp ${hb}`);
    assert.ok(right[3] >= 13.9, 'and reaches the top of the clamp: ' + right);
  }
  // a feature in the middle gives no clear end: the wall rule decides as before
  const mid = await stepOf([{ shape: lid.fuse(box([-6, 6, -6, 6, 4, 14])), name: 'LID' }]);
  const r2 = occt.ReadStepFile(mid, null); const m2 = assemblyFromMeshes(r2.meshes, null, 'm'); assert.equal(clampEnd(m2.asset, 0, m2.preview), null);
});
