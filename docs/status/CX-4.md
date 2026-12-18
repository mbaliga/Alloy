# CX-4 · E6 part 2 · IDF board diff and CLI watch

Both prerequisites, `docs/status/CX-3.md` and `docs/status/CC-3.md`, were present on `main` at `71a44ad6`.

| E6 Done item | Status | Evidence |
| --- | --- | --- |
| An IDF pair becomes the same project a STEP import gives, with mounting holes and keep-outs marked. | MET | CX-3 delivered the reader. `forge/test_idf.mjs` covers the project, embedded STEP, and enclosure build. |
| Re-importing a changed board lists what moved and marks the enclosure out of date. | NOT MET | `forge/src/ecad/idf-diff.test.mjs` proves the ECAD operation lists moved, changed, added, and removed placement references, reports outline, drill, and keep-out changes, and sets the enclosure's existing stale marker. It preserves the enclosure feature and rejects invalid geometry. The CLI exercises the diff, but the browser's existing IDF picker still needs a hook in `forge/src/main.js`. |
| `--watch` in the CLI re-runs the loop. | MET | `forge/cli/watch.test.mjs` starts the actual CLI and verifies that edits to both companion files rerun the real rules reader. It covers atomic saves, a broken save followed by recovery, and an invalid input on restart that marks the previous summary stale and exits nonzero when stopped. `forge/test_cli.mjs` covers the existing one-shot STEP command. |

## Verification

From the repository root with Forge dependencies installed:

```sh
cd forge
node --test cli/watch.test.mjs src/ecad/idf-diff.test.mjs test_idf.mjs test_cli.mjs
```

The 25 targeted tests passed with Node 22. The production build and the existing CX-3 browser smoke (`test_ui_idf.mjs`) also passed. The ECAD tests cover reordered outline vertices, an outline-only change that must name the board in the stale notice, and duplicate designators that are reported as a group. The targeted tests run as standalone commands.

## CLI use

```sh
node forge/cli/alloy-forge.mjs run --board demo.emn --out out --watch
```

Put the matching `demo.emp` beside the board. The watcher lists changes between valid IDF imports in the current process and writes `boardDiff` to `summary.json`. After a save, the previous summary is marked stale until the current loop writes its result. An invalid save produces an error and leaves the watcher running for the next edit. A prior summary can be marked stale after restart, but its original board measurements are not available for comparison. A saved CX-3 project lacks the placement profiles needed to compare footprint-only changes until it has a CX-4 import to compare against.

The draft omits the browser hook and its Playwright smoke. There are no roadmap changes, new dependencies, or changes to tolerances or validity labels.
