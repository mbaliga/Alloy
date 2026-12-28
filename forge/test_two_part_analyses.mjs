// The analyses on a case of two halves: the vents in the lid count, a new list of vents gives a new result, and the wall a durability check offers fits the case again. The packages run as
// they do in the app, on the stand-in kernel (tools/standin/kernel.mjs), so no B-rep packages are needed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { applyOps, defaultFeature } from '../packages/core/src/model.js';
import { ventsFromFeatures, syncVents, TE_ID } from '../packages/core/src/vents.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { starterProject } from './src/starter.js';

const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, design = (o = {}) => apply(starterProject(), { op: 'design_enclosure', ...o }), clone = (x) => JSON.parse(JSON.stringify(x));
const enc = (P) => P.features.find((f) => f.type === 'enclosure'), TWO = ['clamshell', 'snap', 'slide'], HEAT3D = 'xyz.mdhv.thermal-3d', AIR = 'xyz.mdhv.airflow', HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
async function rig(P0) {
  const registry = new ExtRegistry({ store: memoryStore() }), P = clone(P0), box = { P }, api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} } }), host = new ExtHost({ createWorker: nodeWorker, api }); HOSTS.push(host);
  const DIR = { [TE_ID]: 'thermal-estimate', [HEAT3D]: 'thermal-3d', [AIR]: 'airflow' }; for (const d of Object.values(DIR)) await registry.install(await packDir('examples/ext/' + d));
  P.extensions = Object.keys(DIR).map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })); syncVents(P, null); box.build = await createLocalClient(standInSession()).build(P);
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) }), item = (ext) => runner.declared(box.P).find((d) => d.ext === ext).item.id;
  return { box, runner, item, run: (ext) => runner.run(box.P, box.build, ext, item(ext), { timeoutMs: 100000 }) };
}
const val = (r, m) => r.summary.find((s) => s.metric === m).value;

test('both rows of vents of a two-part case are measured, the one in the lid too; the rear cap of a sleeve is still no wall', () => {
  const s = ventsFromFeatures(design());
  for (const architecture of TWO) {
    const P = design({ architecture }), m = ventsFromFeatures(P); assert.deepEqual(m.vents.map((v) => v.face), ['-y', '+y'], architecture); assert.equal(m.total_mm2, s.total_mm2, architecture); assert.deepEqual(P.ext[TE_ID].vents.length, 2);
    assert.match(applyOps(starterProject(), [{ op: 'design_enclosure', architecture }], { actor: 'user' }).log.join('\n'), /\(230 mm² each row\)/);
    const Q = clone(P); Q.features.push(defaultFeature('hole', { name: 'Wrong half', body: 'Shell', d: '5', depth: '2', dir: '-y', pos: ['0', String(m.shell.hi[1] + 0.1), '0'], op: 'cut' })); assert.equal(ventsFromFeatures(Q).total_mm2, m.total_mm2, 'a hole in the base at the height of the lid opens nothing');
    const R = clone(P); enc(R).capBody = 'Top'; for (const f of R.features) if (f.body === 'Cap') f.body = 'Top'; assert.equal(ventsFromFeatures(R).total_mm2, m.total_mm2, 'whatever the lid is called');
  }
  const C = design(); C.features.push(defaultFeature('hole', { name: 'In the cap', body: 'Cap', d: '5', depth: '0', dir: '-x', pos: ['60', '4', '0'], op: 'cut' })); assert.equal(ventsFromFeatures(C).total_mm2, s.total_mm2);
});

test('Heat and Heat 3D run cooler with the lid open than with the lid row closed', async () => {
  const P = design({ architecture: 'clamshell', power_W: 2.5 }), closed = clone(P); for (const f of closed.features) if (f.row === 'top') f.suppressed = true;
  const a = await rig(P), b = await rig(closed);
  for (const [ext, m] of [[TE_ID, null], [HEAT3D, 'max_outer_surface_temp']]) { const x = await a.run(ext), y = await b.run(ext), row = m || x.summary.find((s) => /max.*temp/.test(s.metric)).metric; assert.ok(val(x, 'heat_through_vents') > 0.3, ext); assert.ok(val(x, row) < val(y, row) - 5, `${ext}: ${val(x, row)} against ${val(y, row)}`); }
}, { timeout: 110000 });

test('a changed list of vents is a new question for the analyses that read it, also when the shape is the same', async () => {
  const g = await rig(design({ architecture: 'clamshell', power_W: 1 })), a = await g.run(HEAT3D); assert.equal((await g.run(HEAT3D)).inputsHash, a.inputsHash);
  g.box.P = clone(g.box.P); g.box.P.ext[TE_ID].vents = g.box.P.ext[TE_ID].vents.slice(0, 1).map((v) => ({ ...v, by: 'hand' })); const b = await g.run(HEAT3D); assert.notEqual(b.inputsHash, a.inputsHash); assert.notEqual(val(b, 'max_temp'), val(a, 'max_temp'));
}, { timeout: 110000 });

test('the thicker wall Fatigue, Modes and Shock offer fits a designed case again; the snaps, the vents and the size stay', () => {
  const names = {}; new Function('out', fs.readFileSync('analysis/shared/names.js', 'utf8') + ';Object.assign(out,{ownName,ownFlagIds,thickerWall});')(names);
  for (const d of ['fatigue', 'modal', 'shock']) { const s = fs.readFileSync(`examples/ext/${d}/main.js`, 'utf8'); assert.match(s, /thickerWall\(enc\)/); assert.doesNotMatch(s, /set: \{ wall: nw \}/); }
  for (const architecture of ['snap', 'sleeve', 'slide']) {
    const P = design({ architecture }), w = names.thickerWall(enc(P)); assert.equal(w.ops[0].op, 'design_enclosure'); const Q = apply(P, ...w.ops); assert.equal(enc(Q).wall, w.to); assert.equal(Q.ext[TE_ID].vents.length, 2);
    if (architecture === 'snap') assert.ok(applyOps(P, w.ops, { actor: 'user' }).log.some((l) => /^~ snaps: 4/.test(l)), 'its snaps are sized for the new wall');
  }
  const L = design(); enc(L).wall = 'skin * 2'; assert.equal(names.thickerWall(enc(L)).ops[0].wall, 2.4); enc(L).wall = '6'; assert.equal(names.thickerWall(enc(L)), null);
  assert.deepEqual(names.thickerWall({ id: 'x', type: 'shell_box', wall: '2' }).ops, [{ op: 'update_feature', id: 'x', set: { wall: '2.8' } }]); assert.equal(names.thickerWall({ id: 'x', type: 'enclosure', wall: 't' }).ops[0].set.wall, '(t) + 0.8');
  const used = new Set(); assert.deepEqual(['Корпус', 'Крышка', 'R1 2', 'R1/2', 'Shell'].map((n) => names.ownName(used, n, 24)), ['part', 'part_2', 'R1_2', 'R1_2_2', 'Shell']);
  assert.deepEqual(names.ownFlagIds([{ id: 'a' }, { id: 'a' }, { id: 'b' }]).map((f) => f.id), ['a', 'a_2', 'b']);
});
