// Heat card consistency: one vent list for Heat and Airflow, no duplicate row labels, hottest part vs hottest point explained, the Heat/Heat 3D disclosure on both cards.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { pcbEnclosureProject } from './templates/pcb-enclosure/index.js';
import { occtSession } from './tools/analysis-fixture.mjs';
import { applyOps, emptyProject } from './src/model.js';
import { ExtRegistry, memoryStore } from './src/ext/registry.js';
import { ExtHost } from './src/ext/host.js';
import { ExtApi } from './src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { seedOps, withDefaults, assumedOf, assumedFor, boardPart, holdingBody } from './src/analysis/defaults.js';
import { verdictFor } from './src/analysis/verdict.js';
import { fillNotRun } from './src/analysis/scorecard.js';
import { flagLabels, flagKind } from './src/analysis/risk.js';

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

import { ventsFromFeatures } from './src/vents.js';
import { rowLabel, fmtValue } from './src/labels.js';
import fs from 'node:fs';
import { starterEnclosure } from './tools/analysis-fixture.mjs';

const dupes = (id, r) => { const seen = new Map(); for (const s of r.summary.filter((x) => !/^part_(mean|peak)\./.test(x.metric))) { const l = rowLabel(id, s.metric); seen.set(l, (seen.get(l) || []).concat(s.metric)); } return [...seen].filter(([, v]) => v.length > 1); };

test('template: Heat and Airflow read the same vent list (0 mm2: the template has no vent features); Airflow says what its openings are; no result repeats a row label; hottest part vs point carry a reason; the Heat / Heat 3D disclosure is on both cards with the current numbers', async () => {
  const { runner, box } = await template(), run = (k) => runner.run(box.P, box.build, X[k], DIR[X[k]], { timeoutMs: 600000 });
  const heat = await run('heat'), h3 = await run('heat3d'), air = await run('air');
  const listed = ventsFromFeatures(box.P, box.build).total_mm2;
  assert.equal(val(heat, 'vent_area_installed'), listed); assert.equal(val(air, 'vent_area_listed'), listed); assert.equal(val(heat, 'vent_area_installed'), val(air, 'vent_area_listed'));
  assert.equal(val(heat, 'heat_through_vents'), 0);
  assert.ok(val(air, 'vents') > 0 && val(air, 'vent_area_found') > 0, 'the grid finds openings (ports, holes, seams)');
  assert.ok(air.warnings.some((w) => /^Vent area: 0 mm², the design has no vent features; ports, holes and seams are openings, not vents \(Airflow lists them\)\.$/.test(w)), air.warnings.filter((w) => /Vent/.test(w)).join(' | '));
  assert.ok(heat.warnings.some((w) => /^Vent area: 0 mm², the design has no vent features; ports, holes and seams are openings, not vents/.test(w)));
  assert.equal(rowLabel('airflow', 'vents'), 'Openings resolved by the grid (count)');
  for (const [id, r] of [['thermal-estimate', heat], ['thermal-3d', h3], ['airflow', air]]) assert.deepEqual(dupes(id, r), [], `${id} repeats a row label`);
  assert.notEqual(rowLabel('thermal-3d', 'heat_out_contact'), rowLabel('thermal-3d', 'heat_out_fixed_temp'));
  assert.match(rowLabel('thermal-3d', 'max_component_temp'), /board excluded/); assert.match(rowLabel('thermal-3d', 'max_temp'), /board included/); assert.match(rowLabel('thermal-estimate', 'max_component_temp'), /board included/);
  assert.ok(val(h3, 'max_temp') > val(h3, 'max_component_temp'), 'the board is the hottest point and not a "part" here');
  const setup = box.P.analysis && {}; void setup;
  const a = verdictFor({ id: 'thermal-estimate', result: heat, setup: {}, limits: {}, other: { kind: 'heat3d', result: h3 } }), b = verdictFor({ id: 'thermal-3d', result: h3, setup: {}, limits: {}, other: { kind: 'heat', result: heat } });
  const gap = Math.max(Math.abs(val(heat, 'max_component_temp') - val(h3, 'max_temp')), Math.abs(val(heat, 'max_outer_surface_temp') - val(h3, 'max_outer_surface_temp')));
  for (const v of [a, b]) { assert.equal(v.notes.length, 1, 'the disclosure is on both cards'); assert.match(v.text, gap > 5 ? new RegExp(`differ by ${Math.round(gap)} K`) : /agree within/); }
});

test('starter enclosure with vent features: Heat and Airflow read the same non-zero vent area', async () => {
  const P = starterEnclosure(), r = await rig(P), run = (k) => r.runner.run(r.box.P, r.box.build, X[k], DIR[X[k]], { timeoutMs: 600000 });
  const heat = await run('heat'), air = await run('air'), listed = ventsFromFeatures(r.box.P, r.box.build).total_mm2;
  assert.ok(listed > 400, 'two rows of slots'); assert.equal(val(heat, 'vent_area_installed'), listed); assert.equal(val(air, 'vent_area_listed'), listed);
  assert.ok(air.warnings.some((w) => new RegExp(`^Vent area: ${Math.round(listed)} mm² of designed vents\\.$`).test(w)));  // the wall's opening count and area live in the one Openings line, not repeated here
});

test('one vent function: Heat and Airflow bundles share it and give equal numbers; the template cards state the same vent area and one clause', async () => {
  const load = (f) => { const c = {}; new Function('__core', fs.readFileSync(f, 'utf8'))(c); return c; };
  const H = load('examples/ext/thermal-estimate/main.js'), A = load('examples/ext/airflow/main.js');
  assert.equal(typeof H.ventAccount, 'function'); assert.equal(H.ventAccount.toString(), A.ventAccount.toString(), 'one source, bundled into both');
  const list = [{ area_mm2: 40.4, z_mm: 3 }, { area_mm2: 60, z_mm: 30 }, { area_mm2: 0 }];
  assert.deepEqual(H.ventAccount(list), A.ventAccount(list)); assert.equal(H.ventAccount(list).designed_mm2, 100.4); assert.equal(A.ventAccount([]).designed_mm2, 0);
  const found = A.ventAccount([], { count: 14, area_mm2: 1475 }); assert.equal(found.other_mm2, 1475); assert.match(found.clause, /^Vent area: 0 mm²/); assert.match(found.clause, /openings, not vents/);
  const { runner, box } = await template(), run = (k) => runner.run(box.P, box.build, X[k], DIR[X[k]], { timeoutMs: 600000 });
  const heat = await run('heat'), air = await run('air'), ve = (box.P.ext || {})['xyz.mdhv.thermal-estimate'];
  const acct = A.ventAccount(ve && ve.vents);
  assert.equal(val(heat, 'vent_area_installed'), acct.designed_mm2); assert.equal(val(air, 'vent_area_listed'), acct.designed_mm2);
  const base = (r) => r.warnings.find((w) => /^Vent area: /.test(w)).replace(/ \(this grid found.*\)\./, '.').replace(/ \(Airflow lists them\)\./, '.');
  assert.equal(base(heat), base(air), 'the same one clause on both cards');
  assert.equal(rowLabel('thermal-estimate', 'vent_area_installed'), rowLabel('airflow', 'vent_area_listed'));
});

test('airflow card is consistent with itself: one settled flag in the row, the sentence and the warnings; no row contradicts a warning; temperatures are disclosed; the badge flags a run that has not settled', async () => {
  const { runner, box } = await template(), air = await runner.run(box.P, box.build, X.air, DIR[X.air], { timeoutMs: 600000 });
  const conv = val(air, 'converged'), massErr = val(air, 'mass_balance_error'), W = air.warnings.join(' | ');
  if (massErr > 0.1) assert.equal(conv, 0, 'a mass balance that is not closed is never "converged"');
  if (conv === 1) assert.ok(!/NOT CONVERGED|has not settled|did not close/.test(W), W);
  else { assert.ok(/NOT CONVERGED/.test(W), 'the warnings say it'); assert.ok(!/and the mass balance closed/.test(W), 'no "closed" claim on a run that has not settled'); }
  const kinds = air.summary.map((s) => rowLabel('airflow', s.metric)); assert.equal(new Set(kinds).size, kinds.length, 'no repeated row label');
  assert.ok(!(val(air, 'vent_area_listed') === 0 && air.summary.some((s) => /^vent_area_(design|grid)$/.test(s.metric) && rowLabel('airflow', s.metric) === rowLabel('airflow', 'vent_area_listed'))), 'opened-by-area rows are not called vent area in the design');
  const v = verdictFor({ id: 'airflow', result: air, setup: {}, limits: {}, settings: {} });
  if (conv === 0) { assert.match(v.headline, /^NOT CONVERGED/); assert.match(v.text, /^NOT CONVERGED/); } else assert.doesNotMatch(v.text, /NOT CONVERGED/);
  if (val(air, 'max_temperature') != null) assert.match(v.text, /not conduction-resolved: trust Heat 3D for part temperatures/);
  assert.match(rowLabel('airflow', 'max_temperature'), /not conduction-resolved/);
  assert.equal(fmtValue('converged', 0, ''), 'no'); assert.equal(fmtValue('converged', 1, ''), 'yes');
});

test('Heat 3D verdict names the quantity of the row it quotes (point, board included) and its number equals that row', async () => {
  const { runner, box } = await template(), h3 = await runner.run(box.P, box.build, X.heat3d, DIR[X.heat3d], { timeoutMs: 600000 }), heat = await runner.run(box.P, box.build, X.heat, DIR[X.heat], { timeoutMs: 600000 });
  const v = verdictFor({ id: 'thermal-3d', result: h3, setup: {}, limits: {} }), m = /^The (hottest point|hottest part|board) reaches about (\d+) °C/.exec(v.text);
  assert.ok(m, v.text); assert.equal(m[1], 'hottest point'); assert.equal(+m[2], Math.round(val(h3, 'max_temp'))); assert.match(rowLabel('thermal-3d', 'max_temp'), /^Hottest point/);
  assert.notEqual(+m[2], Math.round(val(h3, 'max_component_temp')), 'not the board-excluded part row');
  const hv = verdictFor({ id: 'thermal-estimate', result: heat, setup: {}, limits: {} }), hm = /^The (hottest part|board) reaches about (\d+) °C/.exec(hv.text);
  assert.ok(hm, hv.text); assert.equal(+hm[2], Math.round(val(heat, 'max_component_temp'))); assert.match(rowLabel('thermal-estimate', 'max_component_temp'), /^Hottest part/);
});

// ───────── card clarity: risk rows tell themselves apart, one opening account, a deterministic run, n/a for a snapshot ─────────
const visibleRows = (id, r) => r.summary.filter((x) => !/^part_(mean|peak)\./.test(x.metric)).map((x) => `${rowLabel(id, x.metric)} ${fmtValue(x.metric, x.value, x.unit || '')}`);
const noTwins = (rows, what) => { const seen = new Map(); for (const t of rows) seen.set(t, (seen.get(t) || 0) + 1); assert.deepEqual([...seen].filter(([, n]) => n > 1).map(([t]) => t), [], `${what}: rows with identical visible text`); };

test('risk list: rows that differ only by flag id read differently (joint 1 / joint 2 / material / moisture); a true repeat is told apart by its id tail', () => {
  const g = (id, body, severity) => ({ id, mechanism: 'data_gap', severity, body, where: [0, 0, 0], metric: 'data', value: null, limit: null, margin: null, why: 'x', fix: { text: 'y', proposals: [] }, confidence: 'low' });
  const flags = [g('gap:joint:CAP1', 'Cap', 'medium'), g('gap:joint:CAP2', 'Cap', 'medium'), g('gap:material:Cap', 'Cap', 'low'), g('gap:wet:Cap', 'Cap', 'low'), g('gap:material:Shell', 'Shell', 'low'), g('gap:wet:Shell', 'Shell', 'low')];
  const L = flagLabels(flags); noTwins([...L.values()], 'fatigue risk list');
  assert.equal(L.get('gap:joint:CAP1'), 'medium · data gap · joint CAP1 · Cap'); assert.equal(L.get('gap:wet:Shell'), 'low · data gap · moisture data · Shell'); assert.equal(L.get('gap:material:Cap'), 'low · data gap · material assumed · Cap');
  assert.equal(flagKind({ id: 'joint:J1:clamp-gap', mechanism: 'thermal_cycling' }), 'clamp gap');
  const twin = flagLabels([g('gap:zzz:a', 'B', 'low'), g('gap:zzz:b', 'B', 'low')]); noTwins([...twin.values()], 'true repeats');
});

test('airflow: one opening account (model lists vs grid resolves), labelled rows, a headline that quotes the grid-resolved figure; no two rows share their visible text', async () => {
  const { runner, box } = await template(), air = await runner.run(box.P, box.build, X.air, DIR[X.air], { timeoutMs: 600000 });
  noTwins(visibleRows('airflow', air), 'airflow ALL NUMBERS');
  const labels = ['vents', 'vent_area_found', 'vent_count_design', 'vent_area_design', 'vent_area_grid', 'vent_area_listed'].filter((m) => val(air, m) !== null).map((m) => rowLabel('airflow', m)); assert.equal(new Set(labels).size, labels.length);
  const acc = air.warnings.filter((w) => /^Openings: /.test(w)); assert.equal(acc.length, 1, 'said once: ' + air.warnings.join(' | '));
  assert.match(acc[0], new RegExp(`the grid resolves ${val(air, 'vents')} opening`));
  if (val(air, 'vent_count_design') != null) assert.match(acc[0], new RegExp(`the model lists ${val(air, 'vent_count_design')} opening.*small ones merge or fall under the`));
  assert.ok(!air.warnings.some((w) => /^Wall openings opened by area|^Vents: \d+ found/.test(w)), 'the older counts are gone');
  const v = verdictFor({ id: 'airflow', result: { ...air, summary: [...air.summary.filter((x) => x.metric !== 'converged' && x.metric !== 'dead_zone_fraction'), { metric: 'converged', value: 1, unit: '' }, { metric: 'max_air_temperature_rise', value: 5, unit: 'K' }] }, setup: {}, limits: {}, settings: { mode: 'natural' } });
  if (val(air, 'through_flow') != null) assert.match(v.headline, new RegExp(`${val(air, 'vents')} grid-resolved opening`));
  const unsettled = verdictFor({ id: 'airflow', result: { summary: [{ metric: 'through_flow', value: 0.5, unit: 'L/s' }, { metric: 'dead_zone_fraction', value: 1, unit: '' }, { metric: 'converged', value: 0, unit: '' }], warnings: [], fields: [], validity: 'estimate' }, setup: {}, limits: {}, settings: {} });
  assert.doesNotMatch(unsettled.text, /still air/, 'no dead-air share on a snapshot'); assert.match(unsettled.text, /^NOT CONVERGED/);
});

test('airflow: the same input gives the same flags and numbers on two runs (stop by work budget, not the clock); only the timing row may differ', async () => {
  const go = async () => { const { runner, box } = await rig(pcbEnclosureProject()); return runner.run(box.P, box.build, X.air, DIR[X.air], { timeoutMs: 600000 }); }; // a fresh rig, so a fresh cache: the second run is computed, not read
  const a = await go(), b = await go(), strip = (r) => JSON.stringify({ s: r.summary.filter((x) => x.metric !== 'solve_seconds'), w: r.warnings.map((w) => w.replace(/ in \d+\.\d s;/, ' in T s;')), i: r.invalid || null, na: r.na || null });
  assert.equal(val(a, 'converged'), val(b, 'converged')); assert.equal(val(a, 'steps'), val(b, 'steps'));
  assert.equal(strip(a), strip(b), 'two runs of one input are identical');
  const src = fs.readFileSync('examples/ext/airflow/main.js', 'utf8'); assert.ok(!/measureCpuRate/.test(src), 'the plan no longer depends on a timed calibration');
});
