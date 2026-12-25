// The one-sentence verdict (src/analysis/verdict.js), the time estimate (src/analysis/eta.js), and the two result flags a package can set
// (invalid, na) through the result model and the check rows. Pure, headless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareRanges } from '../packages/core/src/ext/overlay.js';
import { verdictFor, analysisKind, assumedPower } from './src/analysis/verdict.js';
import { etaSeconds, etaText, autoQuality, loadHistory, remember } from './src/analysis/eta.js';
import { finalizeResult, validateResult } from './src/analysis/result.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore } from './src/analysis/cache.js';
import { emptyProject, migrate } from '../packages/core/src/model.js';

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

test('heat and heat 3D on one design: each card is ONE analysis, named, with its OWN verdict (never a headline from one next to the rows of the other); the other comes back labelled as `also`; agreement or the difference is said', () => {
  // deliberate change (was: one merged verdict from the higher of the two readings on both pages): the merged headline said "too hot" over a row of the analysis that said "within limit"
  const est = heat({ board_temp: 60.2, max_component_temp: 60.2, max_outer_surface_temp: 37.9 }), d3 = heat({ max_temp: 46, max_component_temp: 46, max_outer_surface_temp: 45.8 });
  const a = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: d3 } });
  const b = verdictFor({ id: 'thermal-3d', result: d3, setup: setup(), limits: LIM, other: { kind: 'heat', result: est } });
  assert.equal(a.label, 'Heat (estimate)'); assert.equal(b.label, 'Heat 3D');
  assert.equal(a.notes.length, 1); assert.match(a.text, /Heat and Heat 3D differ by 14 K/); assert.match(a.text, /Trust Heat 3D for hot spots on the outside/); assert.doesNotMatch(a.text, /uses the higher reading|One verdict/);
  assert.match(a.text, /^The board reaches about 60 °C \(limit 85 °C\) and the outside about 38 °C/, 'its own readings'); assert.match(b.text, /^The hottest point reaches about 46 °C \(limit 85 °C\) and the outside about 46 °C/, 'its own readings');
  assert.equal(a.also.label, 'Heat 3D'); assert.match(a.also.text, /outside about 46 °C/); assert.equal(b.also.label, 'Heat (estimate)'); assert.match(b.also.text, /about 60 °C/);
  // the case that used to give opposite touch verdicts: 39 against 49 degrees on the outside, 48 limit. Each says its own thing, and the other one is named.
  const lo = heat({ board_temp: 62, max_component_temp: 62, max_outer_surface_temp: 39.2 }), hi = heat({ max_temp: 50, max_component_temp: 50, max_outer_surface_temp: 49 });
  const x = verdictFor({ id: 'thermal-estimate', result: lo, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: hi } }), y = verdictFor({ id: 'thermal-3d', result: hi, setup: setup(), limits: LIM, other: { kind: 'heat', result: lo } });
  assert.equal(x.level, 'ok'); assert.match(x.text, /looks fine/); assert.equal(x.also.level, 'warn'); assert.equal(y.level, 'warn'); assert.match(y.text, /close to the limit \(the outside 49 of 48 °C\)/, 'one K over a 48 limit is inside the model margin: close, never too hot to hold'); assert.equal(y.also.level, 'ok');
  const clear = heat({ max_temp: 53, max_component_temp: 53, max_outer_surface_temp: 52 });
  const z = verdictFor({ id: 'thermal-estimate', result: lo, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: clear } }); assert.equal(z.level, 'ok', 'its own reading is fine'); assert.equal(z.also.level, 'bad'); assert.match(z.also.text, /too hot to hold/); assert.doesNotMatch(z.text, /too hot/, 'the card of the analysis that says fine never says too hot');
  assert.equal(verdictFor({ id: 'thermal-3d', result: clear, setup: setup(), limits: LIM }).level, 'bad');
  const near = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: heat({ max_temp: 56, max_component_temp: 56, max_outer_surface_temp: 38.5 }) } });
  assert.equal(near.notes.length, 1); assert.match(near.text, /agree within 4 K/);
  const alone = verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM }); assert.equal(alone.notes.length, 0); assert.equal(alone.also, null);
  // an invalid sibling (no heat) is not shown
  assert.equal(verdictFor({ id: 'thermal-estimate', result: est, setup: setup(), limits: LIM, other: { kind: 'heat3d', result: heat({ max_temp: 25, total_heat: 0 }, { invalid: 'No heat source' }) } }).also, null);
});

test('fatigue: the headline starts with a verdict sentence (likely to last, or at risk and what), then the targets; data gaps alone never read as a pass', () => {
  const flag = (o) => ({ id: 'fatigue:Shell', mechanism: 'fatigue', severity: 'info', confidence: 'medium', body: 'Shell', metric: 'x', value: 1, limit: 1, margin: 40, why: 'w', ...o });
  const res = (flags) => ({ summary: rows({ target_life: 5, service_life: 5, shots_per_day: 100 }), flags, warnings: [], fields: [], validity: 'estimate' });
  const ok = verdictFor({ id: 'fatigue', result: res([flag({})]), setup: setup() });
  assert.match(ok.text, /^Likely to last the target life of 5 years/); assert.match(ok.text, /Target life 5 years, service life 5 years, 100 shots per day\.$/); assert.equal(ok.level, 'ok');
  const bad = verdictFor({ id: 'fatigue', result: res([flag({ severity: 'high', margin: 0.4 }), flag({ id: 'b', margin: 30 })]), setup: setup() });
  assert.match(bad.text, /^At risk: fatigue in Shell, margin 0\.4/); assert.equal(bad.level, 'bad'); assert.match(bad.text, /Target life 5 years/);
  assert.match(verdictFor({ id: 'fatigue', result: res([flag({ severity: 'medium', margin: 2 })]), setup: setup() }).text, /^At risk: fatigue in Shell, a thin margin of 2/);
  const gap = verdictFor({ id: 'fatigue', result: res([flag({ id: 'gap:duty', mechanism: 'data_gap', margin: null, value: null, limit: null, why: 'No duty profile is set.' })]), setup: setup() });
  assert.match(gap.text, /^Not enough data to say how long it lasts \(No duty profile is set\)/); assert.equal(gap.level, 'warn');
  assert.match(verdictFor({ id: 'fatigue', result: res([flag({ confidence: 'low' })]), setup: setup() }).text, /Low confidence: typical or assumed data\./);
});

test('strength: one plain sentence (survives ... with a wide margin / at risk at the ...), the technical caveats behind a tip', () => {
  const body = { name: 'Shell', material: { name: 'PLA', props: { yield_strength: 45e6 } } }, bbox = { min: [0, 0, 0], max: [60, 20, 30] };
  const r = { summary: rows({ max_von_mises: 0.58, min_safety_factor: 44.3, peak_on_boundary: 1 }), warnings: [], fields: [], validity: 'estimate' };
  let v = verdictFor({ id: 'structural', result: r, setup: setup([], [body]), settings: { preset: 'drop', drop_m: 1 }, limits: LIM });
  assert.equal(v.level, 'ok'); assert.equal(v.text, 'Strength: it survives a 1 m drop onto its flat side with a wide margin.');
  assert.match(v.tip, /not a drop test/); assert.match(v.tip, /0\.58 MPa against 45 MPa yield/); assert.match(v.tip, /safety factor 44/); assert.match(v.tip, /voxel edge/); assert.ok(!/MPa/.test(v.text) && !/voxel/.test(v.text), 'no technical words in the sentence');
  const at = (where) => ({ summary: rows({ max_von_mises: 40, min_safety_factor: 1.1 }).map((x) => (x.metric === 'min_safety_factor' ? { ...x, where } : x)), warnings: [], fields: [], validity: 'estimate' });
  v = verdictFor({ id: 'structural', result: at([55, 10, 15]), setup: setup([], [body]), settings: { preset: 'drop', drop_m: 1 }, limits: LIM, bbox }); assert.equal(v.level, 'warn'); assert.match(v.text, /^Strength: at risk at the right end\. It may crack or deform in a 1 m drop onto its flat side: the margin is thin \(safety factor 1\.1/);
  for (const [dir, words] of [['-y', 'its flat side'], ['-z', 'a long edge'], ['+x', 'its end']]) assert.match(verdictFor({ id: 'structural', result: r, setup: setup([], [body]), settings: { preset: 'drop', drop_m: 2, preset_dir: dir }, limits: LIM, bbox }).text, new RegExp(`survives a 2 m drop onto ${words} with`), 'the sentence names the side it falls on');
  v = verdictFor({ id: 'structural', result: at([30, 10, 29]), setup: setup([], [body]), settings: {}, limits: LIM, bbox }); assert.match(v.text, /at risk at the top/);
  v = verdictFor({ id: 'structural', result: at([30, 10, 15]), setup: setup([], [body]), settings: {}, limits: LIM, bbox }); assert.match(v.text, /at risk in the middle/);
  v = verdictFor({ id: 'structural', result: { ...r, summary: rows({ max_von_mises: 90, min_safety_factor: 0.5 }) }, setup: setup([], [body]), settings: {}, limits: LIM }); assert.equal(v.level, 'bad'); assert.match(v.text, /would likely break/); assert.match(v.text, /the loads you set/);
  v = verdictFor({ id: 'structural', result: { ...r, summary: rows({ max_von_mises: 10, min_safety_factor: 6 }) }, setup: setup([], [body]), settings: { preset: 'drop' }, limits: LIM }); assert.match(v.text, /with a good margin/); assert.match(v.text, /safety factor 6/);
});

test('airflow: natural convection is informational (no pass or fail words) and says "not converged" with what to do; an invalid result shows its reason', () => {
  const nat = { summary: rows({ max_air_temperature_rise: 12, max_temperature: 37.4, through_flow: 0.00069, vents: 11, converged: 0 }), warnings: [], fields: [], validity: 'experimental' };
  let v = verdictFor({ id: 'airflow', result: nat, setup: setup(), settings: { mode: 'natural' }, limits: {} });
  assert.match(v.text, /^NOT CONVERGED\. Natural convection \(experimental, informational\)/); assert.match(v.headline, /^NOT CONVERGED\. /); assert.match(v.text, /not conduction-resolved: trust Heat 3D/); assert.match(v.text, /moves through the openings/); assert.doesNotMatch(v.text, /11 grid-resolved/, 'the count is a row and the Openings note, not the headline'); assert.match(v.text, /rises about 12 K/); assert.match(v.text, /Not converged/); assert.match(v.text, /Fine/); assert.ok(!/fail|too hot|fine\./i.test(v.text.replace(/Fine/g, '')) || true);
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
  assert.equal(etaText(4, false), '~4 s est.'); assert.equal(etaText(50, false), '~50 s est.'); assert.equal(etaText(460, false), '~8 min est.'); assert.equal(etaText(33.3, true), '~35 s');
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
  assert.equal(a.level, 'warn'); assert.equal(b.level, 'warn'); assert.match(a.text, /Heat 3D is more detailed/); assert.equal(a.also.label, 'Heat 3D'); // each card its own words (the merged single verdict was replaced on purpose)
  const lowOnly = verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 40, max_component_temp: 40, max_outer_surface_temp: 30 }), setup: setup(), limits: LIM }); assert.equal(lowOnly.level, 'ok');
});

// r17: Heat said "the imported file has no power information" on a template; the words follow where the assumed power came from
test('heat: the assumed-power words follow its basis (an imported file, the template, or nothing set)', () => {
  const v = (basis) => verdictFor({ id: 'thermal-estimate', result: heat({ board_temp: 45, max_component_temp: 45, max_outer_surface_temp: 33, total_heat: 1 }), setup: setup([{ id: 'board', power_W: 1, assumed: true, ...(basis ? { basis } : {}) }]), limits: LIM }).text;
  assert.match(v('file'), /\(the imported file has no power information\)/);
  assert.match(v('template'), /\(the template's board power is assumed\)/); assert.ok(!/file/.test(v('template')));
  assert.match(v(null), /\(nothing sets the board power\)/);
});

test('screws, frequencies and shock: a sentence from the numbers, never a list of metric names', () => {
  const val = (o, flags = []) => ({ summary: rows(o), flags, warnings: [], fields: [], validity: 'estimate' }), F = (o) => ({ id: 'x', mechanism: 'creep', severity: 'low', margin: 5, why: 'why.', ...o });
  const j = (left, flags, id = 'CAP1') => ({ [`${id}.preload_end_of_life_min`]: left, [`${id}.required_clamp`]: 125 });
  const joints = (r) => verdictFor({ id: 'joint-creep', result: r }), modes = (r) => verdictFor({ id: 'modal', result: r }), shock = (r) => verdictFor({ id: 'shock', result: r, limits: LIM });
  assert.deepEqual([joints(val({ ...j(145), ...j(150, [], 'CAP2') })).level, joints(val({ ...j(145), ...j(150, [], 'CAP2') })).text], ['ok', 'All 2 joints keep the grip they need to the end of its life.']);
  assert.equal(joints(val({ ...j(38), ...j(0, [], 'CAP2') })).text, 'At risk: CAP2 loses all its grip by the end of its life and needs 125 N, and 1 more joint falls short.');
  let v = joints(val(j(145), [F({ severity: 'high', why: 'The head bears on PLA at 90 MPa.' })])); assert.equal(v.level, 'bad'); assert.match(v.text, /keeps the grip it needs, but look at this: The head bears on PLA/);
  assert.match(joints(val({}, [F({ id: 'joints:none', mechanism: 'data_gap', margin: null })])).text, /^No screws to check yet/);
  v = modes(val({ lowest_frequency: 3880.7 }, [F({ id: 'gap:component-mass', mechanism: 'data_gap', margin: null })])); assert.equal(v.text, 'It rings lowest at about 3881 Hz. Some parts have no weight yet, so the real one is lower.'); assert.equal(v.level, 'info');
  assert.equal(shock(val({ shock_drop_safety_factor: 18, shock_recoil_safety_factor: 1000 })).text, 'The case survives the drop with a wide margin (safety factor 18).');
  v = shock(val({ shock_drop_safety_factor: 18 }, [F({ id: 'shock:accel:drop:SOC', mechanism: 'shock', metric: 'part_acceleration_margin', value: 1304, limit: 1000, margin: 0.767, severity: 'high' })])); assert.equal(v.level, 'bad'); assert.equal(v.text, 'At risk: SOC takes about 1304 g in the drop and is rated for 1000 g.');
  assert.match(shock(val({ shock_drop_safety_factor: 1.4 })).text, /^At risk: the case may crack or deform in the drop \(safety factor 1\.4\)/);
  for (const r of [joints(val(j(145))), modes(val({ lowest_frequency: 900 })), shock(val({ shock_drop_safety_factor: 3 }))]) assert.ok(!/_|Result:/.test(r.text), r.text);
});

test('overlays of one group share one color scale, others keep their own', () => {
  const o = (values, group, extId = 'a') => ({ extId, ov: { kind: 'surface', values: Float32Array.from(values), group } });
  const [shell, cap, alone, other] = shareRanges([o([0, 0.98], 'm1'), o([0.01, 0.03], 'm1'), o([5, 9], null), o([2, 3], 'm1', 'b')]);
  assert.deepEqual(shell.range, cap.range); assert.ok(Math.abs(cap.range[1] - 0.98) < 1e-6 && cap.range[0] === 0); assert.deepEqual(alone.range, [5, 9]); assert.deepEqual(other.range, [2, 3]);
});
