# CX-1 · T3 · Browser tests in CI

The build plan is on `main` at `b722f0d7`. The Forge workflow has a separate **Forge browser smoke** job on every pull request. It installs Playwright 1.65.2 into the runner’s temporary directory, uses the Google Chrome supplied by `ubuntu-24.04`, and builds Forge once before running the four tests.

## Done items

| Done item | Status | Evidence |
| --- | --- | --- |
| Point-and-improve, modelling, assembly and phone run on every pull request | **NOT MET** until the hosted run is verified | `forge.yml` uses an unfiltered `pull_request` trigger. `forge-browser-smoke.mjs` requires a completion message from `test_ui_point.mjs`, `test_ui_modelling.mjs`, `test_ui_assembly.mjs` and `test_ui_phone.mjs`. All four passed in the same local run, including all seven phone viewport configurations. |
| A browser failure blocks the merge | **NOT MET** until GitHub confirms the check is required | `forge-browser-smoke.test.mjs` verifies that a nonzero exit after a completion message, a zero-exit Playwright skip and an incorrect completion message all produce a failing check. The actual four scripts also produced a failing check when run with an invalid `PLAYWRIGHT` path. Require **Forge browser smoke** in the rules for `main` to enforce the merge gate. |
| CI completes within the job limit | **NOT MET** until the hosted duration is verified | `forge.yml` gives the smoke job 25 minutes. After a fresh production build, the local smoke command passed in 6 minutes 48 seconds on Node 22.24.0, Playwright 1.65.2 and Chromium 156.0.8078.79. |
| Both agent environments have exact local setup lines | **MET** | The commands below use Node 22, Playwright 1.65.2 and an installed Chrome or Chromium. |

This task cannot see the GitHub Actions run. Review the **Forge browser smoke** result and duration on the pull request and verify that the rules for `main` require that check. Branch protection was outside the change set. The existing browser assertions, tolerances and validity labels were preserved.

The phone test used to sample the keyboard layout after 150 ms. A diagnostic observed the Android small viewport’s bottom edge at 572 px when sampled and 344 px after the layout updated, within its 350 px bound. With the approved test-only change, the test waits for Forge’s keyboard state and then checks the original position and tab visibility assertions.

The safe-area diagnostic also showed that the header and rail and the dock and tabs separated after Forge finished measuring the simulated insets. The approved test fix waits for Forge’s recorded header, tab-bar and bottom-bar measurements to match the rendered layout before checking geometry. All 29 assertion lines in the phone test match the base checkout.

On GitHub Actions, the point-and-improve test timed out waiting for the vent reply after a viewport pick. Forge ignores clicks outside the viewport for 450 ms after picking so the same tap cannot activate the new controls. The test now waits for that guard before the subsequent vent and opening actions. The browser runner also annotates a failing script and its diagnostic in the GitHub check.

## Run in an agent environment

Use a shell with Node 22, npm, and Google Chrome or Chromium on `PATH`. From the root of the existing Alloy checkout, run these commands. If Playwright 1.65.2 is already installed in the agent environment, point `PLAYWRIGHT` at its `index.mjs` and omit the temporary install.

```bash
set -e
node --version
cd forge
CHROME=$(command -v google-chrome || command -v chromium)
export CHROME
"$CHROME" --version
tools_dir=$(mktemp -d)
export npm_config_cache="$tools_dir/npm-cache"
npm ci
npm install --prefix "$tools_dir" --no-save --package-lock=false --ignore-scripts --no-audit --no-fund playwright@1.65.2
export PLAYWRIGHT="$tools_dir/node_modules/playwright/index.mjs"
node --test ../.github/workflows/forge-browser-smoke.test.mjs
npm run build
POINT_NO_BUILD=1 LAYERS_NO_BUILD=1 node ../.github/workflows/forge-browser-smoke.mjs
```
