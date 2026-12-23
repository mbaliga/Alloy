// Analyses work out of the box: on the PCB enclosure template (and on a project with nothing set at all) Heat, Heat 3D, Airflow, Strength and
// Fatigue each give a real number with NOTHING set by the user. What was missing is filled with labelled ASSUMED defaults (src/analysis/defaults.js),
// which every result lists, and which a person's own value replaces. Real OCCT build and the real runner and Workers; geometry is the generated template.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { pcbEnclosureProject } from '../packages/core/templates/pcb-enclosure/index.js';
import { occtSession } from './tools/analysis-fixture.mjs';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { seedOps, withDefaults, assumedOf, assumedFor, boardPart, holdingBody } from '../packages/core/src/analysis/defaults.js';
import { verdictFor } from './src/analysis/verdict.js';
import { fillNotRun } from './src/analysis/scorecard.js';
import { machineSpeed, speedAfterRun, scaledLimit, describeLimit } from './tools/test-speed.mjs'; // TF-1: wall-clock limits scaled by a speed check of this machine

const X = { heat: 'xyz.mdhv.thermal-estimate', heat3d: 'xyz.mdhv.thermal-3d', air: 'xyz.mdhv.airflow', str: 'xyz.mdhv.structural', fat: 'xyz.mdhv.fatigue' };
const DIR = { [X.heat]: 'thermal-estimate', [X.heat3d]: 'thermal-3d', [X.air]: 'airflow', [X.str]: 'structural', [X.fat]: 'fatigue' };
const HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const val = (r, m) => { const x = r.summary.find((s) => s.metric === m); return x ? x.value : null; };
let rigP = null;
async function rig(P) {
  const sess = await occtSession(), registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  for (const id of Object.values(X)) await registry.install(await packDir('examples/ext/' + DIR[id]));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: Object.values(X).map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) }; box.build = await sess.build(box.P);
  return { runner, box };
}
const template = () => (rigP ||= rig(pcbEnclosureProject()));

test('defaults (pure): a project with nothing set gets 1 W on the board part, natural convection, a fixed base on the holding body, the 1 m drop and the default duty, each marked assumed; what a person set is never touched', () => {
  const P = pcbEnclosureProject();
  assert.equal(boardPart(P).name, 'pcb'); assert.deepEqual(holdingBody(P, null), { body: 'Shell', face: '-y', enclosure: true });
  const c = P.analysis.conditions;
  assert.deepEqual(c.heat, [{ id: 'board', target: { pcb: 'pcb' }, power_W: 1, assumed: true, basis: 'template' }]); // basis added on purpose (r17): the words say the template's power is assumed, not that a file lacks it
  assert.deepEqual(c.mounts.map((m) => [m.kind, m.body, m.face, m.assumed]), [['fixed', 'Shell', '-y', true]]); assert.equal(c.ambient.gravity, '-y');
  assert.deepEqual(P.ext[X.air].settings, { mode: 'natural', quality: 'auto', max_seconds: 18, assumed_mode: true }); assert.deepEqual(P.ext[X.str].settings, { preset: 'drop', drop_m: 1, preset_dir: '-y', assumed_preset: true });
  assert.equal(c.duty.preset, 'handheld-light'); assert.equal(c.duty.assumed, true); assert.equal(c.duty.placeholder, true);
  // r15: the 25 °C room is an assumption too until someone sets a temperature (the material, per body, is said by the setup and tagged on the card)
  assert.deepEqual(assumedOf(P).map((a) => a.kind).sort(), ['airflow', 'ambient', 'duty', 'heat', 'mount', 'preset']);
  assert.match(assumedOf(P).find((a) => a.kind === 'ambient').text, /^ambient 25 °C: room temperature, nothing was set/);
  { const set = applyOps(P, [{ op: 'set_ambient', ambient: { temperature_K: 308.15 } }]).project; assert.equal(set.analysis.conditions.ambient.temperature_set, true, 'a set temperature is marked'); assert.ok(!assumedOf(set).some((a) => a.kind === 'ambient'), 'and is no longer assumed'); }
  assert.deepEqual(seedOps(P, null).ops, [], 'idempotent: nothing is missing now');
  // a bare project (the defaults in memory): the same five, the saved project is not changed
  const bare = emptyProject(); bare.pcb = JSON.parse(JSON.stringify(P.pcb)); bare.features = JSON.parse(JSON.stringify(P.features));
  const w = withDefaults(bare, null); assert.deepEqual(w.notes.map((n) => n.kind).sort(), ['airflow', 'duty', 'heat', 'mount', 'preset']); assert.deepEqual(bare.analysis.conditions.heat, [], 'the input is a copy');
  // a person's own values stay: power, a mount, a preset, a duty, a mode
  const own = JSON.parse(JSON.stringify(bare));
  own.analysis.conditions.heat = [{ id: 'h1', target: { pcb: 'led' }, power_W: 3 }]; own.analysis.conditions.mounts = [{ id: 'm1', kind: 'fixed', body: 'Cap', face: '+x' }]; own.analysis.conditions.duty = { ...P.analysis.conditions.duty, assumed: undefined, placeholder: false }; own.analysis.conditions.ambient = { ...own.analysis.conditions.ambient, temperature_K: 303.15, temperature_set: true };
  own.ext = { [X.air]: { settings: { mode: 'forced', speed_ms: 2 } }, [X.str]: { settings: { preset: 'recoil', preset_g: 900 } } };
  assert.deepEqual(seedOps(own, null).ops.map((o) => o.op), ['set_ambient'], 'only the gravity of an enclosure board is still unset');
  assert.deepEqual(assumedOf(withDefaults(own, null).project), []);
  assert.deepEqual(assumedFor('thermal-estimate', assumedOf(P)).map((a) => a.kind), ['heat', 'ambient']); assert.deepEqual(assumedFor('fatigue', assumedOf(P)).map((a) => a.kind).sort(), ['ambient', 'duty', 'mount', 'preset']);
});

test('the five analyses on the fresh template, nothing set: each gives a number, none refuses, and each lists its assumptions as ASSUMED', async () => {
  const { runner, box } = await template(), out = {}, run = async (k, o = {}) => (out[k] = await runner.run(box.P, box.build, X[k], DIR[X[k]], { timeoutMs: 600000, ...o }));
  const heat = await run('heat'), h3 = await run('heat3d');
  for (const r of [heat, h3]) { assert.ok(!r.invalid, r.invalid); assert.equal(val(r, 'total_heat'), 1); assert.ok(val(r, 'max_outer_surface_temp') > 25, 'warmer than the room'); assert.ok(r.warnings.some((w) => /^ASSUMED: 1 W of heat in the board part pcb/.test(w))); assert.ok(!r.warnings.some((w) => /natural convection|fixed mount|drop|duty/.test(w) && /^ASSUMED/.test(w)), 'only its own assumptions'); }
  assert.ok(val(h3, 'max_temp') > 25);
  // r17: Heat said "the imported file has no power information" on a template, which has no imported file
  assert.ok(!heat.warnings.some((w) => /imported file/.test(w)), 'no imported file is claimed on a template: ' + heat.warnings.slice(0, 3).join(' | '));
  assert.ok(heat.warnings.some((w) => /^The board power is ASSUMED, not known \(the template's board power is assumed\)/.test(w)), heat.warnings.slice(0, 3).join(' | '));
  assert.equal(box.P.analysis.conditions.heat[0].basis, 'template');
  machineSpeed(); // TF-1: the file's speed check, here, before the timed run (a second reading follows the run; the slower counts)
  const t0 = Date.now(), air = await run('air'); const secs = (Date.now() - t0) / 1000;
  assert.ok(!air.invalid, air.invalid); { const sp = speedAfterRun(), lim = scaledLimit(45, sp); console.log(describeLimit(`natural convection on the template, took ${secs.toFixed(1)} s`, 45, sp)); assert.ok(secs <= lim, `natural convection took ${secs.toFixed(1)} s on the template, limit ${lim.toFixed(1)} s (45 s x max(1, speed factor ${sp.factor.toFixed(2)}))`); } assert.ok(val(air, 'max_air_temperature_rise') > 0, 'a real temperature rise');
  assert.ok(air.warnings.some((w) => /^ASSUMED: natural convection/.test(w)) && air.warnings.some((w) => /^ASSUMED: 1 W of heat/.test(w)));
  assert.ok(air.warnings.some((w) => /^Resolution: (fast|COARSE)/.test(w)), 'the grid note says what was chosen: ' + air.warnings.slice(0, 6).join(' | '));
  const str = await run('str'); assert.ok(!str.invalid, str.invalid);
  assert.ok(val(str, 'max_von_mises') > 0 && val(str, 'min_safety_factor') > 0 && val(str, 'preset_acceleration_g') > 100, 'a 1 m drop');
  assert.ok(str.warnings.some((w) => /^ASSUMED: fixed mount on Shell -y/.test(w)) && str.warnings.some((w) => /^ASSUMED: 1 m drop onto the -y face/.test(w)));
  // Fatigue: Strength is run first with the same defaults when it is not stored, and used when it is
  const fresh = await rig(pcbEnclosureProject()), stages = [];
  const fat = await fresh.runner.run(fresh.box.P, fresh.box.build, X.fat, 'fatigue', { timeoutMs: 600000, withUpstream: [`${X.str}/structural`], onStage: (id) => stages.push(id) });
  assert.deepEqual(stages, [`${X.str}/structural`], 'Strength ran first'); assert.ok(val(fat, 'structural_acceleration_g') > 100, 'the Strength result was used');
  assert.ok(fat.flags.some((f) => f.mechanism === 'fatigue' && Number.isFinite(f.margin)), 'a fatigue risk with a real margin: ' + fat.flags.map((f) => f.id).join(', '));
  assert.ok(!fat.flags.some((f) => f.id === 'gap:structural-missing' || f.id === 'gap:structural-preset' || f.id === 'gap:duty'));
  assert.ok(fat.warnings.some((w) => /^ASSUMED: duty profile/.test(w)) && fat.warnings.some((w) => /^ASSUMED: fixed mount/.test(w)) && fat.warnings.some((w) => /^ASSUMED: 1 m drop/.test(w)));
  const again = await fresh.runner.run(fresh.box.P, fresh.box.build, X.fat, 'fatigue', { withUpstream: [`${X.str}/structural`], onStage: (id) => stages.push(id) }); assert.equal(again.cached, true); assert.equal(stages.length, 1, 'a stored Strength result is used, not run again');
  const vf = verdictFor({ id: 'fatigue', result: fat, setup: { conditions: { heat: [] }, bodies: [] } }); assert.match(vf.text, /^(Likely to last the target life|At risk: )/, vf.text);
  // the verdict of each heat card is its own
  const setup = { conditions: { heat: [{ id: 'board', power_W: 1, assumed: true }] }, bodies: [] };
  const vh = verdictFor({ id: 'thermal-estimate', result: heat, setup, limits: {}, other: { kind: 'heat3d', result: h3 } }), v3 = verdictFor({ id: 'thermal-3d', result: h3, setup, limits: {}, other: { kind: 'heat', result: heat } });
  assert.equal(vh.label, 'Heat (estimate)'); assert.equal(v3.label, 'Heat 3D'); assert.equal(vh.also.label, 'Heat 3D'); assert.match(vh.text, /Assuming 1\.0 W of board heat/);
});

test('a person\'s own power replaces the assumption: the result no longer lists it as ASSUMED, and a seeded project is not refused when the board has no part', async () => {
  const P = applyOps(pcbEnclosureProject(), [{ op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: 'pcb' }, power_W: 2.5 } }], { actor: 'user' }).project;
  const { runner, box } = await rig(P), r = await runner.run(box.P, box.build, X.heat, 'thermal-estimate');
  assert.equal(val(r, 'total_heat'), 2.5); assert.ok(!r.warnings.some((w) => /^ASSUMED: .*W of heat/.test(w)), 'a number a person typed is not an assumption');
});

test('scorecard: a stored result is never NOT RUN; Heat 3D fills the heat rows, named; "not run yet" stays only when nothing is stored', () => {
  const chk = (id, metric, op, limit) => ({ id, label: id, metric, op, limit, unit: '°C' });
  const decl = [{ ext: 'e', item: { id: 'thermal-estimate', label: 'Heat', checks: [chk('max-component-temp', 'max_component_temp', '<=', 85), chk('max-outer-temp', 'max_outer_surface_temp', '<=', 48)] } },
    { ext: 'f', item: { id: 'thermal-3d', label: 'Heat 3D', checks: [chk('max-temp', 'max_temp', '<=', 85), chk('max-outer-temp', 'max_outer_surface_temp', '<=', 48)] } },
    { ext: 'g', item: { id: 'airflow', label: 'Airflow', checks: [chk('through-flow', 'through_flow', '>=', 0.5)] } }];
  const nr = (id) => ({ id, label: id, pass: false, severity: 'advisory', detail: 'not run yet (Analyze > Run)', validity: 'estimate' });
  const card = { passed: true, failed: [], checks: [{ id: 'wall', label: 'wall', pass: true, detail: '1.4 mm' }, nr('e:thermal-estimate:max-component-temp'), nr('e:thermal-estimate:max-outer-temp'), nr('f:thermal-3d:max-temp'), nr('g:airflow:through-flow')] };
  const r3 = { validity: 'estimate', summary: [{ metric: 'max_temp', value: 60, unit: '°C' }, { metric: 'max_outer_surface_temp', value: 55, unit: '°C' }] };
  const out = fillNotRun(card, { declared: decl, lastResult: (e, a) => (a === 'thermal-3d' ? r3 : null), fresh: new Set(['f/thermal-3d']) });
  const by = Object.fromEntries(out.checks.map((c) => [c.id, c]));
  assert.ok(!/not run yet/.test(by['f:thermal-3d:max-temp'].detail) && by['f:thermal-3d:max-temp'].pass === true, 'its own stored result fills its own row');
  const h1 = by['e:thermal-estimate:max-component-temp'], h2 = by['e:thermal-estimate:max-outer-temp'];
  assert.match(h1.label, /\(Heat 3D\)$/); assert.match(h1.detail, /from Heat 3D/); assert.equal(h1.pass, true); assert.equal(h2.pass, false, '55 over 48'); assert.equal(h2.severity, 'hard'); assert.match(h2.label, /Heat 3D/);
  assert.ok(/not run yet/.test(by['g:airflow:through-flow'].detail), 'truly not run stays not run');
  assert.deepEqual(out.failed, ['e:thermal-estimate:max-outer-temp'], 'a real fail is counted'); assert.equal(out.passed, false);
  const stale = fillNotRun(card, { declared: decl, lastResult: (e, a) => (a === 'thermal-3d' ? r3 : null), fresh: new Set() });
  assert.equal(stale.checks.find((c) => c.id === 'f:thermal-3d:max-temp').severity, 'advisory'); assert.match(stale.checks.find((c) => c.id === 'f:thermal-3d:max-temp').detail, /earlier run/);
});

test('r18 Q3: a stored Fatigue result fills its risk-flag row (never NOT RUN beside its result); a result without the metric is not "not run" either', () => {
  const decl = [{ ext: 'd', item: { id: 'fatigue', label: 'Fatigue and thermal cycling', flags: true, checks: [] } }, { ext: 's', item: { id: 'structural', label: 'Strength', checks: [{ id: 'sf', label: 'sf', metric: 'min_sf', op: '>=', limit: 2 }] } }];
  const nr = (id, label) => ({ id, label, pass: false, severity: 'advisory', detail: 'not run yet (Analyze > Run)', validity: 'estimate' });
  const card = { passed: true, failed: [], checks: [nr('d:fatigue:risk', 'Fatigue and thermal cycling: risk flags'), nr('s:structural:sf', 'sf')] };
  const fat = { validity: 'estimate', summary: [], flags: [{ id: 'f1', mechanism: 'fatigue', severity: 'low', confidence: 'low', body: 'Shell', where: [0, 0, 0], metric: 'm', value: 1, limit: 2, margin: 2, why: 'w', fix: { text: 'f' } }] };
  const str = { validity: 'estimate', summary: [{ metric: 'other', value: 1 }] };
  const out = fillNotRun(card, { declared: decl, lastResult: (e, a) => (a === 'fatigue' ? fat : a === 'structural' ? str : null), fresh: new Set(['d/fatigue', 's/structural']) });
  assert.ok(out.checks.every((c) => !/not run yet/i.test(c.detail || '')), JSON.stringify(out.checks));
  const r = out.checks.find((c) => c.id === 'd:fatigue:risk'); assert.equal(r.pass, true); assert.match(r.label, /no high or medium risk flags/);
  assert.match(out.checks.find((c) => c.id === 's:structural:sf').detail, /no metric/);
  const none = fillNotRun(card, { declared: decl, lastResult: () => null });
  assert.equal(none.checks.filter((c) => /not run yet/.test(c.detail)).length, 2, 'nothing stored: both stay not run');
});

test('r15: a margin at the cap reads "over 1000" in a risk entry, as in the Fatigue headline (not 1.00e+3)', async () => {
  const { marginText, MARGIN_CAP } = await import('./src/analysis/risk.js');
  assert.equal(marginText(MARGIN_CAP), 'over 1000'); assert.equal(marginText(5000), 'over 1000');
  assert.equal(marginText(12.345), '12.35'); assert.equal(marginText(null), 'n/a');
  const src = (await import('node:fs')).readFileSync('src/analysis/durability-ui.js', 'utf8');
  assert.doesNotMatch(src, /r4\(f\.margin\)/, 'the Risk rows use marginText');
});
