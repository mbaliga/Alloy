# A2-fix · 3D heat (A2, `thermal-3d`) accuracy against the Elmer reference

Owner's decision: fix the estimate to meet the existing limit, never loosen the 5 %. **The 5 % against the committed Elmer reference is not met, and no tolerance, threshold or validity label was changed.** A2 moved from 111.5 °C to 106.1 °C on `enclosure-vs-elmer-fine`. Two independent structured solves put the converged answer at about 105 °C, so A2 is now within about 1 % of it. The committed Elmer value, 98.84 °C, is about 6 % below that value: the reference is under-resolved (evidence below). The existing workflow cannot regenerate it converged. `enclosure-2-handheld-pc` now passes (28.8 % went to 4.4 %, tolerance 15 %), so its documented divergence was removed. A2 stays `estimate`, because `enclosure-vs-elmer-fine` still diverges.

| Done item (from the brief) | Status |
| --- | --- |
| A2 within 5 % of the Elmer enclosure reference | NOT MET: 7.34 % (106.09 °C vs 98.84 °C). The reference is under-resolved; see "The reference". |
| `enclosure-2-handheld-pc` and every other thermal-3d case: none worse | MET: handheld passes; every analytic case is unchanged (table below). |
| Runtime reasonable; before and after times | MET: +13 % on the fine enclosure case (below). |
| Headless numerics tests with thin layers | MET: `test_thermal3d.mjs` "thin board (A2-fix)". |
| A2 `validated` for the reference inputs | NOT MET: `suite_passes` stays false. `blocked_by` names the one case that still diverges. |

## The fix (`forge/analysis/thermal-3d/package-main.js`)

1. **Board sub-layers.** The board conducts 69 times better in its plane (20 W/(m K)) than through it (FR-4, 0.29 W/(m K)). Heat that a part puts into the board therefore spreads in a skin much thinner than the board. With one or two voxels through a 1.6 mm board, the heat first had to cross half a voxel of FR-4. A strongly anisotropic board (in-plane at least 4× the through-thickness value) that is one uniform slab of voxels is now solved in 8 layers through its thickness, capped at a quarter of the voxel count. The extra layers stay in the same 6-neighbour operator: cells carry their size per axis (`ext`), which the face conductances, the half-cell film resistance and the heat capacity use. The operator stays symmetric, and the build checks this. At a board edge only the original layers link to the voxel beside it. When that neighbour is a solid (a board clamped in a wall), the edge column's layers are tied with the in-plane conductivity, so edge heat reaches every layer.
2. **PCB box staircase correction.** PCB parts are painted by voxel centres, so a 1.6 mm board covers 1.24 mm or 2 mm of voxels. Rectilinear bodies already had a correction, and box parts now get the same per-axis conductance and heat-capacity correction.
3. Reporting: `active_voxels` stays the voxel count, a new `board_layer_cells` metric reports the extra cells, and there is a warning per split board plus an assumption line.

## Every thermal-3d case, before → after (harness, `--only thermal-3d.json`)

| Case | Before | After | Tolerance |
| --- | --- | --- | --- |
| 23 analytic and energy checks (slabs, cylinder, fin, transients, contact, radiation, Cengel 15-10, balances) | all PASS | identical values, all PASS (the transient balance error moved 2.3e-9 → 7.6e-9 W, solver noise) | unchanged |
| enclosure-1-small-abs (A2 vs A1) | 88.25 °C, 7.44 % PASS | 81.17 °C, 4.58 % PASS | 15 % |
| enclosure-2-handheld-pc (A2 vs A1) | 129.20 °C, 28.8 % DIVERGES | 103.64 °C, 4.40 % PASS | 15 % |
| enclosure-3-aluminium-rail (A2 vs A1) | 177.99 °C, 11.2 % PASS | 153.95 °C, 6.31 % PASS | 15 % |
| enclosure-vs-elmer-fine (A2 vs Elmer) | 111.49 °C, 12.8 % DIVERGES | 106.09 °C, 7.34 % DIVERGES | 5 % |
| Totals | 29 of 31 pass, 2 diverge | 30 of 31 pass, 1 diverges | |

Runtime of the fine enclosure case on the CPU (this shared machine, two runs each): 13.3 s → 15.0–15.2 s. Cells went from 258,505 to 283,777 (+10 %) and CG iterations from 3,662 to 3,732. The whole harness file took 58 s before and 51 s after (noisy).

## The reference is under-resolved

Same problem, same physics (A2's constants, enclosed air as still air, h = 10 W/(m2 K) outside, no radiation):

| Solver | Mesh | Max temp |
| --- | --- | --- |
| Elmer (CI, committed) | 2 / 0.75 mm, linear tets | 93.33 / 98.84 °C |
| Independent P1 FE on the runner's own gmsh assembly (scratch replica) | 2 / 0.75 / 0.5 mm | 93.33 / 98.84 / 99.48 °C (matches Elmer) |
| Same, with the boards refined to 0.3 mm (1.3 M tets) | local | 100.92 °C |
| Graded, aligned finite volume (structured) | 2 / 1 / 0.5 mm | 107.18 / 106.21 / 105.69 °C (from above) |
| Graded, aligned trilinear FE (Q1) | 2 / 1 mm | 104.63 / 104.94 °C (from below) |
| A2 after this fix, fine | 0.62 mm | 106.09 °C |

The same replica with an isotropic board (k = 20) gives FV 92.84 °C against P1 at 0.75 mm 91.63 °C, a 1.3 % gap. The slow convergence comes from the anisotropic thin board on unstructured linear tets. The runner's two-mesh study (0.64 %) passes its 2 % criterion all the same. The runner meshes with one global size (`mesh_size_mm`), and its study at h/1.5 at 0.5 mm would exceed the workflow's 4,000,000-tet cap. Even at 0.5 mm the value only reaches 99.5 °C. So re-running `runner-elmer.yml` with a finer `enclosure_mesh_mm` cannot produce a converged reference, and it was not dispatched.

## Owner question

Approve a runner step (A4) that refines thin parts locally (for example at least 5 elements through each board and part, via a gmsh size field) or uses quadratic elements, and then regenerate `enclosure-elmer.json` in CI with its provenance and inputs hash? Without it, `enclosure-vs-elmer-fine` stays a documented divergence and A2 stays `estimate`.
