// CX-10: the OpenFOAM path against a REAL OpenFOAM, end to end through the runner's HTTP server (submit, poll, result). This is the
// commissioning step the A5 code asked for before any number from it is trusted. Each case has a hand answer that does not depend on
// the turbulence model or the mesh: conservation of mass. The tolerances are written here, with their reasons, before any run.
//
// Without OpenFOAM every case is skipped with the reason, so the ordinary `npm test` stays green. The CI job "Runner reference cases"
// (.github/workflows/runner-elmer.yml) installs the pinned OpenFOAM (runner/ci/install-openfoam.sh) and sets
// ALLOY_RUNNER_REQUIRE_OPENFOAM=1, which turns a missing OpenFOAM into a failure instead of a skip.
//
// What a pass says: the case is in metres (the STL scale bug A5 had would put the body over the whole box), the mesh and the face flux
// are read correctly, the planes are measured in L/s with the right sign, the free stream enters where it should and the solver
// converges. It says nothing about how close simpleFoam's velocities are to a real flow: that is the reference case's job.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRunner } from '../src/server.mjs';
import { findOnPath } from '../src/adapters/common.mjs';
import { projectDir } from '../src/adapters/openfoam.mjs';
import { api, waitState, testConfig, b64, boxStl } from './helpers.mjs';

const BIN = process.env.ALLOY_RUNNER_OPENFOAM_BIN || '';
const has = ['blockMesh', 'snappyHexMesh', 'simpleFoam'].every((p) => (BIN ? fs.existsSync(path.join(BIN, p)) : !!findOnPath(p)));
const required = process.env.ALLOY_RUNNER_REQUIRE_OPENFOAM === '1';
const reason = !has ? 'OpenFOAM (blockMesh, snappyHexMesh, simpleFoam) is not installed; these cases run in the CI job "Runner reference cases"' : !projectDir({ openfoamDir: process.env.ALLOY_RUNNER_OPENFOAM_DIR || '' }) ? 'the OpenFOAM project folder (etc/controlDict) was not found' : false;
const r = { skip: required ? false : reason, timeout: 1200000 };

test('the real-OpenFOAM cases are not skipped where they are required', { skip: !required }, () => {
  assert.equal(reason, false, `ALLOY_RUNNER_REQUIRE_OPENFOAM=1 but ${reason}`);
});

const T = 'test-token-0123456789abcdef';
let R, base;
before(async () => { if (reason) return; R = createRunner({ config: testConfig({ openfoamBin: BIN, openfoamDir: process.env.ALLOY_RUNNER_OPENFOAM_DIR || '' }) }); const a = await R.listen(); base = `http://127.0.0.1:${a.port}`; });
after(async () => { if (R) await R.close(); });

async function solve(job) {
  const s = await api(base, T, 'POST', '/v1/jobs', job); assert.equal(s.status, 202, s.text);
  const st = await waitState(base, T, s.json.id, ['done', 'failed', 'cancelled'], 1100000);
  assert.equal(st.state, 'done', `the job ${st.state}: ${st.error ? st.error.message : ''}\n${(st.events || []).map((e) => e.msg).join('\n')}`);
  return (await api(base, T, 'GET', `/v1/jobs/${s.json.id}/result`)).json;
}
const metric = (res, m) => { const x = res.summary.find((s) => s.metric === m); assert.ok(x, `no metric ${m}`); return x.value; };
const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} against the hand answer ${want} (tolerance ${(rel * 100).toPrecision(3)} %, error ${(100 * Math.abs(got - want) / Math.abs(want)).toPrecision(3)} %)`);

// A 20 x 20 x 20 mm block (corner at the origin) in a 1 m/s stream along +x, a 20 mm margin: the box of air is x -20..60 (downstream
// twice the margin by default), y and z -20..40, so 60 x 60 mm across. With slip sides (or the free stream held on the sides) no air
// crosses the sides, so the flow through any plane across the WHOLE box is U times its area, 3.6 L/s, upstream of the block, through
// it and behind it. Tolerance 0.5 %: the only error is simpleFoam's continuity error (and, when the wake keeps the residuals up, the
// mean over the last samples). A plane limited to the block's own
// section (y and z 2..18 mm, inside the solid) crosses no air at all: 0 faces, 0 L/s (with the body a thousand times too large, as A5
// wrote it, the whole box would be solid there instead and the whole-box planes would carry nothing).
const block = (flowOver = {}) => ({
  protocol: 1, kind: 'flow', adapter: 'openfoam', label: 'CX-10 block in a stream',
  bodies: [{ name: 'Block', format: 'stl', data_b64: b64(boxStl(20, 20, 20)) }],
  flow: { speed_ms: 1, dir: '+x', margin_mm: 20, iterations: 3000, planes: [
    { id: 'up', point_mm: [-10, 0, 0], normal: [1, 0, 0], bounds_mm: [-10, -10, -100, 100, -100, 100] },
    { id: 'mid', point_mm: [10.3, 0, 0], normal: [1, 0, 0], bounds_mm: [10, 10, -100, 100, -100, 100] },
    { id: 'down', point_mm: [45, 0, 0], normal: [-1, 0, 0], bounds_mm: [45, 45, -100, 100, -100, 100] },
    { id: 'solid', point_mm: [10.3, 0, 0], normal: [1, 0, 0], bounds_mm: [10, 10, 2, 18, 2, 18] },
  ], ...flowOver },
  options: { mesh_size_mm: 2.5 },
});
const Q = 1 * 0.06 * 0.06 * 1000; // L/s

for (const sides of ['slip', 'velocity']) {
  test(`a block in a stream (${sides} sides): every plane across the whole box carries U x area, the plane inside the block crosses no air, the solve is steady`, r, async () => {
    const res = await solve(block({ sides }));
    assert.equal(res.adapter, 'openfoam'); assert.equal(res.solver_real, true); assert.equal(res.simulated, false); assert.equal(res.validity_hint, 'estimate');
    near(metric(res, 'inlet_flow'), Q, 1e-6, 'inlet flow (the fixed free stream over the inlet face)');
    near(metric(res, 'plane_up_flow'), Q, 0.005, 'upstream plane'); near(metric(res, 'plane_mid_flow'), Q, 0.005, 'plane through the block'); near(metric(res, 'plane_down_flow'), -Q, 0.005, 'downstream plane, normal against the stream');
    assert.ok(metric(res, 'plane_down_backward') > 0.99 * Q, 'the downstream plane counts the stream backward along its normal');
    assert.equal(metric(res, 'plane_solid_faces'), 0); assert.equal(metric(res, 'plane_solid_flow'), 0);
    assert.ok(metric(res, 'continuity_error') < 0.005, `continuity error ${metric(res, 'continuity_error')}`); assert.equal(metric(res, 'steady'), 1, 'simpleFoam reached its residual targets, or every plane settled within 0.5 % over its last samples');
    assert.ok(metric(res, 'mesh_cells') > 1000);
    console.log(`# CX-10 block (${sides} sides): up ${metric(res, 'plane_up_flow').toFixed(5)}, mid ${metric(res, 'plane_mid_flow').toFixed(5)}, down ${metric(res, 'plane_down_flow').toFixed(5)} L/s (hand ${Q}); ${metric(res, 'mesh_cells')} cells, ${metric(res, 'iterations')} iterations, residual targets ${metric(res, 'converged') ? 'met' : 'not met, settled'}`);
  });
}
