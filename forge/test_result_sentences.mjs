// Every analysis opens with a plain sentence that answers its question, also Modes, Shock and Joint creep, and never with the ids of its rows. The packages run as in the app, on the stand-in kernel.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { applyOps } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { newJoint } from '../packages/core/src/analysis/durability.js';
import { resolveSetup } from '../packages/core/src/analysis/setup.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { verdictFor } from './src/analysis/verdict.js';
import { packDir } from './tools/pack-ext.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { starterProject } from './src/starter.js';

const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const RAW = /[a-z]_[a-z]|\b(?:pulses evaluated|modes found|lowest frequency|voxel size|undefined|NaN|null)\b|Result ready|^Result:/i;
async function sentences(P0, dirs) {
  const registry = new ExtRegistry({ store: memoryStore() }), P = JSON.parse(JSON.stringify(P0)), box = { P }, host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} } }) }); HOSTS.push(host);
  P.ext = P.ext || {}; for (const d of ['modal', 'shock']) P.ext['xyz.mdhv.' + d] = { settings: { quality: 'draft', modes: 2, backend: 'cpu' } }; // the sentence is tested here, not the number
  const ids = {}; for (const d of dirs) ids[d] = (await registry.install(await packDir('examples/ext/' + d))).pkg.manifest.id; P.extensions = Object.values(ids).map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })); box.build = await createLocalClient(standInSession()).build(P);
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) }), out = {};
  for (const d of dirs) { const item = runner.declared(P).find((x) => x.ext === ids[d]).item, r = await runner.run(P, box.build, ids[d], item.id, { timeoutMs: 100000 }); out[d] = verdictFor({ id: item.id, ext: ids[d], result: r, setup: resolveSetup(P, box.build), settings: {}, limits: {} }); }
  return out;
}

test('modes, shock and joint creep answer in a sentence on a real case, with and without a joint', async () => {
  const P = apply(starterProject(), { op: 'design_enclosure', architecture: 'clamshell' }), v = await sentences(P, ['modal', 'shock', 'joint-creep']);
  for (const [k, x] of Object.entries(v)) { assert.doesNotMatch(`${x.headline} ${x.text}`, RAW, k); assert.match(x.text, /^[A-Z].*\.$/, k); assert.ok(['ok', 'warn', 'bad', 'info'].includes(x.level)); }
  assert.match(v.modal.text, /shakes most easily at \d+ Hz\./); assert.match(v['joint-creep'].text, /no joints to check yet\. Add one/); assert.match(v.shock.text, /It (?:could break|holds|should survive)|cannot say|No shock is set/);
  const J = apply(P, { op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_joint', joint: newJoint({ id: 'J1', name: 'Rear screw', where: [0, 0, 0], clamps: [{ body: 'Shell', thickness_mm: 6 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }] }) }), j = (await sentences(J, ['joint-creep']))['joint-creep'];
  assert.doesNotMatch(j.text, RAW); assert.match(j.text, /"Rear screw"|Every joint/);
});
test('each kind of answer has its own words and level', () => {
  const row = (metric, value, unit = '') => ({ metric, value, unit }), flag = (o) => ({ id: 'x', mechanism: 'shock', body: 'Shell', why: 'w', confidence: 'medium', ...o }), v = (id, summary, flags = [], more = {}) => verdictFor({ id, result: { summary, flags, ...more }, setup: { joints: [{ id: 'J1', name: 'Left' }] } });
  const f0 = row('lowest_frequency', 412.3, 'Hz'), f3 = row('sigma_vm_3_peak', 3, 'MPa');
  for (const [x, level, re] of [
    [v('modal', [f0]), 'info', /^The case shakes most easily at 412 Hz\.$/], [v('modal', [f0, f3]), 'ok', /should hold in the vibration/], [v('modal', [f0, f3], [flag({ mechanism: 'resonance', metric: 'sigma3_stress_margin', margin: 0.6, severity: 'high' })]), 'bad', /^Vibration could break Shell\./],
    [v('modal', [f0], [flag({ mechanism: 'resonance', metric: 'psd_band_share', margin: 1.4, severity: 'medium' })]), 'warn', /can build up in Shell \(margin 1\.4\)/], [v('modal', [row('voxel_size', 1)], [flag({ mechanism: 'data_gap', why: 'Shell has no material density' })]), 'warn', /no result\. Shell has no material density\./],
    [v('shock', [row('pulses_evaluated', 0)]), 'info', /No shock is set/], [v('shock', [row('pulses_evaluated', 1), row('shock_drop_safety_factor', 0.7)]), 'bad', /could break in the drop \(safety factor 0\.7\)/], [v('shock', [row('pulses_evaluated', 2), row('shock_drop_safety_factor', 5), row('shock_recoil_safety_factor', 9)]), 'ok', /survive the shocks that are set \(smallest safety factor 5\)/],
    [v('shock', [row('pulses_evaluated', 1), row('shock_drop_safety_factor', 5)], [flag({ metric: 'part_acceleration_margin', value: 900, limit: 500, margin: 0.55, severity: 'high' })]), 'bad', /more than its rated shock \(900 of 500 g\)/], [v('shock', [row('pulses_evaluated', 1)]), 'warn', /cannot say/],
    // a stress made of shapes that move little of the case is too low, so its large margin is never an all-clear
    [v('shock', [row('pulses_evaluated', 1), row('shock_recoil_safety_factor', 171), row('shock_recoil_mass_capture', 0.04)]), 'warn', /cannot say that it holds in the recoil\. The shapes found move only 4 % of the case/], [v('shock', [row('pulses_evaluated', 1), row('shock_drop_safety_factor', 0.7), row('shock_drop_mass_capture', 0.1)]), 'bad', /could break in the drop/], [v('shock', [row('pulses_evaluated', 1), row('shock_drop_safety_factor', 5), row('shock_drop_mass_capture', 0.93)]), 'ok', /survive the drop/],
    [v('modal', [f0, f3, row('mode_1_eff_mass_x', 0.02), row('mode_1_eff_mass_y', 0.05), row('mode_1_eff_mass_z', 0.001)]), 'warn', /cannot say that it holds\. The shapes found move only 5 % of the case/], [v('modal', [f0, f3, row('mode_1_eff_mass_y', 0.6), row('mode_2_eff_mass_y', 0.25)]), 'ok', /should hold in the vibration/],
    [v('joint-creep', [], [flag({ id: 'joint:J1:linear:head', mechanism: 'creep', margin: 0.1, severity: 'medium' }), flag({ id: 'joint:J1:bearing:head', mechanism: 'creep', margin: 0.2, severity: 'high' })]), 'bad', /^"Left" presses too hard on the plastic under its head \(margin 0\.2, below 1 is a failure\)/], // the high risk, not the smaller number
    [v('joint-creep', [], [flag({ id: 'joint:J1:linear:head', mechanism: 'creep', margin: 0.1, severity: 'medium' })]), 'warn', /^"Left" may not hold/],
    [v('joint-creep', [], [flag({ id: 'joint:J1:creep', mechanism: 'creep', margin: 0.5, severity: 'high' })]), 'bad', /^"Left" loses its grip as the plastic gives way/], [v('joint-creep', [], [flag({ id: 'joint:J1:creep', mechanism: 'creep', margin: 6, severity: 'info' })]), 'ok', /Every joint keeps its grip/], [v('joint-creep', [], [flag({ id: 'joint:J1:gap', mechanism: 'data_gap', margin: null, why: 'Joint Left: no material' })]), 'warn', /cannot say whether they hold\. Joint Left: no material\./],
    [v('some-package', [row('total_mass', 12, 'g'), row('my_own_metric', 3)]), 'info', /^Result: total mass 12 g, my own metric 3\.$/],
  ]) { assert.match(x.text, re); assert.equal(x.level, level, x.text); }
  assert.match(v('modal', [f0], [], { unused: [{ kind: 'load', id: 'l1', label: 'Load 1', why: 'gone' }] }).text, /This run left out/);
});
