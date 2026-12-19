# CC-9a status: fixes after the Phase 1 close-out

Branch `claude/cc-9-fixes`, from `main` at `0933f1a8`. A fix session under `docs/BUILD_PLAN.md` step 9 ("If it lists misses, run fix sessions in the Claude Code lane and repeat CC-9"). It takes the three misses the close-out (`docs/status/CC-9.md` on `claude/cc-9-close-out`, not merged) listed for the rail mount and the benchmark. `docs/FORGE_ROADMAP.md` is not touched (the close-out branch owns it). No tolerance, threshold or validity label changed.

CC-9b, on the same branch, adds one more fix from the sweep: the desk feet pick their own size (item 5 and the section "CC-9b: desk feet size auto").

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| 1. The DIN rail clip on the clamshell (default options) passes S02 and S06: the template picks a latch that clears the case screws, says what it chose and why, never silently | MET | `forge/test_mounts.mjs`: "din-rail latch auto (the default): a snap latch where one is clear; slide-on, said and why, where a case screw blocks every snap position". S02 and S06 as clamshells with the default clip: one valid solid, every row passes, the benchmark judge with the clamshell rows finds nothing, the counterbores stay open, and the latch row says `latch auto chose slide-on (two hooks, slid on from the rail's end): a snap latch would be in front of an opening on every side and end (first try: latch root in front of case screw H2)` (H4 for S06). On S01 as a sleeve it says `latch auto chose a snap latch (clear of every opening)`. |
| 1a. The person's explicit latch choice is kept; if it collides it is a failing row, as before | MET | `test_mounts.mjs`: "break (sweep of the nine boards) ..." (S02, `latch: snap`: "Clip is fused to the base and leaves the openings clear" fails and names the fix; `latch: slide` passes with the counterbores open). `tools/benchmark/benchmark.test.mjs`: "--mount: a mount row that fails ..." (the same through the benchmark's runner). |
| 2. S09 + DIN clip on the clamshell builds one valid base solid, fixed in the geometry (root cause below), not by deleting small solids | MET | `test_mounts.mjs`: "S09 + DIN rail clip on a clamshell builds one valid base solid; a snap latch asked for in a screw's way stays joined and is reported; the stray rows still catch a loose piece". The default clip: one valid solid, every row passes, the judge finds nothing. An explicit `latch: snap`: still one solid ("two halves, one solid each" and "every body is one solid" pass), and the clip's "fused" row fails, naming the latch root in front of case screw rear 1. |
| 2a. The stray-solid and two-halves rows keep catching such a case | MET | Same test: a loose box added to that design's base makes the base two solids, and "every body is one solid (no stray pieces)", "two halves, one solid each" (`base: 2 solids`) and the clip's "fused" row (`2 separate solids`) all fail. `test_stray_solids.mjs` and `test_clamshell.mjs` unchanged and passing. |
| 3. `--mount din-rail\|wall-mount\|desk-stand` in the benchmark CLI, with the mount's default options, judged by the benchmark's judge plus each architecture's required rows | MET | `tools/benchmark/benchmark.test.mjs`: "--mount: each mount runs with its default options ..." (S02 and S09 as clamshells with the clip, S01 with desk feet, all PASS; the table header and tags name the mount); "--mount: a mount row that fails, a mount row that did not run, a split base and a warning each FAIL the board"; "--mount: the model reader is skipped with the reason ..."; "main: bad arguments are errors ..." plus `--mount shelf` and `--mount` with no value rejected. |
| 3a. Documented | MET | `forge/tools/benchmark/README.md`, "Architectures and mounts" and "Flags"; the header comment of `tools/benchmark/run.mjs`. |
| 4. Benchmark on every architecture with and without each mount, pass rates recorded | MET | The table below (rules reader; no model key here). |
| 5. (CC-9b) Desk feet pick their own size: with the size left blank (the new default), the package uses 8 mm feet, or the largest from 8 down to 5 mm that has a clear place, and the placement row says which and why | MET | `test_mounts.mjs`: "desk feet auto (the default) ...". S01 as a sleeve says `feet auto: 8 mm (fits)`. S02 as a clamshell passes with the defaults (one valid solid, every row, the judge, counterbores open) and says `feet auto: 5 mm, an 8 mm foot would sit over case screw H1 (front right foot)`; the four built feet are 5 mm. |
| 5a. (CC-9b) A diameter the person set, a parameter, and every project saved before this (which wrote `8`) is kept as given and fails as before | MET | `test_mounts.mjs`: "desk feet: a diameter the person set ...": S09 sleeve, clamshell and slide and S02 clamshell with `diameter: 8` fail with the same message, no "feet auto", no feet built; on S01 a saved 8 builds the same volume as auto. An outside script ran the old and new `main.js` on all 36 board/architecture pairs with explicit sizes 3 to 8 mm, level and tilted, 1 and 4 mm high: 3,456 check and expand results, no difference. |
| 5b. (CC-9b) S09 + desk feet on sleeve, clamshell and slide pass with the defaults | NOT MET | No foot of 5 mm (the floor this session was given) or more has a clear place on S09: the bottom vents leave 4.5 mm or less at each end and side. Auto stops at 5 mm; the rows fail and say `feet auto tried 8 down to 5 mm: ... a 4.5 mm foot fits: set diameter 4.5`. With `diameter: 4.5` all three pass every row and the judge (test "desk feet auto on S09 ..."). See owner question 3. |

## Root cause of the S09 split

The clip's snap latch hangs from the clip's plate by its root block only (the arm under it is kept 0.6 mm clear of the plate, so it can flex). A clamshell's case screws are driven from below, so the clip cuts a window through the plate and the hooks over each screw (CC-8). CC-8 put the latch in after the windows, "so a window never cuts it off its root". That stops the window cutting the latch, but the window still removes the plate the root is joined to.

On S09, CR-1's port rules gave the case two rear screws (CC-4b). The case is small (30 x 18 board), so the rear-1 screw's window (x 15.6 to 20.45, z -9.5 to -4.5) covers the whole footprint of the latch root (x 17.95 to 19.55, z -9.5 to -6.5). The root, the arm (23 mm) and the lip then touch nothing of the base: a loose 0.1 cm³ piece (1.6 x 1.6 x 3 + 1.6 x 2.2 x 23 + 2 x 1.5 x 5 mm, about 103 mm³). On S02 the root sat partly inside the H2 window and stayed joined by what was left, which is why S02 was one solid.

**The fix** (`forge/examples/ext/din-rail/main.js`). A window is never cut under the latch root. Where a screw's window would overlap the root's footprint, the plate is left whole over that screw, so the latch stays joined. The screw is then blocked, and the rows say so: "fused" fails with `latch root in front of case screw rear 1 (the clip is left whole over it, so the latch stays joined; ... use latch slide or auto ...)`, and "screw engagement" fails because the counterbore is blocked. This happens only when the person asked for a snap latch that collides. With the default (`auto`), every board that has this collision gets slide-on instead, which has no latch root.

## The latch choice (item 1)

The `latch` field is now `auto | snap | slide`. The default is `auto`; before this session it was `snap`.
- **auto**: the package tries the snap latch on both sides and from both ends, as before. It uses the first position clear of every opening. If none is clear and slide-on is clear, it uses slide-on. If neither is clear, it keeps the snap latch, and both failures are reported.
- **The latch row** ("Latch flexes within the material's strain") always says what `auto` chose and why, on every build.
- **snap and slide** are the person's choices. They are kept as given. A collision fails "fused" with the fix named, as before.
- **Saved projects** keep whatever latch they recorded. A project saved before this change has `latch: "snap"` written out, so it builds exactly as before.
- **The words** "snap on" and "slide on" still set the latch.
- **The manifest** changed in three places: the field's tip, the template's `ai` line and the description now say this.

**What "a log line" is here.** A package runs in a Worker and only returns feature specs. The `apply_template` op does not know the latch choice; the choice is made when the clip is built. So the choice is written into the clip's latch row. The app's scorecard, the CLI, the benchmark table (on a fail) and the AI's check results all show that row. No op log line was added in Forge.

## Benchmark (rules reader, `0933f1a8` plus this branch with CC-9b, 19 Dec 2026, Node 22, 4 shared CPUs with other sessions running)

Command (from `forge/`): `node tools/benchmark/run.mjs --no-real --architecture <a> [--mount <m>]`. Rounds 1, tokens 0, spend $0 on every row (rules reader). No model key in this environment, so no real-model row.

| Architecture | No mount | DIN rail clip | Wall mount ears | Desk feet |
| --- | --- | --- | --- | --- |
| Sleeve | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | **8/9 (88.89 %)**: S09 |
| Clamshell | 9/9 (100 %) | 9/9 (100 %), was 6/9 | 9/9 (100 %) | **8/9 (88.89 %)**: S09; was 7/9 (S02 now passes with auto 5 mm feet) |
| Snap-fit | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) |
| Slide lid | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | **8/9 (88.89 %)**: S09 |
| **All** | 36/36 | 36/36, was 33/36 | 36/36 | **33/36**, was 32/36 |

All mounts together: 105 of 108 (was 104). The three desk-feet fails are S09 on the sleeve, clamshell and slide lid, all with the same row: "Stands without tipping (estimate): Desk feet: no clear place for the front feet (feet auto tried 8 down to 5 mm: the bottom openings leave no room for a 5 mm foot there; a 4.5 mm foot fits: set diameter 4.5)" (the sleeve adds the same for the rear feet).
- **S02 as a clamshell** now passes with the defaults: auto picks 5 mm feet (an 8 mm front right foot would sit over case screw H1).
- **S09** needs a 4.5 mm foot, below the 5 mm auto floor. These are honest failing rows; see owner question 3.
- Every other board keeps 8 mm feet: auto changes nothing where an 8 mm foot fits.

The rail-mount numbers match the close-out's outside script (`/tmp/cc9-rail/rail.mjs`, not committed). Run on this branch it gives 9/9 on the clamshell with the defaults. With `LATCH=snap` it still fails S02, S06 and S09 on the "fused" row (and "screw engagement" on S02 and S09), but S09 no longer has a second solid.

The sweep ran before one last wording change: "use latch slide" became "use latch slide or auto" in the arm/lip message of the "fused" row. That text shows only when an explicit snap latch collides. The tests below ran after the change.

## CC-9b: desk feet size auto

`forge/examples/ext/desk-stand/` (package `xyz.mdhv.desk-stand`, version unchanged at 0.1.0).
- **The field.** `diameter` is a number field, so it cannot hold the word `auto`. It is now optional with a blank default, the same way a cylinder's `d2` is ("blank = same"). Blank means auto. The tip says: "Blank = auto: 8 mm, or the largest from 8 down to 5 mm that has a clear place (the feet row says which and why). A size you type is kept as given."
- **Auto.** The package tries 8 mm, then 0.5 mm smaller each time, down to 5 mm. It uses the largest size where all four feet have a clear place and the front and rear feet do not touch. Placement, the stability margin, the 3 mm air rule and the 4 mm minimum in the stability row are unchanged. A size auto picks is still judged by every row.
- **The row.** "Feet are fused to the base and leave the openings clear" always starts with what auto chose: `feet auto: 8 mm (fits)`, or `feet auto: 5 mm, an 8 mm foot would sit over case screw H1 (front right foot)`. The opening named is the one in front of the first foot that had no place, at its corner.
- **When nothing from 8 to 5 mm fits**, the feet are not built and the rows fail, as before. The text says what auto tried and names the largest size down to the 4 mm minimum that would fit, or says to use another mount if none does.
- **Explicit sizes** (a number or a parameter) go through exactly the old code path. A project saved before this change has `diameter: "8"` written out, so it builds and fails exactly as before. One change: a project where someone had cleared the diameter box used to build 8 mm feet. It now gets auto, which is the same wherever 8 mm fits.
- **Manifest.** Three places say this: the field's tip, the template's `ai` line and the description.

## Tests run

- `node --test tools/benchmark/benchmark.test.mjs test_mounts.mjs`: 39 pass, 0 fail (20 + 19, including the 5 new tests).
- `node --test test_clamshell.mjs test_stray_solids.mjs test_ext.mjs test_shapes.mjs test_snap_slide.mjs test_registry_snapshot.mjs test_build_dist.mjs`: 85 pass, 0 fail.
- CC-9b, after the desk-feet change: `node --test test_mounts.mjs`: 23 pass, 0 fail (3 new tests; the CC-8 sweep test now asks for its 8 mm foot explicitly, since the default is auto). `node --test tools/benchmark/benchmark.test.mjs test_clamshell.mjs test_stray_solids.mjs test_ext.mjs test_shapes.mjs test_snap_slide.mjs test_registry_snapshot.mjs test_build_dist.mjs`: 104 pass, 0 fail. The 16-run sweep above was rerun after the change.
- Not run here: `test_ui_mounts.mjs`. There is no Chrome or Playwright browser in this sandbox, and that test does not run in CI either (close-out item 14). The full `npm test` was not run: it needs Playwright for the UI files. The files this session touches, and the files that use the DIN package or the benchmark, were run.

## Not done

- **Desk feet on S09** (3 of 36 runs fail): auto stops at the 5 mm floor and S09 needs 4.5 mm. See owner question 3. (S02 is fixed by CC-9b.)
- **Model reader with `--mount`**: it is not run. The design loop does not install or expand packages, so the output says "real-model run: SKIPPED. --mount runs the rules reader only".
- **The snap latch's arm can hang past the case on a small board.** On S09 the root plus a 20 mm arm (23 mm) is longer than the 19 mm plate: with an explicit snap latch the arm and lip reach 1.4 mm past the case's side. It builds one valid solid and no row flags it. With the default, S09 gets slide-on. This was not changed; it is noted for a later session.
- **Roles.** No subagent tool was available for a fresh verify agent. As the "break" step, I ran the outside rail script on the branch with `LATCH=snap` (above), and swept all 16 architecture and mount combinations.

## Owner questions

1. **Desk feet on the smallest boards**: answered by the coordinator's CC-9b brief (shrink by itself, floor 5 mm). Done above; S02 passes.
2. **Default latch changed from `snap` to `auto`.** A project saved before this keeps `snap`, so nothing old changes. Any new clip with no latch given now builds slide-on wherever a snap latch is blocked. *Recommended: keep `auto` as the default.* It is what made the clamshell 9/9, and the latch row always says which latch was used.
3. **Auto floor for the desk feet.** S09 (30 x 18) needs 4.5 mm feet; auto stops at 5 mm, so S09 fails on the sleeve, clamshell and slide lid. The package's own minimum (the stability row) is 4 mm. Should auto go down to 4 mm instead of 5? *Recommended: yes, lower the auto floor to the package's 4 mm minimum.* Auto and the stability row would then use the same limit, and S09 would get 4.5 mm feet and pass all three (tested with `diameter: 4.5`). It is one constant (`AUTO_MIN` in `main.js`) plus the tip and test text. 4.5 mm feet 4 mm tall on a 30 x 18 board are small but within the package's rule. Keep 5 mm if you want a stockier foot; S09 then keeps failing honestly and its row says to set 4.5.
