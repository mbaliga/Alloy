# @alloy/kernel

Alloy's geometry kernels (step S4 of [the family plan](../../docs/ALLOY_FAMILY.md), milestone CORE-3). They turn a design document from [`@alloy/core`](../core) into solids. Licensed under the [Alloy Paid Commercial Licence](LICENSE).

| File | What it is |
| --- | --- |
| `src/kernel.js` | The Manifold mesh kernel: `build(project, wasm)` evaluates the feature tree. The caller passes the Manifold wasm module, so the kernel loads nothing itself. |
| `src/kernel-profile.js`, `src/kernel-organic.js`, `src/profile.js`, `src/body-ops.js` | Sketch profiles and modelling steps, organic shapes, and the body ops both kernels share. |
| `src/occt/ops.js`, `src/occt/session.js`, `src/occt/modify.js` | The OCCT B-rep backend on replicad: kernel operations and the build session (`createSession`). |
| `src/occt/*-checks.js`, `src/occt/meaning-build.js`, `src/occt/space-exact.js` | The B-rep scorecard checks, labels and the exact space report. |
| `src/occt/worker.js`, `src/occt/client.js` | The worker entry (Forge's `build.mjs` bundles it into `occt-worker.js`; Open CASCADE loads at run time from `occt/`) and the main-thread client (`createOcctClient`, or `createLocalClient` in-process for Node). |

The kernel imports `@alloy/core` (feature types, expressions, the template) and never the other way round. Its third-party imports are `three` (only the 2D math in `kernel-profile.js`: `ShapeUtils`, `Vector2`) and `replicad` (the worker); both are Forge's dependencies, resolved as described in the [core README](../core/README.md#using-it).

`npm test` here runs `test/kernel.test.mjs`: the Manifold kernel and the OCCT backend each build the wizard enclosure from the package itself. Forge's `npm test` runs it too, and Forge's suites (`test_kernel.mjs`, `test_occt.mjs`, `test_shapes.mjs` and others) test the kernels in depth.
