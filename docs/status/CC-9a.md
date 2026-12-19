# CC-9a status: fixes after the Phase 1 close-out

Branch `claude/cc-9-fixes`, from `main` at `0933f1a8`. A fix session under `docs/BUILD_PLAN.md` step 9 ("If it lists misses, run fix sessions in the Claude Code lane and repeat CC-9"). It takes the three misses the close-out (`docs/status/CC-9.md` on `claude/cc-9-close-out`, not merged) listed for the rail mount and the benchmark. `docs/FORGE_ROADMAP.md` is not touched (the close-out branch owns it). No tolerance, threshold or validity label changed.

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

## Benchmark (rules reader, `0933f1a8` plus this branch, 19 Dec 2026, Node 22, 4 shared CPUs with other sessions running)

Command (from `forge/`): `node tools/benchmark/run.mjs --no-real --architecture <a> [--mount <m>]`. Rounds 1, tokens 0, spend $0 on every row (rules reader). No model key in this environment, so no real-model row.

| Architecture | No mount | DIN rail clip | Wall mount ears | Desk feet |
| --- | --- | --- | --- | --- |
| Sleeve | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | **8/9 (88.89 %)**: S09 |
| Clamshell | 9/9 (100 %) | 9/9 (100 %), was 6/9 | 9/9 (100 %) | **7/9 (77.78 %)**: S02, S09 |
| Snap-fit | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) |
| Slide lid | 9/9 (100 %) | 9/9 (100 %) | 9/9 (100 %) | **8/9 (88.89 %)**: S09 |
| **All** | 36/36 | 36/36, was 33/36 | 36/36 | **32/36** |

All mounts together: 104 of 108. The four desk-feet fails all have the same row: "Stands without tipping (estimate): Desk feet: no clear place for the front feet (the bottom openings leave no room for a 8 mm foot there; try a smaller diameter)".
- **S02 as a clamshell** was already recorded in CC-8's sweep test: there, `diameter: 5` passes.
- **S09 as a sleeve, clamshell and slide lid is new**: no run had swept the desk feet on the benchmark boards before.

These are honest failing rows on the smallest boards, not a regression: this session did not touch the desk-stand package. See the owner question.

The rail-mount numbers match the close-out's outside script (`/tmp/cc9-rail/rail.mjs`, not committed). Run on this branch it gives 9/9 on the clamshell with the defaults. With `LATCH=snap` it still fails S02, S06 and S09 on the "fused" row (and "screw engagement" on S02 and S09), but S09 no longer has a second solid.

The sweep ran before one last wording change: "use latch slide" became "use latch slide or auto" in the arm/lip message of the "fused" row. That text shows only when an explicit snap latch collides. The tests below ran after the change.

## Tests run

- `node --test tools/benchmark/benchmark.test.mjs test_mounts.mjs`: 39 pass, 0 fail (20 + 19, including the 5 new tests).
- `node --test test_clamshell.mjs test_stray_solids.mjs test_ext.mjs test_shapes.mjs test_snap_slide.mjs test_registry_snapshot.mjs test_build_dist.mjs`: 85 pass, 0 fail.
- Not run here: `test_ui_mounts.mjs`. There is no Chrome or Playwright browser in this sandbox, and that test does not run in CI either (close-out item 14). The full `npm test` was not run: it needs Playwright for the UI files. The files this session touches, and the files that use the DIN package or the benchmark, were run.

## Not done

- **Desk feet on S02/S09** (4 of 36 runs fail): not fixed. This session fixed the three listed misses only. See owner question 1.
- **Model reader with `--mount`**: it is not run. The design loop does not install or expand packages, so the output says "real-model run: SKIPPED. --mount runs the rules reader only".
- **The snap latch's arm can hang past the case on a small board.** On S09 the root plus a 20 mm arm (23 mm) is longer than the 19 mm plate: with an explicit snap latch the arm and lip reach 1.4 mm past the case's side. It builds one valid solid and no row flags it. With the default, S09 gets slide-on. This was not changed; it is noted for a later session.
- **Roles.** No subagent tool was available for a fresh verify agent. As the "break" step, I ran the outside rail script on the branch with `LATCH=snap` (above), and swept all 16 architecture and mount combinations.

## Owner questions

1. **Desk feet on the smallest boards** (S09 sleeve, clamshell, slide; S02 clamshell): should the desk-stand package shrink the foot by itself when an 8 mm foot has no clear place? It would go down to a floor such as 5 mm, and its row would say so, the same way the DIN latch's `auto` does. *Recommended: yes, as a small fix session (CC-9b) before CC-9 is repeated.* Today the row fails honestly and names the fix ("try a smaller diameter"). `diameter: 5` passes on S02.
2. **Default latch changed from `snap` to `auto`.** A project saved before this keeps `snap`, so nothing old changes. Any new clip with no latch given now builds slide-on wherever a snap latch is blocked. *Recommended: keep `auto` as the default.* It is what made the clamshell 9/9, and the latch row always says which latch was used.
