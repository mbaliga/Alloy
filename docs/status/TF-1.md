# TF-1 status: honest wall-clock limits in Forge's tests on slow machines

Branch `claude/tf-1-test-time-limits`. A small session outside the milestone plan: on GitHub's runners a few headless tests went over fixed wall-clock limits, unrelated to the pull requests they blocked. The owner's decision: set those limits from a speed check of the machine running the test.

## Done list

| Item | State | Proof |
| --- | --- | --- |
| A small, deterministic CPU speed check, giving a machine factor against the reference machine the limits were written for | MET | `forge/tools/test-speed.mjs`. Test "speed check (TF-1): ..." in `test_airflow.mjs`. |
| Each listed limit becomes `baseline × max(1, factor)`, never below today's limit | MET | `scaledLimit` in `test-speed.mjs`. The same test checks it with a fast, a reference and a half-speed machine. |
| Each test prints the measured factor and the effective limit | MET | A `[TF-1 speed check]` line in the test log for every scaled limit (see the measurements below). |
| `test_airflow.mjs`, fast default (40 s for a valid result, 120 s for an honest invalid) | MET | Both bounds scaled. |
| `test_airflow.mjs`, sealed enclosure (40 s) | MET | Scaled. |
| `test_analysis_defaults.mjs`, natural convection on the template (45 s) | MET | Scaled. |
| No test skipped, disabled or quarantined; no product limit changed | MET | Only the test files and the new helper changed. `analysis/airflow/package-main.js` (its 2.9× wall-clock guard, `LBM_RATE`, the budget) is untouched. |
| The calibrated budget passed to the analysis the way the product does on a slow device | NOT DONE, on purpose | See "The analysis's own budget" below. The product never measures the machine, so the test does not either. |
| Other tests with fixed `Date.now() - t0 <` limits listed | MET | Below. Two trivial ones (refused plans, 3 s) were scaled too. |

## The design

**Reference.** The airflow analysis stops by a work budget, not by the clock. Its time limit is turned into lattice-cell updates at the assumed CPU rate `LBM_RATE.cpuNatural` = 3.9e6 cell updates/s (`forge/analysis/airflow/package-main.js`). The tests' wall-clock limits fit a machine that runs at that rate. A machine that runs the lattice slower does the same deterministic work (the same steps, the same numbers) in proportionally more time. So the reference is that rate, and the test checks that it still equals the package's constant.

**Speed check.** It runs the product's own solver (`createLbm` and `lbmAdvance` from `analysis/voxel-core/lbm.js`, the unrolled kernels) on a fixed natural-convection box. The box is a 24³ lattice with walls, two open faces, a heated block, the temperature lattice and the Smagorinsky closure. That is about the size of the coarse lattices the timed tests run (7,700 to 8,100 cells). There is one warm-up of 80 steps, then five timed runs of 80 steps, and the median counts (about 1.3 s in all). `factor = 3.9e6 / measured rate`. On this sandbox the box measured 5.9 to 6.1e6 when the machine was quiet. The real fast-default runs here reached 5.5e6 (STEP assembly) and 6.6e6 (starter), so the box tracks the real work to within about 10 to 25 %.

**When it runs.** Once per test file, before the first timed run (`machineSpeed`). It runs again right after each timed run (`speedAfterRun`), and the slower of the two readings counts. A shared runner's load changes during a half-minute run as other test files start and finish. On one local run a single reading of 0.91 before the run was followed by 2.02 a minute later. One reading before the run can therefore miss the slowdown the run itself had.

**Limit.** `limit = baseline × max(1, factor)`. A machine as fast as the reference, or faster, keeps today's limit exactly, so nothing is loosened there.

## The analysis's own budget

The fast default's 30 s limit and its 2.9× wall-clock guard are product behaviour, and the test keeps them as they are. The product does not scale the plan from a measured rate. `runAirflow` passes `rate: 0` to `fastPlan` unless the user sets `rate_override`, with the comment "never measured: the plan and the stop must not depend on the machine's speed this second". The budget is counted at the assumed rate for the same reason. Feeding the measured rate in as `rate_override` would do two things: coarsen the voxel (up to 1.25×), and turn the budget into wall-clock time. The test would then no longer check the product's default, so it does not. On a machine more than about 2.9× slower than the reference, the guard ends the run as NOT SETTLED. The fast-default test accepts only the "time limit was used up" wording as the honest invalid, so it would fail there. That failure would be real, and it is left as it is (see the questions below).

The CI failure quoted in the brief ("the wall-clock guard stopped it" after 55 s) came from the `claude/cx-7-solver2d` branch, which still had the earlier 1.6× guard (48 s). Main has 2.9× (87 s).

## Measurements (local, 4-core sandbox, other sessions running beside it; load average 1 to 8)

Run 3, with the final code. All three files ran together under `node --test`: 44 pass, 0 fail, 5 min 39 s.

| Timed run | Took | Factor before / after | Limit |
| --- | --- | --- | --- |
| Refused auto plan (`test_airflow.mjs`) | 1 ms | 0.88 / 0.83 | 3000 ms |
| Fast default, starter enclosure (valid) | 19.2 s | 0.88 / 0.74 | 40 s |
| Fast default, STEP assembly (honest invalid: time limit used up) | 28.4 s | 0.88 / 0.96 | 120 s |
| Sealed enclosure | 30.5 s | 0.88 / 1.31 | 52.2 s |
| Natural convection on the template (`test_analysis_defaults.mjs`) | 42.4 s | 2.97 / 1.87 | 133.7 s |
| Refused auto plan (`test_analysis_round2.mjs`) | 14 ms | 2.41 / 2.88 | 8645 ms |

Earlier local runs, which used a single reading: the template run took 34.8 s and 43.7 s, with factors from 0.66 to 2.22, and every limit held. In the 43.7 s run (factor 0.91, limit 45 s) a single reading came within 1.3 s of the limit. That run is why the reading after the run was added.

**CI** (GitHub `ubuntu-24.04`, Forge workflow run by hand on commit `1b634c9`, job "npm test and npm run build"): success. The whole `node --test` list passed (1022 pass, 0 fail), and `npm test` took about 22 min.

| Timed run | Took | Factor before / after | Limit |
| --- | --- | --- | --- |
| Refused auto plan (`test_airflow.mjs`) | 1 ms | 1.18 / 1.24 | 3716 ms |
| Fast default, starter enclosure (valid) | 25.1 s | 1.18 / 1.21 | 48.3 s |
| Fast default, STEP assembly (honest invalid: time limit used up) | 38.2 s | 1.18 / 0.87 | 141.6 s |
| Sealed enclosure | 25.6 s | 1.18 / 1.35 | 54.1 s |
| Natural convection on the template | 22.5 s | 0.76 / 1.33 | 59.7 s |
| Refused auto plan (`test_analysis_round2.mjs`) | 2 ms | 1.28 / 1.33 | 3995 ms |

## Other fixed wall-clock limits in the tests (not changed unless noted)

| File:line | Limit | What it times | Note |
| --- | --- | --- | --- |
| `test_airflow.mjs` (auto resolution) | 3 s | a refused run returns at once | **Scaled** (trivial, same planner). |
| `test_analysis_round2.mjs:27` | 3 s | a refused run returns at once | **Scaled** (trivial). |
| `test_analysis_round2.mjs:70` | 32 s | the structural quick screening | Not changed: another solver (conjugate gradient). The lattice factor is only a proxy for it. Not reported flaky. |
| `test_thermal3d.mjs:192`, `test_structural.mjs:245`, `test_modal.mjs:233`, `test_shock.mjs:270`, `test_airflow.mjs` (cancel, 30 s) | 20 to 30 s | cancel latency | Not changed: bounded by chunk size, not throughput. |
| `test_ext.mjs:332` (2 s), `test_runner.mjs:196` (4.5 s), `../runner/test/server.test.mjs:122` (4 s), `../runner/test/openfoam.test.mjs:76` (10 s) | | cancel latency | Not changed. |
| `test_voxel_core.mjs:215` | 20 s | voxelising within the grid limit | Not changed. Could be scaled the same way if it flakes. |
| `test_ui_structural.mjs:135`, `test_ui_airflow.mjs:130`, `test_ui_thermal3d.mjs:129`, `test_ui_runner.mjs:103` | 12 to 25 s | cancel in the browser | Not changed. |
| `test_ui_device.mjs:134` | 500 ms | paint latency in the browser | Not changed. |

## Files

- `forge/tools/test-speed.mjs` (new): the speed check, `machineSpeed`, `speedAfterRun`, `scaledLimit`, `describeLimit`.
- `forge/test_airflow.mjs`, `forge/test_analysis_defaults.mjs`, `forge/test_analysis_round2.mjs`: limits scaled, a log line each, and one new test for the helper.

## Owner questions

- On a runner more than about 2.9× slower than the reference, the fast-default STEP case can still end at the product's wall-clock guard, and the test then fails on its wording. Should the test accept the guard's honest NOT SETTLED wording when the measured factor is above 2.9? It does not today.
