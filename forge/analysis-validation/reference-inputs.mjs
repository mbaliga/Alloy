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
import { prepareInput } from '../src/analysis/setup.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNNER_ID = 'xyz.mdhv.runner';
let core = null;
/** The runner package's functions (buildRequest, parseSettings, ...), from its built main.js. */
export function runnerCore() {
  if (!core) { core = {}; new Function('__core', fs.readFileSync(path.join(ROOT, 'examples/ext/runner/main.js'), 'utf8'))(core); }
  return core;
}
/** JSON with object keys sorted at every level (arrays keep their order), so equal inputs give equal text. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/** The runner request for a built project: the runner package's settings stored in the project (if any) over its defaults. */
export function referenceRequest(kind, P, built, over = {}) {
  const c = runnerCore(), stored = P.ext && P.ext[RUNNER_ID] && P.ext[RUNNER_ID].settings;
  const { settings } = c.parseSettings({ ...(stored || {}), ...over });
  return c.buildRequest(kind, prepareInput(P, built), settings);
}
/** SHA-256 (hex) of the physics-relevant part of a runner request. */
export function inputsHash(req) {
  const { adapter, label, options, ...rest } = req; // eslint-disable-line no-unused-vars
  return crypto.createHash('sha256').update(canonical(rest)).digest('hex');
}
