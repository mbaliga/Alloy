# CR-1 status: reconcile the round 13-20 snapshot into main

Branch `claude/cr-1-reconcile` → `main`. There was no plan row for this session; the message that started it is the row. No plan milestone is marked done by this PR: E5 to E7, X-3 and X-7 still own their Done lists and now start from this code.

The owner decided the open items on 2026-12-17 (8a, 9b, 10, 11a); all four are done on this branch (see "Owner decisions, done"). The benchmark is back to 9/9 at the default, `--compact 1` and `--compact 2`, with no rule, threshold or expectation changed.

## What merged
`git merge origin/claude/quirky-goldberg-gxvjxc` (a real merge commit; the branch head is `4687dc90`, round 20, on top of `2a3b01a1`, rounds 13 to 19, so the PR carries both) and then `git merge origin/main` once more, because main gained CX-2 (roadmap audit) and CX-3 (IDF board import) while this ran. Roughly 170 files: whole-device import, families and roles, openings, slimmer and organic bodies, AI import review and Sort parts, the Reports tab (space and clearance), the heat usage profile, the Pi Zero starter chips, layout and phone fixes, and their tests.

## Owner decisions, done
| Decision | What was done | Evidence |
| --- | --- | --- |
| **8a** keep the wall check and fix the walls | The "wall around X" row runs again for a Sticks-out part with an opening (the opening-exit and flush/proud rows stay). Its measurement: the part is trimmed at the minimum wall inside the outer face over its aperture (`throughWallPart`, `src/occt/checks.js`), so the opening's own aperture is left out by construction, and the exact distance from that to the skin must be the minimum wall; the detail says "outside its <dir> opening". The geometry was fixed so the skin keeps that distance: the compact planner's corner radius and chamfers keep the wall from a through part (`templates/pcb-enclosure/compact.js`), and organic stations flatten the face over a through part and take a smaller corner radius there (`organicStations`, `src/device.js`). `minWallRows`, the minimum wall, `RESULTS.md` and every rule are unchanged. | Benchmark table below. `test_through_wall.mjs` (4), `test_device.mjs` 25 of 25 (synthetic device SWITCH wall: organic 0.81 -> 1.3 mm, tight organic 1.08 -> 1.2 mm or more). `docs/DEMO_SCRIPT.md` step 7 says the USB connector has both rows. |
| **9b** Render tab and AI images on, bring your own key | `RENDER_ENABLED = true`. No Alloy image route or key: the 'alloy' provider is gone and `generateImage` refuses until the user sets their own model and key (or their own ComfyUI address) in Settings; keys stay in the browser. README, STYLE and DEMO_SCRIPT say so. | `test_render.mjs` 23 of 23; browser tests: see "Final gates". |
| **10** a fully detailed Pi Zero-size starter | Built in code (`src/starter.js`), no download and no third-party model: 65 x 30 x 1.6 mm board with 3 mm corner radii and four 2.75 mm holes 3.5 mm from the edges (closed mesh, also recorded as hole features), and named parts with role and keep-out: SoC, mini HDMI, two micro USB, microSD socket, camera connector, fitted 2 x 20 GPIO header, RUN and TV test pads. Outline, holes, port centres and header line follow the published drawing; heights and the chip, microSD, camera and pad places are assumptions, said in the part names where they matter, the starter note and `templates/pi-zero-2w/SOURCE.md`. The design opens five ports. | `test_starter.mjs` 11 of 11; every style and the snap, slide and clamshell cases pass the exact scorecard on it. |
| **11a** stray-solid row | New row "every body is one solid (no stray pieces)" (`strayRow`, `src/occt/session.js`), placed just before "solid bodies are valid" so earlier row ids do not move. It names the body and the loose pieces' volumes. | `test_stray_solids.mjs` (3): S01 with `update_feature wall 8` splits the Shell and only this row fails. On this tree `wall 10` and `wall 9` already fail T1 (invalid solid), so 8 is the value that splits. `docs/DEMO_SCRIPT.md` step 7 lists the row. |

Still as before: licence text and dependencies unchanged; no dependency added. Fresh visit: the Pi Zero starter (`START_EMPTY = false`), unchanged.

## Conflicts and how each was resolved
| File | Conflict | Resolution |
| --- | --- | --- |
| `forge/package.json` | `test` list and scripts on both sides | Union: the snapshot's list plus main's `tools/benchmark/benchmark.test.mjs`, `test_tools.mjs`, `test_cli.mjs`; main's scripts (`alloy-forge`, `benchmark`, `test:tools`, `test:benchmark`, `bin`) kept; new tests added (`test_t1_snapshot.mjs`, `test_registry_snapshot.mjs`). |
| `forge/src/main.js` (second merge) | The snapshot's start-card file picker against main's new IDF `mountBoardImport` | Kept main's picker; gave `mountBoardImport` an `accepts` map so the start card's Upload takes STEP, STL or OBJ (`src/ecad/idf.js`, `src/main.js`). |
| `forge/test_ui_point.mjs` (second merge) | The snapshot's `pickGuard()` against main's `pickForAction` | Main's (it already waits out the 450 ms guard). |
| `docs/FORGE_ROADMAP.md` | Snapshot edited it | Kept main's version exactly (checked against `origin/main`). |
| E7 (button cap, light pipe) against the snapshot's automatic roles | An LED or switch sticks out by default, so a light pipe or button cap had no wall to go through | A part under a button cap or light pipe stays inside under a closed wall; adding one to a part with an opening fits the enclosure again with the same settings (`src/assembly-design.js`, `src/model.js`; `test_parts_meaning.mjs`). |
| E4 slide lid against the snapshot's automatic openings | S04's jack chose the top, which is the sliding lid (55 mm³ in the lid's way out) | With a sliding lid a part that chose the top by itself opens on its next nearest face, or stays inside (`openingDirs` `avoid`); the slide benchmark is 9 of 9 again. |
| T1 emptied lid | Clamshell and snap/slide tests expected an empty lid to build | They now expect T1's failed feature ("left nothing of Cap"). |
| Auto-merged but semantically touched: `src/occt/session.js`, `src/occt/checks.js`, `src/checks.js`, `templates/pcb-enclosure/generate.js` | T1 and the snapshot both changed them | T1 wins: see the T1 section. |
| `src/tools/registry.js` copy | The snapshot's copy-audit limit (14 words) flagged CC-3's descriptions | Descriptions shortened. |

## T1, E1, E2 against the snapshot
**T1 (no silent invalid solids).** Every B-rep feature the snapshot adds now goes through `guardValid`: the enclosure (all four styles incl. organic loft, cap pocket and seat, seam, `buildCap` step-down) was skipped by the old gate and is now covered; `throughBox` openings and `keep_from` no longer swallow kernel errors as "disjoint"; a null or empty kernel result fails the feature; raw kernel text (incl. `[object WebAssembly.Exception]`) is plain. Tests: `test_t1_snapshot.mjs` (mutation-checked: reverting the enclosure guard fails 7). Review round (below) added: a body that comes out empty fails the feature ("left nothing of X"); a scorecard row whose measurement throws fails ("could not be measured") instead of passing.

**E2 (registry).** The snapshot added two ops, `set_part_role` and `set_use`, and extended `design_enclosure` (`fit`, `style: organic`). All are reachable through `createToolRegistry().call('apply_ops')` as the `ai` actor (CLI and in-app agent) and named in the agent prompt and the tool description. Tests: `test_registry_snapshot.mjs`. The registry gives step, 3mf and stl exports a note per failed feature.

**E1 (benchmark): MET again** (decision 8a). Rules reader, `node tools/benchmark/run.mjs --no-real`:

| Run | main (`RESULTS.md`) | this branch before 8a | with the wall row restored, before the geometry fix | after |
| --- | --- | --- | --- | --- |
| default | 9/9 | 6/9 (S01, S04, S07: too few wall rows) | 6/9 (S02 USB_C 1.2 < 1.3; S04 USB_OVER_FRONT 0, JACK_OVER_SIDE 1.0; S07 USB_REAR_1/2 0.4) | **9/9** |
| `--compact 1` | | | | **9/9** |
| `--compact 2` | 9/9 | | (S02 USB_C 1.19 < 1.2 at first) | **9/9** |

`npm run benchmark`: 9/9, exit 0 (the real-model run is skipped: no key in this environment). Every through part's wall row reads exactly the minimum (1.3 mm at the default, 1.2 at `--compact 2`) "outside its <dir> opening". The snap and slide benchmarks (`test_snap_slide.mjs`) are 9/9 each.

## First real-model benchmark run (CC-2's open item)
Run with a key the owner supplied in chat (used only as an environment variable for the process; it is in no file, log or commit). Model `claude-sonnet-5-5`, up to 4 rounds: **model 6/9, 1.33 rounds on average, 276,794 tokens (exact), spend not priced** (no price variables set). Fails: S01 (4 rounds, step cap), S04 (0 wall rows), S07 (3 wall rows, the same snapshot rule as the rules reader). Table and notes: `forge/tools/benchmark/RESULTS.md`. It is not in the roadmap (roadmap edits belong to T2 or a close-out). Found on the way and fixed: with no model named the benchmark and CLI sent no model, so every board failed with "model: Field required"; both now default to the provider's model (`test_cli.mjs`). The CLI's model path ran once against the real endpoint on a synthetic board with `--variants 2`: reader `model`, 2 of 2 variants pass every hard check, each wrote STEP, 3MF, scorecard and report, exit 0, the key in no output file (94355 tokens in total; one run, one board). Recommend the owner rotate that key, since it was pasted into a chat.

## Test results
Before this session on main (`ea197196`, CC-3 merged): full `npm test` green on CI. After, on the final commit: see "Final gates" below.

## Review
Three read-only attackers (Render egress, T1 and registry, hygiene and scope) and a fresh verifier. Fixed on this branch: raw `[object WebAssembly.Exception]` text; empty shells vanishing while the build reports success; scorecard passing when a measurement throws; export dropping a failed feature without a word; `set_part_role part: []` crash; README still describing the Render route; roadmap differing from a moved main (merged main in). A Shell with loose solids used to pass the scorecard because no row counted solids: fixed by decision 11a (the stray-solid row).

## Feature to milestone map
Four-part rule: Ops, Check, AI tool (registry and prompt), Rules words.

| Snapshot feature | Pre-builds | Ops | Check | AI tool | Rules words |
| --- | --- | --- | --- | --- | --- |
| Whole-device import, families, roles | E5 / E7 | yes (`set_part_role`) | indirect (containment, openings) | yes | yes (`planRoles`) |
| Openings, Sticks-out, tips flush or proud | E5 / E7 | yes | yes (opening-exit row, "Sticks-out tips flush or proud") | yes | yes |
| Slimmer and organic bodies, `fit` | E5 / E7 | yes (`design_enclosure`) | yes (containment, T1 validity) | yes | yes (compact words) |
| AI import review, Sort parts | E6 / E7 | yes | partial | yes | partial |
| Reports tab (space and clearance) | X-3 groundwork | none (a view) | yes (exact space report) | no | no |
| Heat usage profile | X-7 groundwork | yes (`set_use`) | indirect (feeds the heat checks) | yes | yes (`readUse`) |
| Empty start and New project | none (owner decision) | n/a | n/a | n/a | n/a |
| Render tab | none (owner decision 9b: on, bring your own model and key) | n/a | n/a | n/a | n/a |

## Roadmap lines the snapshot would have changed (not applied)
`docs/FORGE_ROADMAP.md`, two hunks (full diff: the snapshot's `git diff origin/main...origin/claude/quirky-goldberg-gxvjxc -- docs/FORGE_ROADMAP.md`): a new `[~]` bullet "Reports page" (`src/reports-page.js`, `src/space-report.js`, `src/occt/space-exact.js`), and a new section "R · Render tab (AI visualization)" with nine bullets (the faithful composite, capture at the live pose, request builders per provider and the `/api/image` gate, the notice before the first send, the request-format check against public docs, CORS limits, per-browser settings, "picture quality not judged"). T2 / the close-out owns these.

## Open items from the snapshot's acceptance round (carried, not papered over)
The snapshot's last commit says it fixes four of these. The owner's acceptance round has not seen those fixes, so none is marked MET here; each line says what code and test exist.
| Item | State |
| --- | --- |
| Sticks-out tips below the surface said to "stick out" | NOT MET (not re-accepted). Fixed in code: `recessText` (`src/device.js`) says "reachable through openings, N mm below the surface (the magnets reach as far)", never "sticks out"; scorecard row "Sticks-out tips flush or proud"; "Make them flush" chip. Test: `test_device.mjs` "Sticks-out tips held below the surface ..." passes. |
| First-run offline banner stays up after closing Settings | NOT MET (not re-accepted). Fixed in code; asserted by `test_ui_firstrun.mjs` (closing Settings removes the banner). |
| Desktop Pi Zero example's three chips hidden | NOT MET (not re-accepted). `test_ui_firstrun.mjs` asserts the three chips are whole, shown and clickable on desktop and phone. |
| `test_ui_fatigue` intermittent at line 55 | NOT MET (not re-accepted). Race fixed in code; 5 of 5 consecutive runs pass here. |
| Assumed heat-use preset reads as chosen (no ASSUMED tag on the reply card or the Use control) | NOT MET. Not fixed by the snapshot (its own message says so). `test_ui_heat_use.mjs` asserts the tag on a vague phrase, so the failing path is a different one that no test reaches. |
| Desktop design reply sentence cut with an ellipsis | NOT MET. Not fixed by the snapshot. |

## Repo hygiene
The owner's client-name scrub grep (the exact pattern is in the CR-1 session message and is deliberately not written here) finds nothing in the tree. No `dist/` or `node_modules/`. `forge/src/loop/` identical to main.

## Final gates
After the owner decisions (8a, 9b, 10, 11a) and the merge fixes, on this branch:
- `node test_kernel.mjs`: exit 0.
- The headless `node --test` group of `npm test` (75 files): 1031 tests, 1030 pass, 1 fail: `tools/timing/timing.test.mjs` "makes no network call", because the new starter used three's triangulator and the timing page bundle then held three's loaders. Fixed (the board mesh is plain arithmetic now); rerun of every headless file that uses the starter (14 files, incl. the timing test): 295 pass, 0 fail.
- `node tools/benchmark/run.mjs --no-real`: 9/9 at the default, `--compact 1` and `--compact 2`, each exit 0. `npm run benchmark`: 9/9, exit 0 (real-model run skipped: no key here).
- `test_snap_slide.mjs`: the snap and slide benchmarks 9/9 each.
- Browser tests (`test_ui_*`): **not run in this session**: Playwright is installed but no Chromium binary is present in this sandbox, and downloading one was out of scope. The touched ones are `test_ui_render.mjs` (BYOK block), `test_ui_tabs.mjs`, `test_ui_popout.mjs`, `test_ui_audit.mjs` (five tabs) and `test_ui_point.mjs` (five openings; its tap point on the top face was not re-checked against the new starter). CI runs them.
- Earlier gates in this PR (before the decisions): `npm run test:analysis` exit 0; `demo-drive` desktop and phone exit 0; `test_ui_fatigue` 5 of 5; hygiene grep empty; `forge/src/loop/` and `docs/FORGE_ROADMAP.md` identical to main.

Known quirk carried from main, not changed: `npm test`'s last step is `node test_ui_mounts.mjs tools/timing/ui-smoke.mjs`, which passes `ui-smoke.mjs` as an argument rather than running it (the same on main).
