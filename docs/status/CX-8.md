# CX-8 · RN-1 · Run against real Elmer

The owner chose a GitHub Actions job instead of a Docker machine of his. ElmerSolver could **not** be installed in this session's sandbox: Ubuntu 24.04's archive has no Elmer package, and the network policy here refused both the Launchpad API and the PPA's package host (HTTP 403). So every Elmer number below comes from GitHub Actions, from the new workflow `.github/workflows/runner-elmer.yml` ("Runner with real Elmer") on this branch. gmsh 4.12.1 from Ubuntu's archive was installed and used here.

Installed in CI: gmsh `4.12.1+ds1-1.1build2` (Ubuntu archive) and `elmerfem-csc 9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1` from the official Elmer CSC PPA (`ppa:elmer-csc-ubuntu/elmer-csc-ppa`). That PPA build is a nightly build of 9.0; CI now **pins** it (decision 3 below).

| RN-1 Done item | Status | Evidence |
| --- | --- | --- |
| The thermal and structural reference cases run. | MET, in CI only. | `runner/test/elmer-real.test.mjs`, job "Runner reference cases (real gmsh and ElmerSolver)". Four cases go through the runner's HTTP server (submit, poll, result, VTU) to the real ElmerSolver and are compared with closed-form answers (numbers below). Every result is checked to be `adapter: elmer`, `solver_real: true`, with no qualification file and `validity_hint: estimate`. |
| The skipped validation cases are no longer skipped. | PARTLY MET. | `structural.json` / `bracket-vs-elmer` now runs in CI on every push against a fresh, converged Elmer reference (job "A3 bracket against a fresh Elmer reference"): displacement and stiffness PASS, the stress peak FAILS its 25 % (below), so that job is red. In the default run (`npm run test:analysis`) it is still SKIPPED, because no reference file is committed; committing one is RN-2. `thermal-3d.json` / `enclosure-vs-elmer-fine` stays SKIPPED: it needs PCB heat sources, which is CX-9 (RN-2) by the owner's decision. The two OpenFOAM cases are not Elmer cases and are out of scope. |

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

## Decisions taken (owner, 2026-12-17, "your picks")

1. **The bracket gets an inside-corner fillet**, in both A3 and Elmer, so the stress peak is finite.
2. **PCB heat sources go to CX-9 (RN-2).** `enclosure-vs-elmer-fine` stays SKIPPED; its reference text now says why and points to CX-9.
3. **CI pins today's Elmer build.**

## 1. The bracket (`bracket-vs-elmer`)

### Before the fillet (first session, mesh sizes 1.2 and 0.8 mm)

| Mesh size (fine at h/1.5) | Change in max displacement | Change in stiffness | Change in max von Mises | Study tolerance |
| --- | --- | --- | --- | --- |
| 1.2 mm | 11.45 % | 12.91 % | 9.75 % | 2 %, 2 %, 10 % |
| 0.8 mm | 7.17 % | 7.64 % | 21.93 % | 2 %, 2 %, 10 % |

The von Mises peak sat on the sharp inside corner (a 270 degree re-entrant edge, a stress singularity) and grew with refinement. The same singularity also slowed the displacement: its change fell only as about h^1.15.

### The fillet

- **Radius 4 mm**, equal to the 4 mm wall. Inside-corner rules for load-bearing printed or moulded brackets ask for 0.5 t to 1 t. I took the larger end so that A3's voxel grid also resolves the arc (about 12 voxels per radius at the quality fine).
- **The model.** The case is now one closed profile in the yz plane, extruded 40 mm along +x: base 30 x 4 mm, upright 4 x 30 mm and a concave quarter arc from (y 8, z 4) to (y 4, z 8). A3 builds it with the same kernel, and `tools/make-reference.mjs` builds it for Elmer, so both model the same solid. Its volume is 9098.8 mm3, against 9097.3 mm3 for the exact arc (sampled as 12 segments). A sharp corner would give 8960 mm3.
- **Tests and tolerances.** A new test in `test_structural.mjs` checks the filleted solid. The case's tolerances (5 %, 5 %, 25 %) and the study's (2 %, 2 %, 10 %) are unchanged. The default mesh sizes tried are now 0.8, 0.6 and 0.4 mm.

### With the fillet (CI, pinned Elmer, runs 50179370124 and 50183115079; peak locations from the second)

| Mesh size (fine at h/1.5) | Change in max displacement | Change in stiffness | Change in max von Mises | Converged |
| --- | --- | --- | --- | --- |
| 0.8 mm | 6.60 % | 6.98 % | 1.02 % | no |
| 0.6 mm | 3.78 % | 3.91 % | 5.73 % | no |
| 0.4 mm (659 302 tetrahedra; fine solve 0.267 mm) | 1.73 % | 1.75 % | 8.08 % | **yes** |

Displacement now converges as about h^1.9, as first-order elements should once there is no singularity. The 0.4 mm study made the reference. In A3 against that reference, with the tolerances unchanged:

| Metric | Elmer (reference) | A3 (Forge, quality fine) | Error | Tolerance | Result |
| --- | --- | --- | --- | --- | --- |
| max displacement | 0.0038655 mm | 0.0037624 mm | 2.67 % | 5 % | PASS |
| stiffness | 7935.7 N/mm | 8158.6 N/mm | 2.81 % | 5 % | PASS |
| max von Mises | 9.110 MPa | 6.171 MPa | 32.3 % | 25 % | **FAIL** |

**Where the peaks are.** Both sit at the upper end of the fillet. Elmer's is at (24.6, 4.10, 7.13) mm, on the arc near where it meets the upright. A3's smoothed peak is at (19.9, 4.04, 8.43) mm and its unsmoothed peak (6.09 MPa) at (20.1, 3.88, 7.92) mm. The hand estimate (my check, not a reference) is M/Z = 30 N x 22 mm / (40 x 4^2 / 6 mm3) = 6.2 MPa at the end of the fillet, before any concentration.

**What the numbers say.** A3 reads close to that nominal value. Elmer reads about 1.45 times it, and its study still moved 8 % in the last step. A3 therefore under-reads the concentration at the fillet. Two likely causes are the voxel staircase on the arc and the smoothing over 2 voxels. With the volume-preserving voxelizer (`voxelizer: centre`, a local run that is not committed) A3 gives 6.65 MPa, still 27.0 % low (displacement 3.94 %, stiffness 3.79 %). No tolerance, criterion or label was changed, so the job "A3 bracket against a fresh Elmer reference" is red.

## 2. PCB heat sources: CX-9

`enclosure-vs-elmer-fine` is unchanged except for its reference text. That text now says the case waits for PCB heat sources in the runner protocol, which is CX-9 (RN-2) by the owner's decision.

## 3. The pinned Elmer build

- **The version.** CI installs exactly `elmerfem-csc 9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1`. This is the build every run of this session used (runs 50100527267 to 50151537937 installed it, from the CI logs). The .deb's sha256 is `7e80e5204e642418c2cb19e7210b35f1e7cbb647cd2f0cc6b8b78632b533d499` (run 50177659267).
- **The PPA does not keep old nightlies.** Its package index lists one version of elmerfem-csc, the newest, so `apt-get install elmerfem-csc=<pin>` stops working when CSC publishes the next build.
- **The most reliable pin available.** The new `runner/ci/install-elmer.sh` keeps the .deb in the Actions cache, keyed on the pin. Run 50179370124 restored it from that cache. Without a cached copy, the script takes the build from the PPA only if the PPA still offers exactly that version. It then checks the sha256 and the installed version. If the build is not available, the job **fails with a message that says how to move the pin**. It never installs a newer build.
- **Limits.**
  - ElmerSolver's own banner reads `Version: 26.2-unknown (Rev: unknown)`, so it cannot confirm the revision. The package version and the hash are the pin.
  - GitHub drops a cache entry that is unused for 7 days. Once that happens and the PPA has moved on, the job fails until someone moves the pin on purpose.
  - The `Dockerfile` (never built) still installs the PPA's newest build.

## Also fixed

- **Retrying a failed poll.** At 0.4 mm the runner was busy with a 2-million-tetrahedron mesh, and a poll from make-reference failed with "fetch failed" while Elmer was still solving. That killed the first 0.4 mm attempt. make-reference now retries a GET that gets no HTTP answer, up to 5 times. It retried once per run since then and recovered. HTTP errors and the submitting POST are never retried.
- **More evidence on success.** make-reference now prints the study and the peak locations on success, and records the locations (`where_mm`) in the reference's source block.

## Not done

- **The second RN-1 Done item is only partly met.** The bracket runs against a fresh Elmer reference, but the stress peak fails, and the enclosure case waits for CX-9.
- **The bracket job is red** on every push that touches the runner or these cases. It takes about 13 minutes.
- **No reference file is committed** and nothing is `validated`. That is RN-2 (CX-9).
- **Elmer has not run on a machine of the owner's,** and the container image is still not built.

## Open questions for the owner

1. **A3's stress peak at the fillet is 32 % under Elmer's,** against a 25 % tolerance. Which of these should happen?
   - (a) Treat it as an A3 finding, and fix A3's stress recovery at curved faces in a later session. The job stays red until then.
   - (b) Declare it a documented expected divergence. That keeps the tolerance, and the case still does not count as a pass, but the job goes green.
   - (c) Make the bracket job on-demand again until (a) is done.
2. **Should the ~13-minute bracket job run on every push**, or only on demand and on main?

## Files (this session)

- `forge/analysis-validation/gen-structural-cases.mjs`, `cases/structural.json`: the filleted bracket.
- `forge/test_structural.mjs`: the fillet test.
- `forge/analysis-validation/gen-thermal-3d-cases.mjs`, `cases/thermal-3d.json`: the CX-9 note.
- `forge/tools/make-reference.mjs`: the poll retry, and the study and peak locations in its output.
- `runner/ci/install-elmer.sh` (new) and `.github/workflows/runner-elmer.yml`: the pin, the cache, and the bracket job on push.
- Docs:
  - `runner/README.md`
  - `forge/analysis-validation/README.md`
  - `docs/EXTENSIONS_SPEC.md` (the dated A4 note)
  - this file

## Earlier in CX-8 (first session)

- New `runner/test/elmer-real.test.mjs`.
- In `runner/src/adapters/elmer.mjs`: the VTU location, `alignToMesh`, and the field names.
- In `runner/src/lib/sif.mjs`: `Displace Mesh = Logical False`.
- `--reference-dir` in the harness.
- The workflow.

Nothing in `forge/src` changed in either session. No dependency was added, and the runner still makes no outbound connection.
