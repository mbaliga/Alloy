# CC-5 status: E4 snap-fit and slide-lid architectures

Branch `claude/cc-5-snap-slide`, stacked on CC-4 (`claude/cc-4-clamshell`, draft PR #67, at 5e492b4cd). It contains every CC-4 commit, so merge #67 first or review only the E4 commit.

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| Cantilever snaps sized from the material | MET | `forge/test_snap_slide.mjs` "snaps are sized from the material ...". It uses L = sqrt(1.5·t·y/strain), rounded up. PA-GF gets longer beams than PLA, and PLA longer than PETG. A metal body is refused with the reason. "materials: every printable plastic has an allowable snap strain (typical, cited) ..." covers the data. |
| A sliding lid on rails | MET | "slide: the rails and travel rows pass on the good lid ..." and "E4 done ... sliding lid ... 9 of 9" |
| Both build by prompt | MET | "rules: the snap-fit and sliding-lid words pick their architecture ..."; "E4 done: by prompt end to end (words, op, build, exact scorecard) ..."; on all 9 boards, the prompt gives exactly `{ op: design_enclosure, architecture }` |
| Both pass on the benchmark | MET | `node tools/benchmark/run.mjs --no-real --architecture snap` 9/9 PASS; `--architecture slide` 9/9 PASS. The same runs are in the "E4 done ... 9 of 9" tests, which require the new rows (a sleeve built instead fails: "benchmark: a run that asks for snap or slide but gets a sleeve fails ...") |
| A snap check reports strain at assembly against the material's limit and labels it an estimate | MET | The row is "snap strain at assembly (estimate)". Its detail starts "estimate (constant-section rectangular cantilever, strain = 1.5·t·y/L², t and y measured ...)" and ends "... against 1.5 % allowed for PLA (typical value, ...)". It fails for a too-stiff beam (t 2 on the designed L: 2.47 %), a too-short beam (L 5), PA-GF after the design (1.2 % limit) and a metal (no limit). See "snap strain: ..." (two tests). |

**Verify role.** No subagent tool was available, so I did a separate pass myself from the Done list only. I used public entry points (`localPlan`, `applyOps`, build, check) with words the tests do not use ("enclosure whose two halves clip together, tool-free" and "enclosure with a slide lid") on all 9 boards: snap 9/9 and slide 9/9 passed, the strain row was labelled an estimate with a value against the limit, and "solid bodies are valid" was the last row. The pass also confirmed that a locked enclosure refuses `design_enclosure architecture snap` and `update_feature architecture slide` from the AI.

**Sleeve and clamshell unchanged.** For all 9 boards I dumped the log, features, pcb, scorecard, metrics and the rules reply before any edit and again after the last one. The dumps are byte-identical for both the sleeve and the clamshell. `test_clamshell.mjs` passes. One of its assertions changed, listed under deviations.

## What was built
- `forge/templates/pcb-enclosure/snapfit.js`: the planner (pure numbers) and the generator.
  - The snap-fit is the clamshell's two halves (lip and groove, edge clamps at the board corners) with no screws.
  - Four cantilever beams stand on the base floor in the end margins, near the side walls. Each has a 45° ramp hook, and the lid carries catches.
  - Beam: t 1.2, width 4, undercut 0.5. Its length comes from the base material's allowable strain.
  - The ends grow about 5 mm each for the snaps. The top is raised when the hooks need room.
- `forge/templates/pcb-enclosure/slide.js`: an open-top box.
  - The lid slides in from the rear on a tongue in a groove under a rail in each side wall, with 0.2 mm clearance all round.
  - The front wall stops the lid, and a detent bump on the rear wall (0.3 mm into the lid's path) holds it shut.
  - The board drops onto corner pads inside corner fences.
  - Both parts print without support. The only overhang is the 1.0 mm roof of each groove.
  - It needs a straight body (bullet is refused), walls of at least 2 mm, and top corners rounded no more than 1 mm.
- Checks, measured exactly on the final printed bodies and inserted before "solid bodies are valid":
  - `forge/src/occt/snap-checks.js`: "snap hooks engage the lid" (undercut, play, root joined, free to bend), "snap strain at assembly (estimate)", and the clamshell's lip clearance, board held and two halves rows.
  - `forge/src/occt/slide-checks.js`: "slide rails hold the lid with clearance", "lid slides out and stops" (envelope, moved by L/2 and L+1, front stop, detent), "board held in the slide box", and "two halves, one solid each".
- `forge/src/snap-design.js` and `forge/src/slide-design.js` size the case and write the log. The wiring is in `model.js` (enum), `assembly-design.js`, `session.js` (dispatch), `checks.js` (rows), `ai.js` (tool text), `local-prompt.js` (words) and `tools/benchmark/run.mjs` (`--architecture snap|slide`).
- Rules words. Snap: "snap-fit", "snaps", "snap together/on", "clips together", "clip-on", "tool-free", "toolless", "without tools". Slide: "slide/sliding lid, top, cover", "lid that slides", "pencil box". Precedence is snap, then slide, then clamshell, then sleeve. "Slide-in" stays the sleeve.
- Material data: `forge/analysis/materials.json` now has `snap_fit.allowable_strain` for PLA 1.5 %, PETG 2 %, ASA 1.8 %, ABS 1.8 %, PA12 2.5 %, PA-GF 1.2 % and PC 2.5 %. Every value is marked `typical` and cites a snap-fit design guide plus yield/E. Metals and FR4 have none. `forge/src/analysis/materials.js` validates the block and reads it (`snapStrainOf`). A body with no material is PLA and is flagged as assumed.

## Break findings (each is now a test)
- The first snap layout put the beams inside the corner clamps' columns (the lid's clamp pad runs up to the top). The checks failed it (20 mm³ shared, material beside the beam), so it was not a false pass. The planner now keeps the snaps clear of the clamp fences.
- With the front stop removed, the lid moved forward met the detent bump and "lid slides out and stops" passed. The stop is now measured without the detent. Test: "no front stop ... fail the travel row".
- A limit written into `spec.snap.limit` by hand does not move the check's limit, because the check reads the body's material. Other breaks that fail as they should: a top lowered or raised by hand, a sleeve switched to snap or slide by hand, a removed `spec.snap`, too small an undercut, 0 and 0.05 mm slide clearance, no detent, a 1.6 mm slide wall, top corners rounded past 1 mm, and an emptied lid.
- New limit (a tightening): a detent standing more than 0.5 mm into the lid's path fails, because it would block the lid rather than click.

## Deviations
- `forge/test_clamshell.mjs`: one assertion expected `architecture: 'snap'` to be refused. It now uses `'tube'` and the new message, because E4 makes snap valid.
- `forge/templates/pcb-enclosure/clamshell.js` (CC-4 code):
  - The closed-body build moved into an exported `closedBody()` with the same operations in the same order (dumps byte-identical).
  - A few helpers are exported.
  - A `noScrews` option turns off the case screws in clamps mode.
- The material data file is `forge/analysis/materials.json` (where the materials live), not under `forge/src/analysis`.
- Snap-fit and slide force the normal size (no compact), with minimum walls of 1.6 and 2.0 mm, and the log says so (as the clamshell does).

## Not done
- No mating joints for the snaps or the lid are recorded for A6, and no snap retention or disassembly force is computed. Only the assembly strain is estimated.
- The private real-board benchmark was not run with these architectures.
- Bed fit still checks the assembled envelope.

## Open points (owner decisions)
- The strain limits are typical values from design-guide figures and yield/E, recalled rather than measured. They are cited and marked `typical`, with no source URL. Confirm or replace them with measured values.
- Snap-fit: the end margins push end-facing connectors back by about 5 mm each, as the CC-4 clamps mode does. The snaps do not use the board's mounting holes.
- Slide lid: the board is held by pads and fences, and only the lid keeps it from lifting (about 1.3 mm on the benchmark boards; the check allows up to 2 mm). The detent's click force is not quantified.
- Expect conflicts with anything touching `session.js`, `checks.js`, `assembly-design.js`, `local-prompt.js`, `ai.js`, `model.js`, `tools/benchmark/run.mjs` or the `package.json` test list (as with CC-4 and PR #63).

## Test counts
- `node --test forge/test_snap_slide.mjs`: 16/16 pass, real kernel, about 3 minutes.
- Full `cd forge && npm test`: exit 0. The main `node --test` block ran 819 tests: 808 passed, 0 failed, 11 skipped. The skips are 1 test that needs Playwright and 10 that need gmsh; neither is in the sandbox. The 37 standalone UI scripts printed "SKIP: Playwright is not available", as expected here. The other standalone node scripts passed.
- Benchmark `--no-real`: snap 9/9 and slide 9/9.
