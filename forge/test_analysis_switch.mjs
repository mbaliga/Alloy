// A result lands under the analysis that produced it. Picking another analysis while one is still running must not
// show the first run's numbers under the second one's name, and asking for a second run while one is going says so
// instead of doing nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountAnalyze } from './src/analysis/ui.js';

const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat() });
const item = (ext, id, label) => ({ ext, item: { id, label, checks: [], settings: [] }, pkg: { manifest: { name: label, permissions: [] } } });
const HEAT = item('xyz.mdhv.thermal-estimate', 'thermal-estimate', 'Heat (estimate)');
const STRENGTH = item('xyz.mdhv.structural', 'structural', 'Strength');
const result = (tag) => ({ validity: 'estimate', seconds: 1, cached: false, summary: [{ metric: 'peak_temperature', value: tag === 'heat' ? 71 : 3 }], fields: [], flags: [], tag });

function mount() {
  const pending = [], said = [];
  const runner = {
    declared: () => [HEAT, STRENGTH],
    run: (_p, _b, ext, id, { signal }) => new Promise((resolve, reject) => { pending.push({ ext, id, resolve, reject }); signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'E_CANCELLED' }))); }),
    rows: async () => [], flagEntries: async () => [],
  };
  const S = { project: { features: [], assets: {}, analysis: { conditions: { ambient: { airspeed_ms: 0, gravity: '-z' }, heat: [], mounts: [], loads: [], duty: null, limits: {} }, materials: [] }, bodies: {}, ext: {} }, result: { bodies: [{ name: 'shell', volume: 1, bbox: { min: [0, 0, 0], max: [10, 10, 10] } }] }, undo: [] };
  const ui = mountAnalyze({ h, S, tip: () => [null, null], say: (t) => said.push(String(t)), blip: () => {}, runner, extUi: { clearOverlaysOf: () => {}, runner: { get: () => null } }, client: null, commitOps: () => true, view: {}, $: () => null });
  return { ui, pending, said };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test('a run that finishes after another analysis was picked does not show its numbers under the new name', async () => {
  const { ui, pending, said } = mount();
  ui.select(HEAT.ext, HEAT.item.id);
  const heatRun = ui.run(); await settle();
  assert.equal(pending.length, 1);
  ui.select(STRENGTH.ext, STRENGTH.item.id); // the person picks Strength while Heat is still running
  pending[0].resolve(result('heat')); await heatRun; await settle();
  assert.equal(ui.state.sel, `${STRENGTH.ext}/${STRENGTH.item.id}`, 'Strength stays picked');
  assert.equal(ui.state.result, null, 'no result is shown under Strength: Heat produced the only one');
  assert.ok(said.some((t) => t.includes('Heat (estimate): done')), 'Heat still reports its own result, under its own name');
  assert.equal(ui.state.running, false);
});

test('the same run still shows its result when its analysis stays picked', async () => {
  const { ui, pending } = mount();
  ui.select(HEAT.ext, HEAT.item.id);
  const p = ui.run(); await settle();
  pending[0].resolve(result('heat')); await p; await settle();
  assert.equal(ui.state.result && ui.state.result.tag, 'heat');
});

test('a second run asked for while one is going says so and starts nothing', async () => {
  const { ui, pending, said } = mount();
  ui.select(HEAT.ext, HEAT.item.id);
  const heatRun = ui.run(); await settle();
  ui.select(STRENGTH.ext, STRENGTH.item.id);
  await ui.run(); await settle();
  assert.equal(pending.length, 1, 'Strength did not start a second run');
  assert.ok(said.some((t) => /Heat \(estimate\) is still running/.test(t)), 'the person is told why nothing started');
  pending[0].resolve(result('heat')); await heatRun; await settle();
  assert.equal(ui.state.result, null);
});

test('an error from a run whose analysis is no longer picked is not shown under the new name', async () => {
  const { ui, pending, said } = mount();
  ui.select(HEAT.ext, HEAT.item.id);
  const heatRun = ui.run(); await settle();
  ui.select(STRENGTH.ext, STRENGTH.item.id);
  pending[0].reject(new Error('the solver stopped')); await heatRun; await settle();
  assert.equal(ui.state.error, '', 'no error box under Strength');
  assert.ok(said.some((t) => t.includes('Heat (estimate)') && t.includes('the solver stopped')), 'the error is reported under Heat\'s name');
});
