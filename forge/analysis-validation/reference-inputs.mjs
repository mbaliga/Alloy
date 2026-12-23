// The inputs hash of a stored reference (RN-2, CX-9). A reference file is a solver's answer for ONE set of inputs: the geometry the
// Forge kernel builds for the case, the materials, the PCB parts, the conditions and the solver settings that shape the physics. Its
// hash is the SHA-256 of the canonical JSON of the Alloy Runner request for the case, without the parts that do not change the
// physics (the adapter, the label, the mesh size, the mesh study and "keep": the mesh is the reference's own business and is recorded
// beside the hash). tools/make-reference.mjs writes it into source.inputs_hash; the harness recomputes it for the case and refuses a
// reference made for other inputs (a stale file), so a changed case can never be compared with an old answer.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { prepareInput } from '../../packages/core/src/analysis/setup.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNNER_ID = 'xyz.mdhv.runner';
let core = null;
/** The runner package's functions (buildRequest, parseSettings, ...), from its built main.js. */
export function runnerCore() {
  // writeStlBinary is in the bundle's scope (runner/src/lib/stl.js) but not in its exports; the flow request needs it (CX-10)
  if (!core) { core = {}; new Function('__core', fs.readFileSync(path.join(ROOT, 'examples/ext/runner/main.js'), 'utf8') + '\n__core.writeStlBinary = writeStlBinary;')(core); }
  return core;
}
/** JSON with object keys sorted at every level (arrays keep their order), so equal inputs give equal text. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/**
 * The runner request for a built project: the runner package's settings stored in the project (if any) over its defaults. Kind "flow"
 * (CX-10) is built here, not by the runner package (Forge's own analyses do not submit flow jobs): see flowRequest. `caseDef` is the
 * validation case; a flow request needs its `runnerFlow` block.
 */
export function referenceRequest(kind, P, built, over = {}, caseDef = null) {
  const c = runnerCore(), stored = P.ext && P.ext[RUNNER_ID] && P.ext[RUNNER_ID].settings;
  const { settings } = c.parseSettings({ ...(stored || {}), ...over });
  if (kind === 'flow') return flowRequest(P, built, settings, caseDef);
  return c.buildRequest(kind, prepareInput(P, built), settings);
}

// The same air as Forge's Airflow package (analysis/airflow/package-main.js airProps: ideal gas at 1 atm, Sutherland's viscosity).
export const airNu = (T) => { const rho = 101325 / (287.05 * T), mu = 1.458e-6 * T ** 1.5 / (T + 110.4); return mu / rho; };
const AF_ID = 'xyz.mdhv.airflow';
/**
 * A runner flow job (OpenFOAM, simpleFoam) for an Airflow validation case, like for like with the Airflow package's forced-flow domain
 * (buildDomain in analysis/airflow/package-main.js): the same free stream (the ambient air speed, or the package's speed_ms), the same
 * direction (flow_dir), the air's viscosity at the ambient temperature from the same formula, the same box (margin max(10 mm, 0.35 of
 * the largest dimension) upstream and on the sides, 2.5 margins downstream, or the package's margin_mm) and the same side condition
 * (the free stream held on the four sides). The planes come from the case (`runnerFlow.planes`; a vent plane's normal points into
 * the enclosure, so the air crossing it forwards goes in). The turbulence model is the runner's k-omega SST with the real viscosity
 * of air: the reference answers the physical question, not the lattice's raised-viscosity approximation of it.
 */
export function flowRequest(P, built, settings, caseDef) {
  const rf = caseDef && caseDef.runnerFlow;
  if (!rf || !Array.isArray(rf.planes) || !rf.planes.length) throw new Error('a flow reference needs the case\'s runnerFlow.planes');
  const input = prepareInput(P, built), c = runnerCore(), S = input.setup, amb = S.conditions.ambient;
  const af = (P.ext && P.ext[AF_ID] && P.ext[AF_ID].settings) || {}, dir = af.flow_dir || '+x', speed = af.speed_ms > 0 ? af.speed_ms : amb.airspeed_ms;
  if (!(speed > 0)) throw new Error('a flow reference needs a free stream (the ambient air speed)');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of input.bodies) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.bbox.min[k]); hi[k] = Math.max(hi[k], b.bbox.max[k]); }
  const maxDim = Math.max(...[0, 1, 2].map((k) => hi[k] - lo[k])), m = af.margin_mm > 0 ? af.margin_mm : Math.max(10, 0.35 * maxDim);
  const bodies = input.bodies.map((b) => ({ name: b.name, format: 'stl', data_b64: c.toBase64(c.writeStlBinary(b.positions, b.indices)) }));
  const planes = rf.planes.map((q) => ({ id: q.id, point_mm: q.point_mm.slice(), normal: q.normal.slice(), bounds_mm: q.bounds_mm.slice() }));
  const req = { protocol: 1, kind: 'flow', adapter: 'openfoam', label: `Forge flow reference ${caseDef.id}`, bodies,
    flow: { speed_ms: speed, dir, nu_m2s: +airNu(amb.temperature_K).toPrecision(6), margin_mm: +m.toFixed(3), downstream_mm: +(2.5 * m).toFixed(3), sides: 'velocity', turbulence: 'kOmegaSST', planes },
    options: { mesh_size_mm: settings.mesh_size_mm, mesh_study: settings.mesh_study === 'on', keep: false } };
  return { req, warnings: [] };
}
/** SHA-256 (hex) of the physics-relevant part of a runner request. */
export function inputsHash(req) {
  const { adapter, label, options, ...rest } = req; // eslint-disable-line no-unused-vars
  return crypto.createHash('sha256').update(canonical(rest)).digest('hex');
}
