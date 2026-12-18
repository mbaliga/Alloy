# CX-9 · RN-2 · Reference files and the `validated` label

RN-2 is done when "one thermal and one structural analysis can return `validated` under the rules already in the spec". **It is not met.** The thermal reference now exists, is made in CI by real Elmer with the board's heat source, and is committed; A2 does not agree with it within the spec's 5 %, and the structural side has no case that can pass. No tolerance, threshold or validity label was changed.

| RN-2 Done item | Status | Evidence |
| --- | --- | --- |
| One thermal analysis can return `validated`. | NOT MET. | `forge/analysis-validation/reference/enclosure-elmer.json` (made in CI, below) is compared with A2 (`thermal-3d`) in `cases/thermal-3d.json` / `enclosure-vs-elmer-fine`: A2 at fine reads 111.49 °C against Elmer's 98.84 °C, 12.8 % high, tolerance 5 % (FAIL, recorded as a documented divergence, not a pass). The case file also still has `enclosure-2-handheld-pc` diverging (A2 against A1, 28.8 % against 15 %). The spec's rule (3.3; A2 "validated once the cases pass") therefore keeps A2 at `estimate`. The wiring for the label is in and tested (below), so A2 becomes `validated` for the reference case's inputs once every case passes and the record says so. |
| One structural analysis can return `validated`. | NOT MET. | A3 (`structural`): one result has one validity (per-metric validity is not implemented), so the spec's "validated for displacement and stiffness" cannot be returned while the bracket's stress row fails (A3 6.17 MPa against Elmer 9.11 MPa, 32.3 % low, tolerance 25 %; CX-8, unchanged here), and `plate-hole-kirsch-default-voxelizer` diverges too (12.9 % against 10 %). Modal and shock return no validity grade. No other structural case could honestly return `validated` under the existing rules, so nothing was changed on that side and no bracket reference was committed. |

## What was built

**Runner: PCB parts and the enclosed air (CX-9).** A thermal job may carry `pcb` box parts (board or component, with `k`, an anisotropic `k_xyz` or a `k_table` against temperature), heat on a part, and `conditions.enclosed_air` (a still-air conductor). Such a job is meshed as one conforming assembly (`runner/src/lib/assembly.mjs`): every STL becomes a faceted OpenCASCADE solid (a hollow case keeps its cavity as a hole), the parts are boxes, gmsh fragments them with the bounding box, and each cell is classified (part, body, enclosed air, outside air dropped). Touching regions share nodes (bonded). Region volumes are checked against the STL or the box (5 %). Elmer gets one material per region; every thermal body now starts at the ambient temperature (Elmer starts at 0 K otherwise, where an extrapolated k(T) went negative and the first CI run of the new test failed with "Too many iterations"). `runner/README.md` documents the protocol.

**Forge's runner package** sends the PCB box parts with the properties A2 assumes (board FR-4 through its thickness and `board_k_inplane` in its plane; parts k 5 W/(m K); still air with A1's k(T)), heat on parts, and the enclosed air; cylinders and unusual names are not sent and are named in the warnings. `test_runner.mjs` checks that the constants equal A2's.

**The case is like for like.** `enclosure-vs-elmer-fine` (enclosure 1: 60 x 40 x 25 mm ABS, 2 mm wall, 50 x 32 x 1.6 mm board, 8 x 8 x 2 mm part with 1 W, 25 °C) now sets the physics both solvers share: conduction everywhere, the enclosed air as still air (A2 cavity `conduction`), one film coefficient of 10 W/(m2 K) outside, no radiation, resolution fine. It checks A2's 3D conduction with PCB parts, not its correlations or its effective-cavity model; the case text says so.

**Provenance and staleness.** `tools/make-reference.mjs` records the Elmer pin and .deb hash, the commit, the GitHub run, the mesh, the study and `inputs_hash`, the SHA-256 of the canonical runner request for the case (without adapter, label and mesh options; `analysis-validation/reference-inputs.mjs`). The harness recomputes it and fails a stale reference ("(run)" FAIL, never a divergence). `test_thermal3d.mjs` covers fresh, stale and divergent references.

**The `validated` gate in A2.** `VALIDATION` in `forge/analysis/thermal-3d/package-main.js`: a run is `validated` only when its inputs signature (geometry to 1 µm, materials, PCB parts, conditions, vents, every parsed setting) equals the reference case's AND `suite_passes` is true. `suite_passes` is false. `test_thermal3d.mjs` ("validity (RN-2)") checks the stored signature against the case (so it cannot go stale), the estimate path today, the validated path with an injected passing record, and five changed inputs (power, convection, resolution, board k, geometry) that stay estimates. The harness's existing `(rule)` row would fail the run if `suite_passes` were set while a case does not pass.

## Numbers (CI, real Elmer, pin `9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1`)

Workflow "Runner with real Elmer", job "A2 enclosure against a fresh Elmer reference". Every mesh size is run and the finest whose two-mesh study converges (max temperature within 2 %, the runner's existing criterion) is used.

| Mesh (fine solve) | Elmer max temp | Study change | Converged |
| --- | --- | --- | --- |
| 2 mm (1.33 mm), 45 121 tets | 93.33 °C | 1.19 % | yes |
| 1 mm (0.67 mm) | - | 3.33 % | no (refused) |
| 0.75 mm (0.5 mm), 669 681 tets | **98.84 °C** | 0.64 % | yes, used |

Heat in 1 W, heat out 1.000 W, board peak 96.85 °C, coolest point 26.93 °C, region volumes exact (case 17 664, board 2 560, part 128, enclosed air 39 648 mm3). Committed file: `forge/analysis-validation/reference/enclosure-elmer.json`, produced by run 50195146552 on commit 7075e78, inputs hash `e25ebeb2...e10`; it was copied verbatim from the job log (the artifact store is not reachable from this sandbox).

A2 at fine (0.62 mm voxels, CPU): 111.49 °C. A2 at 1 mm voxels: 118.55 °C.

**Independent check (this session, not committed):** a finite-volume solve of the same problem on a grid aligned with every interface, local k(T) for air: 116.4, 109.4, 108.1 and 107.1 °C at 1, 0.5, 0.33 and 0.25 mm. Elmer converges from below, the voxel and finite-volume solutions from above; the answer lies between about 99 and 106 °C. The 2 mm Elmer study "converged" (1.19 %) at a value 6 % below the 0.75 mm one, which is why every size is now run and the finest converged one is used. The 0.75 mm reference may itself still be 1 to 2 % low.

So A2's 12.8 % is mostly its fine voxel grid being too coarse for 2 mm walls, a 1.6 mm board and 2 to 4 mm air gaps; part of the gap may be the reference's own discretisation. Either way the 5 % is not met and was not changed.

## Tests

- `cd runner && npm test`: 49 tests, 43 pass, 6 skipped (real Elmer) locally; in CI with Elmer, 48 pass, 1 skipped (the "required" guard). New: `test/assembly.test.mjs` (5, real gmsh) and the real-Elmer case "a body with k(T) and a bonded anisotropic PCB part with 1 W match 1D conduction": top rise 4.985 K (hand 4.962, 0.46 %), base 2.4985 K (hand 2.5), heat out 1 W (tolerance 1 %).
- `cd forge`: `test_thermal3d.mjs`, `test_runner.mjs`, `test_analysis.mjs`, `test_structural.mjs`, `test_report.mjs` pass; `node analysis-validation/harness.mjs --only thermal-3d.json` exits 0 with 29 of 31 checks passing and 2 documented divergences.
- CI: "Runner reference cases" green. "A2 enclosure against a fresh Elmer reference" makes the reference; its comparison is a documented divergence. "A3 bracket" stays red as in CX-8 (stress row).

## Not done, and questions for the owner

1. **A2 against Elmer (12.8 % against 5 %).** Options: make A2's `fine` finer for small enclosures (or add a finer resolution and compare at it), improve A2's wall and gap treatment, or accept a documented divergence for now. Recorded as a documented divergence so the default harness stays green; say if you would rather have it fail.
2. **`enclosure-2-handheld-pc`** (A2 against A1, 28.8 %) also blocks A2 `validated`; the spec lists that comparison as A1's item, but it lives in A2's case file. Moving it would be a rule change, so it was not moved.
3. **A3 bracket stress** (32.3 % low against 25 %): unchanged; per-metric validity would let displacement and stiffness be validated, but that is a spec change.
4. **Runner `validated`** still needs an operator qualification file, which this repository does not ship.
