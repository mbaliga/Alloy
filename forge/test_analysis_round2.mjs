// Round two of the analyses on the starter enclosure (real OCCT build, no AI): airflow gives a useful answer by default or says before running
// what it cannot do (with one tap), strength runs as a quick screening, and Heat and Heat 3D give one answer for one design.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { starterEnclosure, inputOf } from './tools/analysis-fixture.mjs';
import { airflowPreflight, ventWidths, secondsAt } from './src/analysis/airflow-plan.js';
import { remainingText, etaSeconds } from './src/analysis/eta.js';
import { validateResult, finalizeResult } from './src/analysis/result.js';
import { applyOps } from '../packages/core/src/model.js';
import { machineSpeed, speedAfterRun, scaledLimit, describeLimit } from './tools/test-speed.mjs'; // TF-1: wall-clock limits scaled by a speed check of this machine

const load = (f) => { const c = {}; new Function('__core', fs.readFileSync(f, 'utf8'))(c); return c; };
const AF = load('examples/ext/airflow/main.js'), T1 = load('examples/ext/thermal-estimate/main.js'), T3 = load('examples/ext/thermal-3d/main.js'), ST = load('examples/ext/structural/main.js');
const ctx = () => ({ progress() {}, signal: { aborted: false } });
const withExt = (input, id, settings) => { const i = { ...input, project: JSON.parse(JSON.stringify(input.project)) }; i.project.ext[id] = { ...(i.project.ext[id] || {}), settings }; return i; };
const row = (r, m) => { const x = r.summary.find((s) => s.metric === m); return x ? x.value : null; };
let fixture = null;
const starter = async () => (fixture ||= await inputOf(starterEnclosure()));

test('airflow preflight (the UI) and the planner (the package) agree: the starter at the default 30 s limit is refused before it starts, with the same one-tap time', async () => {
  const { input, build } = await starter(), set = { mode: 'natural', quality: 'auto', max_seconds: 30, backend: 'cpu', detail: 'more' }; // the slow, fully resolved plan refuses a 30 s limit; the fast default does not (test_airflow.mjs)
  const bodies = build.bodies.map((b) => ({ name: b.name, bbox: b.bbox }));
  assert.deepEqual(ventWidths(input.project), AF.ventInfo(input));
  machineSpeed(); // TF-1: the file's speed check, before the timed run (a second reading follows the run; the slower counts)
  const pf = airflowPreflight({ bodies, project: input.project, settings: set }), t0 = Date.now(), r = await AF.runAirflow(withExt(input, 'xyz.mdhv.airflow', set), ctx());
  { const ms = Date.now() - t0, sp = speedAfterRun(), lim = scaledLimit(3000, sp); console.log(describeLimit(`refused auto plan, took ${ms} ms`, 3000, sp, 'ms')); assert.ok(ms < lim, `refused in a moment: ${ms} ms, limit ${lim.toFixed(0)} ms`); } assert.ok(pf && pf.capNeed > 100, JSON.stringify(pf)); assert.equal(r.fix.settings.max_seconds, pf.capNeed, 'the same fix in the UI before the run and in the result');
  assert.match(pf.text, /Airflow would not run: the 2\.4 mm vents need 1\.20 mm voxels/); assert.match(r.invalid, /too coarse to see the vents/); assert.match(r.invalid, /Heat and Heat 3D give the temperatures and the vent flow/);
  assert.ok(!r.summary.some((x) => ['through_flow', 'dead_zone_fraction', 'max_speed'].includes(x.metric)), 'no normal-looking zero rows'); assert.deepEqual(r.fields, []);
  const plan = AF.autoPlan(input, { ...AF.parseSettings(set).settings, freeSpeed: 0 }, { natural: true, gpu: false, device: 'laptop' });
  assert.ok(plan.refuse && Math.abs(plan.secsNeed - pf.needSeconds) / plan.secsNeed < 1e-9, `${plan.secsNeed} against ${pf.needSeconds}`);
  assert.equal(airflowPreflight({ bodies, project: input.project, settings: { ...set, max_seconds: Math.ceil(pf.needSeconds) + 5 } }), null, 'with the time it needs there is nothing to warn about');
  assert.equal(airflowPreflight({ bodies, project: input.project, settings: { ...set, quality: 'fine' } }), null, 'an explicit resolution is the person\'s choice');
  assert.ok(secondsAt(1.2, { size: [68, 13, 33], natural: true, free: false, gpu: false }) > 100);
  const fin = finalizeResult(r, { id: 'x', version: '1', inputsHash: 'h' }); assert.deepEqual(fin.fix, r.fix); assert.ok(!('fix' in finalizeResult({ summary: [], fix: { label: 5 } }, { id: 'x', version: '1', inputsHash: 'h' })));
  assert.throws(() => validateResult({ ...fin, fix: { label: 'x', settings: [] }, fields: [] }), /fix must be/);
});

test('airflow: a natural-convection run that had not settled when its time ran out is invalid with a one-tap fix and says what it saw, never an answer that changes with the time limit', async () => {
  const { input } = await starter();
  const r = await AF.runAirflow(withExt(input, 'xyz.mdhv.airflow', { mode: 'natural', quality: 'normal', h_mm: 2.0, max_seconds: 5, backend: 'cpu', streamlines: 0 }), ctx());
  assert.match(r.invalid || '', /had not settled when the run ended/); assert.ok(r.fix && r.fix.settings.max_seconds >= 30, JSON.stringify(r.fix));
  assert.match(r.invalid, /warmed by \d+ K and [\d.e-]+ mL\/s/, 'what it did compute is said');
  // r17: the dead-zone note gave "85 interior cells, 53 dead" while the dead-zone rows read n/a: an unsettled run gives no count, in the same words as the rows
  const dz = r.warnings.find((w) => /^Dead zone: /.test(w)); assert.match(dz, /n\/a \(not settled\)/); assert.ok(!/interior cells|dead\b(?! zone|-air)/.test(dz.replace(/^Dead zone/, '')), dz);
});

test('heat 3D: vents carry heat out of the enclosed air (stack flow, the same formula and vents as Heat) and the balance closes; the touch surface is the case, not a connector seen through a port', async () => {
  const { input } = await starter(), s = T3.simulateSync(input, { quality: 'draft', backend: 'cpu' });
  assert.ok(s.model.vent && s.model.vent.H > 0 && s.model.nCav > 1000, 'the air inside is enclosed air with the vents as a sink');
  assert.ok(s.q.vent > 0.1 && s.q.vent < 0.6, `vents carry ${s.q.vent} W`); assert.ok(s.balance < 1e-4, `balance ${s.balance}`);
  const sm = T3.summarise(s.model, s.sim, s.settings), body = s.model.owners[s.model.own[sm.maxSa]];
  assert.equal(body.kind, 'body', `the touch maximum is on ${body.name}`); assert.ok(sm.maxPartA >= 0, 'an exposed part is seen and reported on its own');
  // the same case without vents (the project's vent list emptied) is hotter
  const none = { ...input, project: JSON.parse(JSON.stringify(input.project)) }; none.project.ext['xyz.mdhv.thermal-estimate'].vents = [];
  const s0 = T3.simulateSync(none, { quality: 'draft', backend: 'cpu' }); assert.ok(!s0.model.vent, 'no vent list, no vent model'); assert.ok(s0.q.vent === 0 || s0.q.vent === undefined);
});

test('heat and heat 3D on the starter agree within 6 K on the hottest part and on the outside, and tell the same touch story (the 12 K disagreement of round one)', async () => {
  const { input } = await starter(), vents = input.project.ext['xyz.mdhv.thermal-estimate'].vents;
  const a = T1.thermalModel(input, { vents }), s = T3.simulateSync(input, { quality: 'draft', backend: 'cpu' }), sm = T3.summarise(s.model, s.sim, s.settings), C = (x) => x - 273.15;
  const hot1 = C(Math.max(a.air, a.board ?? 0, ...a.comps.map((c) => c.T))), hot3 = C(sm.maxT), out1 = C(Math.max(...a.wallOuter)), out3 = C(sm.maxS);
  assert.ok(Math.abs(hot1 - hot3) < 6, `hottest ${hot1.toFixed(1)} against ${hot3.toFixed(1)}`); assert.ok(Math.abs(out1 - out3) < 6, `outside ${out1.toFixed(1)} against ${out3.toFixed(1)}`);
  assert.ok(hot1 > hot3 - 1, 'Heat (lumped) is not the optimistic one for the part'); assert.ok(out3 >= out1 - 1, 'Heat 3D (local hot spots) is not the optimistic one for the outside');
  assert.ok(Math.abs(a.Qout - a.Qtotal) < 1e-3, 'energy balance of Heat');
});


test('strength: the automatic CPU run is a quick screening: the stress and the safety factor of the same grid at the loose tolerance agree with a tight one to 0.5 %', async () => {
  const { input } = await starter();
  const t0 = Date.now(), r = await ST.runStructural(withExt(input, 'xyz.mdhv.structural', { preset: 'drop', preset_dir: '-y', backend: 'cpu' }), ctx()), secs = (Date.now() - t0) / 1000;
  assert.ok(r.warnings.some((w) => /coarse grid is used to answer in about 30 seconds/.test(w))); assert.ok(secs < 32, `${secs.toFixed(0)} s`);
  const h = row(r, 'voxel_size'), tight = await ST.runStructural(withExt(input, 'xyz.mdhv.structural', { preset: 'drop', preset_dir: '-y', backend: 'cpu', quality: 'draft', h_mm: h, tol: 1e-8 }), ctx());
  for (const m of ['max_von_mises', 'min_safety_factor', 'max_displacement']) assert.ok(Math.abs(row(r, m) - row(tight, m)) / row(tight, m) < 5e-3, `${m}: ${row(r, m)} against ${row(tight, m)}`);
  assert.ok(row(r, 'solver_iterations') < 0.6 * row(tight, 'solver_iterations'), 'fewer iterations');
  assert.ok(!r.warnings.some((w) => /did not fully converge/.test(w)));
});

test('progress: the time left is said from the fraction done, from the guess before enough has run, and an explicit quality keeps its own time', () => {
  assert.equal(remainingText({ progress: 0, elapsed: 0, guess: 40 }), '~40 s left'); assert.equal(remainingText({ progress: 0.5, elapsed: 20, guess: 400 }), '~20 s left');
  assert.equal(remainingText({ progress: 0.99, elapsed: 50 }), 'almost done'); assert.equal(remainingText({ progress: 0, elapsed: 0 }), 'working…'); assert.equal(remainingText({ progress: 0.2, elapsed: 120 }), '~8 min left');
  assert.equal(etaSeconds({ id: 'structural', quality: 'auto' }).seconds, 12); assert.equal(etaSeconds({ id: 'airflow', quality: 'auto' }).seconds, 40);
});
