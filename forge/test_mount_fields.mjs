// A package check judges the numbers the case was built with: the same row whether a field holds 1.5, "gap+0" or "gap*3/2", for every number field of every shipped package that reads its own fields.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { readdir, readFile } from 'node:fs/promises';
import { applyOps, emptyProject, typeDef } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { packDir } from './tools/pack-ext.mjs';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const reg = new ExtRegistry({ store: memoryStore() }), host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get: () => null, set() {} } }) }), res = createResolver({ registry: reg, host }), S = standInSession();
after(() => host.stopAll());
const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
async function rows(P, id) { const prep = await res.prepare(P), b = await S.build(prep.project); const r = (await res.checkRows(P, { build: b })).filter((x) => x.ext === id); S.dispose(b.id); return r.map((x) => `${x.pass} ${x.detail}`); }

test('no shipped package reads the text of a field in a check', async () => {
  for (const d of await readdir('examples/ext')) { const src = await readFile(`examples/ext/${d}/main.js`, 'utf8').catch(() => ''); if (/checks\.register/.test(src)) { assert.doesNotMatch(src, /p\.expr/, d); assert.match(src, /input\.values/, d); } }
});
test('a number, a parameter and a sum give the same rows in every package, field by field', async () => {
  for (const [dir, ops] of [['din-rail', [{ op: 'apply_template', template: 'din-rail' }]], ['wall-mount', [{ op: 'apply_template', template: 'wall-mount' }]], ['desk-stand', [{ op: 'apply_template', template: 'desk-stand' }]], ['sample-rib', null]]) {
    const pkg = (await reg.install(await packDir(`examples/ext/${dir}`))).pkg, id = pkg.manifest.id; let P = run(starterProject(), [{ op: 'design_enclosure' }]);
    if (ops) P = run(P, ops); else P = run(P, [{ op: 'set_extension', id, name: dir, version: '0.1.0', checks: ['rib-thickness'], enabled: true }, { op: 'add_feature', feature: { type: `${id}/rib`, name: 'Rib', body: 'Shell' } }]);
    const f = P.features.find((x) => x.ext === id || x.type.startsWith(id)), nums = typeDef(f.type).fields.filter((x) => x.kind === 'num'); assert.ok(nums.length, dir); let differ = 0; const base = JSON.stringify(await rows(P, id));
    for (const fd of nums) for (const k of [0.25, 4]) {
      const v = +(Number(f[fd.k]) * k || k).toFixed(3), Q = (expr) => run(P, [{ op: 'set_param', name: 'gap', expr: String(v / 2) }, { op: 'update_feature', id: f.id, set: { [fd.k]: expr } }]);
      const plain = await rows(Q(String(v)), id); if (JSON.stringify(plain) !== base) differ++;
      for (const e of ['gap*2', '(gap*4)/2']) assert.deepEqual(await rows(Q(e), id), plain, `${dir} ${fd.k} ${e}`);
    }
    assert.ok(differ, `${dir}: no value of any field changes its rows`);
    const bad = run(P, [{ op: 'update_feature', id: f.id, set: { [nums[0].k]: '1' } }]); bad.features.find((x) => x.id === f.id)[nums[0].k] = 'nothing_like_this'; const r = await rows(bad, id); assert.ok(r.some((x) => /^false .*cannot be worked out/.test(x)), `${dir}: ${r.join(' | ')}`);
  }
});
