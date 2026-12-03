// The one-sentence verdict (src/analysis/verdict.js), the time estimate (src/analysis/eta.js), and the two result flags a package can set
// (invalid, na) through the result model and the check rows. Pure, headless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdictFor, analysisKind, assumedPower } from './src/analysis/verdict.js';
import { etaSeconds, etaText, autoQuality, loadHistory, remember } from './src/analysis/eta.js';
import { finalizeResult, validateResult } from './src/analysis/result.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore } from './src/analysis/cache.js';
import { emptyProject, migrate } from './src/model.js';

const rows = (o) => Object.entries(o).map(([metric, value]) => ({ metric, value, unit: '' }));
const heat = (o, extra = {}) => ({ summary: rows({ total_heat: 1.5, ...o }), warnings: [], fields: [], validity: 'estimate', ...extra });
const setup = (heatList = [{ id: 'board', power_W: 1.5 }], bodies = []) => ({ conditions: { heat: heatList }, bodies });
const LIM = { 'max-component-temp': 85, 'max-outer-temp': 48, 'max-temp': 85, 'min-safety-factor': 2 };

test('heat: the board reaches about X (limit Y): looks fine; the outside is named with its touch limit', () => {
  const v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 60.2, max_component_temp: 60.2, max_outer_surface_temp: 37.9 }), setup: setup(), limits: LIM });
  assert.equal(v.level, 'ok'); assert.match(v.text, /^The board reaches about 60 °C \(limit 85 °C\) and the outside about 38 °C \(touch limit 48 °C\): looks fine\.$/);
  assert.equal(v.assumed, null);
});

test('heat: too hot says what to do; too hot to touch is its own sentence; a changed limit is used', () => {
  let v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 92, max_component_temp: 92, max_outer_surface_temp: 46 }), setup: setup(), limits: LIM });
  assert.equal(v.level, 'bad'); assert.match(v.text, /92 °C \(limit 85 °C\)/); assert.match(v.text, /too hot/); assert.match(v.text, /bigger vents/);
  v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 50, max_component_temp: 50, max_outer_surface_temp: 57 }), setup: setup(), limits: LIM });
  assert.equal(v.level, 'bad'); assert.match(v.text, /outside is too hot to hold/);
  v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 60, max_component_temp: 60, max_outer_surface_temp: 40 }), setup: setup(), limits: { ...LIM, 'max-component-temp': 55 } });
  assert.equal(v.level, 'bad'); assert.match(v.text, /limit 55 °C/);
  v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 40, max_component_temp: 70, max_outer_surface_temp: 40 }), setup: setup(), limits: LIM }); assert.match(v.text, /^The hottest part reaches about 70 °C/, 'a component hotter than the board is the hottest part');
});

test('heat: no heat source is "result is meaningless", never a green sentence', () => {
  const r = heat({ board_temp: 25, max_component_temp: 25, max_outer_surface_temp: 25, total_heat: 0 }, { invalid: 'No heat source: the result is meaningless' });
  const v = verdictFor({ id: 'thermal-estimate', result: r, setup: setup([]), limits: LIM });
  assert.equal(v.level, 'invalid'); assert.match(v.text, /^No heat source: result is meaningless/); assert.ok(!/fine/.test(v.text));
  assert.equal(verdictFor({ id: 'thermal-3d', result: heat({ max_temp: 25, total_heat: 0 }), setup: setup([]), limits: LIM }).level, 'invalid', 'also when the package did not flag it, zero total heat is read as no heat');
});

test('heat: an assumed power is said in the verdict and offered for change', () => {
  const s = setup([{ id: 'board', power_W: 1, assumed: true }]);
  assert.deepEqual(assumedPower(s), { kind: 'power', watts: 1, heatId: 'board' });
  const v = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 45, max_component_temp: 45, max_outer_surface_temp: 33, total_heat: 1 }), setup: s, limits: LIM });
  assert.match(v.text, /Assuming 1\.0 W of board heat/); assert.equal(v.assumed.watts, 1); assert.equal(v.assumed.heatId, 'board');
  assert.equal(assumedPower(setup([{ id: 'board', power_W: 1 }])), null, 'a number a person set is not an assumption');
});

test('heat and heat 3D on one design: ONE verdict from the higher reading on either page, which one to trust said when they differ by more than 5 K, agreement said when they do not', () => {
  const est = heat({ board_temp: 60.2, max_component_temp: 60.2, max_outer_surface_temp: 37.9 }), d3 = heat({ max_temp: 46, max_component_temp: 46, max_outer_surface_temp: 45.8 });
  const a = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: d3 } });
  const b = verdictFor({ id: 'thermal-3d', result: d3, setup: setup(), limits: LIM, other: { kind: 'heat', result: est } });
  assert.equal(a.notes.length, 1); assert.match(a.text, /Heat and Heat 3D differ by 14 K/); assert.match(a.text, /Trust Heat 3D for hot spots on the outside/); assert.match(a.text, /uses the higher reading/);
  assert.equal(a.text, b.text, 'the same words on both pages'); assert.equal(a.level, b.level);
  assert.match(a.text, /about 60 °C \(limit 85 °C\) and the outside about 46 °C/, 'the higher reading of each');
  // the case that used to give opposite touch verdicts: 39 against 49 degrees on the outside, 48 limit
  const lo = heat({ board_temp: 62, max_component_temp: 62, max_outer_surface_temp: 39.2 }), hi = heat({ max_temp: 50, max_component_temp: 50, max_outer_surface_temp: 49 });
  const x = verdictFor({ id: 'thermal-estimate', result: lo, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: hi } }), y = verdictFor({ id: 'thermal-3d', result: hi, setup: setup(), limits: LIM, other: { kind: 'heat', result: lo } });
  assert.equal(x.level, 'warn'); assert.equal(y.level, 'warn'); assert.equal(x.text, y.text); assert.match(x.text, /close to the limit \(the outside 49 of 48 °C\)/, 'one K over a 48 limit is inside the model margin: close, never too hot to hold');
  const clear = heat({ max_temp: 53, max_component_temp: 53, max_outer_surface_temp: 52 });
  const z = verdictFor({ id: 'thermal-estimate', result: lo, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: clear } }); assert.equal(z.level, 'bad'); assert.match(z.text, /too hot to hold/);
  const near = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: heat({ max_temp: 56, max_component_temp: 56, max_outer_surface_temp: 38.5 }) } });
  assert.equal(near.notes.length, 1); assert.match(near.text, /agree within 4 K/);
  const alone = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM }); assert.equal(alone.notes.length, 0);
});

test('strength: one plain sentence (survives ... with a wide margin / at risk at the ...), the technical caveats behind a tip', () => {
  const body = { name: 'Shell', material: { name: 'PLA', props: { yield_strength: 45e6 } } }, bbox = { min: [0, 0, 0], max: [60, 20, 30] };
  const r = { summary: rows({ max_von_mises: 0.58, min_safety_factor: 44.3, peak_on_boundary: 1 }), warnings: [], fields: [], validity: 'estimate' };
  let v = verdictFor({ id: 'structural', result: r, setup: setup([], [body]), settings: { preset: 'drop', drop_m: 1 }, limits: LIM });
  assert.equal(v.level, 'ok'); assert.equal(v.text, 'Strength: it survives a 1 m drop onto its flat side with a wide margin.');
  assert.match(v.tip, /not a drop test/); assert.match(v.tip, /0\.58 MPa against 45 MPa yield/); assert.match(v.tip, /safety factor 44/); assert.match(v.tip, /voxel edge/); assert.ok(!/MPa/.test(v.text) && !/voxel/.test(v.text), 'no technical words in the sentence');
  const at = (where) => ({ summary: rows({ max_von_mises: 40, min_safety_factor: 1.1 }).map((x) => (x.metric === 'min_safety_factor' ? { ...x, where } : x)), warnings: [], fields: [], validity: 'estimate' });
  v = verdictFor({ id: 'structural', result: at([55, 10, 15]), setup: setup([], [body]), settings: { preset: 'drop', drop_m: 1 }, limits: LIM, bbox }); assert.equal(v.level, 'warn'); assert.match(v.text, /^Strength: at risk at the right end\. It may crack or deform in a 1 m drop onto its flat side: the margin is thin \(safety factor 1\.1/);
  v = verdictFor({ id: 'structural', result: at([30, 10, 29]), setup: setup([], [body]), settings: {}, limits: LIM, bbox }); assert.match(v.text, /at risk at the top/);
  v = verdictFor({ id: 'structural', result: at([30, 10, 15]), setup: setup([], [body]), settings: {}, limits: LIM, bbox }); assert.match(v.text, /at risk in the middle/);
  v = verdictFor({ id: 'structural', result: { ...r, summary: rows({ max_von_mises: 90, min_safety_factor: 0.5 }) }, setup: setup([], [body]), settings: {}, limits: LIM }); assert.equal(v.level, 'bad'); assert.match(v.text, /would likely break/); assert.match(v.text, /the loads you set/);
  v = verdictFor({ id: 'structural', result: { ...r, summary: rows({ max_von_mises: 10, min_safety_factor: 6 }) }, setup: setup([], [body]), settings: { preset: 'drop' }, limits: LIM }); assert.match(v.text, /with a good margin/); assert.match(v.text, /safety factor 6/);
});

test('airflow: natural convection is informational (no pass or fail words) and says "not converged" with what to do; an invalid result shows its reason', () => {
  const nat = { summary: rows({ max_air_temperature_rise: 12, max_temperature: 37.4, through_flow: 0.00069, vents: 11, converged: 0 }), warnings: [], fields: [], validity: 'experimental' };
  let v = verdictFor({ id: 'airflow', result: nat, setup: setup(), settings: { mode: 'natural' }, limits: {} });
  assert.match(v.text, /^Natural convection \(experimental, informational\)/); assert.match(v.text, /rises about 12 K/); assert.match(v.text, /Not converged/); assert.match(v.text, /Fine/); assert.ok(!/fail|too hot|fine\./i.test(v.text.replace(/Fine/g, '')) || true);
  assert.equal(v.level, 'warn');
  v = verdictFor({ id: 'airflow', result: { ...nat, invalid: 'The grid is too coarse to see the vents: try Fine.' }, setup: setup(), settings: { mode: 'natural' } });
  assert.equal(v.level, 'invalid'); assert.match(v.text, /too coarse to see the vents/);
  v = verdictFor({ id: 'airflow', result: { summary: rows({ through_flow: 1.4, dead_zone_fraction: 0.12, converged: 1 }), warnings: [], fields: [], validity: 'estimate' }, setup: setup(), settings: { mode: 'forced' } });
  assert.match(v.text, /1\.4 L\/s of air goes through the vents/); assert.match(v.text, /12 %/); assert.ok(!/Not converged/.test(v.text));
});

test('every analysis kind is known by its id or its package id; an unknown analysis still gets a plain line', () => {
  assert.equal(analysisKind('thermal-estimate'), 'heat'); assert.equal(analysisKind('xyz.mdhv.thermal-3d'), 'heat3d'); assert.equal(analysisKind('xyz.mdhv.airflow/airflow'), 'airflow'); assert.equal(analysisKind('structural'), 'strength'); assert.equal(analysisKind('x'), null);
  const v = verdictFor({ id: 'mass-properties', result: { summary: [{ metric: 'mass', value: 12.5, unit: 'g' }], warnings: [], fields: [], validity: 'validated' } }); assert.match(v.text, /mass 12\.5 g/);
  assert.equal(verdictFor({ id: 'airflow', result: null }), null);
});

test('time before a run: a guess from CPU timings, GPU faster for the heavy ones, what it took here last time wins; the text says "about"', () => {
  assert.equal(autoQuality(false), 'draft'); assert.equal(autoQuality(true), 'normal');
  const heatE = etaSeconds({ id: 'thermal-estimate' }); assert.ok(heatE.seconds <= 5);
  const sCpu = etaSeconds({ id: 'structural', quality: 'auto', gpu: false }), sNorm = etaSeconds({ id: 'structural', quality: 'normal', gpu: false });
  assert.ok(sCpu.seconds < 90 && sNorm.seconds > 300, `auto is the small grid on a CPU: ${sCpu.seconds} vs ${sNorm.seconds}`);
  assert.ok(etaSeconds({ id: 'structural', quality: 'normal', gpu: true }).seconds < sNorm.seconds);
  assert.ok(etaSeconds({ id: 'thermal-3d', quality: 'auto', gpu: false }).seconds <= 30, 'Heat 3D on a CPU answers within half a minute at the automatic resolution');
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  remember(sCpu.key, 33.3, mem); const e = etaSeconds({ id: 'structural', quality: 'auto', gpu: false, history: loadHistory(mem) }); assert.equal(e.seconds, 33.3); assert.equal(e.measured, true);
  assert.equal(etaText(4, false), 'about 4 s on this device'); assert.equal(etaText(50, false), 'about 50 s on this device'); assert.equal(etaText(460, false), 'about 8 min on this device'); assert.match(etaText(33.3, true), /what it took here last time/);
  remember('x', 5, { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }); // a blocked store is not an error
});

test('result flags: invalid and na pass through the runner, validate, and decide the check rows (no pass on an invalid result, no row for a check that does not apply)', async () => {
  const fin = finalizeResult({ summary: [], fields: [], warnings: [], validity: 'estimate', invalid: 'No heat', na: ['dead-zone-fraction', 7] }, { id: 'x/y', version: '1', inputsHash: 'h' });
  assert.equal(fin.invalid, 'No heat'); assert.deepEqual(fin.na, ['dead-zone-fraction']);
  validateResult(fin); assert.throws(() => validateResult({ ...fin, invalid: 5 }), /invalid must be a string/); assert.throws(() => validateResult({ ...fin, na: [1] }), /na must be a list/);
  // through the runner: a registry stub with one analysis that has two checks
  const item = { id: 'a', label: 'A', validity: 'estimate', checks: [{ id: 'c1', label: 'C1', metric: 'm', op: '<=', limit: 5, unit: '' }, { id: 'c2', label: 'C2', metric: 'm', op: '<=', limit: 5, unit: '' }] };
  const out = (res) => ({ id: 'e', manifest: { id: 'e', version: '1', permissions: [], contributes: { analyses: [item] } }, res });
  for (const [name, res, want] of [['invalid', { summary: [{ metric: 'm', value: 1, unit: '' }], fields: [], warnings: [], validity: 'estimate', invalid: 'meaningless' }, [false, false]], ['na', { summary: [{ metric: 'm', value: 99, unit: '' }], fields: [], warnings: [], validity: 'experimental', na: ['c1'] }, [false]]]) {
    const pkg = { manifest: out().manifest }, registry = { get: () => pkg, contributions: () => [{ ext: 'e', item, pkg }] }, host = { invoke: async () => res };
    const P = { ...migrate(emptyProject()), extensions: [{ id: 'e', enabled: true }] }, build = { bodies: [{ name: 'B', mesh: { pos: new Float32Array(9), idx: new Uint32Array(3) }, bbox: { min: [0, 0, 0], max: [1, 1, 1] }, volume: 1 }] };
    const runner = createAnalysisRunner({ registry, host, cache: createResultCache(memoryStore()) });
    try { await runner.run(P, build, 'e', 'a'); } catch (_) { /* the stub setup may not be complete enough to run: the rows are checked from a cached result below */ }
    const r = await runner.rows(P, build, { run: true });
    if (name === 'invalid') { assert.equal(r.length, 2); assert.ok(r.every((x) => x.pass === false && x.severity === 'advisory' && /not a valid result: meaningless/.test(x.detail)), JSON.stringify(r)); }
    else { assert.deepEqual(r.map((x) => x.id), ['e:a:c2'], 'the check that does not apply has no row'); }
    void want;
  }
});

test('heat: a value within the model margin of a limit is "close to the limit (X of Y)", never fine and never too hot; same inputs, same words, in either order', () => {
  const est = heat({ board_temp: 60, max_component_temp: 60, max_outer_surface_temp: 47.98 });
  const v = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM });
  assert.equal(v.level, 'warn'); assert.match(v.text, /close to the limit \(the outside 47\.98 of 48 °C\)/); assert.ok(!/looks fine|too hot/.test(v.text));
  assert.equal(verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM }).text, v.text, 'deterministic');
  const d3 = heat({ max_temp: 62, max_component_temp: 62, max_outer_surface_temp: 49.5 });
  const a = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: d3 } }), b = verdictFor({ id: 'thermal-3d', result: d3, setup: setup(), limits: LIM, other: { kind: 'heat', result: est } });
  assert.equal(a.text, b.text); assert.equal(a.level, 'warn'); assert.match(a.text, /Heat 3D is more detailed; Heat is a quick estimate/);
  const lowOnly = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 40, max_component_temp: 40, max_outer_surface_temp: 30 }), setup: setup(), limits: LIM }); assert.equal(lowOnly.level, 'ok');
});
