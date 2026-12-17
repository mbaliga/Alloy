# CC-2 status: E1 benchmark and a real-model run

Branch `claude/cc-2-benchmark`, stacked on `claude/awesome-rubin-w97sxz` (CC-1, PR #57, not yet merged). The CC-2 prerequisite "docs/status/CC-1.md on main" was NOT met when work started; the owner asked to start once the CC-1 suite was green.

**No model key was set in this environment, so only the rules reader ran. The real-model path is built and tested against a scripted model and a stubbed loop, but it has never run against a real model.**

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| A folder of synthetic reference boards with expected checks | MET | `forge/tools/benchmark/boards.mjs` (nine boards S01 to S09 from `tools/synth-boards.mjs`, each with a brief and `expect`); `benchmark.test.mjs` "the synthetic set is every board ..." and "every synthetic board passes on the real kernel ..." |
| A runner that reports pass rate, rounds and spend | MET | `forge/tools/benchmark/run.mjs`; tests "summarise ...", "main: no key ...", "real-model path: ... tokens and spend" |
| A path for private boards outside the repo | MET | `privateBoards()` and `ALLOY_BENCH_PRIVATE` / `--private`; tests "private boards: read from a folder ...", "private expect can ask for MORE ...", "a failing private board prints counts only ..." |
| `npm run benchmark` prints the table for the rules reader | MET | `package.json` script `benchmark`; `RESULTS.md` holds the 9/9 run at default and at tightest size |
| ... and, when a key is present, for a real model | PARTLY | Code path and tests exist (`runModel`, test "main: ... with a key it adds the model rows", "the loop reaching SUCCEEDED is not enough ..."). Not run with a real key. |
| The first real-model numbers are recorded in the roadmap, good or bad | NOT MET | No key, so no real-model numbers exist. Roadmap files were not edited (this is not a close-out session). `forge/tools/benchmark/RESULTS.md` says so. To close this: set `ALLOY_BENCH_KEY` and the two price variables, run `npm run benchmark`, record the table. |

## Test state
Full `cd forge && npm test` on this branch: green (exit 0), including `tools/benchmark/benchmark.test.mjs` (16 tests) and every `test_ui_*` browser test. `npm run test:analysis` was not run.

## What the numbers mean
The rules reader is one deterministic op (`design_enclosure`). 9/9 at both sizes shows the template and the checks hold on these synthetic boards, including the CC-1 validity checks. It says nothing about whether a model can read a brief.

## Review
Three read-only attackers (honesty, private data, tests that do not bite) and a fresh verifier worked from the Done list. They found, and this branch fixed: loose substring matching of required checks; model rows not judged by the board's expectations; private-file snippets, paths and part names reaching output; a private `expect` that could switch the guards off; exit code 0 on empty or partly failed runs; bad prices printing `$NaN`; estimated token counts shown as exact; and tests that would pass with the code broken.

## Outside the CC-2 row
- `forge/package.json`: the `benchmark` and `test:benchmark` scripts, and the benchmark test added to `npm test`. Needed for "npm run benchmark".
- `forge/tools/synth-boards.mjs` is inside `forge/tools`: added `projectFromParts`, no behaviour change.

## Not done
- The real-model run and its numbers (above).
- `src/design-loop.js` and `test_loop.mjs`, named in the plan's "Start in" cell, were not touched (not in the CC-2 row).
- Wall rows are counted, not matched to parts.
- Private boards are boxes only.
