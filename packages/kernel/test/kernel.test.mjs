// @alloy/kernel smoke tests, from the package itself: the Manifold kernel builds a document from @alloy/core, and the OCCT backend
// (replicad) builds and checks the same kind of document through its session and in-process client. Forge's own suites
// (forge/test_kernel.mjs, test_occt.mjs, test_shapes.mjs, ...) test both kernels in depth; these say that the package works on its own.
// The wasm modules are Forge's installs (packages/node_modules links to forge/node_modules: forge/tools/link-packages.mjs).
//   node --test packages/kernel/test/kernel.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { build, bytesToB64 } from '../src/kernel.js';
import { makeOps } from '../src/occt/ops.js';
import { createSession } from '../src/occt/session.js';
import { createLocalClient } from '../src/occt/client.js';
import { wizardProject, applyOps } from '../../core/src/model.js';
import { bytesToB64 as coreB64 } from '../../core/src/b64.js';

let wasm, client;
before(async () => {
  wasm = await Module(); wasm.setup();
  const oc = await initOC(); R.setOC(oc);
  client = createLocalClient(createSession(makeOps(R, oc)));
});

test('the Manifold kernel builds the wizard enclosure into valid bodies', () => {
  const r = build(wizardProject(), wasm);
  try {
    assert.deepEqual(Object.entries(r.status).filter(([, v]) => !v.ok), []);
    assert.ok(r.bodies.length >= 2 && r.bodies.every((b) => b.volume > 0 && b.tris > 0), 'every body has volume');
  } finally { r.dispose(); }
  assert.equal(bytesToB64, coreB64, 'the kernel re-exports the core base64 helper, not a copy');
});

test('a typed op changes what the kernel builds', () => {
  const P = wizardProject(), r0 = build(P, wasm), v0 = r0.bodies.reduce((a, b) => a + b.volume, 0); r0.dispose();
  const { project } = applyOps(P, [{ op: 'set_param', name: 'wall', expr: '3' }]);
  const r1 = build(project, wasm), v1 = r1.bodies.reduce((a, b) => a + b.volume, 0); r1.dispose();
  assert.ok(v1 > v0, `a thicker wall adds material (${v0.toFixed(0)} -> ${v1.toFixed(0)} mm³)`);
});

test('the OCCT backend builds the same document as B-rep through the in-process client', async () => {
  const P = wizardProject(); P.settings = { ...P.settings, kernel: 'occt' };
  const r = await client.build(P);
  try {
    assert.ok(r.bodies.length >= 2, 'bodies came back');
    assert.ok(r.bodies.every((b) => b.volume > 0), 'every B-rep body has volume');
  } finally { if (r.dispose) r.dispose(); }
});
