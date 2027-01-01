// The case is the box around the electronics. A foot, an ear, a clip, a stand or a plate beside it is in the design but is not the case: it never makes a heat estimate
// cooler by making that box bigger, and what the analyses say of the air inside and the vents is about the case alone.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { caseBox } from '../packages/core/src/analysis/case-box.js';
import { ventsFromFeatures } from '../packages/core/src/vents.js';
import { templateList } from '../packages/core/src/ext/templates.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { packDir } from './tools/pack-ext.mjs';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const S = standInSession(), wasm = await Module(); wasm.setup();
const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, design = (o = {}) => run(starterProject(), [{ op: 'design_enclosure', power_W: 2.5, ...o }]);
const core = (pkg) => { const c = {}; new Function('__core', fs.readFileSync(`examples/ext/${pkg}/main.js`, 'utf8'))(c); return c; }, heat = core('thermal-estimate'), flow = core('airflow'), solid = core('thermal-3d');
const block = (name, pos, size, body = name) => ({ op: 'add_feature', feature: { type: 'box', name, body, op: 'add', size: size.map(String), anchor: 'center', pos: pos.map(String) } });
const estimate = (P, b) => { const i = prepareInput(P, b, { analysis: 'thermal-estimate' }), r = heat.thermalModel(i, { vents: (i.project.ext['xyz.mdhv.thermal-estimate'] || {}).vents || [] }), at = (m) => r.summary.find((s) => s.metric === m).value; return { i, r, air: at('internal_air_temp'), part: at('max_component_temp'), out: at('max_outer_surface_temp') }; };
/** Not cooler than the case alone, to a tenth of a degree. */
const holds = (x, alone, what) => { for (const k of ['air', 'part', 'out']) assert.ok(x[k] >= alone[k] - 0.1, `${what}: ${k} ${x[k].toFixed(1)} °C, the case alone ${alone[k].toFixed(1)} °C`); };

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const registry = new ExtRegistry({ store: memoryStore() }), host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get() {}, set() {} } }) }); after(() => host.stopAll());
for (const d of fs.readdirSync('examples/ext').filter((x) => fs.existsSync(`examples/ext/${x}/alloy-extension.json`) && /"templates"/.test(fs.readFileSync(`examples/ext/${x}/alloy-extension.json`, 'utf8')))) await registry.install(await packDir(`examples/ext/${d}`));
const resolver = createResolver({ registry, host });
const mounted = async (P, t) => { const Q = (await resolver.prepare(run(P, [{ op: 'apply_template', template: `${t.ext}/${t.id}` }]))).project; Q.extensions = []; return Q; };

test('no bundled mount, foot or stand makes the simple heat estimate cooler, in any kind of case', async () => {
  const list = templateList(); assert.ok(list.length >= 3, 'the bundled mounts are read');
  for (const architecture of ['sleeve', 'clamshell', 'snap', 'slide']) {
    const P = design({ architecture }), b0 = await S.build(P), alone = estimate(P, b0); assert.equal(alone.i.setup.case, undefined, 'a case with nothing added is judged as before'); S.dispose(b0.id);
    for (const t of list) { let Q; try { Q = await mounted(P, t); } catch (e) { assert.match(e.message, /clamshell|sleeve|slide|snap|lid/i); continue; } const b = await S.build(Q), x = estimate(Q, b); holds(x, alone, `${architecture} with ${t.id}`); assert.ok(x.part < alone.part + 8, `${architecture} with ${t.id}: ${x.part}`); assert.match(x.i.setup.warnings.join(' '), /stands out of the case/); S.dispose(b.id); }
  }
});
test('nor does a foot, a plate or a boss a person adds, joined to the case or beside it, on any side and of any size', async () => {
  const P = design(), b0 = await S.build(P), alone = estimate(P, b0), bb = caseBox(P, alone.i.bodies); S.dispose(b0.id);
  const mid = [0, 1, 2].map((k) => (bb.lo[k] + bb.hi[k]) / 2);
  for (const body of ['Shell', 'Stand']) for (let k = 0; k < 3; k++) for (const s of [1, -1]) for (const [w, t] of [[8, 5], [40, 4], [160, 3]]) {
    const pos = mid.slice(), size = [w, w, w]; size[k] = t; pos[k] = (s > 0 ? bb.hi[k] : bb.lo[k]) + s * (t / 2 - (body === 'Shell' ? 0.2 : 0));
    const Q = run(P, [block('Extra', pos, size, body)]), b = await S.build(Q), x = estimate(Q, b), what = `${body} ${w}×${t} on ${s > 0 ? '+' : '-'}${'xyz'[k]}`; holds(x, alone, what);
    for (let q = 0; q < 3; q++) assert.ok(Math.abs(x.r.bb.size[q] - (bb.hi[q] - bb.lo[q])) < 0.05, `${what}: the case is ${x.r.bb.size}`);
    if (body === 'Stand') { assert.deepEqual(x.i.setup.case.left, ['Stand']); assert.match(x.i.setup.warnings.join(' '), /"Stand" is not part of the case/); }
    S.dispose(b.id);
  }
});
test('a case drawn by hand is told from its feet, its plate and the block beside it', () => {
  const shell = (open) => ({ op: 'add_feature', feature: { type: 'shell_box', name: 'Case', body: 'Case', op: 'add', size: ['80', '60', '30'], wall: '2', open, pos: ['0', '0', '0'] } });
  const feet = [[-35, -25], [35, -25], [-35, 25], [35, 25]].map(([x, y], i) => block(`Foot ${i}`, [x, y, -3], [10, 10, 7], 'Case')), lid = block('Lid', [0, 0, 31], [80, 60, 2]);
  for (const [what, ops, hi, bodies] of [['closed, with feet', [shell('none'), ...feet], 30, ['Case']], ['a plate on a leg', [shell('none'), block('Plate', [0, 0, -6], [140, 120, 3], 'Case'), block('Leg', [0, 0, -2.5], [10, 10, 5], 'Case')], 30, ['Case']],
    ['a tray, a lid and a stand', [shell('top'), lid, block('Stand', [0, 0, -10], [140, 120, 4])], 32, ['Case', 'Lid']], ['an open tray and a stand', [shell('top'), block('Stand', [0, 0, -10], [140, 120, 4])], 30, ['Case']]]) {
    const P = run(emptyProject(), ops), c = caseBox(P, prepareInput(P, build(P, wasm)).bodies);
    assert.deepEqual(c.bodies.sort(), bodies, what); assert.deepEqual([...c.lo, ...c.hi].map(Math.round), [-40, -30, 0, 40, 30, hi], what);
    assert.ok(c.wall_mm === null || Math.abs(c.wall_mm - 2) < 0.2, `${what}: wall ${c.wall_mm}`);
  }
  const plain = run(emptyProject(), [shell('none')]); assert.equal(prepareInput(plain, build(plain, wasm)).setup.case, undefined);
});
test('a plate against a vent closes it, a plate away from it does not, and every heat analysis reads the same openings', async () => {
  const P = design(), b0 = await S.build(P), full = ventsFromFeatures(P, b0, { final: true }).total_mm2, lo = b0.bodies[0].bbox.min[1]; S.dispose(b0.id);
  for (const [gap, open] of [[0, false], [0.2, false], [6, true], [50, true]]) {
    const Q = run(P, [block('Stand', [0, lo - gap - 2, 0], [120, 4, 120])]), b = await S.build(Q), sum = (analysis) => (prepareInput(Q, b, { analysis }).project.ext['xyz.mdhv.thermal-estimate'].vents || []).reduce((t, v) => t + v.area_mm2, 0);
    assert.equal(sum('thermal-estimate') > full - 1, open, `${gap} mm off: ${sum('thermal-estimate')} of ${full}`); assert.equal(sum('thermal-3d'), sum('thermal-estimate')); assert.equal(sum('airflow'), sum('thermal-estimate')); S.dispose(b.id);
  }
});
test('Airflow finds the vents of a case on feet, and counts only the air inside it', async () => {
  const P = design(), Q = run(P, [block('Foot', [0, -8, 0], [20, 10, 10], 'Shell'), block('Stand', [0, -40, 0], [90, 4, 60])]), seen = [];
  for (const X of [P, Q]) {
    const b = await S.build(X), i = prepareInput(X, b, { analysis: 'airflow' }), D = flow.buildDomain(i, { ...flow.DEFAULTS, quality: 'normal', h_mm: 1.6, freeSpeed: 1, flow_dir: '+x', fans: [], margin_mm: 10 }, { device: 'laptop', backendKind: 'cpu' }); seen.push(D); S.dispose(b.id);
  }
  const [a, b] = seen, span = (D) => [0, 1, 2].map((k) => D.bi1[k] - D.bi0[k]); span(a).forEach((n, k) => assert.ok(Math.abs(n - span(b)[k]) <= 1, `${span(a)} and ${span(b)}`)); assert.ok(a.opened.components > 0 && b.opened.components >= a.opened.components / 2, `${a.opened.components} openings, ${b.opened.components} with feet`);
});
const three = (P, b, o = { h_mm: 1.15 }) => solid.simulateSync(prepareInput(P, b, { analysis: 'thermal-3d' }), o).maxCK - 273.15;
test('Heat stays close to Heat 3D or on the warm side of it, and neither is made cooler by what stands beside the case', async () => {
  const P = design(), b0 = await S.build(P), alone = three(P, b0), lo = b0.bodies[0].bbox.min[1]; S.dispose(b0.id);
  for (const [what, Q] of [['alone', P], ['ears', await mounted(P, templateList().find((t) => /wall/.test(t.id)))], ['a stand', await mounted(P, templateList().find((t) => /stand/.test(t.id)))], ['a plate beside it', run(P, [block('Stand', [0, lo - 12, 0], [160, 4, 120])])], ['a sliding lid', design({ architecture: 'slide' })]]) {
    const b = await S.build(Q), heat3 = three(Q, b), h = estimate(Q, b).part; S.dispose(b.id);
    assert.ok(h >= heat3 - 3, `${what}: Heat ${h.toFixed(1)} °C, Heat 3D ${heat3.toFixed(1)} °C`); if (what !== 'a sliding lid') assert.ok(heat3 >= alone - 3, `${what}: Heat 3D ${heat3.toFixed(1)} °C, the case alone ${alone.toFixed(1)} °C`);
  }
});
test('Heat 3D gives one answer for a vented case, however its voxels fall on the walls', async () => {
  for (const architecture of ['slide', 'snap']) {
    const P = design({ architecture }), b = await S.build(P), t = [1.15, 1.044, 1, 0.8].map((h_mm) => three(P, b, { h_mm })); S.dispose(b.id);
    assert.ok(Math.max(...t) - Math.min(...t) < 4, `${architecture}: ${t.map((x) => x.toFixed(1))} °C at 1.15, 1.044, 1 and 0.8 mm`);
  }
});
