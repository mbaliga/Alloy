# A2-ref · The Elmer enclosure reference, re-solved finer

Owner's approval (18 Dec 2026): "one session to rerun the Elmer heat check with a finer mesh (5% limit unchanged)".

**Result.** The Elmer reference for `enclosure-vs-elmer-fine` is now **104.65 °C** (was 98.84 °C). It was made in CI by real Elmer, its two-mesh study converged (0.23 %, rule 2 %), and it agrees with the two independent structured solves from A2-fix. A2 reads 106.09 °C against it, **1.38 % high, tolerance 5 % (PASS)**. With it, every case in `forge/analysis-validation/cases/thermal-3d.json` passes (31 of 31 checks). No tolerance, threshold, study criterion or validity label was changed. A2 is still `estimate`: lifting that is the owner's call (below).

| Done item (from the brief) | Status |
| --- | --- |
| Local refinement of thin parts and/or second-order elements in the runner, converging under the 4,000,000-tet cap | MET: both, opt-in (`options.part_layers`, `options.element_order`). Both were needed (table below). |
| Backward compatible: existing jobs and the bracket give the same results unless they opt in | MET: without the options, validation output, the gmsh `.geo` and the `.sif` are byte-for-byte as before (`runner/test/refine.test.mjs`). The bracket job ran green on this branch. |
| The two-mesh study is still a real refinement study; the 2 % criterion unchanged | MET: the second mesh divides the global size AND every part size by 1.5 (`withStudy` passes `refine` to the second solve; tested with gmsh and through the adapter). |
| The enclosure reference job uses it; inputs hash honest | MET: `runner-elmer.yml` passes `--element-order 2 --part-layers 4` at 2 and 1.5 mm. These are mesh options, like the mesh size, so they stay out of the inputs hash (`reference-inputs.mjs` drops all options) and are recorded beside it in the file (`element_order`, `part_sizes_mm`, the mesh text). The hash is unchanged: `e25ebeb2...e10`. |
| A fresh reference made in CI and committed exactly as made | MET: run 50307535425 on commit 3b7e8e7. The artifact store is not reachable from this sandbox (blocked host), so, as in CX-9, the file was copied from the job log's print of the file. A JSON round trip of the copy gives the same bytes. |
| Runner and Forge tests | MET: `cd runner && npm test` 58 tests, 50 pass, 8 skipped (real Elmer) locally; in CI, 57 pass, 1 skipped. Forge `test_runner.mjs` (19) and `test_thermal3d.mjs` (20) pass. `node analysis-validation/harness.mjs --only thermal-3d.json`: 31 of 31 checks pass. |

## Why linear tetrahedra at one size could not get there

The board is 1.6 mm thick and conducts 69 times better along its plane (20 W/(m K)) than across it (0.29). At one global size gmsh puts one or two linear tetrahedra across it, and finer global sizes do not fit the cap (A2-fix: 0.5 mm already reaches 2.2 M tets for 99.5 °C). Linear tetrahedra converge from below (they make the board too stiff a conductor), so every study looked converged while the value was 5 % low.

To choose a fix before spending CI time, the runner's own gmsh assembly was solved locally with a scratch replica (`buildCase` plus an independent P1 or P2 finite-element solve; not committed). At P1 it reproduces Elmer to 0.01 % (93.330 against 93.33 °C at 2 mm; A2-fix's copy gave 98.841 against 98.84 at 0.75 mm), so it predicts what Elmer will give:

| Discretisation (max temperature, mesh nodes) | 2 mm | 1.33 mm |
| --- | --- | --- |
| Linear tets, one size (Elmer, CX-9) | 93.33 °C | study 1.19 % |
| Linear tets, board refined to 0.3 mm at 0.75 mm (replica, A2-fix) | 100.92 °C at 0.75 mm | - |
| Second-order (p:2), one size (replica) | 102.03 °C | 102.46 °C |
| Second-order and 4 elements across each part (replica) | 104.65 °C | - |
| Second-order and 4 elements across each part (**Elmer, CI**) | **104.63 °C** | study 0.24 % |

Thin-part refinement alone (linear) and second-order alone each close only part of the gap; together they reach the structured solves on a coarse global mesh. Four layers: the board gets 0.4 mm (four across 1.6 mm), the part 0.5 mm (four across 2 mm). Each part gets a gmsh Box size field (the local size inside the box, back to the global size over one global size around it; the smallest field wins). The study's mesh uses 0.267 and 0.333 mm.

## The new reference (CI, real Elmer, pin `9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1`)

Workflow "Runner with real Elmer", job "A2 enclosure against a fresh Elmer reference", run 50307535425, commit 3b7e8e7, 23 minutes in all. Every size is run, the finest converged one is used (unchanged rule).

| Mesh (global; study's second) | Parts (board, mcu; study) | Tets (first solve) | Elmer max temp | Study change | Converged |
| --- | --- | --- | --- | --- | --- |
| 2 mm (1.33 mm) | 0.4, 0.5 mm (0.267, 0.333) | 366 120 | 104.626 °C | 0.24 % | yes |
| 1.5 mm (1 mm) | 0.4, 0.5 mm (0.267, 0.333) | 407 026 | **104.646 °C** | 0.23 % | yes, used |

Heat in 1 W, heat out 0.9995 W (computed by the runner from the vertex temperatures on the outer faces, so a 0.05 % gap is expected with quadratic elements), board peak 102.67 °C, coolest point 26.93 °C, region volumes exact. The maximum is on the part's top face at the centre, as before. The values in the file are the temperatures at the mesh nodes (Elmer writes the vertex values of its p:2 solution); the replica found the maximum over the edge midpoints 0.01 % higher with the parts refined (0.08 % without).

**Against the independent solves (A2-fix, same physics):** structured trilinear FE (converges from below) 104.63 and 104.94 °C at 2 and 1 mm; structured finite volume (from above) 105.69 °C at 0.5 mm. The new reference sits at the low end of that band, 0.3 % below the 1 mm trilinear value, so it may still be a few tenths of a percent low.

## The comparison

| | Max temp | A2 against it |
| --- | --- | --- |
| Elmer reference (committed) | 104.65 °C | **1.38 % (PASS, limit 5 %)** |
| Structured trilinear FE, 1 mm | 104.94 °C | 1.10 % |
| Structured finite volume, 0.5 mm | 105.69 °C | 0.38 % |
| A2 at fine (0.62 mm), unchanged from A2-fix | 106.09 °C | - |

The A2 solver, the case's inputs and its tolerance were not touched. A2's validity record was changed only after the owner's decision (below).

## What was built

- **Runner** (`runner/src/protocol.mjs`, `lib/sif.mjs`, `lib/assembly.mjs`, `lib/casebuild.mjs`, `adapters/common.mjs`, `adapters/elmer.mjs`, README). Thermal jobs only:
  - `options.element_order: 2` writes `Element = "p:2"` into the heat solver's section.
  - `options.part_layers: N` (1 to 16) gives each PCB part a local size of its thinnest side / N.
  - The study's second solve gets `refine: 1.5`, so the part sizes shrink with the global size. The result's `info` records `element_order` and `part_sizes_mm`.
  - Structural jobs refuse both options. A thermal job with no PCB parts gets a warning that `part_layers` has no effect.
- **Forge.** `tools/make-reference.mjs` takes `--element-order` and `--part-layers`. The reference's source records `element_order`, `part_sizes_mm` and a mesh text that names them. A linear solve's file is unchanged.
- **Tests.** New `runner/test/refine.test.mjs` (7): protocol, exact unchanged `.sif` and `.geo` without the options, the size rule, the study factor, real gmsh volumes and tets across the board, and the adapter with a stub solver. New real-Elmer cases in `test/elmer-real.test.mjs` (CI):
  - The slab with p:2 at 5 mm gives the 1D answer exactly (top rise 7.5 K, base 5 K, 0.000 %).
  - The bonded body and part with p:2, 4 layers and a study give the hand answer exactly (4.96234 K, 2.5 K), with the study converged.
  - `forge/test_runner.mjs` checks that the new options leave the inputs hash unchanged and that the reference source records them.

## CI on this branch (commit 3b7e8e7)

| Job | Result |
| --- | --- |
| Runner reference cases (real gmsh and ElmerSolver) | success (57 pass, 1 skipped) |
| A2 enclosure against a fresh Elmer reference | success: reference made at 2 and 1.5 mm, harness 31 of 31 checks pass, `enclosure-vs-elmer-fine` PASS at 1.38 % |
| A3 bracket against a fresh Elmer reference | success |

With the reference committed (commit b5b4e7f, run 50313980221), the reference cases passed again (57 pass, 1 skipped). The enclosure job made the same values again, to the last digit (104.62578 and 104.64566 °C), and compared A2 with them: PASS at 1.38 %, 31 of 31 checks. The bracket job was skipped because nothing it depends on changed.

## Still open (owner decisions)

1. **A2 `validated`: decided.** The owner chose "Merge and validate" (19 Dec 2026). `VALIDATION.suite_passes` is now `true` and `blocked_by` is gone (`forge/analysis/thermal-3d/package-main.js`), the case's `expectedDivergence` is removed from `gen-thermal-3d-cases.mjs` and the case file (the generator also drops the stale handheld note that A2-fix had already taken out of the case file, so regenerating gives the committed file), `test_thermal3d.mjs` now checks that the reference inputs are validated, that no case carries a divergence while `suite_passes` is true, and that a failing record still gives `estimate`. The harness reports `result validity estimate, validated` and 31 of 31 checks. `docs/EXTENSIONS_SPEC.md` (A2) and `analysis-validation/README.md` are updated. Every other input stays `estimate`.
2. **The reference may still be slightly low.** It is 0.3 % below the structured trilinear solve at 1 mm. A finer study (5 or 6 layers, 1 mm global) would fit the cap and take roughly 15 to 20 more CI minutes. It would not change the verdict: A2 is 1.1 to 1.4 % from every converged value.
3. **The runner's own `validated`** still needs an operator qualification file, which the repository does not ship (unchanged).
