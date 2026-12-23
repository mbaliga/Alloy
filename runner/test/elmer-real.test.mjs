// RN-1: reference cases against the REAL ElmerSolver, end to end through the runner's HTTP server (submit, poll, result, VTU).
// Each case has a closed-form hand answer; the tolerance on each is written here, with its reason, before any run.
//
// Without ElmerSolver (or gmsh) every case is skipped with the reason, so the ordinary `npm test` stays green on a machine without
// them. The CI job "Runner with real Elmer" (.github/workflows/runner-elmer.yml) installs both and sets ALLOY_RUNNER_REQUIRE_ELMER=1,
// which turns a missing solver into a failure instead of a skip.
//
// A pass here is commissioning evidence that the adapter, the .sif files, the units and the result reading agree with Elmer on simple
// cases. It is not a qualification file and it never makes a result `validated`: every result below is checked to say `estimate`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRunner } from '../src/server.mjs';
import { parseVtu } from '../src/lib/vtu.js';
import { findOnPath } from '../src/adapters/common.mjs';
import { api, waitState, testConfig, hasGmsh, b64, boxStl, STEEL } from './helpers.mjs';

const ELMER = process.env.ALLOY_RUNNER_ELMER || 'ElmerSolver';
const hasElmer = ELMER.includes('/') ? fs.existsSync(ELMER) : !!findOnPath(ELMER);
const required = process.env.ALLOY_RUNNER_REQUIRE_ELMER === '1';
const reason = !hasGmsh ? 'gmsh is not installed' : !hasElmer ? `ElmerSolver is not installed ("${ELMER}"); these cases run in the CI job "Runner with real Elmer"` : false;
const r = { skip: required ? false : reason, timeout: 900000 };

test('the real-Elmer cases are not skipped where they are required', { skip: !required }, () => {
  assert.equal(reason, false, `ALLOY_RUNNER_REQUIRE_ELMER=1 but ${reason}`);
});

const T = 'test-token-0123456789abcdef';
let R, base;
before(async () => { if (reason) return; R = createRunner({ config: testConfig({ elmerBin: ELMER, maxTets: 2000000 }) }); const a = await R.listen(); base = `http://127.0.0.1:${a.port}`; });
after(async () => { if (R) await R.close(); });

/** Submit a job, wait for it, return { job, res, vtu } (the result JSON and the parsed result.vtu). */
async function solve(job) {
  const s = await api(base, T, 'POST', '/v1/jobs', job); assert.equal(s.status, 202, s.text);
  const st = await waitState(base, T, s.json.id, ['done', 'failed', 'cancelled'], 600000);
  assert.equal(st.state, 'done', `the job ${st.state}: ${st.error ? st.error.message : ''}\n${(st.events || []).map((e) => e.msg).join('\n')}`);
  const res = (await api(base, T, 'GET', `/v1/jobs/${s.json.id}/result`)).json;
  const vtu = parseVtu((await api(base, T, 'GET', `/v1/jobs/${s.json.id}/files/result.vtu`)).text);
  return { job: st, res, vtu };
}
const metric = (res, m) => { const x = res.summary.find((s) => s.metric === m); assert.ok(x, `no metric ${m}`); return x.value; };
const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} against the hand answer ${want} (tolerance ${(rel * 100).toPrecision(3)} %, error ${(100 * Math.abs(got - want) / Math.abs(want)).toPrecision(3)} %)`);
/** Every result from these cases is a real-solver result that is still only an `estimate`: no qualification file is configured. */
const honest = (res) => { assert.equal(res.adapter, 'elmer'); assert.equal(res.solver_real, true); assert.equal(res.simulated, false); assert.equal(res.qualification, null); assert.equal(res.validity_hint, 'estimate'); };
const report = (name, rows) => console.log(`# RN-1 ${name}: ${rows.map(([k, got, want]) => `${k} ${+got.toPrecision(6)} (hand ${+want.toPrecision(6)}, ${(100 * (got - want) / want).toFixed(3)} %)`).join('; ')}`);

// --- Structural: a bar in uniaxial tension ---------------------------------------------------------------------------------------
// A 100 x 10 x 10 mm steel bar (E 200 GPa, nu 0.3) on three symmetry sliders (-x holds x, -y holds y, -z holds z) is pulled with 1000 N
// on its +x face. The exact solution is uniform strain: sigma = F/A = 10 MPa everywhere, extension FL/(EA) = 5.000e-3 mm, lateral
// contraction nu F/(EA) times the width. A uniform strain field is linear in x, y, z, which first-order tetrahedra represent exactly
// (the patch test), so the mesh size does not enter: the only errors are the iterative solver's (relative residual 1e-10), Elmer's
// nodal stress recovery of a constant field and the ASCII output rounding. Tolerance 0.5 % on every number.
const L = 100, W = 10, F = 1000, A = W * W * 1e-6, E = STEEL.E_Pa, NU = STEEL.nu;
const SIGMA = F / A / 1e6, EXT = F * L / (E * A), LAT = NU * F / (E * A) * W; // MPa, mm, mm
const tensionJob = (over = {}) => ({
  protocol: 1, kind: 'structural', adapter: 'elmer', label: 'RN-1 bar in tension',
  bodies: [{ name: 'Bar', format: 'stl', data_b64: b64(boxStl(L, W, W)), material: { ...STEEL } }],
  conditions: { mounts: [{ id: 'sx', kind: 'slider', body: 'Bar', face: '-x' }, { id: 'sy', kind: 'slider', body: 'Bar', face: '-y' }, { id: 'sz', kind: 'slider', body: 'Bar', face: '-z' }],
    loads: [{ id: 'pull', kind: 'force', body: 'Bar', face: '+x', vector_N: [F, 0, 0] }] },
  options: { mesh_size_mm: 3 }, ...over,
});

test('RN-1 structural (real Elmer): a bar in tension gives sigma = F/A, extension = FL/(EA) and the Poisson contraction', r, async () => {
  const { res, vtu } = await solve(tensionJob());
  honest(res);
  const vm = metric(res, 'max_von_mises'), k = metric(res, 'stiffness'), umax = metric(res, 'max_displacement');
  near(vm, SIGMA, 0.005, 'max von Mises (MPa)');
  near(k, F / EXT, 0.005, 'stiffness F / mean extension of the loaded face (N/mm)');
  near(umax, Math.hypot(EXT, LAT, LAT), 0.005, 'max displacement at the corner (L, W, W) (mm)');
  // the field itself: u_x = eps x, u_y = -nu eps y, u_z = -nu eps z at every node; von Mises = sigma at every node
  const u = vtu.pointData.displacement.data, s = vtu.pointData.von_mises.data, eps = EXT / L; let worstU = 0, worstS = 0;
  for (let q = 0; q < vtu.points.length / 3; q++) {
    const [x, y, z] = [vtu.points[3 * q], vtu.points[3 * q + 1], vtu.points[3 * q + 2]];
    worstU = Math.max(worstU, Math.abs(u[3 * q] - eps * x), Math.abs(u[3 * q + 1] + NU * eps * y), Math.abs(u[3 * q + 2] + NU * eps * z));
    worstS = Math.max(worstS, Math.abs(s[q] - SIGMA));
  }
  assert.ok(worstU <= 0.005 * EXT, `nodal displacement differs from the exact field by up to ${worstU} mm (0.5 % of the extension is ${0.005 * EXT} mm)`);
  assert.ok(worstS <= 0.005 * SIGMA, `nodal von Mises differs from F/A by up to ${worstS} MPa`);
  console.log(`# RN-1 fields in Elmer's own VTU: ${(res.info.elmer_fields || []).join(', ')}; its points matched the mesh by: ${res.info.elmer_point_order}`);
  report('bar in tension', [['von Mises MPa', vm, SIGMA], ['stiffness N/mm', k, F / EXT], ['max displacement mm', umax, Math.hypot(EXT, LAT, LAT)]]);
});

test('RN-1 structural (real Elmer): the mesh study on the bar solves twice, both meshes agree and the grade stays estimate', r, async () => {
  const j = tensionJob(); j.options = { mesh_size_mm: 4, mesh_study: true };
  const { res } = await solve(j);
  honest(res);
  assert.equal(res.study.sizes_mm.length, 2); assert.ok(res.study.sizes_mm[1] < res.study.sizes_mm[0]);
  assert.equal(res.study.converged, true, `a uniform field is exact on both meshes: ${JSON.stringify(res.study.metrics)}`);
  near(metric(res, 'stiffness'), F / EXT, 0.005, 'stiffness on the coarser mesh');
});

// --- Thermal: a heated slab on a contact sink --------------------------------------------------------------------------------------
// A 20 x 20 x 10 mm block (k 10 W/mK) makes 2 W uniformly in its volume. Its -z face sits on a contact mount (conductance 1000 W/m2K to
// the ambient, 20 C); h_conv is 0, so every other face is adiabatic. The heat flows in z only: 1D conduction with uniform generation.
// Base: T_b - T_amb = P / (h_c A) = 2 / (1000 x 4e-4) = 5 K. Top (the maximum): T_b + P t / (2 k A) = 5 + 2.5 = 7.5 K above ambient.
// The exact profile is quadratic in z, which linear tetrahedra do not represent; their nodal error goes as (h / t)^2 of the 2.5 K
// conduction term. At h = 2 mm through t = 10 mm that is about 4 % of 2.5 K = 0.1 K, so the tolerance is 2 % of the 7.5 K rise (0.15 K).
// The base temperature is set by the energy balance and the uniform contact; tolerance 1 % of its 5 K rise (0.05 K).
const AMB = 293.15;
test('RN-1 thermal (real Elmer): a slab with uniform heating on a contact sink matches 1D conduction', r, async () => {
  const { res } = await solve({
    protocol: 1, kind: 'thermal', adapter: 'elmer', label: 'RN-1 slab',
    bodies: [{ name: 'Slab', format: 'stl', data_b64: b64(boxStl(20, 20, 10)), material: { k: 10, rho: 1000, cp: 1000 } }],
    conditions: { ambient_K: AMB, h_conv_W_m2K: 0, mounts: [{ id: 'sink', kind: 'contact', body: 'Slab', face: '-z', conductance_W_m2K: 1000 }], heat: [{ id: 'gen', body: 'Slab', power_W: 2 }] },
    options: { mesh_size_mm: 2 },
  });
  honest(res);
  const amb = AMB - 273.15, top = metric(res, 'max_temp') - amb, bottom = metric(res, 'min_temp') - amb;
  near(top, 7.5, 0.02, 'max temperature rise (K)');
  near(bottom, 5, 0.01, 'base temperature rise (K)');
  near(metric(res, 'heat_out'), 2, 0.01, 'heat leaving through the contact (W)');
  report('slab on a sink', [['top rise K', top, 7.5], ['base rise K', bottom, 5], ['heat out W', metric(res, 'heat_out'), 2]]);
});

// --- Thermal: a conductive block cooled by convection on every face --------------------------------------------------------------
// A 20 x 20 x 10 mm block (k 400 W/mK) makes 1 W and loses it through h = 10 W/m2K on its 1600 mm2 surface: lumped,
// T - T_amb = P / (h A) = 1 / (10 x 1.6e-3) = 62.5 K. The Biot number h L / k = 10 x 0.01 / 400 = 2.5e-4, so the temperature inside
// varies by about Bi x 62.5 K = 0.02 K; the field is nearly uniform and the mesh barely matters. Tolerance 0.5 % (0.31 K).
test('RN-1 thermal (real Elmer): a conductive block cooled by convection matches the lumped answer P / (h A)', r, async () => {
  const { res } = await solve({
    protocol: 1, kind: 'thermal', adapter: 'elmer', label: 'RN-1 lumped block',
    bodies: [{ name: 'Block', format: 'stl', data_b64: b64(boxStl(20, 20, 10)), material: { k: 400, rho: 8900, cp: 385 } }],
    conditions: { ambient_K: AMB, h_conv_W_m2K: 10, heat: [{ id: 'chip', body: 'Block', power_W: 1 }] },
    options: { mesh_size_mm: 4 },
  });
  honest(res);
  const amb = AMB - 273.15, rise = metric(res, 'max_temp') - amb;
  near(rise, 62.5, 0.005, 'max temperature rise (K)');
  near(metric(res, 'min_temp') - amb, 62.5, 0.005, 'min temperature rise (K)');
  near(metric(res, 'heat_out'), 1, 0.01, 'heat leaving by convection (W)');
  report('lumped block', [['rise K', rise, 62.5], ['heat out W', metric(res, 'heat_out'), 1]]);
});

// --- Thermal assembly (CX-9): a body and a PCB part meshed together, bonded, with an anisotropic part and a conductivity table -----
// A 20 x 20 x 5 mm body whose conductivity rises linearly with temperature, k = 10 (1 + 0.01 (T - T_amb)) W/mK (given as a two-row
// table; Elmer interpolates it linearly, so the table is exact), carries a 20 x 20 x 2 mm PCB "part" on its top face (k_xyz 50, 50, 2:
// low through the thickness, as a board). The part makes 1 W uniformly; the body's -z face sits on a contact mount (1000 W/m2K to the
// ambient); h_conv is 0, so every other face is adiabatic. The heat flows in z only, through the bonded interface:
//   base:  theta_b = P / (h_c A) = 1 / (1000 x 4e-4) = 2.5 K;
//   body:  the Kirchhoff transform, integral of k from theta_b to theta_i = q L: 10 [(theta_i - theta_b) + 0.005 (theta_i^2 - theta_b^2)] = 2500 x 0.005;
//   part:  uniform generation with an adiabatic top, theta_t = theta_i + q t / (2 k_z) = theta_i + 2500 x 0.002 / (2 x 2) = theta_i + 1.25 K.
// Kirchhoff's variable is linear in z in the body (exact for linear tetrahedra), the part's profile is quadratic (nodal error a fraction
// of a percent of its 1.25 K at h = 0.5 mm through 2 mm). Tolerance 1 % of each rise and of the heat out, written before the run.
test('CX-9 thermal assembly (real Elmer): a body with k(T) and a bonded anisotropic PCB part with 1 W match 1D conduction', r, async () => {
  const kOf = (T) => 10 * (1 + 0.01 * (T - AMB));
  const { res } = await solve({
    protocol: 1, kind: 'thermal', adapter: 'elmer', label: 'CX-9 body and part',
    bodies: [{ name: 'Base', format: 'stl', data_b64: b64(boxStl(20, 20, 5)), material: { k_table: [[AMB - 50, kOf(AMB - 50)], [AMB + 100, kOf(AMB + 100)]], rho: 1000, cp: 1000 } }],
    pcb: [{ name: 'chip', role: 'component', box: [0, 20, 0, 20, 5, 7], material: { k_xyz: [50, 50, 2], rho: 2000, cp: 900 } }],
    conditions: { ambient_K: AMB, h_conv_W_m2K: 0, mounts: [{ id: 'sink', kind: 'contact', body: 'Base', face: '-z', conductance_W_m2K: 1000 }], heat: [{ id: 'gen', pcb: 'chip', power_W: 1 }] },
    options: { mesh_size_mm: 0.5 },
  });
  honest(res);
  const tb = 2.5, ti = (-1 + Math.sqrt(1 + 4 * 0.005 * (1.25 + tb + 0.005 * tb * tb))) / 0.01, tt = ti + 1.25;
  const amb = AMB - 273.15, top = metric(res, 'max_temp') - amb, bottom = metric(res, 'min_temp') - amb;
  near(top, tt, 0.01, 'max temperature rise, top of the part (K)');
  near(metric(res, 'part_peak.chip') - amb, tt, 0.01, 'part peak rise (K)');
  near(bottom, tb, 0.01, 'base temperature rise (K)');
  near(metric(res, 'heat_in'), 1, 1e-9, 'heat in (W)');
  near(metric(res, 'heat_out'), 1, 0.01, 'heat leaving through the contact (W)');
  assert.ok(res.info.assembly && res.info.assembly.regions.length === 2, `two regions: ${JSON.stringify(res.info.assembly)}`);
  report('body and bonded part', [['top rise K', top, tt], ['base rise K', bottom, tb], ['heat out W', metric(res, 'heat_out'), 1]]);
});

// --- A2-ref: second-order elements (options.element_order 2) and thin-part refinement (options.part_layers) --------------------------
// The same two problems as above, solved with Elmer's p:2 elements; the second also with 4 elements across the 2 mm part. These check
// that Elmer accepts the keyword, that its VTU still carries one temperature per mesh node (the vertex values of the p:2 solution) and
// that the answer is right. Quadratic elements represent the slab's quadratic profile exactly, so at a coarse 5 mm (two elements through
// 10 mm) the top rise is held to 0.5 % of 7.5 K; the assembly case keeps its 1 % (its interface and table terms are as above).
test('A2-ref thermal (real Elmer): p:2 elements on a coarse mesh give the slab\'s 1D answer', r, async () => {
  const { res } = await solve({
    protocol: 1, kind: 'thermal', adapter: 'elmer', label: 'A2-ref slab p2',
    bodies: [{ name: 'Slab', format: 'stl', data_b64: b64(boxStl(20, 20, 10)), material: { k: 10, rho: 1000, cp: 1000 } }],
    conditions: { ambient_K: AMB, h_conv_W_m2K: 0, mounts: [{ id: 'sink', kind: 'contact', body: 'Slab', face: '-z', conductance_W_m2K: 1000 }], heat: [{ id: 'gen', body: 'Slab', power_W: 2 }] },
    options: { mesh_size_mm: 5, element_order: 2 },
  });
  honest(res); assert.equal(res.info.element_order, 2);
  const amb = AMB - 273.15, top = metric(res, 'max_temp') - amb, bottom = metric(res, 'min_temp') - amb;
  near(top, 7.5, 0.005, 'max temperature rise (K)');
  near(bottom, 5, 0.005, 'base temperature rise (K)');
  near(metric(res, 'heat_out'), 2, 0.01, 'heat leaving through the contact (W, from the vertex temperatures)');
  report('slab on a sink, p:2 at 5 mm', [['top rise K', top, 7.5], ['base rise K', bottom, 5], ['heat out W', metric(res, 'heat_out'), 2]]);
});

test('A2-ref thermal assembly (real Elmer): p:2 elements and 4 elements across the bonded part match 1D conduction; the study refines both sizes', r, async () => {
  const kOf = (T) => 10 * (1 + 0.01 * (T - AMB));
  const { res } = await solve({
    protocol: 1, kind: 'thermal', adapter: 'elmer', label: 'A2-ref body and part',
    bodies: [{ name: 'Base', format: 'stl', data_b64: b64(boxStl(20, 20, 5)), material: { k_table: [[AMB - 50, kOf(AMB - 50)], [AMB + 100, kOf(AMB + 100)]], rho: 1000, cp: 1000 } }],
    pcb: [{ name: 'chip', role: 'component', box: [0, 20, 0, 20, 5, 7], material: { k_xyz: [50, 50, 2], rho: 2000, cp: 900 } }],
    conditions: { ambient_K: AMB, h_conv_W_m2K: 0, mounts: [{ id: 'sink', kind: 'contact', body: 'Base', face: '-z', conductance_W_m2K: 1000 }], heat: [{ id: 'gen', pcb: 'chip', power_W: 1 }] },
    options: { mesh_size_mm: 2, element_order: 2, part_layers: 4, mesh_study: true },
  });
  honest(res); assert.equal(res.info.element_order, 2); assert.deepEqual(res.info.part_sizes_mm, { chip: 0.5 });
  const tb = 2.5, ti = (-1 + Math.sqrt(1 + 4 * 0.005 * (1.25 + tb + 0.005 * tb * tb))) / 0.01, tt = ti + 1.25;
  const amb = AMB - 273.15, top = metric(res, 'max_temp') - amb, bottom = metric(res, 'min_temp') - amb;
  near(top, tt, 0.01, 'max temperature rise, top of the part (K)');
  near(bottom, tb, 0.01, 'base temperature rise (K)');
  near(metric(res, 'heat_out'), 1, 0.01, 'heat leaving through the contact (W)');
  assert.deepEqual(res.study.sizes_mm, [2, 1.33]); assert.equal(res.study.converged, true, JSON.stringify(res.study.metrics));
  report('body and bonded part, p:2, 4 layers', [['top rise K', top, tt], ['base rise K', bottom, tb], ['heat out W', metric(res, 'heat_out'), 1]]);
});
