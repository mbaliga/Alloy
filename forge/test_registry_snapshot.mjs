// The ops the snapshot merge added (set_part_role, set_use, and the new design_enclosure options fit / organic) reach every caller of the tool registry:
// the command line and the in-app agent. Each is called through createToolRegistry().call('apply_ops'), built and checked through the registry,
// and named in the model prompt (src/ai.js) and in the registry's apply_ops description. Run: node --test test_registry_snapshot.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { createToolRegistry, TOOL_SPECS } from './src/tools/registry.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { planRoles } from './src/role-words.js';
import { readUse } from './src/use-words.js';
import { boardProject } from './tools/synth-boards.mjs';

let client;
before(async () => { const oc = await initOC(); R.setOC(oc); client = createLocalClient(createSession(makeOps(R, oc))); });
const holder = (P, actor) => { const h = { P }; h.reg = createToolRegistry({ ...(actor ? { actor } : {}), client, getProject: () => h.P, setProject: (n) => { h.P = n; }, now: () => 0 }); return h; };
const NEW_OPS = ['set_part_role', 'set_use'];

test('every new op is named in the model prompt and in the registry\'s apply_ops description', () => {
  for (const op of NEW_OPS) assert.ok(systemPrompt().includes(`"op":"${op}"`), `${op} is in the model prompt`);
  assert.match(systemPrompt(), /"fit":"tight\|normal"/, 'design_enclosure fit is in the prompt');
  assert.match(systemPrompt(), /monolith\|bullet\|cell\|organic/, 'the organic style is in the prompt');
  const d = TOOL_SPECS.find((t) => t.name === 'apply_ops').description;
  for (const op of NEW_OPS) assert.ok(d.includes(op), `${op} is in the apply_ops description`);
});

test('set_part_role through apply_ops: a family sticks out, the enclosure is rebuilt around it, build and check run through the registry', async () => {
  const h = holder(boardProject('thin board, no tall parts (30 x 18)'));
  const fam = (await h.reg.call('read_project', {})).result.project.assets.a1.families;
  assert.ok(fam && fam.length, 'the model can read the families it names in set_part_role');
  const r1 = await h.reg.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1', style: 'monolith', fit: 'tight' }] });
  assert.equal(r1.ok, true, r1.error);
  const r2 = await h.reg.call('apply_ops', { ops: [{ op: 'set_part_role', asset: 'a1', part: 'PAD', role: 'sticks', face: '+x' }, { op: 'design_enclosure', asset: 'a1' }] });
  assert.equal(r2.ok, true, r2.error); assert.match(r2.result.log.join('\n'), /PAD/);
  assert.equal(h.P.assets.a1.parts.find((p) => p.name === 'PAD').role, 'sticks');
  const bad = await h.reg.call('apply_ops', { ops: [{ op: 'set_part_role', asset: 'a1', part: 'PAD', role: 'nonsense' }] });
  assert.equal(bad.ok, false); assert.match(bad.error, /role must be one of/);
  const b = await h.reg.call('build', {}); assert.equal(b.ok, true, b.error); assert.equal(b.result.ok, true, JSON.stringify(b.result.failing)); assert.ok(b.result.bodies.length >= 1);
  const c = await h.reg.call('check', {}); assert.equal(c.ok, true, c.error); assert.ok(c.result.checks.some((x) => x.id === 'bodies' && x.pass));
  h.reg.dispose();
});

test('set_use through apply_ops: the device use profile, global and per heat source; invalid use is refused', async () => {
  const h = holder(boardProject('thin board, no tall parts (30 x 18)'));
  await h.reg.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1' }] });
  const ok = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', use: { mode: 'cycle', on_s: 600, off_s: 1200 } }, { op: 'set_condition', list: 'heat', item: { id: 'u1', target: { body: Object.keys(h.P.bodies || {})[0] || 'Shell' }, power_W: 2 } }] });
  if (!ok.ok) { // the body name depends on the enclosure; fall back to a body of the build
    const b = await h.reg.call('build', {}); const name = b.result.bodies[0].name;
    const again = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', use: { mode: 'cycle', on_s: 600, off_s: 1200 } }, { op: 'set_condition', list: 'heat', item: { id: 'u1', target: { body: name }, power_W: 2 } }] });
    assert.equal(again.ok, true, again.error);
  }
  assert.deepEqual(h.P.analysis.conditions.use, { mode: 'cycle', on_s: 600, off_s: 1200 });
  const own = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', source: 'u1', use: { mode: 'once', on_s: 30 } }] }); assert.equal(own.ok, true, own.error);
  assert.deepEqual(h.P.analysis.conditions.heat.find((x) => x.id === 'u1').use, { mode: 'once', on_s: 30 });
  assert.ok(JSON.stringify((await h.reg.call('read_project', {})).result.project.analysis).includes('600'), 'the model reads the use back');
  const bad1 = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', source: 'nope', use: null }] }); assert.equal(bad1.ok, false); assert.match(bad1.error, /no heat source/);
  const bad2 = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', use: { mode: 'cycle', on_s: -1, off_s: 5 } }] }); assert.equal(bad2.ok, false);
  const clr = await h.reg.call('apply_ops', { ops: [{ op: 'set_use', source: 'u1', use: null }, { op: 'set_use', use: null }] }); assert.equal(clr.ok, true, clr.error);
  assert.equal(h.P.analysis.conditions.use, undefined);
  h.reg.dispose();
});

test('design_enclosure fit and the organic style are accepted through apply_ops and build', async () => {
  for (const o of [{ fit: 'tight' }, { style: 'organic' }]) {
    const h = holder(boardProject('thin board, no tall parts (30 x 18)'));
    const r = await h.reg.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1', ...o }] }); assert.equal(r.ok, true, JSON.stringify(o) + r.error);
    const b = await h.reg.call('build', {}); assert.equal(b.ok, true, b.error); assert.equal(b.result.ok, true, JSON.stringify(o) + JSON.stringify(b.result.failing));
    h.reg.dispose();
  }
});

test('neither new op is user-only: the "ai" registry and the CLI\'s "user" registry both apply them', async () => {
  for (const actor of [undefined, 'user']) {
    const h = holder(boardProject('thin board, no tall parts (30 x 18)'), actor);
    const r = await h.reg.call('apply_ops', { ops: [{ op: 'set_part_role', asset: 'a1', part: 'PAD', role: 'out' }, { op: 'set_use', use: { mode: 'continuous' } }] });
    assert.equal(r.ok, true, `${actor || 'ai'}: ${r.error}`);
  }
});

test('rules words: plain words read into the new ops (the no-key path), and those ops apply through the registry', async () => {
  const P = boardProject('thin board, no tall parts (30 x 18)');
  const pl = planRoles('leave out the pad', P); assert.ok(pl && pl.ops[0].op === 'set_part_role' && pl.ops[0].role === 'out', JSON.stringify(pl));
  const u = readUse('runs 10 minutes on and 20 off'); assert.deepEqual(u.use, { mode: 'cycle', on_s: 600, off_s: 1200 });
  const h = holder(P);
  const r = await h.reg.call('apply_ops', { ops: [...pl.ops, { op: 'set_use', use: u.use }] }); assert.equal(r.ok, true, r.error);
});
