// Headless tests for A6c (docs/EXTENSIONS_SPEC.md 4A): modes and random vibration on the A3 voxel stiffness.
// The numbers with tolerances are in analysis-validation/cases/durability-a6c.json (npm run test:analysis).
// This file covers: the package and its bundle, the maths (Miles, Steinberg three bands, Rice, PSD), the eigen solver (ordering, M-orthonormality,
// rigid-body modes, cancel), the flags (shape, severity, confidence, data gaps, loose part, resonance near an excitation), the damage handed to Fatigue
// (A6b) through the vibration-block interface, the fixes as typed ops with locks, the Worker run with progress and cancel, and the demo board.
// GPU against CPU needs WebGPU: it is in test_ui_modal.mjs (Playwright, software WebGPU).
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
import { makeDuty } from '../packages/core/src/analysis/durability.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { validateFlag, gates, severityFromMargin as hostSev, confidenceOf as hostConf } from './src/analysis/risk.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';

const MOD = 'xyz.mdhv.modal', STR = 'xyz.mdhv.structural', FAT = 'xyz.mdhv.fatigue';
let wasm, oc; const HOSTS = [];
before(async () => { wasm = await Module(); wasm.setup(); oc = await initOC(); R.setOC(oc); });
after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const core = {}; new Function('__core', fs.readFileSync('examples/ext/modal/main.js', 'utf8'))(core);
const clone = (v) => JSON.parse(JSON.stringify(v));
const ctx = (signal) => ({ progress() {}, signal: signal || new AbortController().signal });

// ───────── a steel cantilever bar and a PETG cantilever (the same helper as the validation cases) ─────────
const steel = { id: 't-steel', name: 'Test steel', class: 'custom', notes: 'test', properties: Object.fromEntries(Object.entries({ k: 1, rho: 7800, cp: 500, emissivity: 0.9, E: 2e11, nu: 0.3, yield_strength: 2.5e8, tensile_strength: 4e8, interlayer_factor: 1 }).map(([k, v]) => [k, { value: v, quality: 'measured', sources: ['t'] }])) };
function bar({ settings = {}, duty = undefined, pcb = null, free = false, material = 'steel', size = [150, 12, 6] } = {}) {
  const ops = [{ op: 'add_feature', feature: { type: 'box', body: 'Beam', size, anchor: 'min', pos: [0, 0, 0] } }];
  if (material === 'steel') ops.push({ op: 'set_material', material: steel }, { op: 'set_body_material', body: 'Beam', material: 't-steel' }); else ops.push({ op: 'set_body_material', body: 'Beam', material });
  if (!free) ops.push({ op: 'set_condition', list: 'mounts', item: { id: 'wall', kind: 'fixed', body: 'Beam', face: '-x' } });
  if (duty) ops.push({ op: 'set_duty', duty });
  let P = applyOps(migrate(emptyProject()), ops, { actor: 'user' }).project;
  if (pcb) P.pcb = { ...P.pcb, components: pcb };
  P.ext = { [MOD]: { settings: { backend: 'cpu', h_mm: 2, modes: 4, ...(free ? { supports: 'free' } : {}), ...settings } } };
  return P;
}
const inputOf = (P) => { const B = build(P, wasm); try { return prepareInput(P, B); } finally { B.dispose(); } };
const dutyWith = (vib, extra = {}) => ({ ...makeDuty('handheld-light'), placeholder: false, ...extra, vibration: { preset: 'case', ...vib } });
// energy only between 200 and 240 Hz (the first bending mode of the steel bar is at about 218 Hz)
const NARROW = [[100, 1e-4], [200, 0.05], [240, 0.05], [400, 1e-4]];
const row = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
const flagOf = (r, pre) => r.flags.find((f) => f.id.startsWith(pre));

// ───────── the package ─────────
test('package: the manifest is an extension (compute.gpu), the bundle is fresh, the settings are declared, nothing in it reaches the network', () => {
  const man = JSON.parse(fs.readFileSync('examples/ext/modal/alloy-extension.json', 'utf8'));
  assert.equal(man.id, MOD); assert.deepEqual([...man.permissions].sort(), ['agent.tools', 'compute.gpu', 'doc.read', 'geometry.read', 'storage']);
  const a = man.contributes.analyses[0]; assert.ok(a.flags && a.validity === 'estimate' && !a.upstream, 'modal takes no upstream result: it builds its own voxel model');
  const keys = a.settings.map((s) => s.key); for (const k of ['quality', 'backend', 'modes', 'q_factor', 'q_source', 'vib_axis', 'psd_share_limit', 'band', 'supports']) assert.ok(keys.includes(k), k);
  assert.ok(a.settings.every((s) => s.tip && s.tip.length > 10), 'every setting has its copy behind an i tip');
  assert.doesNotThrow(() => execFileSync('node', ['tools/bundle-ext.mjs', '--check'], { stdio: 'pipe' }), 'examples/ext/modal/main.js is stale: run npm run build:ext');
  const src = fs.readFileSync('examples/ext/modal/main.js', 'utf8'); assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts/.test(src), 'no network calls');
  const fat = JSON.parse(fs.readFileSync('examples/ext/fatigue/alloy-extension.json', 'utf8')); assert.ok(fat.contributes.analyses[0].upstream.includes(`${MOD}/modal`), 'Fatigue lists Modes and vibration as an upstream');
});

test('settings: parsed with bounds, Q defaults to 10 and is labelled assumed', () => {
  const d = core.parseModalSettings({}); assert.equal(d.settings.q_factor, 10); assert.equal(d.settings.q_source, 'assumed'); assert.equal(d.settings.supports, 'clamped'); assert.equal(d.settings.modes, 6);
  const bad = core.parseModalSettings({ q_factor: 5000, modes: 99, supports: 'x' }); assert.ok(bad.warnings.length >= 2); assert.equal(bad.settings.q_factor, 10);
  assert.equal(core.DEFAULT_Q, 10);
});

// ───────── maths ─────────
test('maths: Miles, the Steinberg bands, the Rice rate, the PSD integral and the severity rule', () => {
  assert.ok(Math.abs(core.milesGrms(100, 10, 0.04) - Math.sqrt(Math.PI / 2 * 100 * 10 * 0.04)) < 1e-12);
  assert.ok(Math.abs(core.milesGrms(200, 10, 0.04) / core.milesGrms(50, 10, 0.04) - 2) < 1e-12, 'rms grows as the square root of f');
  const tb = core.threeBand(5, 200, 3600); assert.deepEqual(tb.map((b) => b.k), [1, 2, 3]); assert.deepEqual(tb.map((b) => b.sigma), [5, 10, 15]);
  assert.ok(Math.abs(tb.reduce((a, b) => a + b.fraction, 0) - 0.9973) < 1e-9, 'the three fractions add up to 99.73 %: the time beyond 3 sigma is not counted');
  assert.ok(Math.abs(tb[0].cycles - 200 * 3600 * 0.683) < 1e-6 && Math.abs(tb[2].cycles - 200 * 3600 * 0.0433) < 1e-6);
  assert.ok(Math.abs(core.riceRate([3, 4], [100, 200]) - Math.sqrt((9 * 1e4 + 16 * 4e4) / 25)) < 1e-9, 'the rms-weighted frequency of the modal stresses');
  assert.equal(core.riceRate([], []), 0);
  assert.ok(Math.abs(core.psdArea([[10, 0.01], [110, 0.01]], 10, 110) - 1) < 1e-9, 'flat 0.01 g2/Hz over 100 Hz is 1 g2');
  assert.equal(core.psdAt([[10, 1], [100, 1]], 5), 0, 'outside the table there is no energy');
  assert.ok(Math.abs(core.psdAt([[10, 0.01], [1000, 1]], 100) - 0.1) < 1e-9, 'straight between points on log-log axes');
  assert.deepEqual([0.5, 2, 5, 12].map((m) => core.severityOf(m, 3)), ['high', 'medium', 'low', 'info']);
});

test('rules: the package copies of severity and confidence equal the host rules in src/analysis/risk.js for every margin, safety factor, validity and data quality', () => {
  for (const sf of [2, 3, 5]) for (const m of [0, 0.5, 0.999, 1, 1.5, 2.9, 3, 4.9, 5, 9.9, 10, 1000, NaN]) assert.equal(core.severityOf(m, sf), hostSev(m, sf), `${m}/${sf}`);
  for (const v of ['estimate', 'validated', 'experimental']) for (const qs of [[], ['typical'], ['estimate'], ['handbook'], ['datasheet'], ['measured'], ['measured', 'typical'], ['datasheet', 'handbook'], ['measured', 'estimate'], ['n/a', 'measured']]) assert.equal(core.confidenceFor(v, qs), hostConf(v, qs), `${v} ${qs}`);
});

// ───────── the eigen solver ─────────
test('eigen solver: LOBPCG against a dense solve (ordering, M-orthonormal vectors), a null space, and cancel', async () => {
  const n = 40, mass = Float64Array.from({ length: n }, (_, i) => 1 + (i % 3) * 0.5), inv = new Float64Array(n).fill(1);
  // a chain of springs (free at both ends: one zero mode), K x
  const K = (x) => { const y = new Float64Array(n); for (let i = 0; i < n - 1; i++) { const d = x[i] - x[i + 1]; y[i] += d; y[i + 1] -= d; } return y; };
  const dense = new Float64Array(n * n); const e = new Float64Array(n);
  for (let j = 0; j < n; j++) { e.fill(0); e[j] = 1; const y = K(e); for (let i = 0; i < n; i++) dense[i * n + j] = y[i] / Math.sqrt(mass[i] * mass[j]); }
  const ref = core.denseSymEig(dense, n).values;
  const r = core.runLobpcgSync(core.lobpcgSteps({ n, mass, inv, nev: 4, block: 7, tol: 1e-6, maxIter: 4000, seed: 3 }), K);
  assert.equal(r.converged, true); for (let i = 0; i < 4; i++) assert.ok(Math.abs(r.values[i] - ref[i]) <= 1e-5 * Math.max(1e-3, ref[i]) + 1e-6, `value ${i}: ${r.values[i]} against ${ref[i]}`);
  for (let i = 1; i < 4; i++) assert.ok(r.values[i] >= r.values[i - 1], 'ascending');
  assert.ok(r.values[0] < 1e-6, 'the free chain has a zero mode (a rigid-body mode)');
  for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) { let d = 0; for (let k = 0; k < n; k++) d += mass[k] * r.vectors[i][k] * r.vectors[j][k]; assert.ok(Math.abs(d - (i === j ? 1 : 0)) < 1e-6, `M-orthonormal ${i},${j}: ${d}`); }
  // cancel: an already aborted signal stops the async driver at the first step
  const ac = new AbortController(); ac.abort();
  await assert.rejects(core.runLobpcgAsync(core.lobpcgSteps({ n, mass, inv, nev: 2, block: 4, maxIter: 800, seed: 1 }), async (x) => K(x), { signal: ac.signal }), /cancel/);
  let steps = 0; const ac2 = new AbortController();
  await assert.rejects(core.runLobpcgAsync(core.lobpcgSteps({ n, mass, inv, nev: 2, block: 4, tol: 1e-14, maxIter: 800, seed: 1 }), async (x) => K(x), { signal: ac2.signal, onStep: () => { if (++steps === 5) ac2.abort(); } }), /cancel/);
  assert.ok(steps <= 6, `cancelled within a step of the abort (${steps})`);
});

test('modes: a steel cantilever at a coarse grid: ordered, the second mode is the wide bending mode at twice the first, effective masses add up; free-free has six rigid modes', () => {
  const input = inputOf(bar({ settings: { h_mm: 3, modes: 4 } })), p = core.modalProbe(input);
  assert.deepEqual(p.f.slice().sort((a, b) => a - b), p.f, 'ascending'); assert.ok(Math.abs(p.f[1] / p.f[0] - 2) < 0.06, `f2/f1 = ${p.f[1] / p.f[0]}`);
  assert.ok(p.f[0] > 200 && p.f[0] < 235, `first bending mode of the 150 x 12 x 6 mm steel bar about 218 Hz: ${p.f[0]}`);
  assert.ok(p.eff[0][2] > 0.55 && p.eff[0][2] < 0.68 && p.eff[0][0] < 0.01, 'the first mode moves 61 % of the mass along z only');
  assert.ok(p.eff.every((e) => e.every((v) => v >= -1e-12 && v <= 1.0001)), 'effective mass fractions are fractions');
  const ff = core.modalProbe(inputOf(bar({ free: true, settings: { h_mm: 4, modes: 8 } })));
  assert.equal(ff.nRigid, 6); assert.ok(ff.rigidMaxOverElastic < 0.01, `rigid modes near zero relative to the first elastic: ${ff.rigidMaxOverElastic}`);
  assert.ok(ff.effSumFirst6.every((s) => Math.abs(s - 1) < 0.01), `the six rigid modes carry all the mass in each direction: ${ff.effSumFirst6}`);
});

// ───────── the run: flags, severity, confidence, data gaps, blocks ─────────
let flagRun = null;
const getFlagRun = async () => {
  if (!flagRun) { const input = inputOf(bar({ duty: dutyWith({ psd: NARROW, hours: 2, excitation_hz: [230] }), settings: { modes: 2 } })); flagRun = { input, r: await core.runModal(input, ctx()) }; }
  return flagRun;
};

test('flags: the exact A6 shape, resonance from a PSD band and from a stated excitation, severity from the margin, located, Q and the preset labelled as assumptions, confidence capped low', async () => {
  const { r } = await getFlagRun();
  assert.equal(r.validity, 'estimate'); assert.ok(r.flags.length >= 3);
  for (const f of r.flags) {
    validateFlag(f); assert.deepEqual(Object.keys(f).sort(), ['body', 'confidence', 'fix', 'id', 'limit', 'margin', 'mechanism', 'metric', 'severity', 'value', 'where', 'why'].sort());
    assert.equal(f.where.length, 3); assert.ok(f.where.every(Number.isFinite), 'located'); assert.equal(f.severity, core.severityOf(f.margin, 3), `severity follows the margin for ${f.id}`);
    assert.ok(['low', 'medium', 'high'].includes(f.confidence)); assert.equal(f.confidence, 'low', 'Q is assumed and the duty profile is a preset: confidence capped low');
  }
  const psd = flagOf(r, 'resonance:mode1:psd'), exc = flagOf(r, 'resonance:mode1:exc230');
  assert.equal(psd.mechanism, 'resonance'); assert.equal(psd.metric, 'psd_band_share'); assert.equal(psd.severity, 'high'); assert.ok(psd.value > psd.limit && psd.margin < 1);
  assert.equal(exc.metric, 'frequency_separation'); assert.equal(exc.limit, 0.15); assert.ok(exc.value < 0.15 && exc.severity === 'high', 'within 15 % of the stated excitation');
  assert.ok(flagOf(r, 'resonance:sigma3:Beam'), 'the 3 sigma stress margin is a flag too');
  assert.ok(r.warnings.some((w) => /Q = 10 is an assumption/.test(w)), 'Q is said to be an assumption'); assert.ok(r.warnings.some((w) => /placeholder/.test(w)), 'the spectrum is said to be a placeholder');
  assert.equal(gates(psd, 'estimate'), false, 'a high flag with low confidence is advisory: it does not gate the scorecard');
  assert.equal(gates({ ...psd, confidence: 'medium' }, 'estimate'), true, 'the same flag with better data (medium confidence) would gate: the rule is the A6a one, unchanged');
});

test('a mode outside the PSD or off the excitation is not flagged, and a stated Q (measured) is not called an assumption', async () => {
  const input = inputOf(bar({ duty: dutyWith({ psd: [[600, 0.05], [900, 0.05]], hours: 1, excitation_hz: [900] }), settings: { modes: 1, q_factor: 25, q_source: 'measured' } }));
  const r = await core.runModal(input, ctx());
  assert.equal(r.flags.filter((f) => f.mechanism === 'resonance').length, 0, 'the first mode (218 Hz) is far from both'); assert.ok(!r.warnings.some((w) => /Q = 25 is an assumption/.test(w)));
  assert.ok(r.warnings.some((w) => /No mode lies where the vibration spectrum has energy/.test(w))); assert.equal(r.blocks.length, 0); assert.equal(row(r, 'q_factor'), 25);
});

test('data gaps: no duty, no PSD, no exposure hours, parts without mass or stiffness class are data_gap flags, never a silent default; the frequencies are still reported', async () => {
  const none = await core.runModal(inputOf(bar({ settings: { modes: 1 } })), ctx());
  const g = none.flags.find((f) => f.id === 'gap:duty'); assert.ok(g && g.mechanism === 'data_gap'); validateFlag(g); assert.ok(row(none, 'lowest_frequency') > 100); assert.equal(none.blocks.length, 0);
  const noPsd = await core.runModal(inputOf(bar({ duty: dutyWith({ psd: [], hours: 3 }), settings: { modes: 1 } })), ctx()); assert.ok(noPsd.flags.some((f) => f.id === 'gap:psd'));
  const noHours = await core.runModal(inputOf(bar({ duty: dutyWith({ psd: NARROW, hours: 0 }), settings: { modes: 1 } })), ctx()); assert.ok(noHours.flags.some((f) => f.id === 'gap:vibration-hours')); assert.equal(noHours.blocks.length, 0, 'no hours: no cycles to count');
  assert.ok(noHours.flags.some((f) => f.mechanism === 'resonance'), 'the resonance does not depend on the hours');
  const parts = await core.runModal(inputOf(bar({ settings: { modes: 1 }, pcb: [{ name: 'led', kind: 'box', role: 'component', box: [100, 104, 3, 7, 6, 8] }, { name: 'cap', kind: 'box', role: 'component', box: [60, 64, 3, 7, 6, 8], mass_g: 2 }] })), ctx());
  assert.ok(parts.flags.some((f) => f.id === 'gap:component-mass' && /led/.test(f.why))); assert.ok(parts.flags.some((f) => f.id === 'gap:stiffness-class' && /cap/.test(f.why)));
});

test('blocks: three Steinberg bands in the ratio 68.3 : 27.1 : 4.33 at the Rice rate, the 1 sigma field is the rms stress, and the summary states 1 and 3 sigma', async () => {
  const { r } = await getFlagRun(); assert.deepEqual(r.blocks.map((b) => b.scale), [1, 2, 3]);
  const n = r.blocks.map((b) => b.cycles), f0 = row(r, 'rice_frequency'), hours = row(r, 'vibration_hours'), all = f0 * hours * 3600;
  assert.ok(Math.abs(n[0] / all - 0.683) < 1e-3 && Math.abs(n[1] / all - 0.271) < 1e-3 && Math.abs(n[2] / all - 0.0433) < 1e-3, `${n.join(' ')} of ${all}: 68.3 %, 27.1 %, 4.33 % of the cycles at the Rice rate x exposure`);
  assert.ok(r.blocks.every((b) => b.field === 'vibration_stress_1sigma' && b.id.startsWith('vibration-')));
  assert.ok(Math.abs(row(r, 'sigma_vm_3_peak') / row(r, 'sigma_vm_1_peak') - 3) < 1e-3);
  const f = r.fields.find((x) => x.name === 'vibration_stress_1sigma:Beam'); assert.ok(f && f.unit === 'MPa' && f.kind === 'surface' && f.label && f.note); assert.ok(Math.max(...f.data) > 0);
  const ms = r.fields.filter((x) => x.name.startsWith('mode_shape_')); assert.equal(ms.length, 2); assert.ok(ms.every((x) => x.unit === '' && Math.max(...x.data) <= 1.0001 && Math.max(...x.data) > 0.9), 'one colour scale: relative displacement 0 to 1');
  assert.deepEqual(r.modes.map((m) => m.index), [1, 2]); assert.ok(r.modes.every((m) => m.frequency_hz > 0 && m.eff_mass && m.field));
});

test('loose part: a part whose cradle mode comes before 3 times the first mode of the structure is a flag, with the cradle thickness as a typed op; a locked part refuses it', async () => {
  const comp = { name: 'cell', kind: 'box', role: 'component', box: [141, 143, 5, 9, 6, 12], mass_g: 40, stiffness: 'flexible', cradle: { t: 1.2 } };
  const P = bar({ duty: dutyWith({ psd: NARROW, hours: 1 }), settings: { modes: 3 }, pcb: [comp] }), r = await core.runModal(inputOf(P), ctx());
  const f = flagOf(r, 'loose-part:cell'); assert.ok(f, r.flags.map((x) => x.id).join(' ')); validateFlag(f); assert.equal(f.metric, 'cradle_frequency_ratio'); assert.equal(f.limit, 1); assert.equal(f.severity, core.severityOf(f.margin, 3)); assert.ok(f.margin < 3);
  assert.ok(r.modes.some((m) => m.part === 'cell'), 'the cradle mode is named in the mode list'); assert.ok(f.where.every(Number.isFinite));
  assert.match(f.fix.text, /placeholder/); assert.match(f.fix.text, /No operation adds a stop/, 'the missing stop operation is said, not faked');
  assert.deepEqual(f.fix.proposals.map((p) => p.id), ['cradle']);
  const base = applyOps(migrate(emptyProject()), [], { actor: 'user' }).project; base.pcb = { ...base.pcb, components: [comp] };
  const ops = f.fix.proposals[0].ops, P2 = applyOps(base, ops, { actor: 'user' }).project; assert.equal(P2.pcb.components[0].cradle.t, 2);
  const locked = clone(base); locked.pcb.components[0].locked = true; assert.throws(() => applyOps(locked, ops, { actor: 'user' }), /locked/);
  const noCradle = await core.runModal(inputOf(bar({ duty: dutyWith({ psd: NARROW, hours: 1 }), settings: { modes: 3 }, pcb: [{ ...comp, cradle: undefined }] })), ctx());
  assert.deepEqual(flagOf(noCradle, 'loose-part:cell').fix.proposals, [], 'no cradle in the document: nothing to propose, and the text says so'); assert.match(flagOf(noCradle, 'loose-part:cell').fix.text, /no cradle in the document/);
});

test('fixes: a rib and a thicker wall are typed ops, one applyOps call each, and a locked body refuses them', async () => {
  const { r } = await getFlagRun(); const f = flagOf(r, 'resonance:mode1:psd'); assert.deepEqual(f.fix.proposals.map((p) => p.id), ['rib']);
  let P = applyOps(migrate(emptyProject()), [{ op: 'add_feature', feature: { type: 'box', body: 'Beam', size: [150, 12, 6], anchor: 'min', pos: [0, 0, 0] } }], { actor: 'user' }).project;
  const P2 = applyOps(P, f.fix.proposals[0].ops, { actor: 'user' }).project; assert.equal(P2.features.length, 2); assert.equal(P2.features[1].body, 'Beam');
  const locked = clone(P); locked.bodies = { ...(locked.bodies || {}), Beam: { locked: true } }; assert.throws(() => applyOps(locked, f.fix.proposals[0].ops, { actor: 'user' }), /locked/);
  const enc = applyOps(migrate(emptyProject()), [{ op: 'add_feature', feature: { type: 'enclosure', body: 'Shell', wall: '1.6', name: 'Enclosure' } }], { actor: 'user' }).project;
  assert.ok(enc.features.length === 1);
});

// ───────── the chain through the real runner and Workers (A6b damage) ─────────
async function rig(P, packages) {
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  const dirs = { [STR]: 'examples/ext/structural', [FAT]: 'examples/ext/fatigue', [MOD]: 'examples/ext/modal' };
  for (const id of packages) await registry.install(await packDir(dirs[id]));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: packages.map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) }; box.build = build(box.P, wasm);
  return { runner, box };
}
const petgBar = () => bar({ material: 'petg', size: [60, 10, 3], duty: dutyWith({ psd: [[100, 1e-4], [150, 0.05], [190, 0.05], [300, 1e-4]], hours: 20 }), settings: { modes: 2, h_mm: 1 } });

test('chain: Modes and vibration, then Fatigue through the real runner and Workers: the three blocks add vibration damage to the Palmgren-Miner sum; without the modal result there is none', async () => {
  const s = await rig(petgBar(), [MOD, FAT]);
  const fat0 = await s.runner.run(s.box.P, s.box.build, FAT, 'fatigue', { timeoutMs: 300000 });
  assert.ok(fat0.warnings.some((w) => /No vibration block/.test(w))); assert.ok(!(fat0.summary.find((x) => x.metric === 'damage_vibration.Beam') || { value: 0 }).value, 'no modal result: no vibration damage');
  const progress = []; const m = await s.runner.run(s.box.P, s.box.build, MOD, 'modal', { timeoutMs: 300000, onProgress: (p) => progress.push(p) });
  assert.equal(m.validity, 'estimate'); assert.ok(progress.length > 3 && progress[progress.length - 1] >= progress[0], 'progress is reported'); assert.equal(m.blocks.length, 3);
  assert.deepEqual(m.blocks.map((b) => b.scale), [1, 2, 3]); assert.ok(m.blocks.every((b) => b.field === 'vibration_stress_1sigma' && b.cycles > 0), 'the result carries the three bands; the runner scales the 1 sigma field into the amplitude when Fatigue asks');
  const fat = await s.runner.run(s.box.P, s.box.build, FAT, 'fatigue', { timeoutMs: 300000 });
  const dv = (fat.summary.find((x) => x.metric === 'damage_vibration.Beam') || {}).value; assert.ok(dv > 0, `vibration damage in the sum: ${dv}`);
  assert.ok(!fat.warnings.some((w) => /No vibration block/.test(w))); for (const f of fat.flags) validateFlag(f);
  const ff = fat.flags.find((f) => f.id === 'fatigue:Beam'); assert.ok(ff && /vibration/.test(ff.why), 'the fatigue flag names vibration as a contributor: ' + (ff && ff.why));
}, { timeout: 600000 });

test('cancel: aborting a run through the real runner stops the Worker quickly and the next run works', async () => {
  const s = await rig(bar({ settings: { h_mm: 1, modes: 6 } }), [MOD]);
  const ac = new AbortController(), t0 = Date.now(); let n = 0;
  await assert.rejects(s.runner.run(s.box.P, s.box.build, MOD, 'modal', { signal: ac.signal, force: true, onProgress: () => { if (++n === 3) ac.abort(); } }), (e) => e.code === 'E_CANCELLED' || /cancel/i.test(e.message));
  assert.ok(Date.now() - t0 < 30000, `cancelled after ${Date.now() - t0} ms`);
  s.box.P = applyOps(s.box.P, [{ op: 'ext_set', id: MOD, key: 'settings', value: { backend: 'cpu', h_mm: 4, modes: 2 } }], { actor: 'user' }).project;
  const r = await s.runner.run(s.box.P, s.box.build, MOD, 'modal'); assert.equal(r.validity, 'estimate'); assert.ok(row(r, 'lowest_frequency') > 0);
}, { timeout: 300000 });

// ───────── the demo board ─────────
// The template now seeds the ASSUMED board-flat gravity (-y, defaults.js), so the parts bear on the floor of the shell and the first mode is 3.55 kHz (it was 4.41 kHz with gravity -z): the stated excitation moves to 3.6 kHz, and the battery's rattle on its cradle (a real, medium loose-part flag) is not a spectrum resonance.
test('worked example: the demo board (invented parts, PETG, placeholder duty) on the CPU: modes, no resonance at the placeholder spectrum, and a stated 3.6 kHz excitation is a high flag with typed-op fixes', async () => {
  const S = createSession(makeOps(R, oc));
  let P = pcbEnclosureProject(); assert.ok(P.pcb.components.every((c) => c.stiffness), 'the invented demo parts carry a stiffness class');
  const d = makeDuty('handheld-light'); d.vibration.excitation_hz = [3600];
  P = applyOps(P, [{ op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_body_material', body: 'Cap', material: 'petg' }, { op: 'set_duty', duty: d },
    { op: 'set_condition', list: 'mounts', item: { id: 'rail', kind: 'fixed', body: 'Shell', face: '-y' } },
    { op: 'ext_set', id: MOD, key: 'settings', value: { quality: 'draft', backend: 'cpu' } }], { actor: 'user' }).project;
  const B = await S.build(P), registry = new ExtRegistry({ store: memoryStore() }), box = { P: null, build: B };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async () => ({}) });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host); await registry.install(await packDir('examples/ext/modal'));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: [{ id: MOD, enabled: true, name: MOD, version: '0.1.0' }] };
  const r = await runner.run(box.P, B, MOD, 'modal', { timeoutMs: 600000 });
  for (const f of r.flags) validateFlag(f);
  assert.equal(row(r, 'modes_found'), 6); assert.ok(row(r, 'lowest_frequency') > 1000, 'a 40 x 24 x 16 mm printed box is stiff: its first mode is in the kHz');
  assert.equal(r.flags.filter((f) => f.id.includes('exc3600') === false && f.mechanism === 'resonance' && !f.id.startsWith('loose-part:')).length, 0, 'the placeholder spectrum stops at 2 kHz: no mode has energy');
  const f1 = flagOf(r, 'resonance:mode1:exc3600'); assert.ok(f1 && f1.severity === 'high' && f1.body === 'Shell'); assert.ok(f1.fix.proposals.some((p) => p.id === 'wall') && f1.fix.proposals.some((p) => p.id === 'rib'));
  const walled = applyOps(P, f1.fix.proposals.find((p) => p.id === 'wall').ops, { actor: 'user' }).project; assert.equal(walled.features.find((f) => f.type === 'enclosure').wall, '2.4');
  const lockedP = clone(P); lockedP.bodies = { ...(lockedP.bodies || {}), Shell: { locked: true } }; assert.throws(() => applyOps(lockedP, f1.fix.proposals.find((p) => p.id === 'rib').ops, { actor: 'user' }), /locked/);
  assert.ok(r.warnings.some((w) => /Voxelised solid volume is \d+ % of the mesh volume/.test(w)), 'the thin-wall inflation of the coarse grid is stated');
}, { timeout: 600000 });

// ───────── review fixes: missing data is a data_gap flag, never a thrown error ─────────
test('a body with no density is a data_gap flag (no solve, no throw); an unsorted PSD and a long list of unmassed parts are data_gap flags that pass validateFlag', async () => {
  const input = inputOf(bar({ duty: dutyWith({ psd: NARROW, hours: 1 }), settings: { modes: 2 } }));
  const noRho = { ...input, setup: clone(input.setup) }; noRho.setup.bodies[0].material.props.rho = null;
  const r0 = await core.runModal(noRho, ctx());
  const g = r0.flags.find((f) => f.id === 'gap:density'); assert.ok(g && g.mechanism === 'data_gap' && g.severity === 'high'); validateFlag(g); assert.equal(r0.modes.length, 0); assert.ok(r0.warnings.some((w) => /no density/.test(w)));
  const unsorted = inputOf(bar({ settings: { modes: 1 } })); unsorted.setup = { ...unsorted.setup, conditions: { ...unsorted.setup.conditions, duty: dutyWith({ psd: [[1000, 0.01], [10, 0.01]], hours: 1 }) } };
  const r1 = await core.runModal(unsorted, ctx()); const g1 = r1.flags.find((f) => f.id === 'gap:psd-order'); assert.ok(g1); validateFlag(g1); assert.ok(row(r1, 'lowest_frequency') > 100, 'the frequencies are still reported');
  assert.throws(() => applyOps(migrate(emptyProject()), [{ op: 'set_duty', duty: dutyWith({ psd: [[1000, 0.01], [10, 0.01]], hours: 1 }) }], { actor: 'user' }), /ascending/, 'set_duty refuses an unsorted spectrum');
  const many = Array.from({ length: 45 }, (_, i) => ({ name: `a-long-part-name-${i}`, kind: 'box', role: 'component', box: [10 + 3 * i, 12 + 3 * i, 3, 7, 6, 8] }));
  const r2 = await core.runModal(inputOf(bar({ settings: { modes: 1 }, pcb: many })), ctx());
  const g2 = r2.flags.find((f) => f.id === 'gap:component-mass'); assert.ok(g2 && /and \d+ more/.test(g2.why)); r2.flags.forEach(validateFlag);
});

test('the rib proposal sits at the point of largest modal stress, which for a cantilever is near the clamp, not at the free tip', async () => {
  const { r } = await getFlagRun(); const exc = flagOf(r, 'resonance:mode1:exc230'), rib = exc.fix.proposals.find((p) => p.id === 'rib');
  assert.ok(rib && /largest modal stress/.test(rib.label)); const x = rib.ops[0].feature.pos[0]; assert.ok(x < 75, `rib x ${x} mm is in the clamped half of the 150 mm bar`);
  assert.ok(/Q = 10 \(assumed\)/.test(exc.fix.text) && /vibration spectrum/.test(exc.fix.text), 'the excitation flag states the Q and spectrum assumptions');
});
