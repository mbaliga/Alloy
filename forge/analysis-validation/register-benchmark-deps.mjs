// What runReference needs, loaded once (shared by the generator and the test): OCCT through replicad, the extension host with node Workers, the real runner.
import { Worker } from 'node:worker_threads';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../../packages/kernel/src/occt/ops.js';
import { createSession } from '../../packages/kernel/src/occt/session.js';
import { pcbEnclosureProject, templateJoints } from '../../packages/core/templates/pcb-enclosure/index.js';
import { applyOps } from '../../packages/core/src/model.js';
import { makeDuty } from '../../packages/core/src/analysis/durability.js';
import { ExtRegistry, memoryStore } from '../../packages/core/src/ext/registry.js';
import { ExtHost } from '../../packages/core/src/ext/host.js';
import { ExtApi } from '../../packages/core/src/ext/api.js';
import { createAnalysisRunner } from '../src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from '../src/analysis/cache.js';
import { packDir } from '../tools/pack-ext.mjs';

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
export async function loadDeps() {
  const oc = await initOC(); R.setOC(oc);
  return { R, oc, makeOps, createSession, nodeWorker, packDir, applyOps, pcbEnclosureProject, templateJoints, makeDuty, ExtRegistry, memoryStore, ExtHost, ExtApi, createAnalysisRunner, createResultCache, memResults, hosts: [] };
}
