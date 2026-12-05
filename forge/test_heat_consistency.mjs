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
import { rowLabel } from './src/labels.js';
import { starterEnclosure } from './tools/analysis-fixture.mjs';

const dupes = (id, r) => { const seen = new Map(); for (const s of r.summary.filter((x) => !/^part_(mean|peak)\./.test(x.metric))) { const l = rowLabel(id, s.metric); seen.set(l, (seen.get(l) || []).concat(s.metric)); } return [...seen].filter(([, v]) => v.length > 1); };

test('template: Heat and Airflow read the same vent list (0 mm2: the template has no vent features); Airflow says what its openings are; no result repeats a row label; hottest part vs point carry a reason; the Heat / Heat 3D disclosure is on both cards with the current numbers', async () => {
  const { runner, box } = await template(), run = (k) => runner.run(box.P, box.build, X[k], DIR[X[k]], { timeoutMs: 600000 });
  const heat = await run('heat'), h3 = await run('heat3d'), air = await run('air');
  const listed = ventsFromFeatures(box.P, box.build).total_mm2;
  assert.equal(val(heat, 'vent_area_installed'), listed); assert.equal(val(air, 'vent_area_listed'), listed); assert.equal(val(heat, 'vent_area_installed'), val(air, 'vent_area_listed'));
  assert.equal(val(heat, 'heat_through_vents'), 0);
  assert.ok(val(air, 'vents') > 0 && val(air, 'vent_area_found') > 0, 'the grid finds openings (ports, holes, seams)');
  assert.ok(air.warnings.some((w) => /^Vent area: the design lists no vent features, so Heat counts 0 mm² of vents\. This grid found \d+ openings?/.test(w)), air.warnings.filter((w) => /Vent/.test(w)).join(' | '));
  assert.ok(heat.warnings.some((w) => /lists no vent features/.test(w)));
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
  assert.ok(air.warnings.some((w) => /^Vent area: the design lists \d+ mm² of vents \(the figure Heat reads\)/.test(w)));
});
