# A5-fix · Airflow (A5) against the OpenFOAM enclosure reference

Owner's approval (19 Dec 2026): "fix airflow next: one session for the small vents, then compare against OpenFOAM again". The tolerance stays exactly as it was: 10 % on the through flow of `enclosure-forced-vs-openfoam`.

**Result.** At the case's settings (Normal, CPU, the case file unchanged) Airflow now gives **0.940 L/s against OpenFOAM's 0.966 L/s, 2.6 % low, tolerance 10 % (PASS)**. CX-10 had 0.321 L/s, 66.7 % low. The case carries no divergence note any more, so a regression fails the build. No tolerance, threshold or study criterion was loosened. **Owner's decision (20 Dec 2026): forced-flow Airflow now returns `validated` for exactly the inputs of the reference case; every other input stays `estimate`, natural convection stays `experimental`** (section "Owner decision", below).

| Done item (from the brief) | Status |
| --- | --- |
| 1. Find and fix the vent-area bug (root cause, test) | MET. Root cause below; test "openings (A5-fix)" in `forge/test_airflow.mjs`. |
| 2. Make the package resolve small vents, chosen from evidence, run time measured | MET: three changes, each from measurements (below). The default (fast) run keeps its time limit; an explicit Normal forced run is slower (below). No time limit was loosened. |
| 3. Run the package at the case's settings against the committed reference | MET: 0.940036 L/s, 2.64 % (harness). The reference inputs did not change (the inputs hash covers geometry, air, free stream and box, none of which changed), so the reference was not remade; CI made a fresh one anyway and compared (below). |
| 4. Prepare, do not flip, the validity record; report whether the evidence supports `validated` | MET. Prepared and reported first; then, on the owner's decision (20 Dec 2026), flipped for the forced-flow reference inputs only, with the harness rule scoped by mode (below). |
| 5. This file; the case's `expectedDivergence` updated | MET. The note is removed because the case passes; `docs/EXTENSIONS_SPEC.md` (A5) and `analysis-validation/README.md` are updated. |

## The vent-area "bug": the premise was the other way round

CX-10 read `vent_area_found` as 496, 769 and 884 mm² at 3.44, 2.53 and 1.7 mm "for two 480 mm² openings", and the brief took that as 480 mm² in total, so the area seemed to grow past the geometry. It does not. The case has **two** vents of 30 x 16 mm, **480 mm² each, 960 mm² in all**. The found area rose towards 960 mm² from below. The measurement (`findVents`) was right. What was wrong was the lattice:

- The conservative voxelizer (`paintMeshTouch` in `analysis/voxel-core/grid.js`) makes every voxel solid that a triangle passes through. That keeps walls thinner than a voxel, but it also closes every voxel the side faces of an opening touch. An opening of L1 x L2 mm keeps only the voxels wholly inside it, about (L1 - h) x (L2 - h), and how much is lost depends on where the grid falls.
- At the case's old 3.44 mm voxels each vent kept **3 x 7 voxels = 248 mm²**, 52 % of its area (the test checks exactly 21 open voxels in the -x wall from the conservative fill alone). The air had half the opening it should have.
- `voxelizer: centre` is no way out: it over-opens (1 606 mm² at 3.44 mm) because it loses part of the 2 mm wall.

**Fix** (`openVentsFromProbe` and `probeOpenings`, `forge/analysis/airflow/package-main.js`). The wall stays conservative and the openings get their area back:

1. A probe voxelisation of a thin slab at each of the six faces of the body box, at an eighth of the lattice voxel (capped at 2 million probe cells a slab), offset by half a probe cell so that an edge at a round number of millimetres runs through the middle of a probe cell.
2. Each opening (4-connected in its face; one that reaches the edge of the face is a corner's rounding, as before) has an area of the probe cells wholly inside it, plus half of each probe cell on its edge and a quarter of each one that touches it only at a corner. With the edge anywhere in that cell, half is the mean.
3. The lattice columns it covers are ranked by coverage, and the best ones are opened through the body material of the wall until the open area is the nearest whole number of columns. Parts are never opened, and a column another opening took is not counted twice.
4. This applies to every conservative grid, for the openings at least two voxels wide (the ones the grid resolves but erodes). Narrower openings stay as the voxelizer leaves them, so "the grid is too coarse to see the vents" still holds where it is true. The fast plan's COARSE grid keeps opening narrower ones by area, as it already did, now with the same unbiased area.

The probe takes under 0.2 s on the starter enclosure (9 150 triangles). Each 480 mm² vent now reads as follows:

| Voxel | Vent area found, each |
| --- | --- |
| 3.44 mm | 496 mm² |
| 2.53 mm | 480 mm² |
| 2.04 mm | 483 mm² |
| 1.7 mm | 477 mm² |

Each value is within half a column and the probe's 3 % of 480 mm². The Openings note says what was done, for example "the voxelizer keeps only the 2.04 mm voxels wholly inside an opening, so the openings at least two voxels wide were given their area back: 232 cells of wall, 965 mm² (36 of them reopened)".

## Resolving the vents: what the evidence chose

All runs are on this sandbox (4 cores, shared with other sessions), CPU, unless noted. "Same viscosity" means OpenFOAM run laminar at the package's raised viscosity, with the same pin, a 2 mm mesh, the case's box and planes. These runs were not committed. They are the same kind of check CX-10 made.

**The two error sources, separated.** The raised viscosity is (tau - 1/2)/3 · h · U / u_lat, with tau held at its floor of 0.51.

| Viscosity, x air | OpenFOAM laminar through flow |
| --- | --- |
| 37 | 0.852 L/s |
| 27 | 0.877 L/s |
| 21.6 | 0.893 L/s |
| 18.3 | 0.905 L/s (0.899 at 1.33 mm) |
| 9.15 | 0.959 L/s |
| 4.6 | 1.005 L/s (not steady) |
| 1 | 0.98 L/s (CX-10, not steady) |
| 1, k-omega SST (the reference) | 0.966 L/s |

So the viscosity floor costs about 12 % at 37 times air and about 1 % below 10 times. The lattice error at the same viscosity was the larger part. With the vents at their true area and lattice speed 0.04, the package was:

| Voxel | Package | OpenFOAM at the same viscosity | Difference |
| --- | --- | --- | --- |
| 3.44 mm | 0.740 | 0.852 | 13 % low |
| 2.53 mm | 0.825 | 0.877 | 6 % low |
| 2.0 mm | 0.880 | 0.893 | 1.5 % low |
| 1.7 mm | 0.857 | 0.905 | 5 % low |

**The changes, each from these numbers:**

1. **Openings at their true area** (above). At the case's old 3.44 mm the through flow went from 0.321 to 0.740 L/s.
2. **Eight voxels across the narrowest opening, at Normal and Fine** (`ventFloorPlan`). An explicit Normal or Fine forced run with no fixed `h_mm` takes the narrowest opening that matters: the openings, largest first, that make up 90 % of the open area, measured by the probe. The voxel is at most that width / 8. It is never coarser than the cell budget gives, and it is only as fine as 60 % of the time limit allows (the same lattice-update count at the assumed rate that every Airflow plan uses). When the limit cannot afford 8 across, the run uses the finest voxel it can, and the Resolution note says so with the time 8 across would take. Why 8: at about 5 voxels across the error was 13 to 18 %, at about 6 it was 6 to 9 %, at 8 it was 1 to 5 %. For the case this is 16.3 / 8 = 2.04 mm instead of the budget's 3.44 mm. The draft quality, the fast default and runs with a fixed `h_mm` are unchanged.
3. **Lattice speed 0.08 for a free stream** (was 0.04; `FREE_ULAT`, `uLatFor`). At the stability floor the simulated viscosity is proportional to h / u_lat, so 0.08 halves it at the same voxel and halves the steps a flow-through takes. The free stream is then at lattice Mach 0.14; the largest seen on the case is 0.32, including the start. Natural convection and fans with no free stream keep 0.04. Through flow with the area fix (tau 0.51; time means of long runs):

| Voxel | u_lat 0.04 | 0.06 | 0.08 | 0.10 |
| --- | --- | --- | --- | --- |
| 3.44 mm | 0.740 | 0.772 | 0.796 | 0.819 |
| 2.53 mm | 0.825 | 0.863 | 0.880 | 0.888 |
| 2.0 mm | 0.880 | | 0.915 | 0.922 |

0.10 adds little over 0.08 and pushes the peak lattice Mach past 0.3, so 0.08 was taken.

Two supporting changes came out of the runs:

- **A forced stream's time mean must settle before the result says it did.** The less viscous flow sheds a wake, so the kinetic energy at an instant never settles within 0.2 %. A forced run in a free stream now compares the mean kinetic energy over twelve checks with the twelve before (within 1 %; the fast plan already did this with 3 %). It opens the averaging window by 0.7 of the planned steps, and it keeps averaging until that mean settles and the mass balances, up to the existing step limit or the time limit. The Solver line says which rule settled it.
- **Air sealed in the model is held still in a forced stream with no fan.** It cannot move: 18-connected flood fill, as D3Q19 links faces and edges. Before, the uniform start set it sloshing: the closed box in a stream read 0.15 m/s inside at u_lat 0.08 and failed its dead-zone check. A warning says how many cells were held still. Natural convection and fans keep that air in the flow.

**Tried and rejected.**

- *A lower viscosity floor (tau 0.505 or 0.502 at u_lat 0.04).* At 3.44 mm it gave 0.99 L/s (0.502: 1.06, mass balance 5.7 % apart), a coarse grid overshooting. At 2.0 mm the enclosure rang as a Helmholtz resonator at the lattice's artificial sound speed: the outflow swung from 0 to 2 L/s each 10 ms, and the mean came out low (0.85 L/s). The floor stays 0.51, with the same retries (0.53, 0.56, 0.62).
- *Starting the air at rest.* This rings the whole box in its quarter-wave mode at the artificial sound speed: the kinetic energy swung 17 to 245 (lattice units x 1e4) and settled only after about 9 000 steps. The uniform start stays.
- *Local refinement.* This means a multi-block lattice, with a new kernel on both the CPU and WebGPU, a much larger change than the evidence called for once the area and the viscosity were right.

## Numbers

**Before and after, at the case's settings** (Normal, CPU, `max_seconds` 300, the case file untouched):

| | Voxel | Vent area found | Through flow | Against 0.9656 L/s | Settled | Wall time here |
| --- | --- | --- | --- | --- | --- | --- |
| CX-10 (main, f2ef0ea) | 3.44 mm | 496 mm² | 0.321 L/s | 66.7 % low | yes | 27.8 s |
| Area fix only (u_lat 0.04, 3.44 mm) | 3.44 mm | 992 mm² | 0.740 L/s | 23 % low | not settled | 28 s |
| **A5-fix (this branch)** | **2.04 mm (8.0 across the vent)** | 965 mm² | **0.940 L/s** | **2.6 % low (PASS)** | yes (time mean, 12 samples, 6 105 steps) | **124.5 s** |

**Resolution study of the package as committed** (`h_mm` fixed, otherwise the case's settings):

| Voxel | Through flow | Against the reference | Steps | Wall time here |
| --- | --- | --- | --- | --- |
| 3.44 mm | 0.797 L/s | 17.5 % low | 3 528 | 17 s |
| 2.53 mm | 0.881 L/s | 8.8 % low | 4 788 | 51 s |
| **2.04 mm (the case)** | **0.940 L/s** | **2.6 % low** | 6 105 | 125 s |
| 1.7 mm | 0.883 L/s | 8.6 % low | 7 486 | 259 s |
| 1.4 mm | 0.874 L/s | 9.5 % low | 9 360 | 683 s |

Every voxel from 2.53 mm down is within the 10 %, but the convergence is not monotone. The case's voxel is the best point, and the finer ones sit at about 9 % low. A long time series at 1.7 mm (11 000 steps) gives the same mean (0.886), so this is not a short window. Against OpenFOAM run laminar at the package's own raised viscosity at each voxel (10.9, 9.1 and 7.5 times air at 2.04, 1.7 and 1.4 mm with u_lat 0.08), the package is about 1 %, 8 % and 10 % low: its deficit grows as its viscosity falls, so the finer grids are not simply "more converged". My guess, not tested, is that the 2 mm walls play a part: the conservative fill makes them two voxels thick at 2.04 and 1.7 mm (4.1 and 3.4 mm) and one at 2.0 mm, and at a viscosity floor near tau 0.5 the BGK bounce-back walls are least accurate. I could not settle it in this session.

**Run times** (this sandbox; TF-1 measured GitHub's runners about 1.5 times slower than here):

- The case (explicit Normal): 27.8 s → 124.5 s here, about 190 s expected on CI. The harness stops any run at 300 s. Airflow's runs are deterministic (the same steps on any machine), so CI takes the same path.
- The default run (Quality auto, detail fast) is planned to its time limit as before. The probe adds under 0.2 s. On a free stream the plan now gets a finer voxel for the same time, because each flow-through takes half the steps. On this case at the default 90 s limit: before, 70.0 s at 2.79 mm, 0.712 L/s (26 % low); after, 68.2 s at 2.35 mm, 0.920 L/s (4.7 % low). The timed tests in `test_airflow.mjs` (TF-1 limits, unchanged): starter fast default 17.8 s (limit 40 s), STEP assembly 25.6 s (limit 120 s), sealed enclosure 20.7 s (limit 40 s), refused plan 1 ms. All within their written limits.
- An explicit Normal forced run on a model whose openings the budget voxel does not resolve now takes up to 60 % of its time limit (default 90 s), where before it took whatever the 40 000-cell budget gave. That is the price of the vents being in the grid. The Resolution note says the voxel and the time.

## Tests

- `node --test test_airflow.mjs`: 36 of 36 pass. New: "openings (A5-fix)" checks the root cause (21 open voxels from the conservative fill alone), the probe's area within 3 % and width at four probe sizes, the grid's opening area at four voxels, the centre voxelizer untouched, and the small test enclosure's vents. Also new: "vent floor (A5-fix)" covers 8 across, Fine, the time cap and its wording, never coarser than the budget, no floor on a laptop GPU or without openings, and u_lat 0.08, 0.04, 0.04. Changed: the harness test (no divergence note on the forced case), the validity test (the record is blocked by the skipped natural case and the owner's decision) and the Scaling line (lattice speed 0.08).
- `test_heat_consistency`, `test_analysis`, `test_analysis_honesty`, `test_report`, `test_verdict`, `test_ext`, `test_vents`, `test_analysis_defaults`, `test_analysis_round2`, `test_runner`, `test_thermal3d`, `test_structural`, `test_voxel_core`, `test_heat_use`: 189 of 189 pass.
- `npm run build:ext -- --check`: current.
- `node analysis-validation/harness.mjs --only airflow.json`: 14 of 14 checks pass, 11 of 12 cases, the natural case SKIPPED (not a pass), result validity `estimate`.
- `npm run test:analysis` (all case files): 251 of 252 checks pass, 1 DIVERGES (the existing structural `plate-hole-kirsch-conservative-voxelizer` note), 2 cases SKIPPED (the natural airflow case and the bracket, which needs the runner), exit 0.
- Not run here: the full `npm test` (its browser tests need Playwright; the Forge workflow runs on a pull request) and `test_ui_airflow.mjs`.

### Tests after the owner's decision (20 Dec 2026)

- `node --test test_airflow.mjs`: 36 of 36 pass (the harness test checks the two scopes and the forced case's `expectValidity`; the validity test checks `validated` for the reference inputs, `estimate` for a record whose suite does not pass and for any other input).
- `node --test test_analysis.mjs`: 14 of 14 pass, including the new "harness: the validated rule and case scopes" (a skipped case scoped to another mode does not block a scoped claim; an unscoped skipped case, a same-mode skipped case, an unscoped claim, an unscoped failing case and a failing claiming case all still fail the rule; the lint refuses a bad scope).
- `node analysis-validation/harness.mjs --only airflow.json`: 14 of 14 checks pass, 11 of 12 cases, the natural case SKIPPED (not a pass), result validity `estimate, validated`, the forced case 0.940036 L/s (2.64 %) and an INFO row under `(rule)` saying the natural case (scoped to natural) does not gate the forced claim. Exit 0.
- `npm run test:analysis`: 251 of 252 checks pass, 1 DIVERGES (the existing structural note), 2 cases SKIPPED, exit 0.
- `test_runner`, `test_thermal3d`, `test_structural`, `test_ext`, `test_analysis_honesty`, `test_report`, `test_verdict`, `test_analysis_defaults`, `test_analysis_round2`, `test_heat_consistency`, `test_vents`: all pass. `npm run build:ext -- --check` and `npm run docs:api -- --check`: current.

## CI on this branch (commit 15c7f4b)

| Job | Result |
| --- | --- |
| Which jobs this change needs | success |
| Runner reference cases (real gmsh, ElmerSolver and OpenFOAM) | success |
| A5 airflow enclosure against a fresh OpenFOAM reference | success. OpenFOAM made the reference again to the last digit (0.9655741365660001 L/s, inputs `e74365be...`). The harness compared Airflow with it: 0.940036 L/s, 2.64 %, PASS, 14 of 14 checks, the natural case SKIPPED. The whole `airflow.json` file took 4 min 53 s on the runner (CX-10's commit 484bbbe: 4 min 49 s). |
| A2 enclosure, A3 bracket | skipped (nothing they depend on changed) |

The Forge workflow (`npm test`, the full harness) runs on pull requests and on main, not on a branch push, so it has not run here.


## Owner decision (20 Dec 2026): validated for the forced-flow reference case only

The owner's words: he chose "airflow reads validated for its forced-flow reference case only. The natural-convection case has no reference yet, so it stays out of that label" (answer to questions 1 and 2 below: option (a), scope the rule per mode), and "Yes I confirm merging 86 then 87".

What changed:

- **Case file** (`forge/analysis-validation/cases/airflow.json`, hand-kept; there is no generator for it): `enclosure-forced-vs-openfoam` declares `validates: "forced"` and `expectValidity: "validated"` (the harness fails if its run stops reading validated); `enclosure-natural-vs-chtmultiregionfoam` declares `validates: "natural"`. Every other case (cavity, cylinder, Poiseuille, de Vahl Davis, the closed box, the duct) is unscoped. No tolerance changed.
- **Harness rule** (`forge/analysis-validation/harness.mjs`): an analysis that returns `validated` must pass every one of its cases except a case scoped to a mode other than the one validated. The validated mode is the scope of the cases whose run returned `validated`; if any of them is unscoped, the claim is for the whole analysis and every case gates it, as before. A skipped, failing or diverging case that is unscoped, or scoped to the validated mode, still fails the `(rule)` row. A scoped case that the scope lets through is still reported (SKIPPED, not a pass) and an INFO row says why it does not gate the claim. The lint refuses a `validates` that is not one lower-case word. Tests: "harness: the validated rule and case scopes" in `forge/test_analysis.mjs`.
- **Validity record** (`forge/analysis/airflow/package-main.js`, `VALIDATION`): `suite_passes: true`, `scope: 'forced'`, `blocked_by` removed, signature unchanged (`0672258b06b54214ee6e2b1112a1`). A forced run with exactly the case's inputs reads `validated` and its Validity text says 0.940 against 0.966 L/s, 2.6 % low, tolerance 10 %, and that natural convection has no reference yet; any other input reads `estimate`; natural convection reads `experimental` as before. `forge/test_airflow.mjs` checks it as `test_thermal3d.mjs` does for A2 (validated now for the reference inputs; a record whose suite does not pass gives `estimate`; any change of input gives `estimate`).
- Docs: `forge/analysis-validation/README.md` (the `validates` field) and `docs/EXTENSIONS_SPEC.md` (3.3 and the A5 notes).

The caveat below still holds and the Validity text claims only the case's own inputs: finer voxels than the case's sit about 9 % low, within the 10 %.

## Validity: prepared, not flipped (before the owner's decision)

`VALIDATION` in `forge/analysis/airflow/package-main.js`:

- `signature` is unchanged and still equals the case's (the settings it hashes are the parsed settings, and no default changed).
- `suite_passes: false`.
- `blocked_by` now says why: the natural-convection case is skipped for want of a chtMultiRegionFoam reference, the forced enclosure agrees within 2.6 %, and validating is the owner's decision.

**Does the evidence support `validated` for the reference inputs?** For the forced case alone, mostly yes, with two caveats:

- **For:** the case passes at its own settings by a wide margin (2.6 % against 10 %). Every resolution tested from 2.53 mm down also passes. The run is deterministic, so CI gives the same number.
- **Caveat:** the package's own resolution study does not converge monotonically. The finer voxels sit at 8.6 to 9.5 % low, close to the limit, so the 2.6 % at 2.04 mm is partly a favourable grid. Against OpenFOAM at the same viscosity the deficit grows as the voxel shrinks (about 1, 8 and 10 % at 2.04, 1.7 and 1.4 mm).
- **Blocker:** the harness itself cannot accept `validated` today. Its rule counts a SKIPPED case as not passing, and `enclosure-natural-vs-chtmultiregionfoam` is skipped (the runner has no chtMultiRegionFoam case). A validated forced-flow result would fail the "(rule)" row, so flipping `suite_passes` alone would break `npm run test:analysis`.

## Owner questions (with my recommended answers)

1. **Validate forced-flow Airflow for the reference inputs?** Recommendation: not yet. First decide question 2. Then, if you accept the caveat above (finer voxels about 9 % low, within the 10 %), flip it as A2 was flipped. That means `suite_passes` true for the forced case only, with the Validity text naming the band (2.6 % at the case's voxel, up to 9.5 % at finer ones). The claim would stay limited to the case's exact inputs, as the record already enforces. If you want the claim to rest on a converging study rather than on the case's own voxel, take question 4 first.
2. **How should the skipped natural-convection case count?** (a) Scope the rule per mode: a forced-flow `validated` needs every forced and reference-problem case to pass, and the natural case gates only natural convection, which is `experimental` anyway. (b) Keep the rule, and leave Airflow `estimate` until a chtMultiRegionFoam reference exists (spec A5 phase 2, a runner session of its own). Recommendation: (a). It matches how the validity record already scopes the claim to exact inputs, and natural convection can never be `validated` without its own case. It is a change to the harness's rule, so it is yours to make.
3. **Is the longer explicit Normal run acceptable?** The case went from 28 s to about 2 minutes here (about 3 minutes on CI, inside the harness's 5 minutes). The default fast run is unchanged in time. Recommendation: keep it. Normal is the setting that should give a usable number, and 8 voxels across the vent is what made it one.
4. **The scatter between neighbouring voxels, and the deficit that grows at finer voxels.** A follow-up could make the wall thickness voxel-faithful, the way the openings now are. It would also look at a TRT collision (two relaxation times), which puts bounce-back walls where they belong at any viscosity. Recommendation: a later session, only if you want the Validity text to say better than "within 10 %".
