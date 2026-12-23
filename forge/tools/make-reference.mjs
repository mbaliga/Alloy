// Produce a stored reference file (analysis-validation/reference/*.json) from a REAL Alloy Runner solve, as docs/EXTENSIONS_SPEC.md
// section 3.5 describes ("reference results from Elmer are stored as data files, produced once by the runner"):
//
//   node tools/make-reference.mjs --case structural/bracket-vs-elmer --runner http://127.0.0.1:8787 --token <token> [--mesh-mm 1.5] [--out file]
//     [--element-order 2] [--part-layers 4]   (thermal; A2-ref: second-order elements, and at least N elements across every PCB part)
//
// It builds the case's design with the Forge kernel, sends it to the runner (this command IS the explicit user action: you named the
// runner), and writes the file ONLY IF the solve was done by a real solver (adapter "elmer", never the simulated one), a two-mesh study
// ran and every study metric converged. A simulated, unconverged or failed result is refused and nothing is written, so a reference can
// never come out of the protocol-test solver. It supports the structural bracket and (CX-9) the thermal enclosure with its PCB parts and
// enclosed air. The file records where it came from: the Elmer pin (--elmer-pin or ELMER_PIN), the commit, the inputs hash and the mesh.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import Module from 'manifold-3d';
import { build } from '../../packages/kernel/src/kernel.js';
import { projectFor, loadCaseFiles } from '../analysis-validation/harness.mjs';
import { referenceRequest, inputsHash } from '../analysis-validation/reference-inputs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Each supported case: the runner job kind and the map from reference keys to the runner's summary metrics (value x factor).
// thermal-3d/enclosure-vs-elmer-fine (CX-9): the case, the board and the 1 W part and the air inside, one bonded mesh (runner/src/lib/assembly.mjs).
export const SUPPORTED = {
  'structural/bracket-vs-elmer': { kind: 'structural', map: { max_displacement_mm: ['max_displacement', 1], stiffness_N_per_mm: ['stiffness', 1], max_von_mises_MPa: ['max_von_mises', 1] } },
  'thermal-3d/enclosure-vs-elmer-fine': { kind: 'thermal', map: { max_temp_C: ['max_temp', 1] }, info: ['part_peak.mcu', 'part_peak.board', 'enclosed_air_max_temp', 'min_temp', 'heat_in', 'heat_out', 'energy_balance_error'] },
  // airflow/enclosure-forced-vs-openfoam (CX-10): a vented enclosure in a 2 m/s stream, OpenFOAM simpleFoam (k-omega SST) through the
  // runner. through_flow_L_s is computed the way the Airflow package computes its through_flow row: the smaller of the total air in and
  // the total air out over the vents (each vent plane's normal points into the enclosure, so "forward" is in and "backward" is out).
  'airflow/enclosure-forced-vs-openfoam': { kind: 'flow', adapter: 'openfoam', tool: 'OpenFOAM (simpleFoam, k-omega SST)', values: flowValues, info: ['inlet_flow', 'outlet_flow', 'continuity_error', 'iterations', 'converged', 'settled', 'samples', 'mesh_cells'] },
};

/** The flow reference values (CX-10): the through flow over the case's vent planes, and every plane's numbers for the record. */
export function flowValues(res, caseDef) {
  const get = (m) => (res.summary.find((s) => s.metric === m) || {}).value, planes = (caseDef && caseDef.runnerFlow && caseDef.runnerFlow.planes) || [];
  const vents = planes.filter((p) => p.role === 'vent'); if (!vents.length) throw new Error('refused: the case names no vent plane (runnerFlow.planes with role "vent")');
  let tin = 0, tout = 0;
  for (const v of vents) {
    const f = get(`plane_${v.id}_forward`), b = get(`plane_${v.id}_backward`); if (!Number.isFinite(f) || !Number.isFinite(b)) throw new Error(`refused: the result has no flow for the vent plane ${v.id}`);
    if (!(get(`plane_${v.id}_faces`) > 0)) throw new Error(`refused: no cell face of the mesh crosses the vent plane ${v.id} (it lies in a solid or outside the air): the vent is not measured`);
    tin += f; tout += b;
  }
  const values = { through_flow_L_s: Math.min(tin, tout), total_in_L_s: tin, total_out_L_s: tout };
  for (const p of planes) for (const k of ['flow', 'forward', 'backward']) { const v = get(`plane_${p.id}_${k}`); if (Number.isFinite(v)) values[`plane_${p.id}_${k}_L_s`] = v; }
  return values;
}

/**
 * The reference file contents for a finished job result, or throws why it must not be made. `provenance` (RN-2) is recorded in the
 * source block: the solver build (elmer_pin), the commit the inputs came from, the inputs hash (analysis-validation/reference-inputs.mjs)
 * and the mesh. A reference is refused without an inputs hash: the harness could not tell whether it still belongs to its case.
 */
export function referenceFromResult(res, spec, { runnerVersion = '?', caseId, produced = new Date().toISOString().slice(0, 10), provenance = null, caseDef = null } = {}) {
  const adapter = spec.adapter || 'elmer', solverName = adapter === 'openfoam' ? 'OpenFOAM' : 'Elmer';
  if (!res || res.solver_real !== true || res.simulated || res.adapter !== adapter) throw new Error(`refused: the result is not from a real ${solverName} solve (adapter "${res && res.adapter}", simulated ${!!(res && res.simulated)}). A reference file is never made from the simulated solver.`);
  if (!res.study) throw new Error('refused: no mesh study ran (use a runner job with mesh_study on); a reference needs to say how mesh-dependent it is');
  if (!res.study.converged) throw new Error(`refused: the mesh study did not converge (${res.study.metrics.map((m) => `${m.metric} ${(100 * m.change).toFixed(2)} %`).join(', ')}); refine the mesh (--mesh-mm) until it does`);
  const values = {}, get = (m) => (res.summary.find((s) => s.metric === m) || {}).value;
  // a steady flow solve must also have converged in its iterations (CX-10): simpleFoam's residual targets, on both meshes of the study
  // (residual targets met, or every plane's flow settled within the runner's 0.5 % over its last samples: runner/src/adapters/openfoam.mjs)
  if (spec.kind === 'flow' && !(get('steady') === 1 && Array.isArray(res.study.converged_solvers) && res.study.converged_solvers.length === 2 && res.study.converged_solvers.every(Boolean))) throw new Error(`refused: the steady flow solve did not converge or settle on every mesh of the study (first ${get('steady') === 1}, both ${JSON.stringify(res.study.converged_solvers)}); a reference needs a steady solve`);
  if (spec.values) Object.assign(values, spec.values(res, caseDef));
  for (const [key, [metric, mul]] of Object.entries(spec.map || {})) { const v = get(metric); if (!Number.isFinite(v)) throw new Error(`refused: the result has no metric ${metric}`); values[key] = v * mul; }
  if (provenance && !/^[0-9a-f]{64}$/.test(provenance.inputs_hash || '')) throw new Error('refused: no inputs hash; a reference must say which inputs it answers');
  const info = Object.fromEntries((spec.info || []).map((m) => [m, get(m)]).filter(([, v]) => Number.isFinite(v)));
  // A2-ref: how the mesh was refined beyond one global size, when it was (absent for a plain linear-tetrahedra solve, so such files are unchanged)
  const order = res.info && res.info.element_order === 2 ? 2 : 1, parts = res.info && res.info.part_sizes_mm && Object.keys(res.info.part_sizes_mm).length ? res.info.part_sizes_mm : null;
  const flow = spec.kind === 'flow', fi = res.info || {};
  const meshText = flow ? `snappyHexMesh hex-dominant, ${get('mesh_cells')} cells, ${get('mesh_size')} mm at the bodies and inside their bounding box grown by two cells, ${fi.background_mm} mm background; box ${JSON.stringify(fi.box_mm)} mm, sides ${fi.sides}, ${fi.turbulence}, ${get('iterations')} SIMPLE iterations`
    : `tetrahedral, ${get('mesh_elements')} elements, element size ${get('mesh_size')} mm${order === 2 ? ', second-order (p:2) elements' : ''}${parts ? `, inside the PCB parts ${Object.entries(parts).map(([n, s]) => `${n} ${s} mm`).join(', ')}` : ''}`;
  return { source: { tool: spec.tool || 'Elmer FEM', runner: `Alloy Runner ${runnerVersion}`, solver: res.info && res.info.solver || adapter, case: caseId, produced, ...(provenance || {}), mesh_size_mm: get('mesh_size'), mesh_elements: flow ? get('mesh_cells') : get('mesh_elements'), ...(flow && res.study.second ? { study_second: Object.fromEntries(res.study.second.map((m) => [m.metric, m.value])) } : {}), ...(order === 2 ? { element_order: 2 } : {}), ...(parts ? { part_sizes_mm: parts } : {}), ...(Object.keys(info).length ? { info } : {}), ...(res.info && res.info.assembly ? { regions: res.info.assembly.regions } : {}), mesh: meshText, where_mm: Object.fromEntries(res.summary.filter((m) => Array.isArray(m.where) && Object.values(spec.map || {}).some(([k]) => k === m.metric)).map((m) => [m.metric, m.where])), study: { sizes_mm: res.study.sizes_mm, changes: Object.fromEntries(res.study.metrics.map((m) => [m.metric, m.change])), tolerance: res.study.tolerance }, qualification: res.qualification || null, note: `Produced by tools/make-reference.mjs from a runner whose ${solverName} install the operator vouches for; re-run it after changing the runner, ${solverName} or the mesh settings.` }, values };
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const caseRef = arg('--case'), url = (arg('--runner') || '').replace(/\/+$/, ''), token = arg('--token', process.env.ALLOY_RUNNER_TOKEN || '');
  if (!caseRef || !url || !SUPPORTED[caseRef]) { console.error(`usage: node tools/make-reference.mjs --case <${Object.keys(SUPPORTED).join('|')}> --runner <url> --token <token> [--mesh-mm n] [--element-order 1|2] [--part-layers n] [--out file]`); process.exit(2); }
  const [file, id] = caseRef.split('/'), cf = loadCaseFiles(file).find((f) => f.name === `${file}.json`), c = cf && cf.data.cases.find((x) => x.id === id);
  if (!c) { console.error('no such case'); process.exit(2); }
  const out = path.resolve(ROOT, arg('--out', c.referenceFile));
  // A GET that fails at the network level (no HTTP answer at all) is tried again, up to 5 times 2 s apart: while the runner reads a
  // large mesh its event loop is busy and a kept-alive connection can be closed under a poll ("fetch failed", seen in CI at 0.4 mm).
  // An HTTP error is never retried, and neither is the POST that submits the job (a retry could submit it twice).
  const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, j = async (m, p, b) => {
    for (let attempt = 1; ; attempt++) {
      let r; try { r = await fetch(url + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); } catch (e) { if (m !== 'GET' || attempt >= 5) throw e; console.log(`\n${m} ${p}: ${e.message}; trying again (${attempt} of 4)`); await new Promise((res) => setTimeout(res, 2000)); continue; }
      const t = await r.text(); if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${t.slice(0, 200)}`); return JSON.parse(t);
    }
  };
  const spec = SUPPORTED[caseRef], adapter = spec.adapter || 'elmer', solverName = adapter === 'openfoam' ? 'OpenFOAM' : 'Elmer';
  const health = await j('GET', '/v1/health'); if (!health.adapters || !health.adapters[adapter] || !health.adapters[adapter].ok) { console.error(`refused: this runner has no working ${solverName} (${health.adapters && health.adapters[adapter] ? health.adapters[adapter].reason : 'not authenticated'}); nothing was sent`); process.exit(1); }
  const wasm = await Module(); wasm.setup(); const P = projectFor(c), B = build(P, wasm);
  const { req, warnings } = referenceRequest(spec.kind, P, B, { ...(adapter === 'openfoam' ? {} : { adapter }), mesh_study: 'on', mesh_size_mm: +arg('--mesh-mm', 0) }, c); B.dispose();
  if (adapter === 'openfoam') req.adapter = 'openfoam';
  // mesh options only (A2-ref): they change how finely the same inputs are solved, not the inputs, so they stay out of the inputs hash
  // (reference-inputs.mjs leaves out every option) and are recorded beside it, in the mesh description and the study
  const order = +arg('--element-order', 1), layers = +arg('--part-layers', 0);
  if (![1, 2].includes(order) || !(Number.isInteger(layers) && layers >= 0 && layers <= 16)) { console.error('--element-order must be 1 or 2 and --part-layers a whole number from 0 to 16'); process.exit(2); }
  if (order === 2) req.options.element_order = 2;
  if (layers > 0) req.options.part_layers = layers;
  for (const w of warnings) console.log('note:', w);
  const commit = process.env.GITHUB_SHA || (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (_) { return null; } })();
  const solverPin = adapter === 'openfoam' ? { openfoam_pin: arg('--openfoam-pin', process.env.OPENFOAM_PIN || null), openfoam_deb_sha256: arg('--openfoam-sha256', process.env.OPENFOAM_DEB_SHA256 || null), libopenfoam_deb_sha256: arg('--libopenfoam-sha256', process.env.LIBOPENFOAM_DEB_SHA256 || null) } : { elmer_pin: arg('--elmer-pin', process.env.ELMER_PIN || null), elmer_deb_sha256: arg('--elmer-sha256', process.env.ELMER_DEB_SHA256 || null) };
  const provenance = { request_kind: spec.kind, ...solverPin, commit, inputs_hash: inputsHash(req), produced_by: process.env.GITHUB_RUN_ID ? `GitHub Actions run ${process.env.GITHUB_RUN_ID} (${process.env.GITHUB_WORKFLOW || 'workflow'})` : 'tools/make-reference.mjs, by hand' };
  console.log(`sending case ${caseRef} (${req.bodies.length} body, ${(req.pcb || []).length} PCB part(s), ${req.bodies.map((b) => b.data_b64.length).join('+')} base64 bytes; inputs ${provenance.inputs_hash.slice(0, 16)}) to ${url}`);
  const { id: jobId } = await j('POST', '/v1/jobs', req); let job;
  for (;;) { job = await j('GET', `/v1/jobs/${jobId}`); process.stdout.write(`\r${job.state} ${job.stage} ${Math.round(job.progress * 100)} %   `); if (['done', 'failed', 'cancelled'].includes(job.state)) break; await new Promise((r) => setTimeout(r, 1000)); }
  console.log(); if (job.state !== 'done') { console.error(`refused: the job ${job.state}: ${job.error ? job.error.message : ''}`); process.exit(1); }
  const res = await j('GET', `/v1/jobs/${jobId}/result`); if (spec.kind !== 'flow') await fetch(`${url}/v1/jobs/${jobId}/files/result.vtu`, { headers: H }).then((r) => r.arrayBuffer()).catch((e) => console.log(`note: the VTU was not downloaded (${e.message}); the runner deletes the job after its retention time`)); // download the rest so the runner deletes the job
  let ref; try { ref = referenceFromResult(res, spec, { runnerVersion: health.version, caseId: caseRef, provenance, caseDef: c }); } catch (e) { console.error(e.message); console.log(`result summary: ${JSON.stringify(res.summary)}; study: ${JSON.stringify(res.study)}`); process.exit(1); }
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(ref, null, 2) + '\n'); console.log('wrote', path.relative(process.cwd(), out), JSON.stringify(ref.values)); console.log(`mesh ${ref.source.mesh}; where (mm) ${JSON.stringify(ref.source.where_mm)}; study ${JSON.stringify(ref.source.study)}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message || e); process.exit(1); });
