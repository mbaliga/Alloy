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
  assert.ok(air.warnings.some((w) => /^Vent area: 0 mm², the design has no vent features; ports, holes and seams are openings, not vents \(this grid found \d+ of them, \d+ mm²\)\.$/.test(w)), air.warnings.filter((w) => /Vent/.test(w)).join(' | '));
  assert.ok(heat.warnings.some((w) => /^Vent area: 0 mm², the design has no vent features; ports, holes and seams are openings, not vents/.test(w)));
  assert.equal(rowLabel('airflow', 'vents'), 'Wall openings found');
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
  assert.ok(air.warnings.some((w) => new RegExp(`^Vent area: ${Math.round(listed)} mm² of designed vents; the wall has \\d+ openings?`).test(w)));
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
