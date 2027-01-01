// The Print cost package (examples/ext/print-cost, built from analysis/shared/print-orient.js and analysis/print-cost/package-main.js):
// the measured lines of simple solids against geometry, filament and time against the slicer results in analysis-validation/print-cost,
// the money, the settings, and the package in the real runner and a Worker. Alone: node --test test_print_cost.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { applyOps } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { tierOf } from '../packages/core/src/ext/manifest.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { verdictFor } from './src/analysis/verdict.js';
import { localPlan } from './src/local-prompt.js';
import { metricLabel, fmtValue } from '../packages/core/src/labels.js';
import { planPlate } from './src/export-3mf.js';
import { makeKernel } from './tools/benchmark/run.mjs';
import { syntheticBoards } from './tools/benchmark/boards.mjs';
import { packDir } from './tools/pack-ext.mjs';
import { bundle } from './tools/bundle-ext.mjs';

const EXT = 'xyz.mdhv.print-cost', OUT = 'examples/ext/print-cost/main.js';
const core = {}; new Function('__core', 'forge', fs.readFileSync(OUT, 'utf8'))(core, { analysis: { register() {} }, agent: { tool() {} } });
const REF = JSON.parse(fs.readFileSync('analysis-validation/print-cost/reference.json', 'utf8')).cases;
const WIRE = Math.PI * 1.75 ** 2 / 4, SET = { layer: 0.2, walls: 2, infill: 0.15, supports: false };
let client; const HOSTS = [];
before(async () => { ({ client } = await makeKernel()); });
after(() => HOSTS.forEach((h) => h.stopAll()));

/** An upright prism standing on z = 0 as a mesh: { pos, idx, size }. */
function prism(poly, h) {
  const n = poly.length, pos = [], idx = []; for (const z of [0, h]) for (const [x, y] of poly) pos.push(x, y, z);
  for (let i = 1; i < n - 1; i++) idx.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, n + j, i, n + j, n + i); }
  const max = (k) => Math.max(...poly.map((p) => p[k])); return { pos: Float64Array.from(pos), idx: Uint32Array.from(idx), size: [max(0), max(1), h] };
}
const box = (x, y, z) => prism([[0, 0], [x, 0], [x, y], [0, y]], z), cylinder = (r, h) => prism(Array.from({ length: 96 }, (_, k) => [r + r * Math.cos(Math.PI * k / 48), r + r * Math.sin(Math.PI * k / 48)]), h);
const wire = (m) => (core.lineMm(m) + core.supportMm(m)) * 0.45 * m.h / WIRE;
async function against(ref, mesh, limits) { // the four slicer runs of one case
  for (const [supports, sfx] of [[false, ''], [true, '_supports']]) {
    const m = await core.measureBody(mesh, { ...SET, supports }), f = wire(m) / ref['standard' + sfx][0] - 1;
    assert.ok(Math.abs(f) <= (supports ? limits.supports : limits.filament), `${ref.id}${sfx}: filament ${(100 * f).toFixed(1)} %`);
    for (const p of ['standard', 'fast']) { const t = core.plateSeconds([m], core.PROFILES[p], 0.2).sec / ref[p + sfx][1] - 1; assert.ok(Math.abs(t) <= limits.time, `${ref.id}${sfx} ${p}: time ${(100 * t).toFixed(1)} %`); }
  }
}

test('bundle and manifest: generated and current, a plugin (no GPU, no network), an estimate, limits on cost and time', async () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), bundle('print-cost'), 'stale: run npm run build:ext');
  const reg = new ExtRegistry({ store: memoryStore() }); await reg.install(await packDir('examples/ext/print-cost')); const m = reg.get(EXT).manifest;
  assert.equal(tierOf(m), 'plugin'); assert.deepEqual(m.permissions, ['doc.read', 'geometry.read', 'agent.tools']); assert.equal(m.contributes.analyses[0].validity, 'estimate');
  assert.deepEqual(m.contributes.analyses[0].checks.map((c) => [c.metric, c.op]), [['print_cost', '<='], ['print_time', '<=']]);
  // one list of settings: the manifest's defaults are the code's
  const { settings } = core.parsePrintSettings({}); assert.deepEqual(Object.fromEntries(m.contributes.analyses[0].settings.map((s) => [s.key, s.def])), settings);
});

test('outlines: the area and the perimeter of every layer are exact for a block and a cylinder', () => {
  const b = box(30, 20, 5), o = core.layerOutlines(b.pos, b.idx, 0.2, 25);
  assert.ok([...o.area].every((a) => Math.abs(a - 600) < 1e-6) && [...o.per].every((p) => Math.abs(p - 100) < 1e-6));
  const c = cylinder(10, 5), q = core.layerOutlines(c.pos, c.idx, 0.2, 25); assert.ok(Math.abs(q.area[12] / (Math.PI * 100) - 1) < 0.002 && Math.abs(q.per[12] / (Math.PI * 20) - 1) < 0.002);
});

test('measure: more walls, more infill and a thinner layer each cost what they should; a solid block at 100 % is its own volume', async () => {
  const b = box(40, 40, 20), g = async (s) => wire(await core.measureBody(b, { ...SET, ...s })) * WIRE, base = await g({});
  assert.ok(await g({ walls: 4 }) > base * 1.1); assert.ok(await g({ infill: 0.4 }) > base * 1.2);
  const full = await g({ infill: 1 }); assert.ok(Math.abs(full / 32000 - 1) < 0.05, `${full} mm³ of 32000`);
  const t = async (layer) => core.plateSeconds([await core.measureBody(b, { ...SET, layer })], core.PROFILES.standard, layer).sec; assert.ok(await t(0.12) > 1.4 * await t(0.2));
});

test('slicer: plain solids within 2 % on filament and 25 % on time', async () => {
  const list = REF.filter((r) => r.shape); assert.equal(list.length, 6);
  for (const r of list) await against(r, r.shape.box ? box(...r.shape.box) : cylinder(...r.shape.cylinder), { filament: 0.02, supports: 0.02, time: 0.25 });
});

test('slicer: case halves the constants were not fitted on, within 6 % on filament (14 % with supports) and 25 % on time', async () => {
  const boards = syntheticBoards();
  for (const [i, arch] of [[5, 'sleeve'], [6, 'clamshell'], [7, 'snap']]) {
    const P = applyOps(boards[i].build(), [{ op: 'design_enclosure', asset: 'a1', architecture: arch }], { actor: 'user' }).project, b = await client.build(P);
    for (const o of planPlate(b.bodies.map((x) => ({ name: x.name, mesh: x.mesh || x.view })), P).objects) {
      const lo = [0, 1, 2].map((k) => o.pos.reduce((a, v, j) => (j % 3 === k ? Math.min(a, v) : a), Infinity)), pos = Float64Array.from(o.pos, (v, j) => v - lo[j % 3]);
      const r = REF.find((x) => x.id === `S0${i + 1}-${arch}-${o.name}`); assert.ok(r, `S0${i + 1}-${arch}-${o.name}`);
      await against(r, { pos, idx: o.idx, size: o.size }, { filament: 0.06, supports: 0.14, time: 0.25 });
    }
    b.dispose();
  }
});

test('settings: a wrong value keeps the default and is said', () => {
  const { settings: s, warnings } = core.parsePrintSettings({ layer: 'thin', walls: 3.4, currency: 'XYZ', price_kg: -1, infill: 40 });
  assert.equal(s.layer, 0.2); assert.equal(s.walls, 3); assert.equal(s.currency, 'EUR'); assert.equal(s.price_kg, 20); assert.equal(s.infill, 40); assert.equal(warnings.length, 3);
});

async function rig(settings) {
  const reg = new ExtRegistry({ store: memoryStore() }), at = { P: null, b: null };
  const host = new ExtHost({ createWorker: (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; }, api: new ExtApi({ getProject: () => at.P, getBuild: () => at.b, isEnabled: () => true, userStore: { get() {}, set() {} } }) }); HOSTS.push(host);
  await reg.install(await packDir('examples/ext/print-cost'));
  at.P = applyOps(syntheticBoards()[0].build(), [{ op: 'design_enclosure', asset: 'a1', architecture: 'sleeve' }], { actor: 'user' }).project;
  at.P = { ...at.P, extensions: [{ id: EXT, enabled: true, name: 'Print cost', version: '0.1.0' }], ext: { ...(at.P.ext || {}), ...(settings ? { [EXT]: { settings } } : {}) } };
  at.b = await client.build(at.P);
  return { ...at, runner: createAnalysisRunner({ registry: reg, host, cache: createResultCache({ store: memResults() }) }) };
}
const get = (r, m) => r.summary.find((x) => x.metric === m).value;

test('package: a designed case gives cost, time and filament that add up, an overhang map, and a plain sentence', async () => {
  const s = await rig({ price_kg: 30, machine_hour: 2, failed: 10, currency: 'GBP' });
  try {
    const r = await s.runner.run(s.P, s.b, EXT, 'print-cost'); assert.equal(r.validity, 'estimate');
    const sum = ['cost_filament', 'cost_power', 'cost_machine', 'cost_failed'].reduce((a, k) => a + get(r, k), 0); assert.ok(Math.abs(sum - get(r, 'print_cost')) < 1e-9);
    assert.ok(Math.abs(get(r, 'cost_filament') - get(r, 'filament_g') * 0.03) < 1e-9); assert.ok(Math.abs(get(r, 'cost_machine') - 2 * get(r, 'print_time')) < 1e-9); assert.ok(Math.abs(get(r, 'cost_failed') / get(r, 'print_cost') - 0.1) < 1e-9);
    assert.ok(Math.abs(r.summary.filter((x) => /^filament_(?!g$|m$)/.test(x.metric)).reduce((a, x) => a + x.value, 0) - get(r, 'filament_g')) < 1e-9, 'the bodies add up to the total');
    assert.ok(r.fields.length && r.fields.every((f) => f.kind === 'surface' && f.per === 'triangle' && f.unit === '°' && f.data.length === s.b.bodies.find((b) => b.name === f.body).mesh.idx.length / 3)); assert.ok(r.fields.some((f) => f.data.some((v) => v > 45)), 'the port openings hang over air');
    const v = verdictFor({ id: 'print-cost', result: r, limits: {} }); assert.equal(v.level, 'info'); assert.match(v.text, /^About \d+\.\d\d GBP and [\d.]+ (h|min) to print: [\d.]+ g of filament, [\d.]+ g of it supports\.$/);
    assert.equal(verdictFor({ id: 'print-cost', result: r, limits: { 'print-time': 0.1 } }).level, 'bad'); assert.match(verdictFor({ id: 'print-cost', result: r, limits: { 'print-time': 0.1 } }).text, /longer than your limit of 0\.1 h/);
    assert.match(r.warnings.join('\n'), /Your slicer has the last word/);
  } finally { s.b.dispose(); }
});

test('words: the rules reader runs it for a question about cost, time or filament, and leaves design requests alone', () => {
  const P = syntheticBoards()[0].build(); const BUILT = [{ name: 'Shell', volume: 9000, bbox: null }];
  for (const t of ['how much will it cost to print?', 'print time', 'how long does it take to print', 'how much filament']) { const r = localPlan(t, P, { bodies: BUILT }); assert.equal(r.run, 'cost', t); assert.match(r.say, /^An estimate: your slicer has the last word/, t); assert.equal(localPlan(t, P).run, null, t + ' (nothing built, nothing to work out)'); }
  for (const t of ['the thinnest that prints', 'design a case that is easy to print']) assert.equal(localPlan(t, P).run, null, t);
  assert.equal(localPlan('run the heat analysis', P).run, 'thermal'); assert.equal(metricLabel('filament_Shell'), 'Filament (Shell)'); assert.equal(metricLabel('print_cost'), 'Cost to print'); assert.equal(fmtValue('print_cost', 0.5, 'EUR'), '0.50 EUR');
});
