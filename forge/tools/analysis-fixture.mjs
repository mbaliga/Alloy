// Test fixtures for the analyses (Node): the generated starter enclosure and the one around a synthetic STEP assembly, built with the
// real OCCT kernel, and the analysis input the packages receive. Geometry is made in code; nothing here is a client or owner model.
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../src/occt/ops.js';
import { createSession } from '../src/occt/session.js';
import { starterProject } from '../src/starter.js';
import { applyOps } from '../src/model.js';
import { prepareInput } from '../src/analysis/setup.js';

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
