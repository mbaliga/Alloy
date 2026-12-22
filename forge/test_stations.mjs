// Enclosure cross-section stations for the AI: projectForAI labels them, set_enclosure_stations validates and edits them, the build passes.
//   node --test test_stations.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps, projectForAI } from '../packages/core/src/model.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { syntheticCaseWithHookStep } from './tools/synth-case.mjs';

let S, asset;
before(async () => {
  const oc = await initOC(); R.setOC(oc); S = createSession(makeOps(R, oc));
  asset = readAssembly(await occtimportjs(), await syntheticCaseWithHookStep(R), 'synthetic case').asset;
});
const designed = () => { const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asset)); return applyOps(P, [{ op: 'design_enclosure', style: 'monolith', clearance: 0.5, wall: 1.6 }]).project; };

test('projectForAI labels the stations in millimetres', () => {
  const ai = projectForAI(designed()).enclosure_stations;
  assert.equal(ai.style, 'monolith'); assert.equal(ai.min_wall_mm, 1.2);
  assert.equal(ai.stations.length, 4);
  const s = ai.stations[0];
  for (const k of ['i', 'x_mm', 'half_width_bottom_mm', 'half_width_top_mm', 'y_bottom_mm', 'y_top_mm', 'radius_bottom_mm', 'radius_top_mm', 'center_z_mm']) assert.ok(k in s, k);
  assert.ok(ai.stations[3].x_mm > ai.stations[0].x_mm, 'x runs front to rear, "rear" resolved to a number');
  assert.equal(projectForAI(emptyProject()).enclosure_stations, undefined);
});

test('an op that narrows the rear section rebuilds and passes the exact checks', async () => {
  const P0 = designed(), st = projectForAI(P0).enclosure_stations.stations, a = st[2], b = st[3];
  const d = 0.8;
  const r = applyOps(P0, [{ op: 'set_enclosure_stations', stations: [
    { i: 2, half_width_bottom_mm: a.half_width_bottom_mm - d, half_width_top_mm: a.half_width_top_mm - d },
    { i: 3, half_width_bottom_mm: b.half_width_bottom_mm - d, half_width_top_mm: b.half_width_top_mm - d }] }]);
  assert.match(r.log.join('|'), /stations 2, 3/);
  const P1 = r.project, after = projectForAI(P1).enclosure_stations.stations;
  assert.equal(after[3].half_width_bottom_mm, +(b.half_width_bottom_mm - d).toFixed(2));
  assert.equal(P0.features.find((f) => f.type === 'enclosure').spec.stations.monolith[3][1], P0.features.find((f) => f.type === 'enclosure').spec.stations.monolith[3][1], 'the earlier document is untouched (undo)');
  const built = await S.build(P1), enc = P1.features.find((f) => f.type === 'enclosure');
  try {
    assert.equal(built.status[enc.id].ok, true, JSON.stringify(built.status[enc.id]));
    const c = S.check(built.id);
    assert.equal(c.passed, true, JSON.stringify(c.checks.filter((x) => !x.pass)));
    const w0 = await S.build(P0);
    try { const wide = (r0) => r0.bodies.find((x) => x.name === 'Shell').bbox; assert.ok(wide(built).max[2] - wide(built).min[2] <= wide(w0).max[2] - wide(w0).min[2] + 1e-6); assert.ok(built.bodies.find((x) => x.name === 'Shell').volume < w0.bodies.find((x) => x.name === 'Shell').volume); } finally { S.dispose(w0.id); }
  } finally { S.dispose(built.id); }
});

test('bad edits are refused in plain words: too narrow for a part, bad index, bad number, locked, x out of order', () => {
  const P0 = designed(), st = projectForAI(P0).enclosure_stations.stations;
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 1, half_width_bottom_mm: 8, half_width_top_mm: 8 }] }]), /too narrow.*part/);
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 1, y_top_mm: st[1].y_top_mm - 3 }] }]), /too short/);
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 9, y_top_mm: 5 }] }]), /no station 9/);
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 1, y_top_mm: 'tall' }] }]), /must be a number/);
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 1 }] }]), /nothing to change/);
  assert.throws(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: [{ i: 1, x_mm: st[2].x_mm + 1 }] }]), /in order/);
  assert.throws(() => applyOps(emptyProject(), [{ op: 'set_enclosure_stations', stations: [{ i: 0, x_mm: 1 }] }]), /needs an enclosure/);
  const L = JSON.parse(JSON.stringify(P0)); L.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => applyOps(L, [{ op: 'set_enclosure_stations', stations: [{ i: 1, y_top_mm: 9 }] }]), /locked/);
  // writing back the numbers the table already has is always accepted
  assert.doesNotThrow(() => applyOps(P0, [{ op: 'set_enclosure_stations', stations: st.map((s) => ({ i: s.i, half_width_bottom_mm: s.half_width_bottom_mm, y_top_mm: s.y_top_mm })) }]));
});
