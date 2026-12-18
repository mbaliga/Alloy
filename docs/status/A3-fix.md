# A3-fix · Structural stress accuracy

Branch `claude/a3-stress-accuracy`, from `claude/cx-8-real-elmer` (PR #74). Owner's decisions (2026-12-18): fix A3's stress so the existing tolerances are met, never loosen them; the bracket job (about 13 minutes) runs only when A3's code or the bracket case changes, or on demand.

No tolerance, threshold or validity label was changed. A3 still returns `estimate`.

## What was wrong

Two things together made A3 read stress peaks low at curved surfaces:

1. **The conservative voxelizer** (the default before this fix) keeps every voxel the surface touches. A concave fillet or a hole then becomes smaller and smoother than the mesh, so the concentration is partly filled in. On Kirsch that alone costs about 6 points (281.3 MPa conservative against 298.6 MPa with the centre fill).
2. **The nodal recovery** fits the element-centre stresses within 2 voxels and reads the fit at the voxel node. On a staircase surface the node is not on the true surface, and the outer layer of voxels (cut by the surface, partly empty, stair-stepped) pulls the fit down. With the centre fill the bracket still read 27 % low.

## The fix

- **Surface recovery** (`stress_recovery: 'surface'`, the new default; `analysis/structural/package-main.js`, `recoverSurface`). For each surface node: find the nearest point P of its own body's mesh (within 3 voxels), fit a linear stress field by least squares to the elements of that body that lie **wholly inside the mesh** (centre inside, no triangle crossing the voxel; `surfaceCells` in `voxel-core/grid.js`) within 2.5 voxels of P, and evaluate the fit at P. A node with fewer than 8 such elements keeps its nodal value (10 nodes on Kirsch and on the bracket at fine). A linear fit was chosen; quadratic fits overshot by 7 to 20 % in the prototypes.
- **Hybrid voxelizer** (`voxelizer: 'hybrid'`, the new default; `paintMeshTouchThin` in `voxel-core/grid.js`). It is the volume-preserving centre fill, plus a touched voxel only where the surface has no solid voxel behind it within 60 degrees of the inward normal. A wall thinner than a voxel, which the centre fill loses, is kept; a thick part, flat or curved, is exactly the centre fill. A first version looked only at face neighbours along the normal. It added voxels on the bracket's curved staircase that hung on the solid by an edge, which carried nothing and raised the CG iterations at normal from 1 124 to 1 832; the 26-neighbour test removed them.
- The **conservative** voxelizer and the **nodal** recovery remain as settings. The surface recovery is not used with the conservative fill: that solid is thicker than the mesh, and extrapolating to the mesh surface read 23 % low on Kirsch in the prototypes.
- Modal (A6c) and shock (A6d) bundle the same model code, but pass `voxelizer: 'conservative'` themselves and do not call the surface recovery, so their results are unchanged.
- Rejected on the way: weighting each voxel's stiffness by its volume fraction (the nodal recovery blew up to 621 MPa on Kirsch, the bracket surface stress read 11 % low, iterations rose 55 %).

## Kirsch (plate with a hole, `structural.json`, h 0.25 mm = a/12, reference 322.98 MPa, tolerance 10 %)

| Case | Before | After | Result |
| --- | --- | --- | --- |
| `plate-hole-kirsch` (centre fill) | 298.62 MPa, -7.54 % | 310.58 MPa, -3.84 % | PASS |
| `plate-hole-kirsch-default-voxelizer` (package defaults) | 281.26 MPa, -12.9 % (conservative, declared DIVERGES) | 310.58 MPa, -3.84 % | **PASS** (declaration removed) |
| `plate-hole-kirsch-conservative-voxelizer` (new: the old default, set explicitly) | - | 281.26 MPa, -12.9 % | DIVERGES (declared, not a pass; tolerance unchanged) |

Stiffness of the quarter plate: 75 151 N/mm after, 75 795 before. An independent 2D T6 plane-stress model (gmsh, my own check, not committed) gives a peak of 324.8 MPa and 75 224 N/mm, so the Peterson/Roark reference is confirmed to about 0.6 %.

Resolution study of the default (not committed, h does not divide the plate at every size): h 0.5 mm 301.1 MPa (before 231.9), 0.375 mm 287.5 (before 255.1), 0.25 mm 310.6 (before 281.3), 0.1875 mm 329.2 (+1.9 %, before 295.1).

## Bracket against Elmer (`bracket-vs-elmer`, quality fine, CPU; Elmer reference from CX-8, 0.4 mm study)

| Metric | Elmer | A3 before | A3 after | Tolerance | After |
| --- | --- | --- | --- | --- | --- |
| max displacement | 0.0038655 mm | 0.0037624 mm (-2.67 %) | 0.0040179 mm (+3.94 %) | 5 % | PASS |
| stiffness | 7 935.7 N/mm | 8 158.6 N/mm (+2.81 %) | 7 635.0 N/mm (-3.79 %) | 5 % | PASS |
| max von Mises | 9.110 MPa | 6.171 MPa (-32.3 %) | 7.554 MPa (-17.1 %) | 25 % | **PASS** |

These are local runs against the CX-8 numbers. The CI run on this branch, against a fresh Elmer reference, is below.

**Displacement and stiffness moved away from Elmer** (2.7 to 3.9 %, 2.8 to 3.8 %), still inside 5 %. The change comes from the fill, not the recovery: CX-8's own local run with `voxelizer: centre` gave the same 3.94 % and 3.79 %. The conservative fill was stiffer because it is thicker, and Elmer's first-order tetrahedra are also too stiff, so the two errors happened to cancel. An independent converged model says the new numbers are closer to the truth:

| Independent check (gmsh 4.12, my own quadratic-element solver, not committed) | max displacement | stiffness | peak von Mises |
| --- | --- | --- | --- |
| 3D, 10-node tetrahedra, half model, smooth arc, element size 1.0 / 0.3 mm at the arc | 0.0039940 mm | 7 681 N/mm | 7.351 MPa |
| same, 0.7 / 0.2 mm | 0.0039948 mm | 7 680 N/mm | 7.317 MPa |
| same, the arc as the kernel's 12-segment polygon, 0.3 mm / 0.2 mm at the arc | 0.003989 mm | 7 692 N/mm | 7.52 / 7.79 MPa (grows: the polygon's corners are mildly re-entrant) |
| A3 after against the smooth-arc model | +0.6 % | -0.6 % | +3 % |
| A3 before against the smooth-arc model | -5.8 % | +6.2 % | -16 % |
| Elmer (CX-8) against the smooth-arc model | -3.2 % | +3.3 % | +24 % |

So Elmer's 9.11 MPa is probably inflated: first-order tetrahedra with nodal stress, on a fillet modelled as a 12-segment polygon whose corners concentrate stress, in a study that still moved 8 % in its last step. Elmer's stiffness is about 3 % too high, which agrees with a Richardson extrapolation of its own study. The 25 % tolerance was not touched; A3 now meets it as it stands.

## Runtime (local, 4 shared CPUs, Node 22, CPU backend; other sessions were running, so times are noisy)

The phone-first target is the phone and CPU budget (40 000 / 120 000 / 250 000 solid voxels for draft / normal / fine).

| Run | Solid voxels | CG iterations | Solve | Stress recovery |
| --- | --- | --- | --- | --- |
| Bracket, normal, before | 123 798 | 1 076 | 74.8 s | 0.42 s |
| Bracket, normal, after | 116 470 | 1 124 | 72.8 s | 0.61 s |
| Bracket, fine, before | 241 570 | 1 391 | 195 s | not recorded |
| Bracket, fine, after | 245 760 | 1 422 | 194.6 s | 1.19 s |
| Kirsch, h 0.25, before (conservative) | 22 648 | 736 | 9.3 s | 0.08 s |
| Kirsch, h 0.25, after | 22 592 | 738 | 9.3 s | 0.19 s |

The surface recovery adds well under 1 % of the solve. The solve itself is unchanged within the noise. At normal the bracket reads 0.0044286 mm / 6 926 N/mm / 8.02 MPa after, against 0.0032728 mm / 9 384 N/mm / 5.66 MPa before: the coarse grid misses by about the same amount on the other side, and the case is defined at fine.

## Other checks

- Bending, new headless tests (`test_structural.mjs`): a square cantilever 40 x 8 x 8 mm at 1 mm voxels reads F (L - x) c / I at its surface within 0.1 % at x 12, 20 and 28 mm. A round cantilever 8 mm across at 0.5 mm voxels (16 across) reads 9.7 % low with the defaults and 19.9 % low with the conservative fill; at 0.25 mm 2.8 % and 11.9 % (not in the tests: 54 s). On the round bar the nodal recovery is slightly better than the surface recovery (6.8 % and 2.0 % low): the error there is the stair-stepped section itself (its second moment is 7 % too large at 16 across), not the recovery.
- The hybrid fill: equal to the centre fill on a box and on a round bar, keeps a 0.3 mm plate at 1 mm voxels that the centre fill loses, thinner than the conservative fill.
- `npm test` in `forge/` (local): green, 944 node tests pass, 0 fail; the 39 Playwright UI tests skip because Playwright is not installed here. `test_structural.mjs`: 24 of 24 (three new tests, two changed).
- `npm run test:analysis` (local): 248 of 250 checks pass, 2 DIVERGE as declared, 4 cases SKIPPED (need the runner). A3: 11 of 13 cases pass, `plate-hole-kirsch-conservative-voxelizer` DIVERGES (declared), `bracket-vs-elmer` SKIPPED. The other DIVERGE is A2's `enclosure-2-handheld-pc` at 28.8 %; it reads the same on the base commit, so it is not from this change.

## CI

`.github/workflows/runner-elmer.yml` gained a `changes` job. It diffs the push (or the pull request) and decides per job:

- `bracket-vs-elmer` runs when A3's code or the bracket case changes: `forge/analysis/structural/`, `forge/analysis/voxel-core/{grid,cg,elastic,gpu-elastic}.js`, `forge/examples/ext/structural/`, `forge/analysis-validation/cases/structural.json`, `forge/analysis-validation/gen-structural-cases.mjs`, `forge/tools/make-reference.mjs`; or on `workflow_dispatch`.
- `reference-cases` keeps its old path set.
- A change to the workflow file alone runs `reference-cases` only.

Result on this branch: run 50241334622 (push of 9493776be), green. The `changes` job found both sets touched (a new branch is compared with where it left main). `reference-cases` passed in 1 minute. `bracket-vs-elmer` took 12 min 16 s: the 0.8 and 0.6 mm studies did not converge, the 0.4 mm study did and made a fresh reference with the pinned Elmer, identical to CX-8's (0.00386548 mm, 7 935.68 N/mm, 9.11008 MPa). The harness against it:

| Metric | Elmer (fresh, CI) | A3 (CI) | Error | Tolerance | Result |
| --- | --- | --- | --- | --- | --- |
| max displacement | 0.00386548 mm | 0.00401792 mm | 3.94 % | 5 % | PASS |
| stiffness | 7 935.68 N/mm | 7 634.99 N/mm | 3.79 % | 5 % | PASS |
| max von Mises | 9.11008 MPa | 7.55439 MPa | 17.1 % | 25 % | PASS |

A3 in that run: 12 of 13 cases pass, 1 DIVERGE (the declared conservative Kirsch case), 29 of 30 checks pass. Kirsch in CI reads the same as locally (310.578 MPa, 3.84 %).

The Forge workflow runs only on pushes to main and on pull requests, so it did not run here; the local `npm test` above stands in for it.

## Follow-up: the automatic screening's time and the starter's stress

CI on dbb21a17f failed `test_analysis_round2.mjs` "strength: the automatic CPU run is a quick screening": 48 s against the 32 s limit (the run promises about 30 s). The limit was not changed.

**Cause.** The screening budget (draft x 0.65 = 26 000 solid voxels) was set when the conservative fill was the default. The starter enclosure has 1.2 mm walls. At 1.17 mm voxels the conservative fill keeps 16 346 solid voxels (63 % of the budget, accepted); the hybrid fill keeps a 1.2 mm wall at one voxel and has 9 390 (36 %), so the size search refined to 0.82 mm (26 442 voxels, 134 727 dofs). The one-voxel walls also condition the solve worse, so the CG iterations at 1e-3 rose from 467 to 1 574. Nothing in the stress recovery was involved (`stress_recovery: 'nodal'` gave the same time and the same peak).

**Fix** (`fitSolidModel`, `planEnvelope`): the automatic CPU screening, and only it, searches the voxel size with the conservative fill (the design's envelope, an upper bound of the hybrid count at any size) and then builds the hybrid model at that size. Explicit qualities and `h_mm` are unchanged, so Kirsch and the bracket are unchanged. New test in `test_structural.mjs`.

| Starter, `{ preset: 'drop', preset_dir: '-y', backend: 'cpu' }` (local, 4 CPUs) | voxel | CG iterations | time | max von Mises | max displacement |
| --- | --- | --- | --- | --- | --- |
| cx-8 base (conservative) | 1.171 mm | 467 | 4.6 s | 0.352 MPa | 0.0060 mm |
| dbb21a17f (hybrid, refined) | 0.820 mm | 1 574 | 24.4 to 26.0 s | 3.549 MPa | 0.085 mm |
| this fix (hybrid at the envelope's size) | 1.171 mm | 1 068 | 6.6 s | 2.414 MPa | 0.122 mm |

On CI (run on 456916006) the round2 strength test passed (38 s for the test, which also runs a tight solve).

**The stress change is real, not a spike.** The Shell has an outer floor (y -3.65 to -2.45) and, 0.8 mm above it, the shelf the board rests on (y -1.65 to -0.45, with vent slots), which reaches the side walls and the rear end. The fixed mount is the outer floor's underside. The conservative fill bridges the 0.8 mm gap at 1.17 and 0.82 mm voxels, welding the shelf to the held floor, and thickens each 1.2 mm wall to 2 or 3 voxels. With the gap closed, the board's weight (9.2 g at 500 g, 45 N) goes straight into the support and the shelf never bends. The hybrid fill keeps the gap, so the shelf carries the board as a plate spanning about 33 mm between the side walls. Refinement study at tol 1e-8 (local, not committed):

| voxel | conservative: max displacement / max von Mises | hybrid: max displacement / max von Mises |
| --- | --- | --- |
| 1.171 mm | 0.0060 mm / 0.35 MPa | 0.122 mm / 2.41 MPa |
| 0.820 mm | 0.0090 mm / 0.54 MPa | 0.085 mm / 3.55 MPa |
| 0.600 mm | 0.050 mm / 2.46 MPa (gap resolved, shelf 1.8 mm thick) | 0.181 mm / 5.65 MPa (shelf exactly 2 voxels, 1.2 mm) |
| 0.400 mm | 0.171 mm / 6.32 MPa | 0.439 mm / 12.2 MPa |

The conservative fill's own refined answer moves 28 times in displacement and 18 times in stress from 1.17 to 0.4 mm, toward the hybrid's, as soon as its voxels are small enough to leave the gap open. A hand check agrees on the order: the shelf as a 1.2 mm PLA strip clamped along 33 mm under the board's 45 N over its footprint plus its own weight (about 0.04 MPa) gives about 0.25 mm and 15 MPa at the clamped edges. So the old 0.35 MPa was about 20 times low, and the new screening value (2.4 MPa) is still low against the refined grids; the result already says the automatic grid is coarse and to set Normal or Fine for a closer look. The study does not converge at 0.4 mm: the peak moves to the shelf's joins and the rear end, where the Cap (a separate body, bonded only where voxels touch, with 0.45 mm clearance) is held differently at each voxel size. That is a modelling limit (no contact), not a recovery artefact, and nothing was changed for it.

**Checks after the fix (local).** `test_analysis_round2.mjs` 6 of 6; `test_structural.mjs` 25 of 25; `test_analysis_defaults.mjs` 4 of 4; `harness.mjs --only structural`: 29 of 30 checks pass, the declared conservative Kirsch DIVERGE, the bracket SKIPPED (Kirsch default 310.578 MPa, 3.84 %). CI's bracket job on 456916006: 3.94 % / 3.79 % / 17.1 %, PASS, the same as before.

**CI's other failure.** On both 456916006 and dbb21a17f, `test_analysis_defaults.mjs` "the five analyses on the fresh template" failed: natural convection took 46.3 s and 47.9 s against 45 s. The airflow code is the same as on the base (the bundle only gained the unused voxelizer functions), and locally, with the round2, defaults and structural files run together as `node --test` does, airflow took 21.4 s with this branch's structural bundle and 21.6 s with the base's. Both CI runs were on slow runners: the sum of all test durations was 4 611 s and 4 688 s, against 3 130 s for the base and 4 970 s for an unrelated branch (cc-4b) the same morning. The 45 s limit was not changed; TF-1 (#79) is about these limits.

## Validity

A3 still returns `estimate`. The spec gives `estimate` for stress peaks and `validated` for displacement and stiffness, but one result has one validity and the spec defines no per-metric validity, so `estimate` stays. In the default run (`npm run test:analysis`) `bracket-vs-elmer` is still SKIPPED, because no reference file is committed (that is RN-2), and a skipped case blocks `validated` anyway.

## Questions for the owner

1. Displacement and stiffness against Elmer went from 2.7 % / 2.8 % to 3.9 % / 3.8 %. Both are within 5 %, and both are much closer to an independent converged model. You said they must not get worse. Accept, or keep the conservative fill for displacement and stiffness (it would not meet the stress tolerance)?
2. Elmer's 9.11 MPa looks inflated (polygon fillet, first-order tetrahedra). Should RN-2 make the reference with second-order elements and a finer arc before it is committed?
3. A change to the workflow file alone does not run the bracket job. Should it?
4. Modal (A6c) and shock (A6d) still use the conservative fill and the nodal recovery. Should a later step move them over?
