# CR-1 status: reconcile the round 13-20 snapshot into main

Branch `claude/cr-1-reconcile` → `main`. There was no plan row for this session; the message that started it is the row. No plan milestone is marked done by this PR: E5 to E7, X-3 and X-7 still own their Done lists and now start from this code.

**Two things need the owner before this can merge** (see "Owner decisions"): the benchmark is 6/9 (E1 expected 9/9), and the held-back items.

## What merged
`git merge origin/claude/quirky-goldberg-gxvjxc` (a real merge commit; the branch head is `4687dc90`, round 20, on top of `2a3b01a1`, rounds 13 to 19, so the PR carries both) and then `git merge origin/main` once more, because main gained CX-2 (roadmap audit) and CX-3 (IDF board import) while this ran. Roughly 170 files: whole-device import, families and roles, openings, slimmer and organic bodies, AI import review and Sort parts, the Reports tab (space and clearance), the heat usage profile, the Pi Zero starter chips, layout and phone fixes, and their tests.

## Held back (owner decisions, nothing decided here)
| Item | State in this PR |
| --- | --- |
| Render tab, image providers, `forge/api/image.js` | `api/image.js` is deleted (no route deployed). The feature is behind `RENDER_ENABLED = false` (`src/render/flag.js`): no tab, no pane, no pop-out, no Settings image field, and `generateImage` refuses before any fetch. A console-level test hook (`window.__ALLOY_RENDER__`) turns it on for `test_render.mjs` and `test_ui_render.mjs`; no URL, storage or project data can. The code is still bundled; the 'alloy' provider still builds `/api/image` requests but cannot run. `forge/README.md` says so. The snapshot's roadmap section for it is not applied. |
| Fresh visit opens the empty start (Upload a PCB) instead of the Pi Zero starter | Default is main's behaviour, the Pi Zero starter (`START_EMPTY = false`, `src/start-card.js`). The start card, **New project…** and uploads work; tests that need the card set `window.__ALLOY_START_EMPTY__`. `docs/DEMO_SCRIPT.md` has a note: steps 1 to 2 describe the card. |
| Licence text, dependencies over 1 MB | None changed. No dependency added. |

## Conflicts and how each was resolved
| File | Conflict | Resolution |
| --- | --- | --- |
| `forge/package.json` | `test` list and scripts on both sides | Union: the snapshot's list plus main's `tools/benchmark/benchmark.test.mjs`, `test_tools.mjs`, `test_cli.mjs`; main's scripts (`alloy-forge`, `benchmark`, `test:tools`, `test:benchmark`, `bin`) kept; new tests added (`test_t1_snapshot.mjs`, `test_registry_snapshot.mjs`). |
| `forge/src/main.js` (second merge) | The snapshot's start-card file picker against main's new IDF `mountBoardImport` | Kept main's picker; gave `mountBoardImport` an `accepts` map so the start card's Upload takes STEP, STL or OBJ (`src/ecad/idf.js`, `src/main.js`). |
| `forge/test_ui_point.mjs` (second merge) | The snapshot's `pickGuard()` against main's `pickForAction` | Main's (it already waits out the 450 ms guard). |
| `docs/FORGE_ROADMAP.md` | Snapshot edited it | Kept main's version exactly (checked against `origin/main`). |
| Auto-merged but semantically touched: `src/occt/session.js`, `src/occt/checks.js`, `src/checks.js`, `templates/pcb-enclosure/generate.js` | T1 and the snapshot both changed them | T1 wins: see the T1 section. |
| `src/tools/registry.js` copy | The snapshot's copy-audit limit (14 words) flagged CC-3's descriptions | Descriptions shortened. |

## T1, E1, E2 against the snapshot
**T1 (no silent invalid solids).** Every B-rep feature the snapshot adds now goes through `guardValid`: the enclosure (all four styles incl. organic loft, cap pocket and seat, seam, `buildCap` step-down) was skipped by the old gate and is now covered; `throughBox` openings and `keep_from` no longer swallow kernel errors as "disjoint"; a null or empty kernel result fails the feature; raw kernel text (incl. `[object WebAssembly.Exception]`) is plain. Tests: `test_t1_snapshot.mjs` (mutation-checked: reverting the enclosure guard fails 7). Review round (below) added: a body that comes out empty fails the feature ("left nothing of X"); a scorecard row whose measurement throws fails ("could not be measured") instead of passing.

**E2 (registry).** The snapshot added two ops, `set_part_role` and `set_use`, and extended `design_enclosure` (`fit`, `style: organic`). All are reachable through `createToolRegistry().call('apply_ops')` as the `ai` actor (CLI and in-app agent) and named in the agent prompt and the tool description. Tests: `test_registry_snapshot.mjs`. The registry gives step, 3mf and stl exports a note per failed feature.

**E1 (benchmark): NOT MET.** Before (main, `RESULTS.md`): rules reader 9/9 at the default and at `--compact 2`. After this PR: **6/9**, `npm run benchmark` exits 1.

| Board | Result | Why |
| --- | --- | --- |
| S01 pi zero like | FAIL | only 4 wall checks ran, expected at least 5 |
| S04 connectors over the edges | FAIL | only 2 wall checks ran, expected at least 4 |
| S07 connectors on the rear edge | FAIL | only 3 wall checks ran, expected at least 4 |
| S02, S03, S05, S06, S08, S09 | PASS | unchanged |

Cause: the snapshot's `src/occt/checks.js` skips the "wall around X" row for a part with role Sticks-out that has an opening (`if (c.exposed || !c.wall || (c.stick && c.opening)) continue;`) and instead checks that the opening exits and the tip is flush or proud. The benchmark's `minWallRows` is `parts - 1`. Restoring the wall row (tried and reverted) makes S02, S04 and S07 fail the wall check itself (a part that goes through its opening is 0 to 0.4 mm from the skin by design). Every board still passes every validity row. I did not edit `minWallRows`, `RESULTS.md` or the rule. The owner decides: accept the snapshot's rule and re-baseline `minWallRows` for parts that go through an opening, or keep the old rows.

## First real-model benchmark run (CC-2's open item)
Run with a key the owner supplied in chat (used only as an environment variable for the process; it is in no file, log or commit). Model `claude-sonnet-5-5`, up to 4 rounds: **model 6/9, 1.33 rounds on average, 276,794 tokens (exact), spend not priced** (no price variables set). Fails: S01 (4 rounds, step cap), S04 (0 wall rows), S07 (3 wall rows, the same snapshot rule as the rules reader). Table and notes: `forge/tools/benchmark/RESULTS.md`. It is not in the roadmap (roadmap edits belong to T2 or a close-out). Found on the way and fixed: with no model named the benchmark and CLI sent no model, so every board failed with "model: Field required"; both now default to the provider's model (`test_cli.mjs`). The CLI's model path ran once against the real endpoint on a synthetic board with `--variants 2`: reader `model`, 2 of 2 variants pass every hard check, each wrote STEP, 3MF, scorecard and report, exit 0, the key in no output file (94355 tokens in total; one run, one board). Recommend the owner rotate that key, since it was pasted into a chat.

## Test results
Before this session on main (`ea197196`, CC-3 merged): full `npm test` green on CI. After, on the final commit: see "Final gates" below.

## Review
Three read-only attackers (Render egress, T1 and registry, hygiene and scope) and a fresh verifier. Fixed on this branch: raw `[object WebAssembly.Exception]` text; empty shells vanishing while the build reports success; scorecard passing when a measurement throws; export dropping a failed feature without a word; `set_part_role part: []` crash; README still describing the Render route; roadmap differing from a moved main (merged main in). Not fixed, for the owner: a Shell with many loose solids (e.g. `update_feature wall 10`) passes the scorecard because no row counts solids (the same on main; it needs a new row, which changes the demo script's rows).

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
| Render tab | none (held back) | n/a | n/a | n/a | n/a |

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
Run on the final code (after merging main's CX-2 and CX-3 and the review fixes), each unpiped with its exit code:
- Full `npm test`, run segment by segment so one failure cannot hide the rest (52 segments): 51 exit 0, including every `test_ui_*` browser test; 1 exit 1: `tools/benchmark/benchmark.test.mjs` test "every synthetic board passes on the real kernel at the default size" (904 pass, 1 fail), the benchmark regression above. Nothing else fails.
- `npm run test:analysis`: exit 0.
- `npm run benchmark`: exit 1, rules reader 6/9 (S01, S04, S07), see above.
- `node tools/demo-drive.mjs desktop` and `phone`: both exit 0, findings none, no page errors.
- `test_ui_fatigue` five runs in a row: all exit 0.
- Hygiene grep for client names: empty. `forge/src/loop/` and `docs/FORGE_ROADMAP.md` identical to main.

Not run here: `@codex review` (requested on the PR), and the owner's own acceptance pass of the open items above.
