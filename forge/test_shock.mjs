// Headless tests for A6d (docs/EXTENSIONS_SPEC.md 4A): Shock, the shock response spectrum of the recoil and drop pulses on the modes of A6c.
// The numbers with tolerances are in analysis-validation/cases/durability-a6d.json (npm run test:analysis).
// This file covers: the package and its bundle, the SRS maths (limits, closed forms), SRSS against NRL, superposition, amplification against quasi-static, the flags (shape, severity,
// confidence, data gaps), the pulse of a drop against the host's table, the integration with Fatigue (A6b), fixes as typed ops with locks, the real runner with Workers (cancel), the demo board.
// GPU against CPU needs WebGPU: it is in test_ui_shock.mjs (Playwright, software WebGPU).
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
import { makeDuty, dropPulse, DROP_SURFACES } from '../packages/core/src/analysis/durability.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { validateFlag, severityFromMargin as hostSev, confidenceOf as hostConf } from './src/analysis/risk.js';
import { validateResult, finalizeResult } from './src/analysis/result.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';

const SHK = 'xyz.mdhv.shock', STR = 'xyz.mdhv.structural', FAT = 'xyz.mdhv.fatigue';
let wasm, oc; const HOSTS = [];
before(async () => { wasm = await Module(); wasm.setup(); oc = await initOC(); R.setOC(oc); });
after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const core = {}; new Function('__core', fs.readFileSync('examples/ext/shock/main.js', 'utf8'))(core);
const fatCore = {}; new Function('__core', fs.readFileSync('examples/ext/fatigue/main.js', 'utf8'))(fatCore);
const clone = (v) => JSON.parse(JSON.stringify(v));
const ctx = (signal) => ({ progress() {}, signal: signal || new AbortController().signal });

// ───────── a steel cantilever bar (first bending mode near 218 Hz) ─────────
const steel = { id: 't-steel', name: 'Test steel', class: 'custom', notes: 'test', properties: Object.fromEntries(Object.entries({ k: 1, rho: 7800, cp: 500, emissivity: 0.9, E: 2e11, nu: 0.3, yield_strength: 2.5e8, tensile_strength: 4e8, interlayer_factor: 1 }).map(([k, v]) => [k, { value: v, quality: 'measured', sources: ['t'] }])) };
const dutyOf = (shots, drop) => { const d = makeDuty('handheld-light'); d.placeholder = false; d.shots = { ...d.shots, ...shots }; if (drop === null) delete d.drop; else if (drop) d.drop = drop; return d; };
function bar({ settings = {}, duty, pcb = null, size = [150, 12, 6] } = {}) {
  const ops = [{ op: 'add_feature', feature: { type: 'box', body: 'Beam', size, anchor: 'min', pos: [0, 0, 0] } }, { op: 'set_material', material: steel }, { op: 'set_body_material', body: 'Beam', material: 't-steel' },
    { op: 'set_condition', list: 'mounts', item: { id: 'wall', kind: 'fixed', body: 'Beam', face: '-x' } }];
  if (duty) ops.push({ op: 'set_duty', duty });
  const P = applyOps(migrate(emptyProject()), ops, { actor: 'user' }).project;
  if (pcb) P.pcb = { ...P.pcb, components: pcb };
  P.ext = { [SHK]: { settings: { backend: 'cpu', h_mm: 2, modes: 4, ...settings } } };
  return P;
}
const inputOf = (P) => { const B = build(P, wasm); try { return prepareInput(P, B); } finally { B.dispose(); } };
const row = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
const flagOf = (r, pre) => r.flags.find((f) => f.id.startsWith(pre));
const pulseOf = (r, id) => r.pulses.find((p) => p.id === id);

// ───────── the package ─────────
test('package: the manifest is an extension (compute.gpu) with flags and no upstream, the bundle is fresh, settings carry tips, no network call', () => {
  const man = JSON.parse(fs.readFileSync('examples/ext/shock/alloy-extension.json', 'utf8'));
  assert.equal(man.id, SHK); assert.deepEqual([...man.permissions].sort(), ['agent.tools', 'compute.gpu', 'doc.read', 'geometry.read', 'storage']);
  const a = man.contributes.analyses[0]; assert.ok(a.flags && a.validity === 'estimate' && JSON.stringify(a.upstream) === JSON.stringify([`${STR}/structural`]), 'Shock builds its own voxel model and solves its own modes; Structural is only an optional comparison');
  const keys = a.settings.map((s) => s.key); for (const k of ['quality', 'backend', 'modes', 'q_factor', 'q_source', 'axis', 'combine', 'daf_limit']) assert.ok(keys.includes(k), k);
  assert.ok(a.settings.every((s) => s.tip && s.tip.length > 10), 'every setting has its copy behind an i tip');
  assert.doesNotThrow(() => execFileSync('node', ['tools/bundle-ext.mjs', '--check'], { stdio: 'pipe' }), 'a bundled main.js is stale: run npm run build:ext');
  const src = fs.readFileSync('examples/ext/shock/main.js', 'utf8'); assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts/.test(src), 'no network calls');
  const fat = JSON.parse(fs.readFileSync('examples/ext/fatigue/alloy-extension.json', 'utf8')); assert.ok(fat.contributes.analyses[0].upstream.includes(`${SHK}/shock`), 'Fatigue lists Shock as an upstream');
  assert.ok(fat.contributes.analyses[0].description.length <= 400);
});

test('settings: parsed with bounds, SRSS by default, Q = 10 labelled assumed', () => {
  const d = core.parseShockSettings({}); assert.equal(d.settings.combine, 'srss'); assert.equal(d.settings.q_factor, 10); assert.equal(d.settings.q_source, 'assumed'); assert.equal(d.settings.axis, 'worst');
  const bad = core.parseShockSettings({ combine: 'abs', q_factor: 9999, daf_limit: 0.5 }); assert.equal(bad.warnings.length, 3); assert.equal(bad.settings.combine, 'srss');
  assert.equal(core.parseShockSettings({ combine: 'nrl' }).settings.combine, 'nrl');
});

// ───────── maths ─────────
test('SRS: the quasi-static and impulse limits, the half sine at f T = 1/2 (no free ringing), the ramp-invariant stepping against a fine direct integration', () => {
  const z = 0.05;
  assert.ok(Math.abs(core.srsOf('half_sine', 1, 1000, z).pseudo - 1) < 1e-3, 'a stiff oscillator follows a slow pulse: pseudo-acceleration 1 g per g');
  assert.ok(Math.abs(core.srsOf('sawtooth', 1, 1000, z).pseudo - 1) < 2e-3, 'and the peak of a sawtooth');
  const impulse = core.srsOf('half_sine', 1e-5, 100, 0.001).pseudo, exact = 2 * Math.PI * 100 * (2 * 1e-5 / Math.PI);
  assert.ok(Math.abs(impulse / exact - 1) < 0.01, `a short pulse of area 2T/pi: w x area = ${exact.toFixed(5)}, got ${impulse.toFixed(5)}`);
  // direct fine integration (semi-implicit, 1e-6 s steps) of z'' + 2 zeta w z' + w^2 z = -a(t), half sine 3 ms, f 250 Hz: an independent check of the stepper
  const T = 3e-3, f = 250, w = 2 * Math.PI * f, dt = 1e-7; let zz = 0, v = 0, zmax = 0;
  for (let t = 0; t < 0.08; t += dt) { const a = t < T ? Math.sin(Math.PI * t / T) : 0; v += (-a - 2 * z * w * v - w * w * zz) * dt; zz += v * dt; zmax = Math.max(zmax, Math.abs(zz)); }
  const s = core.srsOf('half_sine', T, f, z); assert.ok(Math.abs(s.pseudo / (w * w * zmax) - 1) < 0.005, `${s.pseudo} against ${w * w * zmax}`);
  assert.ok(s.abs > 0 && s.primary > 0 && s.residual > 0 && Math.max(s.primary, s.residual) === s.pseudo || Math.abs(Math.max(s.primary, s.residual) - s.pseudo) < 1e-12);
});

test('SRSS and NRL: the combination rules, NRL at least SRSS, equal for one mode, the sum of the absolute values the upper bound', () => {
  assert.equal(core.combineValues([3, 4], 'srss'), 5); assert.equal(core.combineValues([3, -4], 'nrl'), 7); assert.equal(core.combineValues([5], 'nrl'), 5);
  assert.ok(Math.abs(core.combineValues([1, 2, 2], 'nrl') - (2 + Math.sqrt(5))) < 1e-12);
  const terms = [{ f: 200, c: 1 }, { f: 450, c: 0.5 }, { f: 900, c: -0.3 }], p = core.modalPeak(terms, 'half_sine', 0.004, 10);
  assert.ok(p.nrl >= p.srss - 1e-15 && p.abssum >= p.nrl - 1e-15 && p.abssum >= p.history - 1e-12, 'srss <= nrl <= sum of absolute values; the true peak of the sum is below the sum of peaks');
  const one = core.modalPeak([{ f: 200, c: 1 }], 'half_sine', 0.004, 10); assert.ok(Math.abs(one.srss - one.nrl) < 1e-15 && Math.abs(one.history / one.srss - 1) < 5e-3, 'one mode: the combination is its own peak and the history agrees');
});

test('superposition: the response of the modes is linear in the pulse amplitude and in the modal factors, and the history sum equals the sum of the single-mode histories', () => {
  const terms = [{ f: 220, c: 0.8 }, { f: 700, c: -0.4 }], a = core.modalPeak(terms, 'half_sine', 0.002, 10), b = core.modalPeak(terms.map((t) => ({ ...t, c: 2 * t.c })), 'half_sine', 0.002, 10);
  assert.ok(Math.abs(b.history / a.history - 2) < 1e-9 && Math.abs(b.srss / a.srss - 2) < 1e-9);
  const zeta = 0.05, grid = core.historyGrid(0.002, 220, 700), h1 = core.modalHistory('half_sine', 220, zeta, grid).z, h2 = core.modalHistory('half_sine', 700, zeta, grid).z, sum = h1.map((v, i) => 0.8 * v - 0.4 * h2[i]);
  assert.ok(Math.abs(core.peakOf(sum) / a.history - 1) < 1e-12, 'modalPeak().history is the peak of the sum of the modal histories');
  assert.ok(a.history <= a.abssum + 1e-15 && a.history > 0);
});

test('the pulse of a drop equals the host table and the host formula (one definition, two copies)', () => {
  assert.deepEqual(Object.keys(core.DROP_SURFACES_S), Object.keys(DROP_SURFACES));
  for (const k of Object.keys(DROP_SURFACES)) assert.deepEqual(core.DROP_SURFACES_S[k], { pulse_ms: DROP_SURFACES[k].pulse_ms, restitution: DROP_SURFACES[k].restitution }, k);
  for (const d of [{ height_m: 1.2, surface: 'concrete' }, { height_m: 0.5, surface: 'carpet', shape: 'sawtooth' }, { height_m: 2, surface: 'custom', pulse_ms: 3, restitution: 0.5 }, { height_m: 1, surface: 'padded' }]) {
    const a = core.dropPulseS(d), b = dropPulse(d); assert.ok(a && b, JSON.stringify(d)); for (const k of ['peak_g', 'pulse_ms', 'shape']) assert.ok(typeof a[k] === 'string' ? a[k] === b[k] : Math.abs(a[k] / b[k] - 1) < 1e-9, `${JSON.stringify(d)} ${k}`);
  }
  assert.equal(core.dropPulseS({ height_m: 0, surface: 'concrete' }), null); assert.equal(core.dropPulseS(null), null);
});

test('severity and confidence: the same rules as src/analysis/risk.js (margin < 1 high, < safety factor medium, < 10 low, else info)', () => {
  for (const sf of [2, 3, 5]) for (const m of [0.2, 0.99, 1, 1.5, 2.9, 3, 4.9, 5, 9.9, 10, 40]) assert.equal(core.severityOf(m, sf), hostSev(m, sf), `margin ${m} sf ${sf}`);
  for (const q of [['typical'], ['datasheet', 'typical'], ['measured', 'measured'], ['estimate']]) for (const ph of [true, false]) assert.equal(core.confidenceFor('estimate', ph ? [...q, 'estimate'] : q), hostConf('estimate', ph ? [...q, 'estimate'] : q), String(q) + ph);
});

// ───────── the bar: amplification, quasi-static limit, flags ─────────
let runCache = {};
async function getRun(key, P) { if (!runCache[key]) { const input = inputOf(P); runCache[key] = { r: await core.runShock(input, ctx()), input }; } return runCache[key]; }
const resonant = () => bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4, count: 1000 }, { height_m: 1.2, surface: 'concrete' }) });

test('the bar: the 4 ms recoil pulse is near resonance with the 218 Hz bending mode: amplification near the SRS value, a high flag, a typed fix; the stress is above the quasi-static one', async () => {
  const { r } = await getRun('res', resonant()); assert.equal(r.validity, 'estimate'); const p = pulseOf(r, 'recoil');
  assert.ok(row(r, 'lowest_frequency') > 215 && row(r, 'lowest_frequency') < 222, `first mode ${row(r, 'lowest_frequency')} Hz (cantilever closed form 218.1 Hz)`);
  const srs = core.srsOf('half_sine', 0.004, p.dominant_hz, 1 / 20).pseudo; assert.ok(Math.abs(p.daf / srs - 1) < 0.08, `amplification ${p.daf} against the SRS of the dominant mode ${srs} (tolerance 8 %: the other modes ride along)`);
  assert.ok(p.stress_mpa > 1.4 * p.static_mpa, 'the shock stress is well above the same modes at SRS = 1'); assert.equal(p.axis, 'z'); assert.ok(p.history_mpa >= 0.9 * p.stress_mpa);
  const f = flagOf(r, 'shock:amplification:recoil'); assert.ok(f, r.flags.map((x) => x.id).join(' ')); validateFlag(f); assert.equal(f.metric, 'dynamic_amplification'); assert.equal(f.limit, 1.5); assert.equal(f.severity, 'high'); assert.ok(f.margin < 1 && f.margin > 0.8);
  assert.equal(f.severity, hostSev(f.margin, 3)); assert.ok(f.where.every(Number.isFinite)); assert.match(f.why, /mode 1 at 2\d\d Hz/); assert.match(f.fix.text, /assumption/);
  assert.ok(['low', 'medium', 'high'].includes(f.confidence));
});

test('data from placeholders caps the confidence: the drop pulse from a surface table is a placeholder, labelled in the pulse row, the warning and the flag confidence', async () => {
  const { r } = await getRun('res', resonant()), d = pulseOf(r, 'drop'); assert.equal(d.placeholder, true); assert.ok(r.warnings.some((w) => /Pulse "drop" comes from a drop height and a surface table of invented pulse lengths/.test(w)));
  const f = flagOf(r, 'shock:stress:drop'); assert.ok(f); validateFlag(f); assert.equal(f.severity, 'high'); assert.equal(f.confidence, 'low'); assert.equal(f.metric, 'shock_stress_margin'); assert.ok(f.margin < 1);
  assert.ok(Math.abs(d.peak_g / dropPulse({ height_m: 1.2, surface: 'concrete' }).peak_g - 1) < 1e-4);
  for (const x of r.flags) { validateFlag(x); assert.ok(x.confidence !== 'high', `${x.id}: a placeholder or typical datum never gives high confidence`); }
});

test('the quasi-static limit: a pulse much longer than the period gives amplification near 1 and a stress near the Structural-style static value, which is near the beam closed form', async () => {
  const P = bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 200, count: 1000 }, null) }), { r } = await getRun('slow', P), p = pulseOf(r, 'recoil');
  assert.ok(Math.abs(p.daf - 1) < 0.05, `amplification ${p.daf} (tolerance 5 %)`);
  assert.ok(Math.abs(p.stress_mpa / p.static_mpa - 1) < 0.05, 'the shock stress is the static stress of the same modes');
  // cantilever under uniform load w = rho A a: root bending stress w L^2 / (2 Z) = 43.0 MPa at 50 g; the 2 mm voxel grid with its stress smoothing reads low: tolerance 25 % (stated before running)
  const closed = (7800e-9 * 72 * 9806.65 * 50 * 150 * 150 / 2) / (12 * 36 / 6) / 1000; assert.ok(Math.abs(closed - 43.03) < 0.1);
  assert.ok(Math.abs(p.static_mpa / closed - 1) < 0.25, `static stress ${p.static_mpa} MPa against the closed form ${closed.toFixed(1)} MPa`);
  assert.ok(!r.flags.some((f) => f.mechanism === 'shock' && f.metric === 'dynamic_amplification'), 'no amplification flag for a slow pulse');
  assert.equal(r.pulses.length, 1, 'no drop in this duty profile: one pulse, and no invented one');
});

test('result shape: the pulses table, the SRS series with the natural frequencies marked, the stress field per pulse on one scale, and the schema accepts them', async () => {
  const { r } = await getRun('res', resonant());
  assert.deepEqual(r.pulses.map((p) => p.id), ['recoil', 'drop']); for (const p of r.pulses) { for (const k of ['label', 'shape', 'peak_g', 'pulse_ms', 'axis', 'stress_mpa', 'safety_factor', 'daf', 'dominant_hz']) assert.ok(p[k] !== undefined, k); }
  assert.equal(r.series.length, 2); for (const c of r.series) { assert.equal(c.scale, 'logx'); assert.ok(c.marks.length >= 1 && c.marks.length <= 4 && c.marks.every((m) => m.x > 0 && /^\d+$/.test(m.label))); assert.ok(c.xs.length >= 20 && c.ys.every((y) => y > 0)); assert.match(c.name, /^SRS, /); }
  assert.ok(Math.abs(r.series[0].marks[0].x / row(r, 'lowest_frequency') - 1) < 1e-3 || r.series[0].marks.some((m) => Math.abs(m.x / row(r, 'lowest_frequency') - 1) < 1e-3), 'a mark at the first mode');
  const fl = r.fields.filter((f) => f.name.startsWith('shock_stress_')); assert.equal(fl.length, 2); assert.ok(fl.every((f) => f.unit === 'MPa' && f.kind === 'surface' && f.label && f.note));
  const v = finalizeResult({ ...r }, { id: 'shock', version: '0.1.0', inputsHash: 'h' }); assert.ok(Array.isArray(v.pulses) && Array.isArray(v.series));
  assert.throws(() => validateResult({ id: 'shock', version: '0.1.0', inputsHash: 'h', ...r, pulses: [{ id: 'x', label: 'x', peak_g: 1, pulse_ms: -1 }] }), /pulse/); assert.throws(() => validateResult({ id: 'shock', version: '0.1.0', inputsHash: 'h', ...r, series: [{ ...r.series[0], scale: 'sqrt' }] }), /scale/);
  assert.throws(() => validateResult({ id: 'shock', version: '0.1.0', inputsHash: 'h', ...r, series: [{ ...r.series[0], marks: [{ x: 'a', label: 'b' }] }] }), /marks/);
});

test('SRSS against NRL on the bar: the NRL combination is never below SRSS, the stress used is the larger of the combination and the time-history sum', async () => {
  const P = bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4, count: 1000 }, null), settings: { combine: 'nrl', modes: 4 } }), n = await getRun('nrl', P), s = await getRun('res', resonant());
  const pn = pulseOf(n.r, 'recoil'), ps = pulseOf(s.r, 'recoil'); assert.ok(pn.stress_mpa >= ps.stress_mpa * 0.999, `NRL ${pn.stress_mpa} against SRSS ${ps.stress_mpa}`);
  assert.ok(row(s.r, 'shock_recoil_srss_over_history') > 0.5 && row(s.r, 'shock_recoil_srss_over_history') < 1.3);
  assert.ok(Math.abs(pn.history_mpa / ps.history_mpa - 1) < 1e-6, 'the time-history sum does not depend on the combination rule');
});

test('axis: a single axis can be chosen, the worst one is found by default, and the pulse acts along the chosen axis only', async () => {
  const x = await core.runShock(inputOf(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4, count: 1000 }, null), settings: { axis: 'x', modes: 3, h_mm: 3 } })), ctx());
  assert.equal(pulseOf(x, 'recoil').axis, 'x'); assert.ok(pulseOf(x, 'recoil').stress_mpa < 0.5 * pulseOf((await getRun('res', resonant())).r, 'recoil').stress_mpa, 'along the length of the bar the stress is small (axial)');
});

// ───────── data gaps ─────────
test('data gaps: no duty profile, no pulse in it, a body without density and parts without a rating are data_gap flags, never silent defaults', async () => {
  const none = await core.runShock(inputOf(bar({})), ctx()); const g = none.flags.find((f) => f.id === 'gap:duty'); assert.ok(g && g.mechanism === 'data_gap'); validateFlag(g); assert.equal(none.pulses.length, 0);
  const input = inputOf(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null) })), noRho = { ...input, setup: clone(input.setup) }; noRho.setup.bodies[0].material.props.rho = null;
  const r0 = await core.runShock(noRho, ctx()); const g0 = r0.flags.find((f) => f.id === 'gap:density'); assert.ok(g0 && g0.severity === 'high'); validateFlag(g0); assert.equal(r0.pulses.length, 0); assert.ok(r0.warnings.some((w) => /without density/i.test(w)));
  const comp = { name: 'cell', kind: 'box', role: 'component', box: [100, 104, 3, 7, 6, 8], mass_g: 3, stiffness: 'rigid' };
  const parts = await core.runShock(inputOf(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { modes: 3, h_mm: 3 }, pcb: [comp] })), ctx());
  const gp = parts.flags.find((f) => f.id === 'gap:part-limits'); assert.ok(gp && /cell/.test(gp.why) && /shock limit/.test(gp.fix.text), parts.flags.map((f) => f.id + ': ' + f.why + ' | ' + (f.fix && f.fix.text)).join('\n')); validateFlag(gp); parts.flags.forEach(validateFlag);
  assert.ok(pulseOf(parts, 'recoil').parts.some((x) => x.name === 'cell' && x.accel_g > 0), 'its acceleration is reported');
}, { timeout: 300000 });

test('mass capture: a pulse along an axis with too little mass in the kept modes is a data_gap flag saying the stress is probably low', async () => {
  const r = await core.runShock(inputOf(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { modes: 1, h_mm: 3 } })), ctx());
  const g = r.flags.find((f) => f.id.startsWith('gap:mass-capture')); assert.ok(g, r.flags.map((f) => f.id).join(' ')); validateFlag(g); assert.match(g.why, /probably low/); assert.ok(pulseOf(r, 'recoil').capture < 0.8);
});

// ───────── part acceleration with a rating, and the typed ops ─────────
test('parts: the acceleration at a part with a shock_limit_g below it is a flag; a thicker cradle is a typed op that a locked part refuses; the limit is validated and undoable', async () => {
  const comp = { name: 'cell', kind: 'box', role: 'component', box: [120, 124, 3, 7, 6, 8], mass_g: 3, stiffness: 'rigid', cradle: { t: 1.2 }, shock_limit_g: 40 };
  const P = bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4, count: 100 }, null), settings: { modes: 3, h_mm: 3 }, pcb: [comp] }), r = await core.runShock(inputOf(P), ctx());
  const f = flagOf(r, 'shock:accel:recoil:cell'); assert.ok(f, r.flags.map((x) => x.id).join(' ')); validateFlag(f); assert.equal(f.metric, 'part_acceleration_margin'); assert.equal(f.limit, 40); assert.equal(f.severity, hostSev(f.margin, 3)); assert.ok(f.value > 40);
  assert.ok(!r.flags.some((x) => x.id === 'gap:part-limits'), 'the only part has a rating: no gap');
  const base = applyOps(migrate(emptyProject()), [], { actor: 'user' }).project; base.pcb = { ...base.pcb, components: [comp] };
  if (f.fix.proposals.length) { const ops = f.fix.proposals[0].ops, P2 = applyOps(base, ops, { actor: 'user' }).project; assert.ok(P2.pcb.components[0].cradle.t > 1.2); const locked = clone(base); locked.pcb.components[0].locked = true; assert.throws(() => applyOps(locked, ops, { actor: 'user' }), /locked/); }
  const set = applyOps(base, [{ op: 'set_pcb_component', component: { ...comp, shock_limit_g: 1500 } }], { actor: 'user' }); assert.equal(set.project.pcb.components[0].shock_limit_g, 1500);
  assert.throws(() => applyOps(base, [{ op: 'set_pcb_component', component: { ...comp, shock_limit_g: -3 } }], { actor: 'user' }), /shock_limit_g/); assert.throws(() => applyOps(base, [{ op: 'set_pcb_component', component: { ...comp, shock_limit_g: 'lots' } }], { actor: 'user' }), /shock_limit_g/);
}, { timeout: 300000 });

test('a part or a body may be called anything: spaces, other letters, long names and names that come to the same letters give a valid result', async () => {
  const names = ['GPIO HEADER (assumed height)', 'GPIO/HEADER (assumed height)', 'R1', 'R1 2', 'Small parts 1 x3', 'разъём', 'x'.repeat(64)], comp = (name, i) => ({ name, kind: 'box', role: 'component', box: [40 + 12 * i, 44 + 12 * i, 3, 7, 6, 8], mass_g: 3, stiffness: 'rigid', shock_limit_g: 40 });
  const r = await core.runShock(inputOf(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { modes: 3, h_mm: 3 }, pcb: names.map(comp) })), ctx());
  const rows = r.summary.filter((s) => s.metric.startsWith('part_accel_recoil.')); assert.equal(rows.length, names.length); assert.ok(rows.some((s) => s.metric === 'part_accel_recoil.R1'), 'a plain name stays as it is');
  assert.ok(r.summary.every((s) => /^[\w.-]{1,60}$/.test(s.metric))); assert.equal(new Set(r.summary.map((s) => s.metric)).size, r.summary.length); assert.equal(new Set(r.flags.map((f) => f.id)).size, r.flags.length); r.flags.forEach(validateFlag);
}, { timeout: 300000 });

test('fixes: a rib or a thicker wall are typed ops, one applyOps call each, and a locked body refuses them', async () => {
  const { r } = await getRun('res', resonant()); const f = flagOf(r, 'shock:stress:drop'); assert.ok(f.fix.proposals.length >= 1, 'a proposal at the point of largest shock stress');
  const P = applyOps(migrate(emptyProject()), [{ op: 'add_feature', feature: { type: 'box', body: 'Beam', size: [150, 12, 6], anchor: 'min', pos: [0, 0, 0] } }], { actor: 'user' }).project, pr = f.fix.proposals[0];
  const P2 = applyOps(P, pr.ops, { actor: 'user' }).project; assert.ok(P2.features.length > P.features.length || JSON.stringify(P2.features) !== JSON.stringify(P.features));
  const locked = clone(P); locked.bodies = { ...(locked.bodies || {}), Beam: { locked: true } }; assert.throws(() => applyOps(locked, pr.ops, { actor: 'user' }), /locked/);
});

test('duty: shot pulse shape and a drop are validated by set_duty (shape, height, surface), and a bad one is refused', () => {
  const P = migrate(emptyProject()), d = makeDuty('handheld-light');
  assert.doesNotThrow(() => applyOps(P, [{ op: 'set_duty', duty: { ...d, shots: { ...d.shots, shape: 'sawtooth' }, drop: { height_m: 1, surface: 'carpet' } } }], { actor: 'user' }));
  assert.throws(() => applyOps(P, [{ op: 'set_duty', duty: { ...d, shots: { ...d.shots, shape: 'triangle' } } }], { actor: 'user' }), /shape/);
  assert.throws(() => applyOps(P, [{ op: 'set_duty', duty: { ...d, drop: { height_m: -1, surface: 'carpet' } } }], { actor: 'user' }), /drop/);
  assert.throws(() => applyOps(P, [{ op: 'set_duty', duty: { ...d, drop: { height_m: 1, surface: 'lava' } } }], { actor: 'user' }), /surface|drop/);
});

// ───────── A6b integration: the dynamic amplification replaces the constant-g assumption ─────────
const UP = 'xyz.mdhv.structural/structural', UPS = `${SHK}/shock`;
function fatInput(daf, extra = {}) {
  // the same synthetic Structural result as test_fatigue.mjs: a plastic part at 500 g
  const Q = { E: 'datasheet', nu: 'datasheet', yield_strength: 'datasheet', tensile_strength: 'datasheet', rho: 'datasheet', interlayer_factor: 'estimate' }, qd = (v) => ({ ...v, quality: 'datasheet', sources: ['case'] });
  const durability = { cte: qd({ value: 6e-5 }), E_T: qd({ points: [[-20, 1], [100, 1]] }), yield_T: qd({ points: [[-20, 1.1], [23, 1], [60, 0.7], [100, 0.3]] }), fatigue: qd({ model: 'sn_points', R: -1, points: [[1e3, 30], [1e7, 10]], interlayer: qd({ value: 0.6 }) }) };
  const verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], grad = (v) => verts.map((_, i) => v * (1 - 0.1 * i));
  const up = { [UP]: { validity: 'estimate', hash: 'x', probes: [], blocks: [], summary: [{ metric: 'preset_acceleration_g', value: 500, unit: 'g' }, { metric: 'peak_on_boundary', value: 0, unit: '' }, { metric: 'max_von_mises', value: 40, unit: 'MPa' }], fields: [{ name: 'von_mises:Part', unit: 'MPa', body: 'Part', data: grad(40) }, { name: 'sigma_print:Part', unit: 'MPa', body: 'Part', data: grad(0) }] } };
  if (daf != null) up[UPS] = { validity: 'estimate', hash: 'y', probes: [], blocks: [], fields: [], summary: [{ metric: 'dynamic_amplification_recoil', value: daf, unit: '' }, { metric: 'shock_recoil_axis', value: 2, unit: '' }] };
  return { setup: { bodies: [{ name: 'Part', assumed: false, material: { id: 'm', name: 'Test plastic', cls: 'fdm-polymer', props: { E: 2e9, nu: 0.38, yield_strength: 45e6, tensile_strength: 50e6, rho: 1200, interlayer_factor: 0.7 }, quality: Q, durability } }], joints: [], materialsById: {}, pcb: {}, warnings: [],
    conditions: { ambient: { temperature_K: 293.15 }, heat: [], mounts: [], loads: [], limits: {}, duty: { preset: 'case', placeholder: false, life: { years: 5, hours_per_day: 1, target_years: 5 }, shots: { per_day: 100, total: 1e5, peak_g: 500, pulse_ms: 2 }, vibration: { psd: [], hours: 0 }, temperature: { min_C: 20, max_C: 20, cycles_per_day: 0 }, humidity: 'dry', safety_factor: 3, ...extra } } },
    bodies: [{ name: 'Part', positions: verts.flat(), indices: [], bbox: { min: [0, 0, 0], max: [1, 1, 1] }, volume_mm3: 1 }], project: { features: [{ id: 'f1', type: 'enclosure', name: 'Enclosure', body: 'Part', wall: '1.6' }], ext: { [STR]: { settings: { preset: 'recoil' } } } }, upstream: up };
}
test('A6b integration: with a Shock result upstream the recoil stress is scaled by its amplification (it replaces the constant-g assumption); without it the old wording and numbers are unchanged', () => {
  const none = fatCore.evaluateFatigue(fatInput(null)), one = fatCore.evaluateFatigue(fatInput(1)), two = fatCore.evaluateFatigue(fatInput(2)), half = fatCore.evaluateFatigue(fatInput(0.5));
  const sm = (r, m) => (r.summary.find((s) => s.metric === m) || {}).value;
  assert.equal(sm(none, 'shock_amplification'), undefined); assert.ok(none.warnings.some((w) => /Quasi-static: the dynamic amplification/.test(w)), 'the old wording is kept without Shock');
  assert.equal(sm(one, 'shock_amplification'), 1); assert.ok(Math.abs(sm(one, 'shot_scale_factor') - sm(none, 'shot_scale_factor')) < 1e-9, 'amplification 1 changes nothing'); assert.equal(sm(one, 'damage_recoil.Part'), sm(none, 'damage_recoil.Part'));
  assert.ok(Math.abs(sm(two, 'shot_scale_factor') / sm(none, 'shot_scale_factor') - 2) < 1e-9); assert.ok(sm(two, 'damage_recoil.Part') > sm(none, 'damage_recoil.Part') * 2, 'a power law in the stress: more than twice the damage');
  assert.equal(sm(half, 'shot_scale_factor'), sm(none, 'shot_scale_factor'), 'a ratio below 1 never lowers the shot stress'); assert.equal(sm(half, 'damage_recoil.Part'), sm(none, 'damage_recoil.Part')); assert.ok(half.flags.some((f) => f.mechanism === 'data_gap' && /shock-daf-below-one/.test(f.id)), 'and a data_gap flag says so'); assert.ok(two.warnings.some((w) => /dynamic amplification found by Shock \(A6d\)/.test(w))); two.flags.forEach(validateFlag);
});

// ───────── the real runner with Workers ─────────
async function rig(P, packages) {
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  const dirs = { [STR]: 'examples/ext/structural', [FAT]: 'examples/ext/fatigue', [SHK]: 'examples/ext/shock' };
  for (const id of packages) await registry.install(await packDir(dirs[id]));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: packages.map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) }; box.build = build(box.P, wasm);
  return { runner, box };
}

test('chain: Strength (recoil preset), then Fatigue with and without Shock through the real runner and Workers: the amplification multiplies the shot stress', async () => {
  const P = applyOps(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4, count: 100000, per_day: 100, total: 100000 }, null), settings: { modes: 3, h_mm: 3 } }), [{ op: 'set_body_material', body: 'Beam', material: 'petg' },
    { op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', preset: 'recoil', preset_g: 50, preset_dir: '-z', h_mm: 3 } }], { actor: 'user' }).project;
  const s = await rig(P, [STR, FAT, SHK]); await s.runner.run(s.box.P, s.box.build, STR, 'structural', { timeoutMs: 300000 });
  const f0 = await s.runner.run(s.box.P, s.box.build, FAT, 'fatigue', { timeoutMs: 300000 });
  assert.ok(f0.warnings.some((w) => /Quasi-static: the dynamic amplification/.test(w)) && !f0.summary.find((x) => x.metric === 'shock_amplification'), 'without Shock: the constant-g assumption');
  const progress = []; const sh = await s.runner.run(s.box.P, s.box.build, SHK, 'shock', { timeoutMs: 300000, onProgress: (p) => progress.push(p) });
  assert.equal(sh.validity, 'estimate'); assert.ok(progress.length > 3 && progress[progress.length - 1] >= progress[0], 'progress is reported'); sh.flags.forEach(validateFlag);
  const f1 = await s.runner.run(s.box.P, s.box.build, FAT, 'fatigue', { timeoutMs: 300000 }); const sm = (r, m) => (r.summary.find((x) => x.metric === m) || {}).value;
  const dafSh = sm(sh, 'dynamic_amplification_recoil'); assert.ok(dafSh > 0 && Math.abs(sm(f1, 'shock_amplification') - Math.max(1, dafSh)) < 1e-3, 'Fatigue read the amplification of Shock, never below 1'); assert.ok(sm(sh, 'shock_recoil_mass_capture') > 0 && [0, 1].includes(sm(sh, 'shock_recoil_converged')), 'capture and convergence are handed on');
  assert.ok(Math.abs(sm(f1, 'shot_scale_factor') / sm(f0, 'shot_scale_factor') - sm(f1, 'shock_amplification')) < 1e-3);
}, { timeout: 900000 });

test('cancel: aborting a run through the real runner stops the Worker quickly and the next run works', async () => {
  const s = await rig(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { h_mm: 1, modes: 6 } }), [SHK]);
  const ac = new AbortController(), t0 = Date.now(); let n = 0;
  await assert.rejects(s.runner.run(s.box.P, s.box.build, SHK, 'shock', { signal: ac.signal, force: true, onProgress: () => { if (++n === 3) ac.abort(); } }), (e) => e.code === 'E_CANCELLED' || /cancel/i.test(e.message));
  assert.ok(Date.now() - t0 < 30000, `cancelled after ${Date.now() - t0} ms`);
  s.box.P = applyOps(s.box.P, [{ op: 'ext_set', id: SHK, key: 'settings', value: { backend: 'cpu', h_mm: 4, modes: 2 } }], { actor: 'user' }).project;
  const r = await s.runner.run(s.box.P, s.box.build, SHK, 'shock'); assert.equal(r.validity, 'estimate'); assert.ok(row(r, 'lowest_frequency') > 0);
}, { timeout: 300000 });

// ───────── the demo board ─────────
test('worked example: the demo board (invented parts, PETG, placeholder duty) on the CPU: the board is stiff, rides the pulses (amplification near 1), and the battery drop is flagged against its invented rating', async () => {
  const S = createSession(makeOps(R, oc));
  let P = pcbEnclosureProject(); assert.ok(P.pcb.components.some((c) => c.shock_limit_g > 0), 'the invented demo parts carry a shock rating');
  P = applyOps(P, [{ op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_body_material', body: 'Cap', material: 'petg' }, { op: 'set_duty', duty: makeDuty('handheld-light') },
    { op: 'set_condition', list: 'mounts', item: { id: 'rail', kind: 'fixed', body: 'Shell', face: '-y' } },
    { op: 'ext_set', id: SHK, key: 'settings', value: { quality: 'draft', backend: 'cpu' } }], { actor: 'user' }).project;
  const B = await S.build(P), registry = new ExtRegistry({ store: memoryStore() }), box = { P: null, build: B };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async () => ({}) });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host); await registry.install(await packDir('examples/ext/shock'));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: [{ id: SHK, enabled: true, name: SHK, version: '0.1.0' }] };
  const r = await runner.run(box.P, B, SHK, 'shock', { timeoutMs: 600000 }); r.flags.forEach(validateFlag);
  assert.ok(row(r, 'lowest_frequency') > 1000, 'a 40 x 24 x 16 mm printed box is stiff'); assert.deepEqual(r.pulses.map((p) => p.id), ['recoil', 'drop']);
  for (const p of r.pulses) assert.ok(p.daf > 0.9 && p.daf < 1.15, `${p.id} amplification ${p.daf}: the box rides the pulse`);
  // with the ASSUMED board-flat gravity (-y) of the template the shock stress of the drop is stated as a low flag (safety factor 6.5, 15 % of yield): no amplification flag and nothing above low for the stress
  assert.ok(!r.flags.some((f) => f.metric === 'dynamic_amplification' || (f.metric === 'shock_stress_margin' && f.severity !== 'low')), 'no amplification flag, no stress flag above low');
  const bd = r.flags.find((f) => f.id === 'shock:accel:drop:battery'); assert.ok(bd && bd.severity === 'high' && bd.value > bd.limit, 'the battery drop is flagged against its invented rating');
  const bf = r.flags.find((f) => f.metric === 'part_acceleration_margin'); assert.ok(bf, r.flags.map((f) => f.id).join(' ')); validateFlag(bf); assert.equal(bf.confidence, 'low'); assert.ok(bf.value > bf.limit * 0.3);
  assert.ok(r.series.length === 2 && r.pulses.every((p) => p.parts.length >= 1));
}, { timeout: 600000 });

// ───────── review fixes: no amplification on an axis that carries no mass, strength gap, long ids ─────────
test('review fixes: an axis with no participating mass states no amplification, a body without strength gives a data_gap, long flag ids stay unique', async () => {
  const s = await rig(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { h_mm: 3, modes: 3, axis: 'x' } }), [SHK]);
  const r = await s.runner.run(s.box.P, s.box.build, SHK, 'shock', { timeoutMs: 300000 }); r.flags.forEach(validateFlag);
  assert.equal(r.summary.find((x) => x.metric === 'dynamic_amplification_recoil'), undefined, 'withheld');
  assert.ok(!r.flags.some((f) => f.metric === 'dynamic_amplification'), 'no amplification flag from noise'); assert.ok(r.flags.some((f) => /no-response/.test(f.id)), 'the gap is stated');
  const a = core.cleanIdS('shock:accel:recoil:' + 'A'.repeat(90) + '1'), b = core.cleanIdS('shock:accel:recoil:' + 'A'.repeat(90) + '2');
  assert.ok(a.length <= 80 && b.length <= 80 && a !== b, 'long ids are cut and still distinct');
}, { timeout: 300000 });

test('review fixes: a body whose material has no yield or tensile strength gets a data_gap flag, not a silent missing margin', async () => {
  const { PROPS } = await import('../packages/core/src/analysis/materials.js');
  const val = { E: 2e9, nu: 0.38, rho: 1200 }, mat = { id: 'nostrength', name: 'No strength', class: 'custom', notes: '', properties: Object.fromEntries(PROPS.map((p) => [p.k, val[p.k] ? { value: val[p.k], quality: 'datasheet', sources: ['case'] } : { value: null, quality: 'n/a', sources: [] }])) };
  const P = applyOps(bar({ duty: dutyOf({ peak_g: 50, pulse_ms: 4 }, null), settings: { h_mm: 3, modes: 3 } }), [{ op: 'set_material', material: mat }, { op: 'set_body_material', body: 'Beam', material: 'nostrength' }], { actor: 'user' }).project;
  const s = await rig(P, [SHK]), r = await s.runner.run(s.box.P, s.box.build, SHK, 'shock', { timeoutMs: 300000 }); r.flags.forEach(validateFlag);
  assert.ok(r.flags.some((f) => f.mechanism === 'data_gap' && /strength/.test(f.id) && f.body === 'Beam'), 'strength gap flagged'); assert.ok(!r.flags.some((f) => f.metric === 'shock_stress_margin'));
}, { timeout: 300000 });
