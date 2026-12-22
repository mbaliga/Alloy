// Headless tests for A6b (docs/EXTENSIONS_SPEC.md 4A): fatigue, thermal cycling and humidity on the results of Structural and Thermal 3D.
// The numbers with tolerances are in analysis-validation/cases/durability-a6b.json and structural-lumped-mass.json (npm run test:analysis).
// This file covers: the fatigue data and the component masses (typed ops), the maths, the flags (severity, confidence, data gaps, edge artefacts),
// the Structural mass and rest-state changes, the whole chain through the real runner and Workers, the fixes as typed ops, and the scorecard.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import Module from 'manifold-3d';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { pcbEnclosureProject } from '../packages/core/templates/pcb-enclosure/index.js';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, migrate } from '../packages/core/src/model.js';
import { builtinMaterials, validateMaterial, allMaterials, QUALITIES } from '../packages/core/src/analysis/materials.js';
import { makeDuty, newJoint } from '../packages/core/src/analysis/durability.js';
import { packMaterial } from '../packages/core/src/analysis/setup.js';
import { validateFlag, flagRows, gates } from './src/analysis/risk.js';
import { validateManifest } from '../packages/core/src/ext/manifest.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';

const FAT = 'xyz.mdhv.fatigue', STR = 'xyz.mdhv.structural', T3D = 'xyz.mdhv.thermal-3d', UP = `${STR}/structural`;
let wasm, oc; const HOSTS = [];
before(async () => { wasm = await Module(); wasm.setup(); oc = await initOC(); R.setOC(oc); });
after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const core = {}; new Function('__core', fs.readFileSync('examples/ext/fatigue/main.js', 'utf8'))(core);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ───────── a synthetic one-body input (plain arrays stand for the Float32Arrays) ─────────
const Q = { E: 'datasheet', nu: 'datasheet', yield_strength: 'datasheet', tensile_strength: 'datasheet', interlayer_factor: 'datasheet' };
function synth({ quality = 'datasheet', sigPeak = 40, sigRest = null, sigPrint = 0, gDuty = 500, gA3 = 500, shots = 1e5, years = 5, humidity = 'dry', onBoundary = 0, a3Max = null, fatigue = undefined, wet = undefined, yieldT = undefined, interlayer = 0.6, preset = 'recoil', noStructural = false, duty = undefined, tensile = 50e6, assumed = false, cls = 'fdm-polymer', blocks = [] } = {}) {
  const qd = (v) => ({ ...v, quality, sources: ['case'] });
  const durability = { cte: qd({ value: 6e-5 }), E_T: qd({ points: [[-20, 1], [100, 1]] }), ...(yieldT === null ? {} : { yield_T: qd({ points: yieldT || [[-20, 1.1], [23, 1], [60, 0.7], [100, 0.3]] }) }),
    ...(fatigue === null ? {} : { fatigue: qd(fatigue || { model: 'sn_points', R: -1, points: [[1e3, 30], [1e7, 10]], interlayer: qd({ value: interlayer }) }) }), ...(wet ? { wet: qd(wet) } : {}) };
  const verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const grad = (v) => verts.map((_, i) => v * (1 - 0.1 * i)); // vertex 0 is the worst
  const fields = [{ name: 'von_mises:Part', unit: 'MPa', body: 'Part', data: grad(sigPeak) }, { name: 'sigma_print:Part', unit: 'MPa', body: 'Part', data: grad(sigPrint) }];
  if (sigRest != null) fields.push({ name: 'von_mises_rest:Part', unit: 'MPa', body: 'Part', data: grad(sigRest) }, { name: 'sigma_print_rest:Part', unit: 'MPa', body: 'Part', data: grad(0) });
  return {
    setup: { bodies: [{ name: 'Part', assumed, material: { id: 'm', name: 'Test plastic', cls, props: { E: 2e9, nu: 0.38, yield_strength: 45e6, tensile_strength: tensile, rho: 1200, interlayer_factor: 0.7 }, quality: Q, durability } }],
      joints: [], materialsById: {}, pcb: {}, warnings: [],
      conditions: { ambient: { temperature_K: 293.15 }, heat: [], mounts: [], loads: [], limits: {}, duty: duty === null ? null : { preset: 'case', placeholder: false, life: { years, hours_per_day: 1, target_years: years }, shots: { per_day: 100, total: shots, peak_g: gDuty, pulse_ms: 2 }, vibration: { psd: [], hours: 0 }, temperature: { min_C: 20, max_C: 20, cycles_per_day: 0 }, humidity, safety_factor: 3, ...(duty || {}) } } },
    bodies: [{ name: 'Part', positions: verts.flat(), indices: [], bbox: { min: [0, 0, 0], max: [1, 1, 1] }, volume_mm3: 1 }],
    project: { features: [{ id: 'f1', type: 'enclosure', name: 'Enclosure', body: 'Part', wall: '1.6' }], ext: { [STR]: { settings: { preset } } } },
    upstream: noStructural ? {} : { [UP]: { validity: 'estimate', hash: 'x', probes: [], blocks, summary: [{ metric: 'preset_acceleration_g', value: gA3, unit: 'g' }, { metric: 'peak_on_boundary', value: onBoundary, unit: '' }, { metric: 'max_von_mises', value: a3Max == null ? sigPeak : a3Max, unit: 'MPa' }], fields } },
  };
}
const flagOf = (r, pre) => r.flags.find((f) => f.id.startsWith(pre));

// ───────── data: fatigue in materials.json, component masses
test('materials: every fatigue item has quality and sources, is typical (never measured), states R and reaches 1e7; metals carry none (a data gap, never a default)', () => {
  const ms = builtinMaterials(), pl = ms.filter((m) => m.class === 'fdm-polymer');
  assert.equal(pl.length, 7);
  for (const m of pl) {
    validateMaterial(m); const f = m.durability.fatigue; assert.ok(f, `${m.id} has fatigue data`);
    assert.equal(f.quality, 'typical'); assert.ok(f.sources.includes('typical-fatigue') && f.sources.length >= 2); assert.equal(f.R, -1);
    assert.ok(f.points.length >= 2 && f.points[f.points.length - 1][0] === 1e7, 'the last tabulated point is at 1e7');
    assert.ok(QUALITIES.includes(f.interlayer.quality) && f.interlayer.quality === 'typical' && f.interlayer.value < m.properties.interlayer_factor.value + 1e-9, 'the fatigue inter-layer factor is typical and not above the static one');
    for (let i = 1; i < f.points.length; i++) assert.ok(f.points[i][1] < f.points[i - 1][1]);
  }
  for (const id of ['al6061', 'steel-carbon', 'stainless-304', 'al7075', 'brass-cuzn', 'copper', 'fr4']) assert.equal(ms.find((m) => m.id === id).durability && ms.find((m) => m.id === id).durability.fatigue, undefined, `${id}: no fatigue data is a gap, not a guess`);
  const src = (JSON.parse(fs.readFileSync('../packages/core/analysis/materials.json', 'utf8'))).sources;
  for (const k of ['basquin-1910', 'goodman-1899', 'miner-1945', 'typical-fatigue']) assert.ok(src[k] && src[k].citation.length > 40, k);
  assert.match(src['typical-fatigue'].citation, /NOT taken from a specific datasheet/);
  const bad = clone(pl[0]); bad.id = 'bad'; bad.durability.fatigue.points = [[1e3, 20], [1e5, 30]]; assert.throws(() => validateMaterial(bad), /fall in stress/);
  const bad2 = clone(pl[0]); bad2.id = 'bad2'; bad2.durability.fatigue.points = [[1e3, 30], [1e5, 10]]; assert.throws(() => validateMaterial(bad2), /1e7/);
  const bad3 = clone(pl[0]); bad3.id = 'bad3'; bad3.durability.fatigue.sources = []; assert.throws(() => validateMaterial(bad3), /source/);
  const bad4 = clone(pl[0]); bad4.id = 'bad4'; bad4.durability.fatigue.R = 2; assert.throws(() => validateMaterial(bad4), /stress ratio/);
  const P = applyOps(migrate(emptyProject()), [{ op: 'set_material', material: { ...clone(pl[1]), id: 'mine', class: 'custom' } }], { actor: 'user' }).project; assert.ok(allMaterials(P).get('mine').durability.fatigue);
});
test('component masses: mass_g and an optional stiffness class are typed ops, validated, undoable-by-op, and a locked part refuses the change', () => {
  let P = migrate(emptyProject());
  P = applyOps(P, [{ op: 'set_pcb_component', component: { name: 'battery', kind: 'box', box: [0, 10, 0, 5, 0, 4], mass_g: 12.5, stiffness: 'rigid' } }]).project;
  assert.equal(P.pcb.components[0].mass_g, 12.5); assert.equal(P.pcb.components[0].stiffness, 'rigid');
  for (const [patch, re] of [[{ mass_g: -1 }, /mass_g/], [{ mass_g: 'heavy' }, /mass_g/], [{ mass_g: 1e9 }, /mass_g/], [{ stiffness: 'jelly' }, /stiffness/]]) assert.throws(() => applyOps(P, [{ op: 'set_pcb_component', component: { ...P.pcb.components[0], ...patch } }]), re);
  assert.doesNotThrow(() => applyOps(P, [{ op: 'set_pcb_component', component: { name: 'x', kind: 'box', box: [0, 1, 0, 1, 0, 1] } }]), 'mass is optional');
  P.pcb.components[0].locked = true;
  assert.throws(() => applyOps(P, [{ op: 'set_pcb_component', component: { ...P.pcb.components[0], mass_g: 3 } }]), /locked/);
  assert.match(fs.readFileSync('../packages/core/src/ai.js', 'utf8'), /mass_g/, 'the AI is told about the field');
});
test('package: the manifest is a plugin (doc.read only), the bundle is fresh, the A6a joint model it reuses is unchanged in the tables, and the settings are declared', () => {
  const man = JSON.parse(fs.readFileSync('examples/ext/fatigue/alloy-extension.json', 'utf8'));
  assert.deepEqual(man.permissions, ['doc.read']); assert.equal(man.id, FAT);
  const a = man.contributes.analyses[0]; assert.ok(a.flags && a.upstreamFields && a.validity === 'estimate' && a.upstream.includes(UP) && a.upstream.includes(`${T3D}/thermal-3d`));
  assert.deepEqual(a.settings.map((s) => s.key), ['mean_stress', 'thermal_restraint', 'thermal_interlayer']);
  assert.doesNotThrow(() => execFileSync('node', ['tools/bundle-ext.mjs', '--check'], { stdio: 'pipe' }), 'examples/ext/fatigue/main.js is stale: run npm run build:ext');
  const a6a = {}; new Function('__core', fs.readFileSync('examples/ext/joint-creep/main.js', 'utf8'))(a6a);
  assert.deepEqual(Object.keys(a6a.BOLTS), Object.keys(core.BOLTS)); assert.equal(core.MIN_KEEP_FRACTION, 0.25);
});

// r17 Q3: a run-out life showed "100000 years" beside "1000000000000 shots" (1e12 shots at 100 a day is 2.7e7 years) and neither said it was a cap;
// the life field's legend read 49.5..50.5 years beside a row of 100 000 years.
test('caps: a capped life says so on every row, years and shots agree, the field carries its draw cap as a labelled range', () => {
  const r = core.evaluateFatigue(synth({ sigPeak: 0.5 })), sm = Object.fromEntries(r.summary.map((s) => [s.metric, s]));
  assert.equal(sm.life_years_min.value, 1e5); assert.equal(sm.life_years_min.capped, true, 'the years row is marked capped'); assert.equal(sm['life_years.Part'].capped, true);
  assert.equal(sm.life_shots_min.capped, true, 'the shots row is marked capped'); assert.equal(sm['life_shots.Part'].capped, true);
  const perYear = 1e5 / 5; assert.ok(Math.abs(sm.life_shots_min.value - sm.life_years_min.value * perYear) / sm.life_shots_min.value < 1e-6, `years and shots are the same capped life: ${sm.life_years_min.value} years, ${sm.life_shots_min.value} shots`);
  const f = flagOf(r, 'fatigue:Part'); assert.match(f.why, /over 100 000 years \(capped\)/); assert.match(f.why, /over 2e9 shots, capped/);
  const fld = r.fields.find((x) => x.name === 'fatigue_life_years:Part'); assert.deepEqual(fld.range, [0, 50], 'the colour scale runs to the draw cap, 10 x the target'); assert.match(fld.brief, /drawn up to 50 years \(capped\)/); assert.match(fld.note, /10 x the target/);
  // a life under the cap carries no mark
  const u = core.evaluateFatigue(synth({ sigPeak: 40 })), us = Object.fromEntries(u.summary.map((s) => [s.metric, s]));
  assert.ok(us.life_years_min.value < 1e5 && !us.life_years_min.capped && !us.life_shots_min.capped);
});

// ───────── maths
test('maths: the S-N law is monotone and inverts, Goodman is stricter than Gerber, a compressive mean is not corrected, Miner adds, the thermal block follows sigma = -E dAlpha dT', () => {
  const pts = [[1e3, 60], [1e5, 30], [1e7, 20]];
  let last = 0; for (const S of [70, 60, 45, 30, 25, 20, 15, 10]) { const N = core.snLife(pts, S); assert.ok(N > last, `lower amplitude, longer life (${S} MPa: ${N})`); assert.ok(Math.abs(core.snAmplitude(pts, N) - S) / S < 1e-9 || N >= 1e12); last = N; }
  assert.equal(core.snLife(pts, 0), Infinity); assert.equal(core.snLife(pts, Infinity), 0); assert.ok(core.snLife(pts, 1e-6) <= core.N_CAP);
  assert.ok(core.equivalentAmplitude(10, 20, 100, 'goodman') > core.equivalentAmplitude(10, 20, 100, 'gerber') && core.equivalentAmplitude(10, 20, 100, 'gerber') > 10);
  assert.equal(core.equivalentAmplitude(10, 0, 100), 10); assert.equal(core.equivalentAmplitude(10, -50, 100), 10); assert.equal(core.equivalentAmplitude(10, 100, 100), Infinity); assert.equal(core.equivalentAmplitude(0, 50, 100), 0);
  assert.ok(Math.abs(core.minerDamage([{ n: 3, N: 10 }, { n: 4, N: 10 }]) - 0.7) < 1e-12 && core.minerDamage([]) === 0 && core.minerDamage([{ n: 1, N: 0 }]) === core.D_CAP);
  const b = core.thermalStressBlock({ E_Tmin: 2000, E_Tmax: 2000, dAlpha: 48e-6, T0: 20, Tmin: -20, Tmax: 55, restraint: 1 });
  assert.ok(Math.abs(b.a - 3.6) < 1e-9 && b.s1 > 0 && b.s2 < 0, 'the part contracts onto the rail when cold (tension) and presses when hot');
  assert.ok(core.thermalStressBlock({ E_Tmin: 2000, E_Tmax: 2000, dAlpha: 48e-6, T0: 20, Tmin: -20, Tmax: 55, restraint: 1, Ycap: 2 }).a <= 2 + 1e-12, 'limited to yield');
});

// ───────── flags: severity from the margin, confidence from the data, data gaps, edge artefacts
test('flags: the exact A6 shape, severity from the life margin against the safety factor, a located worst point, a life field per body, the summary in life, shots and damage', () => {
  const r = core.evaluateFatigue(synth({ sigPeak: 40 }));
  for (const f of r.flags) validateFlag(f);
  const f = flagOf(r, 'fatigue:Part'); assert.ok(f); assert.equal(f.mechanism, 'fatigue'); assert.deepEqual(f.where, [0, 0, 0], 'the worst point is the first vertex, where the stress is highest');
  assert.equal(f.metric, 'fatigue_life_years'); assert.ok(f.value > 0 && f.limit === 5 && Math.abs(f.margin - f.value / f.limit) < 1e-9);
  const sev = (m) => core.severityFromMargin(m, 3); assert.equal(f.severity, sev(f.margin));
  const fld = r.fields.find((x) => x.name === 'fatigue_life_years:Part'); assert.ok(fld && fld.unit === 'years' && fld.kind === 'surface' && fld.data.length === 8 && fld.data[0] === Math.min(...fld.data), 'life is lowest where the stress is highest');
  const sm = Object.fromEntries(r.summary.map((s) => [s.metric, s])); for (const k of ['life_years_min', 'life_shots_min', 'damage_peak', 'life_years.Part', 'damage_recoil.Part', 'shot_scale_factor']) assert.ok(sm[k], k);
  assert.ok(Math.abs(sm.life_years_min.value - f.value) / f.value < 1e-5 && Math.abs(sm.life_shots_min.value - sm.life_years_min.value / 5 * 1e5) / sm.life_shots_min.value < 1e-5, 'years and shots are the same life');
  // thresholds: scale the stress until each severity appears, in order
  const sevAt = (s) => flagOf(core.evaluateFatigue(synth({ sigPeak: s })), 'fatigue:Part').severity;
  const seen = Array.from({ length: 60 }, (_, i) => 4 + i).map(sevAt); const order = ['info', 'low', 'medium', 'high']; assert.deepEqual(seen, seen.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'more stress, never a milder flag: ' + seen);
  assert.ok(['high', 'medium', 'low', 'info'].every((x) => seen.includes(x)), 'every severity is reachable: ' + [...new Set(seen)]);
  // linear scaling to the duty profile's g: half the g is the same as half the stress
  const a = core.evaluateFatigue(synth({ sigPeak: 40, gDuty: 250, gA3: 500 })).summary.find((s) => s.metric === 'life_shots_min').value, b = core.evaluateFatigue(synth({ sigPeak: 20 })).summary.find((s) => s.metric === 'life_shots_min').value;
  assert.ok(Math.abs(a - b) / b < 1e-6);
});
test('confidence: typical data caps it at low whatever the margin, datasheet data gives medium at most (the result is an estimate), an edge artefact lowers it one step and says to confirm with the Runner', () => {
  const typical = core.evaluateFatigue(synth({ quality: 'typical', sigPeak: 60 })), good = core.evaluateFatigue(synth({ quality: 'datasheet', sigPeak: 60 }));
  const ft = flagOf(typical, 'fatigue:Part'), fg = flagOf(good, 'fatigue:Part');
  assert.equal(ft.severity, 'high'); assert.equal(ft.confidence, 'low'); assert.equal(fg.severity, 'high'); assert.equal(fg.confidence, 'medium', 'estimate caps it at medium');
  assert.equal(gates(ft, 'estimate'), false, 'a high flag on typical data is advisory'); assert.equal(gates(fg, 'estimate'), true, 'a high flag on datasheet data gates');
  // edge artefact: Structural put the peak on a boundary voxel and the worst point is the peak
  const edge = core.evaluateFatigue(synth({ quality: 'datasheet', sigPeak: 60, onBoundary: 1 })), fe = flagOf(edge, 'fatigue:Part');
  assert.equal(fe.confidence, 'low'); assert.match(fe.why, /edge artefact/i); assert.match(fe.why, /Alloy Runner/); assert.ok(edge.warnings.some((w) => /edge artefact likely/.test(w)));
  assert.equal(gates(fe, 'estimate'), false, 'the lowered confidence makes the high flag advisory');
  // a worst point that is not the Structural peak is not an edge artefact: the peak elsewhere (a3Max far above this vertex's stress) leaves the confidence alone
  const far = flagOf(core.evaluateFatigue(synth({ quality: 'datasheet', sigPeak: 60, onBoundary: 1, a3Max: 600 })), 'fatigue:Part'); assert.equal(far.confidence, 'medium');
  // Structural said the peak is inside the material: no artefact
  assert.equal(flagOf(core.evaluateFatigue(synth({ quality: 'datasheet', sigPeak: 60, onBoundary: 0 })), 'fatigue:Part').confidence, 'medium');
  // the same results as scorecard rows: the gating rules of A6
  const rowsOf = (r) => flagRows({ flags: r.flags, validity: 'estimate' }, { ext: FAT, analysis: 'fatigue', label: 'Fatigue' });
  assert.ok(rowsOf(good).some((x) => x.severity === 'hard' && !x.pass), 'datasheet data: a high flag is a hard row'); assert.ok(rowsOf(typical).every((x) => x.severity === 'advisory' || x.pass), 'typical data: nothing gates');
  assert.ok(rowsOf(edge).every((x) => x.severity === 'advisory' || x.pass), 'an edge artefact: advisory');
});
test('data gaps: no duty, no Structural result, a Structural result that is not a recoil run, no fatigue data, no tensile strength, an assumed material, no wet or inter-layer data: each is a flag that says what is missing, never a default', () => {
  const gaps = (r) => r.flags.filter((f) => f.mechanism === 'data_gap'), ids = (r) => gaps(r).map((f) => f.id);
  let r = core.evaluateFatigue(synth({ duty: null })); assert.deepEqual(ids(r), ['gap:duty']); assert.equal(r.summary.length, 0); validateFlag(r.flags[0]); assert.equal(r.flags[0].value, null);
  r = core.evaluateFatigue(synth({ noStructural: true })); assert.ok(ids(r).includes('gap:structural-missing')); assert.equal(flagOf(r, 'fatigue:'), undefined, 'no stress, no fatigue flag');
  r = core.evaluateFatigue(synth({ preset: 'none' })); assert.ok(ids(r).includes('gap:structural-preset') && /recoil/.test(gaps(r)[0].fix.text)); // the drop preset is taken as the shot since the assumed defaults use it (below)
  r = core.evaluateFatigue(synth({ preset: 'drop' })); assert.ok(!ids(r).includes('gap:structural-preset'), 'a drop run is a shot load: the recoil block runs on it');
  r = core.evaluateFatigue(synth({ fatigue: null })); assert.ok(ids(r).includes('gap:fatigue:Part')); assert.equal(flagOf(r, 'fatigue:Part'), undefined, 'a body with no S-N data gets no made-up life');
  r = core.evaluateFatigue(synth({ tensile: null })); assert.ok(ids(r).includes('gap:tensile:Part'));
  r = core.evaluateFatigue(synth({ assumed: true })); assert.ok(ids(r).includes('gap:material:Part'));
  r = core.evaluateFatigue(synth({ humidity: 'conditioned' })); assert.ok(ids(r).includes('gap:wet:Part')); assert.equal(flagOf(r, 'fatigue:Part').confidence, 'low', 'a defaulted factor caps the confidence');
  r = core.evaluateFatigue(synth({ fatigue: { model: 'sn_points', R: -1, points: [[1e3, 30], [1e7, 10]] } })); assert.ok(ids(r).includes('gap:interlayer:Part')); assert.equal(flagOf(r, 'fatigue:Part').confidence, 'low');
  r = core.evaluateFatigue(synth({ yieldT: null })); assert.ok(ids(r).includes('gap:yieldT:Part'));
  for (const f of core.evaluateFatigue(synth({ fatigue: null, humidity: 'wet' })).flags) validateFlag(f);
});
test('moisture and thermal cycling: humidity moves a thermal-dominated flag (dry damage recomputed for every block), two overlapping joints do not add the same thermal cycles, the inter-layer knock-down on the thermal stress is a setting, and missing rail or assembly data is a gap', () => {
  const steel = packMaterial(allMaterials({}).get('steel-carbon'));
  const wet = { kind: 'factors', conditioned: { E: 0.7, strength: 0.5 }, wet: { E: 0.5, strength: 0.4 } };
  const mk = (over = {}, joints = null) => {
    const inp = synth({ noStructural: true, humidity: 'wet', wet, years: 5, ...over }); inp.setup.materialsById = { 'steel-carbon': steel };
    inp.setup.conditions.duty.temperature = { min_C: -40, max_C: 80, cycles_per_day: 1 };
    inp.setup.joints = joints || [newJoint({ id: 'A', name: 'A', where: [0, 0, 0], clamps: [{ body: 'Part', thickness_mm: 3 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }], tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.9, nut_factor: 0.2, assembly_C: 20 } })];
    return inp;
  };
  let r = core.evaluateFatigue(mk()); const f = flagOf(r, 'fatigue:Part'); assert.ok(f, 'a thermal-only fatigue flag'); const sm = Object.fromEntries(r.summary.map((x) => [x.metric, x.value]));
  assert.ok(sm['damage_thermal.Part'] > 0 && sm['damage_recoil.Part'] === 0, 'thermal dominates');
  const mo = flagOf(r, 'moisture:Part'); assert.ok(mo, 'the moisture flag appears when thermal cycling dominates'); validateFlag(mo);
  assert.equal(mo.metric, 'fatigue_life_ratio_duty_humidity_over_dry'); assert.ok(mo.value > 0 && mo.value < 1 && mo.limit === 1, 'wet life over dry life, below 1');
  assert.equal(flagOf(core.evaluateFatigue(mk({ humidity: 'dry' })), 'moisture:'), undefined);
  // two joints on the same region: the thermal damage is the larger block, not the sum
  const j2 = newJoint({ id: 'B', name: 'B', where: [0, 0, 0], clamps: [{ body: 'Part', thickness_mm: 3 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }], tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.9, nut_factor: 0.2, assembly_C: 20 } });
  const one = core.evaluateFatigue(mk()), two = core.evaluateFatigue(mk({}, [mk().setup.joints[0], j2])), dth = (x) => x.summary.find((s) => s.metric === 'damage_thermal.Part').value;
  assert.ok(Math.abs(dth(one) - dth(two)) < 1e-12 * Math.max(1, dth(one)), 'overlapping joints do not double count the thermal cycles');
  // the knock-down setting
  const off = mk(); off.project.ext[FAT] = { settings: { thermal_interlayer: 'off' } };
  assert.ok(dth(core.evaluateFatigue(off)) < dth(one), 'no inter-layer knock-down on the thermal stress: less damage'); assert.match(flagOf(one, 'joint:A:thermal-fatigue').why, /inter-layer factor/);
  // gaps instead of silent defaults
  const noAsm = mk(); delete noAsm.setup.joints[0].tightening.assembly_C; r = core.evaluateFatigue(noAsm); assert.ok(r.flags.some((x) => x.id.startsWith('gap:thermal-assembly:A') && x.mechanism === 'data_gap'));
  const noRail = mk(); noRail.setup.materialsById = {}; r = core.evaluateFatigue(noRail); assert.ok(r.flags.some((x) => x.id.startsWith('gap:thermal-rail:A')));
  // loads besides the recoil preset: a gap and a confidence of low
  const loaded = synth({ quality: 'datasheet' }); const base = core.evaluateFatigue(loaded); assert.notEqual(flagOf(base, 'fatigue:Part').confidence, 'low');
  loaded.setup.conditions.loads = [{ id: 'L1', kind: 'force', body: 'Part', face: '+z', vector_N: [0, 0, 5] }]; r = core.evaluateFatigue(loaded);
  assert.ok(r.flags.some((x) => x.id === 'gap:structural-extra-loads')); assert.equal(flagOf(r, 'fatigue:Part').confidence, 'low');
  const sw = synth({ quality: 'datasheet' }); sw.project.ext[STR].settings.self_weight = 'on'; assert.ok(core.evaluateFatigue(sw).flags.some((x) => x.id === 'gap:structural-extra-loads'));
});

test('rest state and mean stress: the amplitude is taken about the assembly mean (preload included); a vibration block from A6c adds damage; humidity moves a flag and says so', () => {
  const a = core.summaryMap(synth({ sigPeak: 40 })), b = core.summaryMap(synth({ sigPeak: 40, sigRest: 20 }));
  assert.ok(Math.abs(b.amplitude_equivalent.Part) < a.amplitude_equivalent.Part, 'a preload leaves a smaller swing');
  assert.ok(b.mean_stress.Part > a.mean_stress.Part, 'and a higher mean'); assert.ok(Math.abs(a.mean_stress.Part - 20) < 1e-9 && Math.abs(b.mean_stress.Part - 30) < 1e-9);
  const g = core.summaryMap(synth({ sigPeak: 40, fatigue: undefined })), v = core.summaryMap(synth({ sigPeak: 40, blocks: [{ id: 'v', cycles: 5e6, amplitude: { Part: new Array(8).fill(8) } }] }));
  assert.ok(v.damage_vibration.Part > 0 && v.damage.Part > g.damage.Part, 'an accepted block adds its damage');
  // humidity: a polyamide with wet factors, a margin near a threshold, the moisture flag appears when it moves the severity
  const wet = { kind: 'factors', conditioned: { E: 0.8, strength: 0.85 }, wet: { E: 0.65, strength: 0.75 } };
  let moved = null; for (const s of [10, 12, 14, 16, 18, 20, 22, 24, 26, 30]) { const r = core.evaluateFatigue(synth({ sigPeak: s, humidity: 'wet', wet })); if (flagOf(r, 'moisture:')) { moved = r; break; } }
  assert.ok(moved, 'a stress exists where humidity moves the severity'); const mf = flagOf(moved, 'moisture:Part'); validateFlag(mf); assert.equal(mf.mechanism, 'moisture'); assert.match(mf.why, /loses 25 %/);
  assert.ok(mf.fix.proposals[0].ops[0].op === 'set_body_material');
  const dry = core.summaryMap(synth({ sigPeak: 20, humidity: 'dry', wet })), wetS = core.summaryMap(synth({ sigPeak: 20, humidity: 'wet', wet })); assert.ok(wetS.life_years.Part < dry.life_years.Part, 'wet lives shorter');
});
test('fixes: geometric proposals are typed ops (a thicker wall on the enclosure feature, a rib), one applyOps call each, and a locked body refuses them; the settings change the answer', () => {
  const f = flagOf(core.evaluateFatigue(synth({ sigPeak: 60 })), 'fatigue:Part'), ids = f.fix.proposals.map((p) => p.id); assert.deepEqual(ids, ['wall', 'rib']);
  assert.match(f.fix.text, /fillet/); assert.match(f.fix.text, /no fillet operation/, 'the fillet is said to be missing, not faked');
  let P = migrate(emptyProject()); P.features = [{ id: 'f1', type: 'enclosure', name: 'Enclosure', body: 'Part', wall: '1.6', op: 'union', pos: ['0', '0', '0'], rot: ['0', '0', '0'] }]; P.bodies = { Part: {} };
  for (const p of f.fix.proposals) for (const o of p.ops) assert.ok(typeof o.op === 'string');
  const wall = f.fix.proposals.find((p) => p.id === 'wall'); const P2 = applyOps(P, wall.ops, { actor: 'user' }).project; assert.equal(P2.features[0].wall, '2.4');
  const rib = f.fix.proposals.find((p) => p.id === 'rib'); const P3 = applyOps(P, rib.ops, { actor: 'user' }).project; assert.equal(P3.features.length, 2); assert.equal(P3.features[1].body, 'Part');
  const locked = clone(P); locked.bodies.Part = { locked: true };
  assert.throws(() => applyOps(locked, rib.ops, { actor: 'user' }), /locked/); assert.throws(() => applyOps(locked, wall.ops, { actor: 'user' }), /locked/);
  // settings: Gerber is more lenient than Goodman, no restraint is no thermal stress
  const gdm = core.summaryMap(synth({ sigPeak: 60 })), ger = core.summaryMap({ ...synth({ sigPeak: 60 }), project: { features: [], ext: { [STR]: { settings: { preset: 'recoil' } }, [FAT]: { settings: { mean_stress: 'gerber' } } } } });
  assert.ok(ger.life_years.Part > gdm.life_years.Part, 'Gerber gives the longer life');
  assert.deepEqual(core.fatigueSettings({ project: { ext: { [FAT]: { settings: { mean_stress: 'x', thermal_restraint: 7 } } } } }), { mean_stress: 'goodman', thermal_restraint: 1, thermal_interlayer: 'on' });
});

// ───────── the whole chain through the real runner, Workers, the cache and the scorecard
function design({ material = 'petg', masses = true, extra = [], watts = 0, g = 3000 } = {}) {
  let P = applyOps(migrate(emptyProject()), [
    { op: 'add_feature', feature: { type: 'box', body: 'Shell', size: [40, 24, 16], anchor: 'bottom', pos: [0, 0, 0] } },
    { op: 'add_feature', feature: { type: 'box', body: 'Shell', op: 'cut', size: [34, 18, 11], anchor: 'bottom', pos: [0, 0, 3] } }]).project;
  P.pcb = { ...P.pcb, components: [{ name: 'board', kind: 'box', role: 'board', box: [-14, 14, -8, 8, 6, 7.6], ...(masses ? { mass_g: 6 } : {}) }, { name: 'mcu', kind: 'box', role: 'component', box: [-4, 4, -4, 4, 7.6, 9.6], ...(masses ? { mass_g: 4 } : {}) }] };
  const ops = [{ op: 'set_body_material', body: 'Shell', material }, { op: 'set_duty', duty: { ...makeDuty('handheld-light'), humidity: 'dry', shots: { per_day: 100, total: 182500, peak_g: g, pulse_ms: 2 } } },
    { op: 'set_condition', list: 'mounts', item: { id: 'm1', kind: 'fixed', body: 'Shell', face: '-x' } },
    { op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', preset: 'recoil', preset_g: 1000, preset_dir: '-z', h_mm: 1.2 } },
    { op: 'set_joint', joint: newJoint({ id: 'J1', name: 'clamp cross-bolt', where: [19, 0, 8], axis: '+x', clamps: [{ body: 'Shell', thickness_mm: 3 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }] }) },
    ...(watts ? [{ op: 'set_condition', list: 'heat', item: { id: 'h1', target: { pcb: 'mcu' }, power_W: watts } }, { op: 'ext_set', id: T3D, key: 'settings', value: { quality: 'draft', backend: 'cpu', mode: 'steady' } }] : []), ...extra];
  return applyOps(P, ops, { actor: 'user' }).project;
}
async function rig(P, packages = [STR, FAT]) {
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  const dirs = { [STR]: 'examples/ext/structural', [FAT]: 'examples/ext/fatigue', [T3D]: 'examples/ext/thermal-3d' };
  for (const id of packages) await registry.install(await packDir(dirs[id]));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: packages.map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) }; box.build = build(box.P, wasm);
  return { runner, box };
}
let chain = null;
const getChain = async () => { if (!chain) { const r = await rig(design({ watts: 1.5 }), [STR, FAT, T3D]); r.a3 = await r.runner.run(r.box.P, r.box.build, STR, 'structural', { timeoutMs: 300000 }); chain = r; } return chain; };

test('Structural: a PCB part with mass_g is a lumped mass on the faces it bears on (the applied force rises by m a), the parts without a mass carry none and the result says what changed; sigma_print is returned', async () => {
  const withM = await getChain(), noM = await rig(design({ masses: false }), [STR]);
  const a3n = await noM.runner.run(noM.box.P, noM.box.build, STR, 'structural', { timeoutMs: 300000 });
  const row = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
  const dF = row(withM.a3, 'applied_force') - row(a3n, 'applied_force');
  const bm = row(a3n, 'board_mass') || 0; // the unmassed design keeps the board's estimated weight (assumed densities); the massed one replaces it by the lumped masses, so nothing counts twice
  assert.equal(row(withM.a3, 'board_mass'), undefined, 'every part carries mass_g: no estimated board weight on top');
  assert.ok(Math.abs(dF - (0.010 - bm / 1000) * 9.80665 * 1000) / dF < 1e-3, `the applied force rises by (6 + 4 - ${bm}) g x 1000 g = ${dF} N`);
  assert.equal(row(withM.a3, 'lumped_mass'), 10); assert.equal(row(a3n, 'lumped_mass'), undefined, 'no mass, no row');
  assert.ok(withM.a3.warnings.some((w) => /2 of 2 carry a mass/.test(w)) && withM.a3.warnings.some((w) => /Lumped mass board: 6 g/.test(w)), 'the mass is stated');
  assert.ok(a3n.warnings.some((w) => /none has a mass|part\(s\) without mass_g.*assumed densities/.test(w)), 'without masses the result says so: the remedy, or the estimated board weight (assumed densities)');
  assert.ok(withM.a3.fields.some((f) => f.name === 'sigma_print:Shell'), 'the signed print-axis stress is returned for the fatigue analysis');
  assert.ok(row(withM.a3, 'max_displacement') > row(a3n, 'max_displacement'), 'the mass loads the shell');
  assert.equal(withM.a3.fields.some((f) => /rest/.test(f.name)), false, 'no preload, no rest-state fields');
});
test('Structural: with bolt preloads and a shot load, a second solve returns the rest state (the preloads alone), equal to a preload-only run', async () => {
  const pre = [{ axis: 'x', center: [0, 0, 8], radius_mm: 4, force_N: 600, body: 'Shell' }];
  const P = design({ extra: [{ op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', preset: 'recoil', preset_g: 1000, preset_dir: '-z', h_mm: 1.2, preloads: pre } }] });
  const both = await rig(P, [STR]), only = await rig(applyOps(P, [{ op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', preset: 'none', h_mm: 1.2, preloads: pre } }], { actor: 'user' }).project, [STR]);
  const a = await both.runner.run(both.box.P, both.box.build, STR, 'structural', { timeoutMs: 300000 }), b = await only.runner.run(only.box.P, only.box.build, STR, 'structural', { timeoutMs: 300000 });
  const row = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
  assert.ok(a.fields.some((f) => f.name === 'von_mises_rest:Shell') && a.fields.some((f) => f.name === 'sigma_print_rest:Shell'));
  assert.ok(row(b, 'max_von_mises') > 0 && Math.abs(row(a, 'rest_max_von_mises') - row(b, 'max_von_mises')) / row(b, 'max_von_mises') < 1e-3, `rest ${row(a, 'rest_max_von_mises')} against the preload-only run ${row(b, 'max_von_mises')}`);
  assert.ok(row(a, 'max_von_mises') > row(a, 'rest_max_von_mises') * 0.5);
  assert.equal(b.fields.some((f) => /rest/.test(f.name)), false, 'one load, one solve');
});
test('chain: Structural, then Fatigue through the real runner: valid flags, a life field per body, the upstream result in the inputs, the duty edit keeps the Structural result', async () => {
  const { runner, box, a3 } = await getChain();
  assert.equal(a3.validity, 'estimate');
  const r = await runner.run(box.P, box.build, FAT, 'fatigue', { timeoutMs: 120000 });
  assert.equal(r.validity, 'estimate'); assert.ok(r.flags.length >= 3); for (const f of r.flags) validateFlag(f);
  assert.ok(r.fields.find((f) => f.name === 'fatigue_life_years:Shell' && f.data.length === box.build.bodies.find((b) => b.name === 'Shell').mesh.pos.length / 3), 'one life value per vertex');
  assert.ok(r.flags.every((f) => f.confidence !== 'high') && r.flags.filter((f) => f.mechanism === 'fatigue').every((f) => f.confidence === 'low'), 'typical data: low confidence');
  const fl = flagOf(r, 'fatigue:Shell'); assert.ok(fl && fl.where.every(Number.isFinite)); assert.match(fl.why, /duty profile maximum|Thermal 3D/);
  assert.ok(r.summary.find((s) => s.metric === 'structural_acceleration_g').value === 1000 && r.summary.find((s) => s.metric === 'shot_scale_factor').value === 3);
  assert.ok(r.warnings.some((w) => /scales it to the duty profile's 3000 g/.test(w)) && r.warnings.some((w) => /No vibration block/.test(w)));
  const again = await runner.run(box.P, box.build, FAT, 'fatigue'); assert.equal(again.cached, true);
  // the duty profile is not an input of Structural: editing it keeps that result and renews this one
  const P2 = applyOps(box.P, [{ op: 'set_duty', duty: { ...box.P.analysis.conditions.duty, shots: { ...box.P.analysis.conditions.duty.shots, peak_g: 1500 } } }], { actor: 'user' }).project;
  assert.equal((await runner.run(P2, box.build, STR, 'structural')).cached, true, 'the Structural result survives a duty edit');
  const r2 = await runner.run(P2, box.build, FAT, 'fatigue'); assert.equal(r2.cached, false); assert.ok(r2.summary.find((s) => s.metric === 'life_years_min').value >= r.summary.find((s) => s.metric === 'life_years_min').value, 'half the g, a longer life');
  assert.equal(r2.summary.find((s) => s.metric === 'shot_scale_factor').value, 1.5);
});
test('chain: Fatigue without a Structural result says so (a data gap, not a number) and still evaluates the thermal cycling of the joint', async () => {
  const { runner, box } = await rig(design({ masses: false }), [STR, FAT]);
  const r = await runner.run(box.P, box.build, FAT, 'fatigue', { timeoutMs: 60000 });
  assert.ok(r.flags.some((f) => f.id === 'gap:structural-missing' && f.mechanism === 'data_gap'));
  assert.equal(flagOf(r, 'fatigue:Shell').metric, 'fatigue_life_years', 'the thermal block alone still gives the body a life'); assert.match(flagOf(r, 'fatigue:Shell').why, /thermal cycling 100 %/);
  assert.ok(r.flags.some((f) => f.id.startsWith('joint:J1:thermal-fatigue')));
});
test('thermal cycling: the joint on the rail gets a fatigue life, a preload change and a clamp-gap flag from the A6a joint model; a sleeve proposal is a typed op; a locked body refuses it', async () => {
  const { runner, box } = await getChain();
  const r = await runner.run(box.P, box.build, FAT, 'fatigue');
  const tf = flagOf(r, 'joint:J1:thermal-fatigue'), pc = flagOf(r, 'joint:J1:preload-change'), cg = flagOf(r, 'joint:J1:clamp-gap');
  for (const f of [tf, pc, cg]) { assert.ok(f, 'flag present'); assert.equal(f.mechanism, 'thermal_cycling'); validateFlag(f); assert.deepEqual(f.where, [19, 0, 8]); }
  assert.match(tf.why, /expansion difference/); assert.match(pc.why, /preload by up to/); assert.match(cg.why, /thermal preload drop/);
  assert.ok(pc.value >= 0 && pc.value < 1 && Math.abs(pc.limit - 0.75) < 1e-12, 'a quarter of the preload left is the floor');
  const sleeve = cg.fix.proposals.find((p) => p.id === 'sleeve'); assert.ok(sleeve, 'a sleeve is proposed');
  const P2 = applyOps(box.P, sleeve.ops, { actor: 'user' }).project; assert.equal(P2.joints[0].insert, 'metal_sleeve');
  const locked = clone(box.P); locked.bodies.Shell = { ...(locked.bodies.Shell || {}), locked: true };
  assert.throws(() => applyOps(locked, sleeve.ops, { actor: 'user' }), /locked/);
  const after = await runner.run(P2, box.build, FAT, 'fatigue'); assert.ok(flagOf(after, 'joint:J1:clamp-gap').margin >= cg.margin, 'a sleeve does not make the gap worse');
  // the restraint setting scales the thermal stress: a freely sliding part has none
  const P3 = applyOps(box.P, [{ op: 'ext_set', id: FAT, key: 'settings', value: { thermal_restraint: 0 } }], { actor: 'user' }).project;
  const free = await runner.run(P3, box.build, FAT, 'fatigue'); assert.ok(flagOf(free, 'joint:J1:thermal-fatigue').margin >= tf.margin);
  assert.equal(free.summary.find((s) => s.metric === 'damage_thermal.Shell').value, 0);
});
test('chain: with datasheet-quality data a high fatigue flag gates the scorecard and is a typed-op proposal; with typical data it is advisory; Thermal 3D gives the local temperature', async () => {
  const { runner, box } = await getChain();
  // the shipped data: PETG is typical, nothing gates
  const rows = await runner.rows(box.P, box.build, { run: false });
  assert.ok(rows.some((r) => r.id.startsWith(FAT)) && rows.every((r) => r.severity === 'advisory' || r.pass), 'typical data: advisory only');
  // a custom plastic with datasheet-quality fatigue data and a heavy duty: the flag is high and hard
  const m = clone(builtinMaterials().find((x) => x.id === 'petg')); m.id = 'petg-good'; m.name = 'PETG (test, datasheet quality)'; m.class = 'custom'; delete m.custom;
  for (const p of Object.values(m.properties)) if (p.quality !== 'n/a') { p.quality = 'datasheet'; p.sources = ['user']; }
  for (const k of ['cte', 'E_T', 'yield_T', 'fatigue']) { m.durability[k].quality = 'datasheet'; m.durability[k].sources = ['user']; } m.durability.fatigue.interlayer.quality = 'datasheet'; m.durability.fatigue.interlayer.sources = ['user'];
  m.durability.fatigue.points = [[1e3, 3], [1e7, 0.9]]; // a weak plastic, so the shell is overloaded
  const P = applyOps(box.P, [{ op: 'set_material', material: m }, { op: 'set_body_material', body: 'Shell', material: 'petg-good' }], { actor: 'user' }).project;
  const good = await rig(P, [STR, FAT, T3D]); await good.runner.run(good.box.P, good.box.build, STR, 'structural', { timeoutMs: 300000 });
  const a2 = await good.runner.run(good.box.P, good.box.build, T3D, 'thermal-3d', { timeoutMs: 300000 }); assert.ok(a2.fields.some((f) => f.name === 'surface_temperature:Shell'));
  const r = await good.runner.run(good.box.P, good.box.build, FAT, 'fatigue', { timeoutMs: 120000 });
  const f = flagOf(r, 'fatigue:Shell'); assert.equal(f.severity, 'high'); assert.ok(f.confidence === 'medium' || f.confidence === 'low');
  assert.ok(r.warnings.some((w) => /Thermal 3D surface temperature/.test(w) || /comes from the Thermal 3D/.test(w)), 'the local temperature source is stated: ' + r.warnings.filter((w) => /temperature/.test(w)).join(' | '));
  assert.match(f.why, /Thermal 3D surface temperature/);
  const srows = await good.runner.rows(good.box.P, good.box.build, { run: false }), mine = srows.find((x) => x.id === `${FAT}:fatigue:flag:fatigue:Shell`);
  assert.ok(mine && !mine.pass, 'the fatigue flag is on the scorecard');
  assert.equal(mine.severity, f.confidence !== 'low' ? 'hard' : 'advisory', `a high flag gates unless its confidence is low (confidence ${f.confidence})`);
  assert.ok(f.fix.proposals.length >= 1 && f.fix.proposals.every((p) => p.ops.every((o) => typeof o.op === 'string')));
});

// ───────── the worked example on the demo board (OCCT kernel, a real Strength run on it)
test('worked example: the demo board with part masses, PETG, the placeholder duty and the cap screws: no fatigue risk at 500 g, thermal flags, the Strength result survives a duty edit, and the same stress at 12 000 g is a high flag with low confidence', async () => {
  const S = createSession(makeOps(R, oc));
  let P = pcbEnclosureProject();
  assert.ok(P.pcb.components.every((c) => c.mass_g > 0), 'the invented demo parts carry masses');
  P = applyOps(P, [{ op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_body_material', body: 'Cap', material: 'petg' }, { op: 'set_duty', duty: makeDuty('handheld-light') },
    { op: 'set_joint', joint: newJoint({ id: 'CLAMP1', name: 'Clamp cross-bolt (assumed)', where: [-10, 0, 14], axis: '+z', clamps: [{ body: 'Shell', thickness_mm: 6 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }] }) },
    { op: 'set_condition', list: 'mounts', item: { id: 'rail', kind: 'fixed', body: 'Shell', face: '-y' } }, { op: 'set_condition', list: 'mounts', item: { id: 'railcap', kind: 'fixed', body: 'Cap', face: '-y' } },
    { op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', preset: 'recoil', preset_g: 500, preset_dir: '-x' } }], { actor: 'user' }).project;
  const B = await S.build(P), registry = new ExtRegistry({ store: memoryStore() }), box = { P: null, build: B };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async () => ({}) });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  for (const d of ['structural', 'fatigue']) await registry.install(await packDir('examples/ext/' + d));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: [STR, FAT].map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) };
  const a3 = await runner.run(box.P, B, STR, 'structural', { timeoutMs: 600000 }), row = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
  assert.equal(row(a3, 'lumped_mass'), 17); assert.ok(a3.warnings.some((w) => /5 of 5 carry a mass/.test(w)));
  const r = await runner.run(box.P, B, FAT, 'fatigue', { timeoutMs: 300000 });
  for (const f of r.flags) validateFlag(f);
  const fat = r.flags.filter((f) => f.mechanism === 'fatigue'); assert.deepEqual(fat.map((f) => f.body).sort(), ['Cap', 'Shell']); assert.ok(fat.every((f) => f.severity === 'info' && f.confidence === 'low'), 'no fatigue risk at the placeholder duty, and typical data is low confidence');
  assert.deepEqual([...new Set(r.flags.filter((f) => f.id.startsWith('joint:')).map((f) => f.id.split(':')[1]))].sort(), ['CAP1', 'CAP2', 'CLAMP1']);
  assert.ok(r.flags.some((f) => f.id === 'gap:wet:Shell' && f.mechanism === 'data_gap'), 'no wet/dry data for PETG is a gap, not a default');
  assert.ok(r.flags.every((f) => f.confidence === 'low'), 'every flag on the shipped data is low confidence');
  const heavy = applyOps(box.P, [{ op: 'set_duty', duty: { ...box.P.analysis.conditions.duty, shots: { ...box.P.analysis.conditions.duty.shots, peak_g: 12000 } } }], { actor: 'user' }).project;
  assert.equal((await runner.run(heavy, B, STR, 'structural')).cached, true, 'the Strength result survives a duty edit');
  const h = await runner.run(heavy, B, FAT, 'fatigue'); const fs_ = flagOf(h, 'fatigue:Shell');
  assert.equal(fs_.severity, 'high'); assert.equal(fs_.confidence, 'low'); assert.ok(gates(fs_, 'estimate') === false, 'high but low confidence: advisory');
  assert.ok(fs_.fix.proposals.some((p) => p.id === 'wall') && fs_.fix.proposals.some((p) => p.id === 'rib'));
  const walled = applyOps(P, fs_.fix.proposals.find((p) => p.id === 'wall').ops, { actor: 'user' }).project; assert.equal(walled.features.find((f) => f.type === 'enclosure').wall, '2.4');
});
