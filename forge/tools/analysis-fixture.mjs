// Test fixtures for the analyses (Node): the generated starter enclosure and the one around a synthetic STEP assembly, built with the
// real OCCT kernel, and the analysis input the packages receive. Geometry is made in code; nothing here is a client or owner model.
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../../packages/kernel/src/occt/ops.js';
import { createSession } from '../../packages/kernel/src/occt/session.js';
import { starterProject } from '../src/starter.js';
import { applyOps } from '../../packages/core/src/model.js';
import { prepareInput } from '../../packages/core/src/analysis/setup.js';
import occtimportjs from 'occt-import-js';
import { readAssembly } from '../../packages/core/src/assembly.js';
import { syntheticAssemblyStep } from './synth-assembly.mjs';
import { emptyProject } from '../../packages/core/src/model.js';

let kernel = null;
/** One OCCT session per process (loading the wasm takes seconds). */
export async function occtSession() {
  if (!kernel) { const oc = await initOC(); R.setOC(oc); kernel = makeOps(R, oc); }
  return createSession(kernel);
}

/** The starter board with the default enclosure from one design op (what the first prompt does). opts go to design_enclosure. */
export function starterEnclosure(opts = { wall: 1.2, clearance: 0.45, power_W: 1.5 }) {
  return applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1', ...opts }], { actor: 'user' }).project;
}

export async function buildOf(P, sess) { const s = sess || await occtSession(); return s.build(P); }
export async function inputOf(P, sess) { const b = await buildOf(P, sess); return { build: b, input: prepareInput(P, b) }; }

/** The enclosure designed around an imported synthetic STEP assembly (board, two nuts, a USB-C receptacle), read the way an import is read. opts go to design_enclosure. */
export async function stepEnclosure(opts = {}) {
  await occtSession();
  const bytes = await syntheticAssemblyStep(R), { asset } = readAssembly(await occtimportjs(), bytes, 'synthetic');
  const P0 = emptyProject(); P0.assets.a1 = asset;
  return applyOps(P0, [{ op: 'design_enclosure', asset: 'a1', ...opts }], { actor: 'user' }).project;
}
