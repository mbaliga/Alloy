// Strain relief and Battery bay (two templates). Headless, through the same path as the app: installed into a real registry, run in the
// real Worker host, expanded by the resolver, built by the B-rep kernel. Run with `npm test`, or alone with
// `node --test test_strain_battery.mjs`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { makeKernel } from './tools/benchmark/run.mjs';
import { syntheticBoards } from './tools/benchmark/boards.mjs';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { enclosureFrame, findTemplate } from '../packages/core/src/ext/templates.js';
import { localPlan } from './src/local-prompt.js';
import { packDir } from './tools/pack-ext.mjs';

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const SR = 'xyz.mdhv.strain-relief', BB = 'xyz.mdhv.battery-bay';
let client, reg, host, res, boards;
before(async () => {
  ({ client } = await makeKernel()); reg = new ExtRegistry({ store: memoryStore() }); boards = syntheticBoards();
  host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get() {}, set() {} } }) });
  res = createResolver({ registry: reg, host });
  for (const d of ['strain-relief', 'battery-bay']) await reg.install(await packDir(`examples/ext/${d}`));
});
after(() => host && host.stopAll());

const designed = (arch, i = 0) => applyOps(boards[i].build(), [{ op: 'design_enclosure', asset: 'a1', architecture: arch }], { actor: 'user' }).project;
const add = (P, template, set = {}) => applyOps(P, [{ op: 'apply_template', template, set }]).project;
async function run(P) {
  const prep = await res.prepare(P), b = await client.build(prep.project); res.mergeStatus(b, prep, P);
  try {
    const sc = res.mergeChecks(await b.check({}), await res.checkRows(P, { build: b })), sh = b.bodies.find((x) => x.name === 'Shell'), f = P.features.find((x) => x.template);
    return { sc, prep, status: b.status[f.id], shell: { volume: sh.volume, solids: sh.solids, valid: sh.valid, bbox: sh.bbox } };
  } finally { b.dispose(); }
}
const failing = (sc) => sc.checks.filter((c) => !c.pass).map((c) => `${c.label}: ${c.detail}`);
const row = (sc, id) => sc.checks.find((c) => c.id === id);
const sound = (r, what) => { assert.equal(r.status.ok, true, `${what}: ${JSON.stringify(r.status)}`); assert.equal(r.shell.valid, true, what); assert.equal(r.shell.solids, 1, `${what}: one solid`); assert.equal(r.sc.passed, true, `${what}: ${failing(r.sc).join('; ')}`); };

test('frame: the parts inside are listed, and a tagged opening says what part it is for', () => {
  const F = enclosureFrame(designed('sleeve'));
  assert.ok(F.inside.some((o) => o.kind === 'board') && F.inside.some((o) => o.kind === 'part'), JSON.stringify(F.inside.map((o) => o.kind)));
  assert.ok(F.inside.every((o) => o.box.length === 6 && o.box.every(Number.isFinite)));
});

test('strain-relief: on every architecture it fuses to the base as one valid solid and every check passes', async () => {
  for (const arch of ['sleeve', 'clamshell', 'snap', 'slide']) {
    const r = await run(add(designed(arch), 'strain-relief')); sound(r, arch);
    assert.match(row(r.sc, `${SR}:relief-grip`).detail, /2\.5 mm tie holds the 5 mm cable on three ribs/);
  }
});

test('strain-relief: a cable hole goes through the wall into free room; a plugged cable is held behind its connector', async () => {
  const hole = await run(add(designed('sleeve', 2), 'strain-relief', { exit: 'hole', cable: 3 })); sound(hole, 'hole');
  assert.match(row(hole.sc, `${SR}:relief-fused`).detail, /the 3\.6 mm hole is clear of the parts inside/);
  const port = await run(add(designed('clamshell'), 'strain-relief', { exit: 'port' })); sound(port, 'port');
  assert.match(row(port.sc, `${SR}:relief-fused`).detail, /the plug of HDMI has its room/);
});

test('strain-relief: with no room it builds nothing, and says why and what would fit', async () => {
  const r = await run(add(designed('sleeve', 1), 'strain-relief'));
  assert.equal(r.status.ok, false); assert.equal(r.shell.valid, true, 'the case itself is untouched');
  assert.match(row(r.sc, `${SR}:relief-grip`).detail, /too low for a 5 mm cable \(up to 4 mm fits\)/);
  assert.match((await run(add(designed('sleeve'), 'strain-relief', { cable: 20 }))).status.error, /a 20 mm cable is outside the 1\.5 to 14 mm/);
});

test('strain-relief: an LED opening is not taken for a cable (S05)', async () => {
  const r = await run(add(designed('clamshell', 4), 'strain-relief', { exit: 'port' }));
  assert.equal(r.status.ok, false); assert.match(r.status.error, /no connector opens through/);
});

test('strain-relief: a cable given as a sum is checked with the size it was built with', async () => {
  const r = await run(add(designed('clamshell'), 'strain-relief', { cable: '2 * 2.5' })); sound(r, 'a sum');
  assert.match(row(r.sc, `${SR}:relief-grip`).detail, /holds the 5 mm cable/);
});

test('battery-bay: on every architecture two AA cells hang under the base as one valid solid, the vents keep their air', async () => {
  for (const arch of ['sleeve', 'clamshell', 'snap', 'slide']) {
    const P0 = designed(arch), F = enclosureFrame(P0), r = await run(add(P0, 'battery-bay')); sound(r, arch);
    assert.match(row(r.sc, `${BB}:bay-cells`).detail, /2 × AA in series, about 3 V/);
    assert.match(row(r.sc, `${BB}:bay-fused`).detail, /it stands 3 mm off so the 5 openings underneath still get air/);
    assert.ok(r.shell.bbox.min[1] < F.bottom.y - 15, 'the bay hangs below the case');
  }
});

test('battery-bay: small crowded boards (S02, S06, S09 as a clamshell) still get a joined bay: the arms and posts move clear of the case screws', async () => {
  for (const i of [1, 5, 8]) sound(await run(add(designed('clamshell', i), 'battery-bay')), boards[i].id);
});

test('battery-bay: other cells and counts; a lithium cell says the bay has no fuse', async () => {
  const one = await run(add(designed('slide', 6), 'battery-bay', { cell: '18650', count: 1 })); sound(one, '18650');
  assert.match(row(one.sc, `${BB}:bay-cells`).detail, /1 × 18650, about 3\.6 V.*the bay has no fuse/);
  const four = await run(add(designed('snap', 2), 'battery-bay', { count: 4, wiring: 'parallel' })); sound(four, 'four');
  assert.match(row(four.sc, `${BB}:bay-cells`).detail, /4 × AA in parallel, about 1\.5 V/);
});

test('battery-bay: each check fails when it should, and says what to change', async () => {
  const rows = async (set) => res.checkRows(add(designed('sleeve'), 'battery-bay', set), { build: null }), of = (rs, id) => rs.find((r) => r.id === `${BB}:${id}`);
  let rs = await rows({ contactRoom: 1 }); assert.equal(of(rs, 'bay-cells').pass, false); assert.match(of(rs, 'bay-cells').detail, /at least 2 mm/);
  rs = await rows({ arm: 4 }); assert.equal(of(rs, 'bay-grip').pass, false); assert.match(of(rs, 'bay-grip').detail, /make them thinner/);
  rs = await rows({ arm: 0.5 }); assert.match(of(rs, 'bay-grip').detail, /at least 0\.8 mm/);
  rs = await rows({ count: 6 }); assert.match(of(rs, 'bay-cells').detail, /the bay holds 1 to 4/);
  const under = designed('snap', 3), cut = under.pcb.cutouts.find((c) => c.name === 'port: BUTTON'); cut.box = ['0', '5', '-8', '-3', '-2.5', '2.5']; // the same button, opening underneath
  const b = await run(add(under, 'battery-bay'));
  assert.match(row(b.sc, `${BB}:bay-fused`).detail, /the plate is in front of BUTTON/); assert.equal(b.sc.passed, false);
});

test('rules: plain words add them with the right fields', () => {
  const P = designed('sleeve'), op = (t) => localPlan(t, P).ops.find((o) => o.op === 'apply_template');
  assert.equal(op('add a strain relief for the cable').template, `${SR}/strain-relief`);
  const b = op('add a battery holder for three 18650'); assert.equal(b.template, `${BB}/battery-bay`); assert.equal(b.set.cell, '18650'); assert.equal(+b.set.count, 3);
  assert.equal(findTemplate('battery-bay').quality, 'typical');
});
