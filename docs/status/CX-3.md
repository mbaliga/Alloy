# CX-3 · E6 part 1 · IDF reader

The prerequisite `docs/status/CC-1.md` was present on `main`. The reader is in `forge/src/ecad/idf.js`, with one hook in Forge's import code. The test pair is synthetic.

| E6 Done item | Status | Evidence |
| --- | --- | --- |
| An IDF pair becomes the same project a STEP import gives, with mounting holes and keep-outs marked. | MET | `forge/test_idf.mjs` reads the paired outlines, drills, keep-outs, reference designators, and placement heights. The imported project uses the standard assembly asset and PCB roles. Open CASCADE reopens the embedded STEP and builds a valid shell and cover through Forge's existing enclosure path. The mounting drill removes board material and retains its mounting flag. Placement keep-outs are tagged solids, and routing and via keep-outs are marked in the saved board data. `forge/test_ui_idf.mjs` exercises the PCB assembly chooser, then verifies the preview and marks survive reload. |
| Re-importing a changed board lists what moved and marks the enclosure out of date. | NOT MET | Scheduled for CX-4. No re-import diff test in this session. |
| `--watch` in the CLI re-runs the loop. | NOT MET | Scheduled for CX-4. No CLI watch test in this session. |

The negative tests cover missing and mismatched companions, absent component definitions, unsupported versions and outline sections, duplicate headers, malformed numbers, open contours, cutouts beyond the board, drills that split the board, and self-crossing keep-outs. The browser test verifies a visible error and an unchanged project after an incomplete selection. The coordinate tests check signed arcs, top and bottom component transforms, and a placement keep-out marked on both sides.

## Run the focused tests

From the repository root, with Node 22, Chrome or Chromium, and Playwright installed. The browser setup is in [CX-1](CX-1.md).

```sh
cd forge
npm ci
node --test test_idf.mjs test_assembly.mjs
npm run build
PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome node test_ui_idf.mjs
PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome LAYERS_NO_BUILD=1 node test_ui_assembly.mjs
```

The 20 focused headless tests, production build, and both browser smokes passed locally. The `npm run test:analysis` command exited successfully with 247 passing checks, two documented divergences, and four runner-dependent cases skipped.

The broader `npm test` run finished its headless phase with 771 passes, seven failures in existing airflow and convection tests, and 11 skips. The failures prevented the script from advancing to its browser phase. The starter-board timing assertion also failed in a clean copy of `main`, at 41.8 seconds against the 40-second limit for a valid result.

## Scope

The reader supports IDF 3 `.emn` and `.emp` pairs with matching base names. Curves and drills use faceted solids. The reader rejects placement keep-outs without a usable height, reports skipped note and rule sections, and saves the routing and via profiles as board data. Zero-height and unplaced components remain placement records. The fixtures cover synthetic inputs only.

The session uses the existing assembly, enclosure, and validity checks. It adds no typed operation, AI tool, rule vocabulary, dependency, licence change, or roadmap edit. The new tests run as standalone commands within the CX-3 lane.
