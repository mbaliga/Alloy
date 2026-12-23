// Headless tests for the heat usage profile (analysis/shared/use-profile.js, Heat and Heat 3D): the lumped transient against the analytic first-order solution,
// validation of the profile, the set_use op and its undo, Heat with a profile through the real runner (peak <= left running, mean = steady at the average power,
// continuous identical to no profile) and the plain-words reader of the no-key prompt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, migrate } from '../packages/core/src/model.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { validateConditions } from '../packages/core/src/analysis/conditions.js';
import { assumedOf } from '../packages/core/src/analysis/defaults.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { useResponse, useFactors, calibrateChain, chainSteady, validateUse, normUse, useWords, dutyOf, fmtDur, useOfHeat } from '../packages/core/analysis/shared/use-profile.js';
import { localPlan } from './src/local-prompt.js';

let wasm; const HOSTS = [];
before(async () => { wasm = await Module(); wasm.setup(); });
after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);

// ───────── the lumped model against the analytic single node ─────────
// One node: C dT/dt = Q(t) - G T.
const ONE = { C: [1000], G: [0.5] }, TAU = 2000, GS = 0.5;

test('single-node limit: the step response of a burst is T(t) = (Q/G)(1 - exp(-t/tau)) within 1 %', () => {
  for (const on_s of [120, 600, 2000, 5000]) {
    const r = useResponse(ONE, [{ p_W: 1, use: { mode: 'once', on_s } }]), ana = (1 / GS) * (1 - Math.exp(-on_s / TAU));
    assert.ok(rel(r.peak[0], ana) < 0.01, `burst ${on_s} s: ${r.peak[0]} against ${ana}`);
    assert.equal(r.kind, 'once');
    // the mean over the run is (Q/G)(1 - (tau/t)(1 - exp(-t/tau)))
    const mean = (1 / GS) * (1 - (TAU / on_s) * (1 - Math.exp(-on_s / TAU)));
    assert.ok(rel(r.mean[0], mean) < 0.01, `mean over ${on_s} s: ${r.mean[0]} against ${mean}`);
  }
});

test('single-node limit: the settled square wave peaks at (Q/G)(1 - e^(-a/tau))/(1 - e^(-P/tau)) and averages the duty x Q/G, within 1 %', () => {
  for (const [on, off] of [[600, 1200], [30, 1770], [1500, 500], [3000, 3000]]) {
    const P = on + off, r = useResponse(ONE, [{ p_W: 1, use: { mode: 'cycle', on_s: on, off_s: off } }]);
    const peak = (1 / GS) * (1 - Math.exp(-on / TAU)) / (1 - Math.exp(-P / TAU)), mean = (on / P) / GS;
    assert.equal(r.kind, 'periodic'); assert.equal(r.settled, true);
    assert.ok(rel(r.peak[0], peak) < 0.01, `${on}/${off}: peak ${r.peak[0]} against ${peak}`);
    assert.ok(rel(r.mean[0], mean) < 0.01, `${on}/${off}: mean ${r.mean[0]} against ${mean}`);
    assert.ok(r.peak[0] <= (1 / GS) * 1.001 && r.peak[0] >= r.mean[0], 'the peak is between the mean and the left-running value');
  }
});

test('single-node limit: the cooling after a burst follows exp(-t/tau); the time to within 2 K is tau ln(rise/2)', () => {
  const G = 0.5, big = ONE, Q = 30, on = 1800, r = useResponse(big, [{ p_W: Q, use: { mode: 'once', on_s: on } }]);
  const rise = (Q / G) * (1 - Math.exp(-on / TAU)), t2 = TAU * Math.log(rise / 2);
  assert.ok(rise > 2 && rel(r.cool_s, t2) < 0.01, `cooled in ${r.cool_s} s against ${t2}`);
  const small = useResponse(big, [{ p_W: 0.01, use: { mode: 'once', on_s: 60 } }]);
  assert.equal(small.cool_s, 0, 'a burst that never gets 2 K above ambient needs no cooling');
});

test('two nodes: the average is the steady state at the average power exactly; a marched time series agrees with the exact periodic state', () => {
  const par = { C: [300, 900], G: [2, 0.4] }, u = { mode: 'cycle', on_s: 600, off_s: 1200 };
  const r = useResponse(par, [{ p_W: 3, use: u }]);
  const avg = 3 * dutyOf(u);
  assert.ok(rel(r.mean[1], avg / 0.4) < 1e-9 && rel(r.mean[0], avg / 0.4 + avg / 2) < 1e-9);
  // brute force: explicit Euler with a tiny step, to the settled state
  const dt = 0.05; let Tp = 0, Ts = 0, pkP = 0, sum = 0, n = 0; const P = 1800, N = Math.round((60 * 3600) / dt);
  for (let i = 0; i < N; i++) {
    const t = i * dt, q = (t % P) < 600 ? 3 : 0, dTp = (q - 2 * (Tp - Ts)) / 300, dTs = (2 * (Tp - Ts) - 0.4 * Ts) / 900;
    Tp += dt * dTp; Ts += dt * dTs;
    if (t > N * dt - 2 * P) { pkP = Math.max(pkP, Tp); sum += Tp; n++; }
  }
  assert.ok(rel(r.peak[0], pkP) < 0.005, `peak ${r.peak[0]} against brute force ${pkP}`);
  assert.ok(rel(r.mean[0], sum / n) < 0.005, `mean ${r.mean[0]} against brute force ${sum / n}`);
  assert.equal(r.settled, true); assert.ok(r.settle_s > 900 / 0.4, 'it takes a few time constants to settle');
});

test('profiles: continuous (and a cycle with no off time) gives the steady result; a long off time cools; peak <= left running always; mixed profiles march; a profile that cannot settle says so', () => {
  const par = { C: [300, 900], G: [2, 0.4] };
  for (const use of [null, { mode: 'continuous' }, { mode: 'cycle', on_s: 60, off_s: 0 }]) { const r = useResponse(par, [{ p_W: 2, use }]); assert.equal(r.kind, 'steady'); assert.equal(r.peak[0], r.steadyOn[0]); }
  const src = [{ p_W: 2, use: { mode: 'cycle', on_s: 20, off_s: 3600 } }], r = useResponse(par, src);
  assert.ok(r.peak[0] < 0.2 * r.steadyOn[0] && r.peak[0] > r.mean[0]);
  const f = useFactors(par, r, src.map((x) => ({ ...x, use: null }))); assert.ok(f.peak[0] < 1 && f.mean[0] < f.peak[0] && Math.abs(f.cont[0] - 1) < 1e-12, 'solved at the power while on: the bound is the solved field');
  const g = useFactors(par, r, src); assert.ok(Math.abs(g.mean[0] - 1) < 1e-9 && Math.abs(g.mean[1] - 1) < 1e-9, 'solved at the average power: the average is the solved field and the peak/mean ratio is the peak factor');
  const m = useResponse(par, [{ p_W: 1, use: { mode: 'cycle', on_s: 600, off_s: 1200 } }, { p_W: 1, use: null }]);
  assert.ok(m.peak[0] <= m.steadyOn[0] + 1e-9 && m.peak[0] > m.mean[0] && m.mean[0] > 0.5 * m.steadyOn[0], 'a steady source plus a cycle sits between half and full');
  const mixed = useResponse(par, [{ p_W: 1, use: { mode: 'cycle', on_s: 600, off_s: 1200 } }, { p_W: 1, use: { mode: 'cycle', on_s: 100, off_s: 700 } }]);
  assert.equal(mixed.mixed, true); assert.ok(mixed.peak[0] <= mixed.steadyOn[0] + 1e-9);
  const slow = useResponse({ C: [3e6, 9e6], G: [2, 0.001] }, [{ p_W: 1, use: { mode: 'cycle', on_s: 60, off_s: 60 } }], { cap_s: 86400 });
  assert.equal(slow.settled, false); assert.equal(slow.settle_s, null);
});

test('three nodes: a small hot part peaks within seconds of a short burst (its own time constant), far above the board; the average still balances the energy', () => {
  // mcu 0.24 J/K, board 5.2 J/K, shell 25.7 J/K; 2 W, steady 135 / 73 / 43 C over a 25 C room (the numbers of a small case)
  const par = calibrateChain([{ T: 408.15, C: 0.24, q: 2 }, { T: 346.15, C: 5.2, q: 0 }, { T: 316.15, C: 25.7, q: 0 }], 298.15);
  const src = [{ p_W: 2, use: { mode: 'cycle', on_s: 30, off_s: 1770 } }], r = useResponse(par, src), st = r.steadyOn;
  assert.ok(Math.abs(st[0] - 110) < 1e-6 && Math.abs(st[1] - 48) < 1e-6 && Math.abs(st[2] - 18) < 1e-6, 'the calibration reproduces the steady temperatures it was made from');
  const stepToBoard = st[0] - st[1];
  assert.ok(r.peak[0] - r.peak[1] > 0.9 * stepToBoard, `the part stands ${r.peak[0] - r.peak[1]} K above the board, close to its full ${stepToBoard} K`);
  assert.ok(r.peak[1] < 0.5 * st[1] && r.peak[2] < 0.1 * st[2], 'while the board and the shell barely move');
  const two = useResponse(calibrateChain([{ T: 346.15, C: 5.2, q: 2 }, { T: 316.15, C: 25.7, q: 0 }], 298.15), src);
  assert.ok(r.peak[0] > 2 * two.peak[0], `a two-node model would put the part at ${two.peak[0]} K: the third node is what keeps a short burst honest`);
  assert.ok(Math.abs(r.mean[2] - chainSteady(par, [2 * 30 / 1800, 0, 0])[2]) < 1e-9);
});

// ───────── validation, words, the op ─────────
test('validation: on_s > 0, off_s >= 0, a period of at most 7 days, numbers only', () => {
  const okc = { mode: 'cycle', on_s: 600, off_s: 1200 };
  assert.doesNotThrow(() => validateUse(null)); assert.doesNotThrow(() => validateUse(okc)); assert.doesNotThrow(() => validateUse({ mode: 'once', on_s: 600 })); assert.doesNotThrow(() => validateUse({ mode: 'continuous' }));
  assert.throws(() => validateUse({ mode: 'cycle', on_s: 0, off_s: 10 }), /on_s/);
  assert.throws(() => validateUse({ mode: 'cycle', on_s: -5, off_s: 10 }), /on_s/);
  assert.throws(() => validateUse({ mode: 'cycle', on_s: 10, off_s: -1 }), /off_s/);
  assert.throws(() => validateUse({ mode: 'cycle', on_s: 400000, off_s: 400000 }), /7 days/);
  assert.throws(() => validateUse({ mode: 'cycle', on_s: '10', off_s: 10 }), /on_s/);
  assert.throws(() => validateUse({ mode: 'once' }), /on_s/);
  assert.throws(() => validateUse({ mode: 'sometimes', on_s: 5 }), /mode/);
  assert.throws(() => validateUse([1]), /object/);
  const c = { ambient: { temperature_K: 298.15, airspeed_ms: 0, gravity: '-z' }, heat: [{ id: 'h1', target: { pcb: 'x' }, power_W: 1 }], mounts: [], loads: [], limits: {} };
  assert.doesNotThrow(() => validateConditions({ ...c, use: okc }));
  assert.throws(() => validateConditions({ ...c, use: { mode: 'cycle', on_s: 0, off_s: 1 } }), /use: on_s/);
  assert.throws(() => validateConditions({ ...c, heat: [{ ...c.heat[0], use: { mode: 'once', on_s: 0 } }] }), /heat source h1: use/);
});

test('words: the profile says itself in plain words; durations read naturally', () => {
  assert.equal(useWords(null), 'continuous'); assert.equal(useWords({ mode: 'cycle', on_s: 600, off_s: 1200 }), '10 min on, 20 min off, repeating');
  assert.equal(useWords({ mode: 'once', on_s: 900 }), 'a single 15 min run'); assert.equal(useWords({ mode: 'cycle', on_s: 30, off_s: 1770 }), '30 s every 30 min');
  assert.equal(fmtDur(60), '1 min'); assert.equal(fmtDur(5400), '1.5 h'); assert.equal(fmtDur(3 * 86400), '3 days');
  assert.equal(normUse({ mode: 'cycle', on_s: 5, off_s: 0 }), null);
  assert.deepEqual(useOfHeat({ use: { mode: 'once', on_s: 5 } }, { use: { mode: 'continuous' } }), { mode: 'continuous' }, 'a source\'s own use wins');
});

const blank = () => migrate(emptyProject());
test('set_use: global and per source, validated, undoable as one op, null clears; unknown source is refused; a use set by the AI keeps its assumed mark', () => {
  let P = applyOps(blank(), [{ op: 'set_condition', list: 'heat', item: { id: 'h1', target: { body: 'Shell' }, power_W: 2 } }]).project;
  assert.equal(P.analysis.conditions.use, undefined, 'no use key until one is set: nothing changes for a design that never sets it');
  const r = applyOps(P, [{ op: 'set_use', use: { mode: 'cycle', on_s: 600, off_s: 1200 } }]);
  assert.deepEqual(r.project.analysis.conditions.use, { mode: 'cycle', on_s: 600, off_s: 1200 }); assert.ok(r.log.some((l) => /use/.test(l)));
  assert.equal(P.analysis.conditions.use, undefined, 'the input project is not changed (undo is the previous project)');
  const own = applyOps(r.project, [{ op: 'set_use', source: 'h1', use: { mode: 'once', on_s: 60 } }]).project;
  assert.deepEqual(own.analysis.conditions.heat[0].use, { mode: 'once', on_s: 60 });
  const back = applyOps(own, [{ op: 'set_use', source: 'h1', use: null }]).project; assert.equal('use' in back.analysis.conditions.heat[0], false);
  const cleared = applyOps(own, [{ op: 'set_use', use: null }]).project; assert.equal('use' in cleared.analysis.conditions, false);
  assert.throws(() => applyOps(P, [{ op: 'set_use', use: { mode: 'cycle', on_s: 0, off_s: 5 } }]), /on_s/);
  assert.throws(() => applyOps(P, [{ op: 'set_use', source: 'nope', use: { mode: 'once', on_s: 5 } }]), /no heat source/);
  const asm = applyOps(P, [{ op: 'set_use', use: { mode: 'cycle', on_s: 20, off_s: 3580, assumed: true } }]).project;
  assert.ok(assumedOf(asm).some((a) => a.kind === 'use' && /a preset you did not choose/.test(a.text)), 'a guessed profile is ASSUMED');
  assert.equal(assumedOf(r.project).some((a) => a.kind === 'use'), false, 'a profile a person set is not');
});

// ───────── the no-key prompt ─────────
test('local prompt: plain words become set_use ops', () => {
  const P = blank(), use = (t) => { const p = localPlan(t, P); return { p, op: p.ops.find((o) => o.op === 'set_use') }; };
  assert.deepEqual(use('runs 10 minutes on and 20 off').op.use, { mode: 'cycle', on_s: 600, off_s: 1200 });
  assert.deepEqual(use('on for 30 seconds every 5 minutes').op.use, { mode: 'cycle', on_s: 30, off_s: 270 });
  assert.deepEqual(use('continuous').op.use, null);
  assert.deepEqual(use('once in a while: 20 s every hour').op.use, { mode: 'cycle', on_s: 20, off_s: 3580 });
  assert.deepEqual(use('a single 15 minute run').op.use, { mode: 'once', on_s: 900 });
  assert.deepEqual(use('one burst of 90 seconds').op.use, { mode: 'once', on_s: 90 });
  assert.deepEqual(use('on 2 hours, off 1 hour').op.use, { mode: 'cycle', on_s: 7200, off_s: 3600 });
  const vague = use('how hot does it get if it is used once in a while?').op; assert.equal(vague.use.assumed, true, 'a number the person did not give is ASSUMED'); assert.equal(vague.use.mode, 'cycle');
  assert.ok(/10 min on, 20 min off/.test(use('runs 10 minutes on and 20 off').p.say));
  assert.equal(use('make the walls 2 mm thick').op, undefined, 'a design request is not a use');
  assert.equal(use('ambient 30 C').op, undefined);
});

// ───────── Heat and Heat 3D through the real runner ─────────
const E1 = 'xyz.mdhv.thermal-estimate', E3 = 'xyz.mdhv.thermal-3d', K = 273.15;
function design({ watts = 2, ops = [], ext = null, size = [60, 40, 25] } = {}) {
  const [w, d, h] = size;
  let P = applyOps(migrate(emptyProject()), [{ type: 'box', body: 'Case', size, anchor: 'bottom', pos: [0, 0, 0] }, { type: 'box', body: 'Case', op: 'cut', size: [w - 4, d - 4, h - 4], anchor: 'bottom', pos: [0, 0, 2] }].map((feature) => ({ op: 'add_feature', feature }))).project;
  P.pcb = { ...P.pcb, components: [{ name: 'board', kind: 'box', role: 'board', box: [-25, 25, -16, 16, 6, 7.6] }, { name: 'mcu', kind: 'box', role: 'component', box: [-4, 4, -4, 4, 7.6, 9.6] }, { name: 'radio', kind: 'box', role: 'component', box: [10, 18, -4, 4, 7.6, 9.1] }] };
  P = applyOps(P, [{ op: 'set_body_material', body: 'Case', material: 'abs' }, { op: 'set_ambient', ambient: { temperature_K: 298.15 } },
    { op: 'set_condition', list: 'heat', item: { id: 'h1', target: { pcb: 'mcu' }, power_W: watts } }, ...ops]).project;
  if (ext) P.ext = { [E3]: { settings: { quality: 'draft', backend: 'cpu', ...ext } } };
  return P;
}
async function rig(P, dir, id, name) {
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P, build: null };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async (ops, o) => { const r = applyOps(box.P, ops, { actor: 'ext', extId: o.extId }); box.P = r.project; return { log: r.log }; } });
  const host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  await registry.install(await packDir(`examples/ext/${dir}`));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: [{ id, enabled: true, name, version: '0.1.0' }] }; box.build = build(box.P, wasm);
  return { runner, box };
}
const rows = (r) => Object.fromEntries(r.summary.map((x) => [x.metric, x.value]));
const CYCLE = { op: 'set_use', use: { mode: 'cycle', on_s: 600, off_s: 1200 } };

test('Heat: continuous (no use, null, or {mode:continuous}) is byte-identical: same rows, same warnings, no profile rows', async () => {
  const a = await rig(design(), 'thermal-estimate', E1, 'Thermal estimate'), b = await rig(applyOps(design(), [{ op: 'set_use', use: { mode: 'continuous' } }]).project, 'thermal-estimate', E1, 'Thermal estimate');
  try {
    const ra = await a.runner.run(a.box.P, a.box.build, E1, 'thermal-estimate'), rb = await b.runner.run(b.box.P, b.box.build, E1, 'thermal-estimate');
    assert.deepEqual(rb.summary, ra.summary); assert.deepEqual(rb.warnings, ra.warnings); assert.equal(ra.use, undefined); assert.equal(rb.use, undefined);
    assert.ok(!ra.summary.some((s) => /^(continuous_|avg_|use_|average_heat)/.test(s.metric)));
  } finally { a.box.build.dispose(); b.box.build.dispose(); }
});

test('Heat: a cycle reports the PEAK in the check rows, the average, and the left-running bound; the checks judge the peak; the field is the peak', async () => {
  const cont = await rig(design(), 'thermal-estimate', E1, 'Thermal estimate'), cyc = await rig(applyOps(design(), [CYCLE]).project, 'thermal-estimate', E1, 'Thermal estimate');
  try {
    const rc = await cont.runner.run(cont.box.P, cont.box.build, E1, 'thermal-estimate'), r = await cyc.runner.run(cyc.box.P, cyc.box.build, E1, 'thermal-estimate'), c = rows(rc), u = rows(r);
    assert.equal(u.continuous_max_component_temp, c.max_component_temp, 'the bound is the steady result at the power while on, unchanged');
    assert.equal(u.continuous_max_outer_surface_temp, c.max_outer_surface_temp);
    assert.ok(u.max_component_temp < c.max_component_temp && u.max_component_temp > u.avg_max_component_temp && u.avg_max_component_temp > 25, `peak ${u.max_component_temp}, average ${u.avg_max_component_temp}, bound ${c.max_component_temp}`);
    assert.ok(u.max_outer_surface_temp <= c.max_outer_surface_temp && u.max_outer_surface_temp > u.avg_max_outer_surface_temp);
    assert.ok(Math.abs(u.average_heat - 2 / 3) < 1e-9 && u.total_heat === 2, 'the power stays the power while on; the average is separate');
    assert.equal(u.use_settled, 1); assert.ok(u.use_settle_time > 0 && u.use_period === 1800);
    assert.equal(r.use.kind, 'periodic'); assert.equal(r.use.text, '10 min on, 20 min off, repeating'); assert.equal(r.use.assumed, false);
    assert.ok(r.warnings.some((w) => /^Use profile: 10 min on, 20 min off, repeating\. Peak and average come from a lumped chain of 3 nodes/.test(w)));
    const f = r.fields[0], fc = rc.fields[0]; assert.ok(Math.max(...f.data) < Math.max(...fc.data) && /^Peak during use/.test(f.note));
    // the average equals the steady result at the average power, to the calibration: the exact lumped identity (rise ratio = duty)
    const rise = (v) => v - 25, ratioAvg = rise(u.avg_max_component_temp) / rise(c.max_component_temp); assert.ok(Math.abs(ratioAvg - 1 / 3) < 1e-6, `average rise is a third of the left-running rise: ${ratioAvg}`);
    // a longer off time lowers the peak, a longer on time raises it
    const slow = await rig(applyOps(design(), [{ op: 'set_use', use: { mode: 'cycle', on_s: 60, off_s: 3540 } }]).project, 'thermal-estimate', E1, 'Thermal estimate'), long = await rig(applyOps(design(), [{ op: 'set_use', use: { mode: 'cycle', on_s: 3000, off_s: 600 } }]).project, 'thermal-estimate', E1, 'Thermal estimate');
    try {
      const a = rows(await slow.runner.run(slow.box.P, slow.box.build, E1, 'thermal-estimate')), b = rows(await long.runner.run(long.box.P, long.box.build, E1, 'thermal-estimate'));
      assert.ok(a.max_component_temp < u.max_component_temp && u.max_component_temp < b.max_component_temp && b.max_component_temp <= c.max_component_temp);
    } finally { slow.box.build.dispose(); long.box.build.dispose(); }
  } finally { cont.box.build.dispose(); cyc.box.build.dispose(); }
});

test('Heat: one burst peaks lower than left running and cools back; a source with its own use overrides the global one; an assumed preset is ASSUMED', async () => {
  const P = applyOps(design(), [{ op: 'set_condition', list: 'heat', item: { id: 'h2', target: { pcb: 'radio' }, power_W: 1 } }, { op: 'set_use', use: { mode: 'once', on_s: 600 } }, { op: 'set_use', source: 'h2', use: { mode: 'cycle', on_s: 30, off_s: 1770, assumed: true } }]).project;
  const burst = await rig(applyOps(design(), [{ op: 'set_use', use: { mode: 'once', on_s: 600 } }]).project, 'thermal-estimate', E1, 'Thermal estimate'), mix = await rig(P, 'thermal-estimate', E1, 'Thermal estimate');
  try {
    const rb = await burst.runner.run(burst.box.P, burst.box.build, E1, 'thermal-estimate'), b = rows(rb);
    assert.equal(rb.use.kind, 'once'); assert.ok(b.max_component_temp < b.continuous_max_component_temp && b.use_cool_time > 600, `cools after ${b.use_cool_time} s`);
    assert.ok(!('use_settle_time' in b)); assert.ok(b.avg_max_component_temp < b.max_component_temp);
    const rm = await mix.runner.run(mix.box.P, mix.box.build, E1, 'thermal-estimate'), m = rows(rm);
    assert.equal(rm.use.mixed, true); assert.equal(rm.use.assumed, true); assert.equal(m.total_heat, 3);
    assert.ok(rm.warnings.some((w) => /^ASSUMED: use of radio/.test(w)), 'the preset the person did not choose is listed as ASSUMED');
    assert.ok(m.max_component_temp <= m.continuous_max_component_temp + 1e-9);
  } finally { burst.box.build.dispose(); mix.box.build.dispose(); }
});

test('Heat 3D: continuous is unchanged; a cycle solves at the average power, reports peak <= left running, scales the part table, and says what the field is', async () => {
  const ext = { backend: 'cpu', quality: 'draft' };
  const cont = await rig(design({ ext }), 'thermal-3d', E3, 'Thermal 3D'), cyc = await rig(applyOps(design({ ext }), [CYCLE]).project, 'thermal-3d', E3, 'Thermal 3D'), same = await rig(applyOps(design({ ext }), [{ op: 'set_use', use: { mode: 'continuous' } }]).project, 'thermal-3d', E3, 'Thermal 3D');
  try {
    const rc = await cont.runner.run(cont.box.P, cont.box.build, E3, 'thermal-3d'), rs = await same.runner.run(same.box.P, same.box.build, E3, 'thermal-3d');
    assert.deepEqual(rs.summary.filter((s) => s.metric !== 'solve_seconds'), rc.summary.filter((s) => s.metric !== 'solve_seconds')); assert.equal(rc.use, undefined);
    const r = await cyc.runner.run(cyc.box.P, cyc.box.build, E3, 'thermal-3d'), c = rows(rc), u = rows(r);
    assert.equal(r.use.kind, 'periodic'); assert.equal(r.use.text, '10 min on, 20 min off, repeating');
    // the field is the steady state at the time-averaged power, a third of the continuous power. The average rise of the hottest point is a little MORE than a third
    // of the continuous rise: natural convection gets weaker as the case gets cooler (h grows as dT^0.25, so dT grows as power^0.8), and (1/3)^0.8 = 0.415.
    // Radiation and the fixed conduction paths pull it back toward 1/3, so the rise ratio sits between 1/3 and about 0.42; 0.42 is the pure-convection limit.
    const rise = (v) => v - 25;
    assert.ok(rise(u.avg_max_temp) < rise(c.max_temp) * 0.42 && rise(u.avg_max_temp) > rise(c.max_temp) * 0.25, `avg ${u.avg_max_temp} against ${c.max_temp}`);
    assert.ok(u.max_temp > u.avg_max_temp && u.max_temp < u.continuous_max_temp && u.max_outer_surface_temp < u.continuous_max_outer_surface_temp);
    assert.ok(Math.abs(u.continuous_max_temp - c.max_temp) < 0.25 * rise(c.max_temp), `the scaled bound ${u.continuous_max_temp} is close to the real continuous ${c.max_temp}`);
    assert.ok(u.continuous_max_temp >= c.max_temp - 0.05, 'and errs high, never low: convection improves with temperature');
    assert.equal(u.total_heat, 2); assert.ok(Math.abs(u.average_heat - 2 / 3) < 1e-9);
    assert.ok(/average power/.test(r.fields.find((f) => f.kind === 'voxel').note) && /Peak during use/.test(r.fields.find((f) => f.kind === 'voxel').note));
    const pm = r.summary.find((s) => s.metric === 'part_mean.mcu'), pp = r.summary.find((s) => s.metric === 'part_peak.mcu'), pc = rc.summary.find((s) => s.metric === 'part_peak.mcu');
    assert.ok(pm.part.power_W === 2 && pp.value < pc.value && pm.value < pp.value, 'part rows are time-peak and time-average, the power is the power while on');
    assert.ok(r.warnings.some((w) => /^Use profile: 10 min on, 20 min off, repeating\. The field is the steady state at the time-averaged power/.test(w)));
  } finally { cont.box.build.dispose(); cyc.box.build.dispose(); same.box.build.dispose(); }
});

test('Heat 3D: one burst solves at the power while on (the bound) and reports the burst peak; a transient run ignores the profile and says so', async () => {
  const ext = { backend: 'cpu', quality: 'draft' };
  const once = await rig(applyOps(design({ ext }), [{ op: 'set_use', use: { mode: 'once', on_s: 300 } }]).project, 'thermal-3d', E3, 'Thermal 3D'), tr = await rig(applyOps(design({ ext: { ...ext, mode: 'transient', t_end_s: 60 } }), [CYCLE]).project, 'thermal-3d', E3, 'Thermal 3D');
  try {
    const r = await once.runner.run(once.box.P, once.box.build, E3, 'thermal-3d'), u = rows(r);
    assert.equal(r.use.kind, 'once'); assert.ok(u.max_temp < u.continuous_max_temp && u.use_cool_time > 300 && !('average_heat' in u));
    assert.ok(/bound for a single 5 min run/.test(r.fields.find((f) => f.kind === 'voxel').note));
    const t = await tr.runner.run(tr.box.P, tr.box.build, E3, 'thermal-3d');
    assert.equal(t.use, undefined); assert.ok(t.warnings.some((w) => /transient run applies the power while on/.test(w)));
  } finally { once.box.build.dispose(); tr.box.build.dispose(); }
});
