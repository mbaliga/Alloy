# CX-8 · RN-1 · Run against real Elmer

The owner chose a GitHub Actions job instead of a Docker machine of his. ElmerSolver could **not** be installed in this session's sandbox: Ubuntu 24.04's archive has no Elmer package, and the network policy here refused both the Launchpad API and the PPA's package host (HTTP 403). So every Elmer number below comes from GitHub Actions, from the new workflow `.github/workflows/runner-elmer.yml` ("Runner with real Elmer") on this branch. gmsh 4.12.1 from Ubuntu's archive was installed and used here.

Installed in CI: gmsh `4.12.1+ds1-1.1build2` (Ubuntu archive) and `elmerfem-csc 9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1` from the official Elmer CSC PPA (`ppa:elmer-csc-ubuntu/elmer-csc-ppa`). That PPA build is a nightly build of 9.0, dated the day of the run, so a later run can pick up a different build.

| RN-1 Done item | Status | Evidence |
| --- | --- | --- |
| The thermal and structural reference cases run. | MET, in CI only. | `runner/test/elmer-real.test.mjs`, job "Runner reference cases (real gmsh and ElmerSolver)". Four cases go through the runner's HTTP server (submit, poll, result, VTU) to the real ElmerSolver and are compared with closed-form answers (numbers below). Every result is checked to be `adapter: elmer`, `solver_real: true`, with no qualification file and `validity_hint: estimate`. |
| The skipped validation cases are no longer skipped. | NOT MET. | `structural.json` / `bracket-vs-elmer` can now be run against a fresh Elmer reference (on-demand job, below), but make-reference refuses to write the reference because the bracket's two-mesh study does not converge, so the case is still SKIPPED. `thermal-3d.json` / `enclosure-vs-elmer-fine` cannot run: it needs PCB heat sources, which the runner protocol does not carry (unchanged from A4). The two OpenFOAM cases are not Elmer cases and are out of scope. |

## Numbers (CI, real Elmer)

Tolerances were written in the test file, each with its reason, before the first run, and they were not changed afterwards.

| Case | Hand answer | Elmer through the runner | Error | Tolerance |
| --- | --- | --- | --- | --- |
| Bar 100 x 10 x 10 mm in tension, 1000 N, three symmetry sliders, h 3 mm: von Mises | F/A = 10 MPa | 10 MPa | 0.000 % | 0.5 % |
| same: stiffness | EA/L = 200 000 N/mm | 200 000 N/mm | 0.000 % | 0.5 % |
| same: max displacement (corner) | 5.0045e-3 mm | 5.0045e-3 mm | 0.000 % | 0.5 % |
| same, with the mesh study (h 4 mm and 2.67 mm) | the study converges | converged | - | - |
| Slab 20 x 20 x 10 mm, k 10, 2 W, contact 1000 W/m2K on -z, the rest adiabatic, h 2 mm: top rise | 7.5 K | 7.530 K | +0.41 % | 2 % |
| same: base rise | 5 K | 4.977 K | -0.46 % | 1 % |
| same: heat out | 2 W | 2.000 W | 0.000 % | 1 % |
| Block 20 x 20 x 10 mm, k 400, 1 W, h_conv 10 on every face, h 4 mm: rise | P/(hA) = 62.5 K | 62.511 K | +0.02 % | 0.5 % |

The bar's exact solution is a linear field, which first-order tetrahedra reproduce exactly; that is why its error is zero to the printed digits. The slab's is quadratic, so its error depends on the mesh, as expected. Elmer 9.0's own VTU holds the fields `stress_xx` to `stress_xz`, `vonmises` and `displacement`, which the existing reader already handled.

In that job, `npm test` in `runner/` ran 43 tests: 42 pass, and 1 is skipped (the guard that only runs when Elmer is required). The stub-solver tests are among the passes. Locally (no Elmer): `cd runner && npm test`: 38 pass, 5 skipped with the reason.

## What the real solver exposed, and the fixes

1. **The VTU was not in the case folder.** ElmerSolver exited cleanly, but Elmer put `result_t0001.vtu` in the mesh folder. The adapter now looks in both folders, and when it finds no file it quotes Elmer's last output lines.
2. **The points did not match the mesh.** A new check compares the points (in metres) with the mesh nodes (in mm). On the bracket, 5 of the first 200 points were off their nodes. I first read this as a renumbering. `alignToMesh` therefore maps Elmer's points back to the mesh: by a GeometryIds field if one exists, then by element order, then by position. Each mapping must be a one-to-one match within 1e-4 of the model size, or the job fails with a diagnosis. That did not help, and the diagnosis showed the real cause, item 3.
3. **The points were the deformed mesh.** By default StressSolve moves the mesh by the displacement, so Elmer's VTU held moved coordinates. The bar's deflection is below the matching tolerance, so the bar cases did not catch this. The structural `.sif` now sets `Displace Mesh = Logical False`. Since then Elmer's points come back in mesh order: the result's `info.elmer_point_order` reads `same`. `alignToMesh` stays as a guard.

An attempt to ask Elmer for node numbers (`Save Geometry Ids`) returned no field, so that keyword was dropped. The reader still uses such a field if a future Elmer writes one.

## The bracket (`bracket-vs-elmer`)

The forge harness takes a new option, `--reference-dir`, that reads reference files from another folder; it is tested in `test_thermal3d.mjs`. The job "A3 bracket against a fresh Elmer reference" starts the runner with a real Elmer and runs `tools/make-reference.mjs`, whose rules are unchanged: real Elmer, a two-mesh study, and every metric converged. It then keeps the file as an artifact and does not commit it. Last, it runs `harness.mjs --only structural.json --reference-dir ...`.

First run, at the mesh sizes 1.2 and 0.8 mm (4 solves, 45 s in all):

| Mesh size (fine at h/1.5) | Change in max displacement | Change in stiffness | Change in max von Mises | Study tolerance |
| --- | --- | --- | --- | --- |
| 1.2 mm | 11.45 % | 12.91 % | 9.75 % | 2 %, 2 %, 10 % |
| 0.8 mm | 7.17 % | 7.64 % | 21.93 % | 2 %, 2 %, 10 % |

The study did not converge at either size, so no reference was made. The case is still SKIPPED, and A3 stays `estimate`. Displacement converges slowly (first-order tetrahedra are stiff in bending): at the observed rate it would need about 0.25 mm, which is roughly 3 million tetrahedra, then 10 million for the finer solve. The von Mises peak sits on the sharp inside corner, a stress singularity, and grows as the mesh is refined, so it will not meet 10 % at any size. That job therefore runs **on demand only** (Actions > Runner with real Elmer > Run workflow, with the mesh sizes as an input). On every pull request it would fail.

## Not done

- The second Done item (above).
- Elmer has not been run on a machine of the owner's, and the container image is still not built.
- No `validated` label, qualification file or committed reference. That is RN-2 (CX-9), and no validity rule was changed.
- I did not see the workflow's own on-demand bracket job run green, because it cannot be green until the decision below is made. The reference-case job was green on this branch (run 50104456872, push of the commit before this file).

## Open questions for the owner

1. **How should the bracket reference be made?** Under the current rules, a first-order-tetrahedron Elmer solve of this bracket never converges on von Mises. Each option changes a rule or the case, so none was taken here:
   - (a) Give the case's inside corner a fillet, in both A3 and Elmer, so the peak becomes finite.
   - (b) Let make-reference require convergence only on the metrics the case compares within 5 % (displacement and stiffness), and record the stress peak's change without gating on it.
   - (c) Add second-order tetrahedra to the runner. This is a larger change that touches Forge's VTU mapping.
   - Displacement and stiffness would still need a much finer mesh with first-order elements.
2. **The thermal enclosure case** needs PCB heat sources in the runner protocol before it can be compared with Elmer. Should that be part of RN-2?
3. **The PPA ships a dated nightly build of Elmer 9.0.** Should CI pin it (for example, by caching the .deb), or follow the PPA?

## Files

- `runner/test/elmer-real.test.mjs` (new): the reference cases.
- `runner/src/adapters/elmer.mjs`: the VTU location, `alignToMesh`, the Elmer field names and the point order in `info`.
- `runner/src/lib/sif.mjs`: `Displace Mesh = Logical False`.
- `runner/test/elmer.test.mjs`: tests for the point mapping.
- `forge/analysis-validation/harness.mjs`: `--reference-dir`.
- `forge/test_thermal3d.mjs`: the test for `--reference-dir`.
- `.github/workflows/runner-elmer.yml` (new): the workflow.
- `.github/workflows/forge.yml`: a comment only.
- Docs:
  - `runner/README.md`
  - `forge/analysis-validation/README.md`
  - a dated note under A4 done in `docs/EXTENSIONS_SPEC.md`
  - this file
- Nothing in `forge/src` changed. No dependency was added, and the runner still makes no outbound connection.
