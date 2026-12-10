# CX-2 · T2 · Forge roadmap matches main

Audited upstream `main` at `7f7f2aec`, the merge of [CX-1 PR #59](https://github.com/mbaliga/Alloy/pull/59). Both `docs/status/CC-1.md` and `docs/status/CX-1.md` were present before the audit. The roadmap and this status file form the documentation change set.

| Done item | Status | Evidence |
| --- | --- | --- |
| No line calls a merged package unmerged | **MET** | Audited `git ls-tree` and the extension manifest IDs at `7f7f2aec` against the [Forge roadmap](../FORGE_ROADMAP.md). All nine shipped analysis and Runner package IDs appear in the eleven A0–A6e milestone entries. X0 is on main. The CLI and benchmark entries reflect merged PRs #60 and #58. The audit rejected a stale unmerged claim and an omitted manifest ID. |
| Each checked item names its test | **MET** | A documentation audit verified that all 13 checked items name a test tracked at `7f7f2aec`. It rejected an unnamed test, a nonexistent test file and a broken local link. The exact-volume target remains partial because the named test uses 3% and the roadmap requires ±0.5%. |

## Verification

- `node --test --test-concurrency=3 test_occt.mjs test_modelling.mjs test_ext.mjs test_loop.mjs test_loop_images.mjs test_tools.mjs test_cli.mjs test_offline.mjs tools/benchmark/benchmark.test.mjs` from `forge/` passed all 155 tests.
- [CX-1 CI](https://github.com/mbaliga/Alloy/actions/runs/48539055893) passed the four browser smoke scripts, the headless and analysis suites, the production build and the Runner tests. Its evidence covers Chrome viewport emulation and simulated solver runs.
- The post-merge [main CI run](https://github.com/mbaliga/Alloy/actions/runs/48542188894) passed the browser smoke and Runner checks at the audit revision. After a fresh local build, `test_ui_tools.mjs`, `test_ui_ext.mjs` and `test_ui_offline.mjs` also each printed their successful completion message.
- The documentation audit and its five negative cases ran outside the checkout. `git diff --check` passed.

## Open acceptance evidence

The roadmap keeps the mid-range phone timing and FreeCAD checks, ±0.5% volume agreement, a real-model benchmark, and real Elmer/OpenFOAM comparisons open. No application code, test thresholds, validity labels, solver reference data or private geometry changed.
