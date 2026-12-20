# CC-9 status: Phase 1 close-out

Branch `claude/cc-9-close-out`, from `main` at `0933f1a8` (PR #82 merged; CI on that commit green: Forge, Licences, Runner with real Elmer). This session builds nothing new: no code, test, tolerance, threshold or validity label changed. It changes `docs/FORGE_ROADMAP.md` (allowed for a close-out) and adds this file.

**One agreed exception to the prompt.** The prompt says to stop if the E9 device timings are not pasted. They are not: the owner is running the timing page on a phone and a laptop now, and the lead session will add the rows. The owner agreed that this session does everything else and leaves the "Device timings (E9)" table empty. No timing number is written anywhere in this branch.

**No model key in this environment.** Only the rules reader ran. Every real-model number in this file is CR-1's earlier run, quoted from `forge/tools/benchmark/RESULTS.md`; no spend is invented.

## Update before merge (20 Dec 2026, main at `b83f0be7`)

This file was written on 19 Dec at `0933f1a8`. Before the close-out merged, the owner approved and the lead session merged five PRs, and this branch took `main` in. What changed since the sections below were written:

- **Rail mount and benchmark (owner questions 1 and 2): done in PR #84** ([CC-9a](CC-9a.md)). The DIN clip picks its latch by itself (`latch: auto`), S09's split base is fixed in the geometry, desk feet pick their own size down to the package's 4 mm minimum, and the benchmark has `--mount din-rail|wall-mount|desk-stand`. Re-run on this branch after the merge, rules reader: **every architecture (sleeve, clamshell, snap-fit, slide lid) with no mount, DIN rail clip, wall mount ears and desk feet passes 9/9: 144 of 144.** Items 3 and 4 of the list at the end are closed.
- **A5 Airflow: validated for its reference case** (PRs #83 and #87, [CX-10](CX-10.md), [A5-fix](A5-fix.md)). 0.940 L/s against OpenFOAM's 0.966 L/s, 2.6 % low against a 10 % tolerance. Owner decision: forced flow returns `validated` for exactly the reference inputs; every other input stays `estimate` and natural convection stays `experimental`.
- **Licence keys (L-2): built** (PR #85, [CC-L2](CC-L2.md)). Forge cannot issue a real licence until the owner runs the keygen and commits the public key.
- **Timing page on desktop: fixed** (PR #86). The installed offline copy served the app instead of `/timing`.
- **Device timings (E9):** the owner's phone row is in; the laptop row is still to come and will be added to `docs/FORGE_ROADMAP.md` when he sends it.
- **Owner decision (20 Dec 2026):** merge the close-out now with the laptop row to follow, so the shared core (CC-10) can start.

Still open from the owner questions below: 3 (a real-model run with a spend cap), 4 (branch protection), 5 (browser tests in CI) and 6 (the board diff in the app).

## Prerequisites

| Needs first | On main |
| --- | --- |
| `docs/status/CC-8.md` | yes |
| `docs/status/CX-4.md` | yes |
| Timing numbers pasted (E9) | **partly**: the owner's phone row (Redmagic 11 pro, 19 Dec 2026) is in; the laptop row is pending |

## Done list (the CC-9 row: "Runs the benchmark on every architecture, records pass rate, rounds and spend, updates the roadmap, and lists anything short of 100%")

| Done item | State | Proof |
| --- | --- | --- |
| Run the benchmark on every architecture (sleeve, clamshell, snap-fit, slide lid, rail mount), rules reader | MET | The outputs below, run on `0933f1a8`. Sleeve, clamshell, snap and slide with `tools/benchmark/run.mjs`; rail mount with a script outside the repo (the benchmark has no `--mount` option, CC-8 "Not done"), described below. |
| Run the benchmark with a real model on every architecture | **NOT MET** | No model key in this environment. The only real-model numbers are CR-1's one sleeve run (below). |
| Record pass rate, rounds and spend | MET for the rules reader (spend $0, 0 tokens); **NOT MET** for a real model (no run, so no spend) | Tables below. |
| Update `docs/FORGE_ROADMAP.md` from the status files on main | MET | Every `docs/status/*.md` on main read (A2-fix, A2-ref, A3-fix, CC-1 to CC-8, CR-1, CX-1 to CX-9, CX-L1, TF-1). Changes listed below. `node --test --test-name-pattern=roadmap tools/timing/timing.test.mjs`: 1 pass (the E9 paste slot still fits the page's rows). |
| Device timings (E9) pasted in the roadmap | **NOT MET** (phone row in, laptop row pending) | The phone row is the owner's run as the page printed it (`markdownRow` of the record he sent). Note: the Redmagic 11 pro is a high-end gaming phone, not the plan's mid-range phone, and its starter build is 2.37 s. |
| End with a plain list of anything short of the plan's 100 % | MET | Last section. |

## Benchmark results (main at `0933f1a8`, 19 Dec 2026, Node 22.23.5, 4 shared CPUs, other sessions running; times are noisy)

Rules reader: one `design_enclosure` op, one build, one exact check per board. Rounds are 1, tokens 0 and spend $0 by construction.

| Architecture | Command (from `forge/`) | Pass rate | Rounds (average) | Tokens | Spend | Exit |
| --- | --- | --- | --- | --- | --- | --- |
| Sleeve, default size | `npm run benchmark` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Sleeve, `--compact 1` | `node tools/benchmark/run.mjs --no-real --compact 1` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Sleeve, `--compact 2` | `node tools/benchmark/run.mjs --no-real --compact 2` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Clamshell | `node tools/benchmark/run.mjs --no-real --architecture clamshell` | 9/9 (100 %): S01, S02, S03, S05, S06, S07 on mounting holes; S04, S08, S09 on edge clamps | 1 | 0 | $0.0000 | 0 |
| Snap-fit | `node tools/benchmark/run.mjs --no-real --architecture snap` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Slide lid | `node tools/benchmark/run.mjs --no-real --architecture slide` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Rail mount (DIN rail clip, default options) on sleeve | script below | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Rail mount on clamshell | script below | **6/9 (66.67 %)**: S02, S06, S09 fail | 1 | 0 | $0.0000 | 0 |
| Rail mount on snap-fit | script below | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Rail mount on slide lid | script below | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |
| Rail mount on clamshell, `latch: slide` | script below with `LATCH=slide` | 9/9 (100 %) | 1 | 0 | $0.0000 | 0 |

Rail mount in all: 33 of 36 with the defaults.

`npm run benchmark` printed "real-model run: SKIPPED. No model key in the environment (set ALLOY_BENCH_KEY or ANTHROPIC_API_KEY). Only the rules reader ran." The other runs used `--no-real`.

### Output, as printed

```
npm run benchmark
READER: rules (no model, $0)
id   board                                                    result rounds tokens    spend     ms     reason
S01  pi zero like (65 x 30, header to 10 mm)                  PASS   1      0         $0.0000   3608
S02  small sensor board (40 x 24, low parts)                  PASS   1      0         $0.0000   2774
S03  large board (100 x 60) with a tall capacitor             PASS   1      0         $0.0000   2920
S04  connectors hanging over the edges                        PASS   1      0         $0.0000   2859
S05  tall header in the middle (50 x 20)                      PASS   1      0         $0.0000   2786
S06  square board, a part in each corner (45 x 45)            PASS   1      0         $0.0000   2691
S07  connectors on the rear edge (60 x 28)                    PASS   1      0         $0.0000   2948
S08  board with its origin at a corner (off the centre line)  PASS   1      0         $0.0000   2526
S09  thin board, no tall parts (30 x 18)                      PASS   1      0         $0.0000   2463
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000

--compact 1:  rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000   (every board PASS)
--compact 2:  rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000   (every board PASS)

--architecture clamshell
S01 PASS [clamshell, mounting holes]   S02 PASS [clamshell, mounting holes]   S03 PASS [clamshell, mounting holes]
S04 PASS [clamshell, edge clamps]      S05 PASS [clamshell, mounting holes]   S06 PASS [clamshell, mounting holes]
S07 PASS [clamshell, mounting holes]   S08 PASS [clamshell, edge clamps]      S09 PASS [clamshell, edge clamps]
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000

--architecture snap      every board PASS [snap, snaps, edge clamps]
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000

--architecture slide     every board PASS [slide, sliding lid, corner pads]
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000

rail mount, clamshell, defaults
S02  FAIL  Clip is fused to the base and leaves the openings clear: DIN rail clip: latch root in front of case screw H2 (no side or end of the clip keeps the latch clear of it: use latch slide, which gets a hole through for it)
S06  FAIL  Clip is fused to the base and leaves the openings clear: DIN rail clip: latch arm in front of case screw H4 (no side or end of the clip keeps the latch clear of it: use latch slide, which gets a hole through for it)
S09  FAIL  two halves, one solid each: base: 2 solids, lid: 1 solid | every body is one solid (no stray pieces): Shell is 2 separate solids (4.2 cm³ and 0.1 cm³ loose) | Clip is fused to the base and leaves the openings clear: DIN rail clip: latch root in front of case screw rear 1 (...)
rules + DIN rail (clamshell): 6/9 pass (66.67%), 1 rounds on average, 0 tokens, spend $0.0000
rules + DIN rail (sleeve): 9/9   (snap): 9/9   (slide): 9/9
rules + DIN rail (clamshell, latch slide): 9/9
```

### How the rail mount was run

The benchmark runner has no mount option, and this session adds no code, so the rail mount was run by a script kept outside the repository (`/tmp/cc9-rail/rail.mjs`, not committed). It imports only Forge's own modules and does what `test_mounts.mjs`'s `run()` and the benchmark's `runRules` do:

1. Install `examples/ext/din-rail` into a real `ExtRegistry` with a Worker host (`worker_threads`) and a resolver.
2. For each of the nine synthetic boards and each architecture: `applyOps(board, [{ op: 'design_enclosure', asset: 'a1', architecture }])`, then `applyOps(P, [{ op: 'apply_template', template: 'din-rail' }])` (with `set: { latch: 'slide' }` for the second clamshell run).
3. `res.prepare`, `client.build` on the B-rep kernel, `res.mergeChecks(check, checkRows)`.
4. Pass when the benchmark's own `judge` finds nothing with the board's `expect` plus the architecture's required rows (`CLAMSHELL_REQUIRED`, `SNAP_REQUIRED`, `SLIDE_REQUIRED`), all of the clip's rows ran, the Shell is one valid solid, and the resolver gave no warnings.

No threshold of its own: a row that fails is a fail.

### What the rail-mount fails say

- S02 and S06 as clamshells: the default snap latch would sit in front of a case screw. The row fails and names the fix (`latch: slide`), which passes. CC-8 recorded these two.
- **S09 as a clamshell is new since CC-8.** CR-1's port rules gave S09 four case screws, two of them at the rear (CC-4b). With the default latch the base comes out as two solids (a 0.1 cm³ loose piece), and three rows fail: "two halves, one solid each", "every body is one solid (no stray pieces)" and the clip's own row. Nothing passes silently: the stray-solid row (CR-1 decision 11a) catches it. CC-8 says the latch goes in after the screw holes so it is never cut; on S09 something still splits the base. With `latch: slide` S09 passes every row. Not investigated further here (no code changes in a close-out).

### Real model (not run here)

The only real-model benchmark numbers are CR-1's, on `claude/cr-1-reconcile`, before decision 8a fixed the wall rows ([RESULTS.md](../../forge/tools/benchmark/RESULTS.md)): model `claude-sonnet-5-5`, sleeve, up to 4 rounds, **6/9 pass, 1.33 rounds on average, 276,794 tokens (exact), spend not priced** (`ALLOY_BENCH_PRICE_IN` and `ALLOY_BENCH_PRICE_OUT` were not set). Fails: S01 (step cap after 4 rounds), S04 (0 wall rows), S07 (3 wall rows). No model run exists on main, for any architecture other than the sleeve, or with a spend cap in force. These numbers are now recorded in the roadmap (E1's "first real-model numbers are recorded in the roadmap, good or bad"), marked as one old run.

## Roadmap changes (`docs/FORGE_ROADMAP.md`)

- Header: checked against `0933f1a8` by this close-out; notes that only four browser scripts run in CI and that `main` has no branch protection (`gh api repos/mbaliga/Alloy/branches/main`: `protected: false`).
- F0: `packages/mcp` and `packages/solver2d` exist; core and kernel extraction still pending.
- F1: the enclosure template's B-rep steps are under the validity guard (CR-1); imported STEP keeps B-rep and takes a fillet `[x]`; real part shapes `[~]` with their limits (CC-7).
- F2: component library `[x]`; the USB-C Done criterion `[x]` (CC-6); IDF reader `[x]` (CX-3); board diff `[~]` (no browser hook, CX-4).
- F3: the architecture, part and mount rows `[x]`; fastener and boss rules `[~]` (clamshell only).
- F4: registry and MCP wording; the style pack's rubric reaches the critic through `project.templates`; the Done criterion stays open with CR-1's two-variant CLI run quoted.
- F5: `--watch` `[x]` (CX-4); the stdio MCP server `[x]` (CX-5) with its limits.
- F6: style pack `[x]`, the Done criterion `[x]` (CC-8); templates `[~]` (three architectures built in, rail/wall/desk as extensions); the DIN clip's clamshell result from this run.
- A track: A1/A2 handheld passes (A2-fix); A2 `validated` for its reference inputs (A2-ref, PR #82); A3 bracket passes in CI but stays `estimate` (A3-fix); A4 real Elmer in CI (CX-8, CX-9, A2-ref); A5: PR #83 (CX-10) named as open and not merged, with its 66.7 % divergence.
- F8: solver package `[~]` (CX-7), not used by Forge sketches yet.
- F7: L-1 `[x]` (CX-L1). The tag `pre-commercial-licence` is published and points at `2dd4b77e`, the first parent of the licence switch's merge `71a44ad6`, so CX-L1's last item, NOT MET in its own status file, now holds.
- Benchmark: this run's table, CR-1's real-model numbers, the private set `[ ]`.
- New section "Phase 1 milestones (E1 to E9)" with a mark per milestone.
- Device timings (E9): the table is left empty; the status line says no rows at the close-out.

## Phase 0 and Phase 1 against the status files

| Id | State | Where |
| --- | --- | --- |
| T1 | MET | CC-1, CR-1 (`test_modelling.mjs`, `test_t1_snapshot.mjs`) |
| T2 | MET at its own audit (`7f7f2aec`); this close-out re-marks at `0933f1a8` | CX-2 |
| T3 | Scripts run on every PR (CX-2 saw CX-1's CI pass). **"A failure blocks the merge" is not enforced**: `main` has no branch protection or required checks | CX-1 |
| L-1 | MET (the tag is now published) | CX-L1 |
| E1 | Rules reader MET; real-model path built; first model numbers recorded (CR-1, old); no model run on main | CC-2, CR-1, this file |
| E2 | CLI MET; in-app agent uses the registry for `apply_ops` only (PARTLY) | CC-3 |
| E3 | MET; S09 widening decision done | CC-4 (+ CC-4b) |
| E4 | MET | CC-5 |
| E5 | MET with limits (two-part cavities keep boxes; 200-part import timed in Node only, Chrome NOT measured) | CC-7 |
| E6 | Reader MET; `--watch` MET; **re-import diff in the app NOT MET** | CX-3, CX-4 |
| E7 | MET by rules; "by model" proven with scripted ops only | CC-6 |
| E8 | MET | CC-8 |
| E9 | Page MET; **numbers NOT MET** (owner's rows pending) | CX-6 |

## Done items NOT MET in this session

1. Device timings (E9) in the roadmap: pending the owner's rows (agreed exception).
2. Real-model benchmark on every architecture, with spend: no model key here.

## Not done

- No code, test or benchmark option was added (a close-out builds nothing). Rail mount is not a benchmark option; the script above is not committed.
- The full `npm test` and `npm run test:analysis` were not run: nothing but documentation changed. Main's CI on `0933f1a8` is green.
- The four roles (build, test, break, verify) do not apply to a session that builds nothing. The "break" step was the rail-mount sweep, which found the S09 split. No fresh verify agent was available; I re-checked each roadmap mark against the status file it cites.
- The private real-board benchmark was not run (no private boards in this environment).

## Owner questions

1. **DIN rail clip on the clamshell (3 of 9 fail with the default latch; S09's base splits).** Should a Claude Code fix session (a) make the template choose `latch: slide` by itself when a case screw blocks the snap latch, and (b) find why S09's base leaves a 0.1 cm³ loose piece? *Recommended: yes, one small fix session for both.* With (a) the clamshell rail mount would be 9/9, as the `latch: slide` run shows.
2. **Rail mount in the benchmark.** Add `--mount din-rail|wall-mount|desk-stand` to `tools/benchmark/run.mjs`, so the rail mount is a real benchmark row rather than an outside script? *Recommended: yes, in the same fix session.*
3. **A real-model run.** Give the lead session's environment a model key with a spend cap and the two price variables (never committed), and run the benchmark per architecture. *Recommended: yes, before CC-9 is repeated.* Without it the plan's 100 % ("within the spend cap") cannot be judged, and the only model numbers are one sleeve run from before decision 8a.
4. **Branch protection.** Require "npm test and npm run build" and "Forge browser smoke" on `main` in GitHub's settings (owner action; no session can do it). *Recommended: yes.* Until then T3's "a failure blocks the merge" holds only by habit.
5. **Browser tests that never run in CI** (`test_ui_shapes.mjs`, `test_ui_mounts.mjs`, `test_ui_parts_meaning.mjs`, `tools/timing/ui-smoke.mjs`): add them to the smoke job (a CI-lane change; watch the 25-minute limit). *Recommended: yes.*
6. **E6 browser hook.** Wire the board diff into the app's IDF re-import (`forge/src/main.js`, Claude Code lane), with a Playwright smoke. *Recommended: yes, as its own fix session.*
7. **Order.** The plan says to run fix sessions for any misses and repeat CC-9 before step 10. *Recommended:* merge this close-out as the record, run the fix sessions in questions 1, 2 and 6, get the timings and a model run, then repeat CC-9 (as CC-9b) before CC-L2 and CC-10.

## What is short of the plan's 100 %

The plan: "on every benchmark board, a one-line brief returns at least one enclosure in the requested architecture with all hard checks green, within the spend cap, and a pointed follow-up request changes only what was pointed at." Short of it:

1. No real-model benchmark run on main. The only one (CR-1, sleeve, before decision 8a) passed 6 of 9 in 1.33 rounds on average with 276,794 tokens.
2. No spend has ever been priced, so "within the spend cap" has never been measured. No model run for the clamshell, snap-fit, slide lid or rail mount.
3. The rail mount with default options passes 6 of 9 boards as a clamshell (S02, S06, S09). S09's base splits into two solids. `latch: slide` passes all 9, but nothing picks it by itself.
4. The rail mount is not a benchmark option. It was measured with a script outside the repository.
5. The pointed follow-up is tested on the starter board (`test_local_focus.mjs`, `test_point_open.mjs`, and `test_ui_point.mjs` in CI) but is not measured on the benchmark boards or per architecture.
6. The private real-board set has no expected checks and no recorded run. Private boards are boxes only and cannot carry mounting holes, so they could run only as the sleeve.
7. E9: no device timings in the roadmap yet (the owner's rows are pending). The mid-range phone target for a 1.5 mm-fillet enclosure (under 2 s) and the FreeCAD face check are open.
8. E2: the in-app agent uses the registry for `apply_ops` only.
9. E5: the clamshell, snap-fit and slide-lid cavities keep boxes. Outlines are convex only. The 200-part import has not been timed in Chrome. The preview read runs on the main thread.
10. E6: re-importing a changed board in the app does not show the diff. A changed STEP board under `--watch` re-runs but reports no diff.
11. E7: no real model has been seen to choose the E7 ops. There is no flexure button and no pin-hole op, and text on curved faces fails.
12. F4 Done: three green variants within the cap from a real model have not been recorded. There is no per-role model selection.
13. Values marked `typical` are not confirmed by the owner: snap strain limits, the component library, DIN rail and screw sizes.
14. Browser tests never run in CI: `test_ui_shapes.mjs`, `test_ui_mounts.mjs`, `test_ui_parts_meaning.mjs` and the timing page's `ui-smoke.mjs`. `main` has no branch protection.
15. The clamshell and snap screws and catches are not recorded as joints for A6. Bed fit is checked on the assembled envelope, not per half. No print-orientation row covers a mount's overhangs.
16. F1: the classic-feature volume agreement is tested at 3 %, not the ±0.5 % target.
17. Six items from CR-1's acceptance round are not re-accepted by the owner. Two of them (the ASSUMED tag for a guessed heat-use preset, the cut-off desktop reply sentence) are not fixed.

Beyond Phase 1's definition, for the record: A3 stays `estimate` (no per-metric validity); the runner's own `validated` needs an operator qualification file. (Written on 19 Dec: the airflow divergence and the missing licence keys listed here then are closed; see the update at the top.)
