// Notices on analysis cards: one "no material" note per body, the temperature gap to every sibling analysis, flow units that match the
// headline, and the outcome wording of a check (the limit named, never "53.56 °C <= 48 °C" beside a fail).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { pcbEnclosureProject } from '../packages/core/templates/pcb-enclosure/index.js';
import { occtSession } from './tools/analysis-fixture.mjs';
import { applyOps } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { oneMaterialNote, limitDetail } from './src/analysis/result.js';
import { verdictFor } from './src/analysis/verdict.js';
import { detailLabel } from '../packages/core/src/labels.js';

const X = { heat: 'xyz.mdhv.thermal-estimate', heat3d: 'xyz.mdhv.thermal-3d', air: 'xyz.mdhv.airflow', str: 'xyz.mdhv.structural', fat: 'xyz.mdhv.fatigue' };
const DIR = { [X.heat]: 'thermal-estimate', [X.heat3d]: 'thermal-3d', [X.air]: 'airflow', [X.str]: 'structural', [X.fat]: 'fatigue' };
const HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };

test('no two "no material" notes for one body in any of the five analyses (the richer wording stays)', async () => {
  const P = pcbEnclosureProject(), sess = await occtSession(), registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  for (const id of Object.values(X)) await registry.install(await packDir('examples/ext/' + DIR[id]));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: Object.values(X).map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) }; box.build = await sess.build(box.P);
  let sawStrength = false;
  for (const k of ['heat', 'heat3d', 'air', 'str', 'fat']) {
    const r = await runner.run(box.P, box.build, X[k], DIR[X[k]], { timeoutMs: 600000 });
    const notes = r.warnings.filter((w) => /^Body ".*" has no material/.test(w)), bodies = notes.map((w) => /^Body "(.*?)"/.exec(w)[1]);
    assert.equal(new Set(bodies).size, bodies.length, `${k}: one note per body: ${notes.join(' | ')}`);
    assert.ok(bodies.length > 0, `${k}: the assumption is still said`);
    if (k === 'str') { sawStrength = true; assert.ok(notes.every((w) => /\(E [\d.]+ GPa, \w+ [\d]+ MPa\)/.test(w)), 'strength keeps the richer wording: ' + notes[0]); }
    if (k === 'air') { const mb = r.warnings.find((w) => /^Mass balance/.test(w)); if (mb) assert.doesNotMatch(mb, /0\.00 L\/s/, mb); }
  }
  assert.ok(sawStrength);
});

test('oneMaterialNote: keeps the longest note of a body, in the first one\'s place, and leaves everything else alone', () => {
  const a = 'Body "Shell" has no material; PLA is assumed.', b = 'Body "Shell" has no material; PLA is assumed (E 3.00 GPa, yield 50 MPa).', c = 'Body "Cap" has no material; PLA is assumed.';
  assert.deepEqual(oneMaterialNote([a, 'x', c, b, c]), [b, 'x', c]);
  assert.deepEqual(oneMaterialNote([a, 'y']), [a, 'y']);
});

test('airflow flow note scales its unit like the headline', () => {
  const src = fs.readFileSync('analysis/airflow/package-main.js', 'utf8'), m = /const flowText = (.*);\n/.exec(src); assert.ok(m, 'flowText exists');
  const flowText = eval(m[1]); // eslint-disable-line no-eval
  assert.equal(flowText(1.8e-6), '1.8 mL/s'); assert.equal(flowText(0), '0 mL/s'); assert.equal(flowText(0.0123e-3 * 1000), '12 L/s'); assert.equal(flowText(2.5e-3), '2.5 L/s');
  assert.doesNotMatch(src, /\(inflow \* 1000\)\.toFixed\(2\)/);
});

const rows = (o) => Object.entries(o).map(([metric, value]) => ({ metric, value, unit: '' }));
const res = (o) => ({ summary: rows(o), warnings: [], fields: [], validity: 'estimate' });
const heatR = res({ total_heat: 1, board_temp: 64, max_component_temp: 64, max_outer_surface_temp: 40 }), h3R = res({ total_heat: 1, max_temp: 68, max_component_temp: 60, max_outer_surface_temp: 54 }), airR = res({ max_temperature: 36, max_air_temperature_rise: 8, through_flow: 0.0018e-3, vents: 2, converged: 1 });
const S = { conditions: { heat: [{ id: 'b', power_W: 1 }] }, bodies: [] }, base = { setup: S, limits: {} };

test('temperature gaps are disclosed on every card that has a sibling result', () => {
  const air = verdictFor({ id: 'airflow', result: airR, settings: { mode: 'natural' }, ...base, siblings: { heat: heatR, heat3d: h3R } });
  assert.match(air.text, /Heat gives 64 °C for the hottest point; Airflow and Heat differ by 28 K/); assert.match(air.text, /Heat 3D gives 68 °C for the hottest point; Airflow and Heat 3D differ by 32 K/);
  const heat = verdictFor({ id: 'thermal-estimate', result: heatR, ...base, siblings: { heat3d: h3R, airflow: airR } });
  assert.match(heat.text, /Heat and Heat 3D differ by 14 K/); assert.match(heat.text, /Airflow gives 36 °C for the hottest solid; Heat and Airflow differ by 28 K/);
  const h3 = verdictFor({ id: 'thermal-3d', result: h3R, ...base, siblings: { heat: heatR, airflow: airR } });
  assert.match(h3.text, /Heat and Heat 3D/); assert.match(h3.text, /Airflow gives 36 °C for the hottest solid; Heat 3D and Airflow differ by 32 K/);
  // the old single-sibling input still works, and a card with no sibling says nothing extra
  assert.match(verdictFor({ id: 'thermal-estimate', result: heatR, ...base, other: { kind: 'heat3d', result: h3R } }).text, /Heat and Heat 3D/);
  assert.equal(verdictFor({ id: 'thermal-3d', result: h3R, ...base }).notes.length, 0);
  assert.doesNotMatch(verdictFor({ id: 'airflow', result: airR, settings: { mode: 'natural' }, ...base }).text, /gives/);
  // an invalid sibling is not quoted
  assert.doesNotMatch(verdictFor({ id: 'airflow', result: airR, settings: { mode: 'natural' }, ...base, siblings: { heat: { ...heatR, invalid: 'no heat' } } }).text, /Heat gives/);
});

test('a check outcome names its limit and never reads like a pass while failing', () => {
  const d = limitDetail('max_outer_surface_temp', 53.5612, '°C', '<=', 48, '°C'); assert.equal(d, 'max_outer_surface_temp 53.56 °C, limit 48 °C');
  assert.equal(detailLabel(d), 'Outer surface temperature 53.56 °C, limit 48 °C'.replace('Outer surface temperature', detailLabel('max_outer_surface_temp')));
  assert.doesNotMatch(d, /<=|≤/); assert.match(limitDetail('x_y', 3, 'mm', '>=', 2, 'mm'), /3 mm, at least 2 mm/);
});
