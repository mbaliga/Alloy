# CX-6 status: E9 timing page

Branch `claude/cx-6-timing-page`. Run as the Codex lane by the lead Claude Code session (the owner asked the lead to take the Codex lane).

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| Timings for the starter design and one analysis on a mid-range phone, recorded in the roadmap | NOT MET | The owner runs the devices. No device number is invented: the table under "Device timings (E9)" in `docs/FORGE_ROADMAP.md` is empty. |
| Timings for the starter design and one analysis on a laptop with a real GPU, recorded in the roadmap | NOT MET | As above. |
| The numbers exist | NOT MET | They exist once the owner pastes the two rows. |
| The session prepares a one-tap timing page | MET (headless); browser smoke not run here | `forge/tools/timing/timing.test.mjs`: "one run times the starter design and one analysis ...", "the starter design is the first-visit board ...", "the page is one tap ...", "the page bundles with the app's own kernel client and thermal-3d package, and its code makes no network call", and "real run (Node, CPU) ..." (the real OCCT build and the real thermal-3d package through the page's worker harness). The browser smoke test `forge/tools/timing/ui-smoke.mjs` skips here: this sandbox has Playwright but no browser binary. |
| The session prepares a place to paste results | MET | "the roadmap holds the place to paste ..." and "a row from the page has exactly the table's columns ..." in `timing.test.mjs`. |

## What was built
- `forge/tools/timing/timing.mjs`: the sequence and the result format. It times the B-rep kernel load, the first build of the starter design (the starter board with the enclosure from the first example prompt, rules only), the median of three warm rebuilds, the scorecard, and the 3D heat analysis (`thermal-3d`) at the automatic resolution with the input the app's runner prepares. Beside the analysis time it shows `eta.js`'s own guess for the same run. A failed step is marked failed with its reason and never shows a number.
- `forge/tools/timing/page.js` and `index.html`: the page. One RUN TIMINGS button, a device name field, the five steps with their state, the row to paste, Copy row and Copy record, the full record under a toggle. It follows `docs/STYLE.md`: glass panels, mono uppercase labels, explanations behind `i` tips, 16 px fields, 44 px targets on touch. The kernel runs in the app's own OCCT worker (`occt-worker.js`), and the analysis runs in a Worker made from the thermal-3d package bundle, as the extension host runs it. The page sends nothing anywhere and writes nothing to storage.
- `forge/build.mjs` (3 lines): builds `dist/timing.js` and copies `dist/timing.html`. This hook sits outside `forge/tools` so the deployed app serves the page at `/timing.html`.
- `forge/package.json`: adds `timing.test.mjs` to the `node --test` list of `npm test`, `ui-smoke.mjs` to the end of `npm test` (it skips without Playwright, like the other browser scripts), and `test:timing` and `test:timing-ui` scripts.
- `docs/FORGE_ROADMAP.md`: only the empty paste slot. This adds a "Device timings (E9)" heading with one line on how to run the page and an empty table header. This is a roadmap file, but the lead session allowed the empty slot. It holds no numbers and no status changes elsewhere.

## Break findings (each turned into a test)
- A feature that fails in the starter build, a failed warm rebuild, a kernel that does not load, a worker that crashes mid-build, an analysis that throws or returns nothing, an empty scorecard and a clock that does not move all produce "failed", never a time. `0.00 s` cannot appear.
- A device name with `|` or a newline cannot break the table row.
- Edge's user agent was read as Chrome. `browserOf` now prefers the brand token, and a test covers it.

## Test state
- `node --test tools/timing/timing.test.mjs`: 20 pass, 0 fail (about 15 s; the real-run test is about 12 s).
- `node tools/timing/ui-smoke.mjs`: SKIP. Playwright is importable from `/opt/node-tools`, but no Chromium executable exists in this sandbox.
- `cd forge && npm test` on this branch: exit 0, about 30 min on the sandbox. Every `node --test` file passed (the timing test included). The browser scripts, `ui-smoke.mjs` among them, printed SKIP because there is no Playwright browser here.
- `npm run test:analysis` was not run. This session changes no analysis code.

## Not done
- The device runs themselves (the owner's step 6 action).
- The browser smoke test is not in the CI browser-smoke job (`.github/workflows/forge-browser-smoke.mjs` lists four scripts). Adding `['tools/timing/ui-smoke.mjs', /^ok test_timing_ui:/m]` there is a one-line CI change outside this session's paths. Until then the page has only headless coverage in CI.
- `/timing` without `.html` works on Vercel only when Forge's offline copy is not installed on that device. The service worker answers unknown navigations with the app shell. `/timing.html` works in both cases, so the roadmap gives that address.
- `eta.js` was not changed. Recalibrating its CPU table or its GPU factor from the owner's numbers belongs to a later session, with the numbers in hand.
- The independent verify role was done by this same session (no separate agent was available to it), re-reading only the Done list.
