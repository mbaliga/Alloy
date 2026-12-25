# PL-1 · Alloy Plan: plan and first working version

Branch `claude/alloy-plan-start-2acb6d`, stacked on `claude/cc-11-core-kernel` (#90) until that merges, then `main`. Asked for by the owner on 22 Dec 2026. New: `plan/`, `docs/ALLOY_PLAN.md`, this file and `.github/workflows/alloy-plan.yml`. No existing file was changed.

## Done list

| Done item | Status | Proof |
| --- | --- | --- |
| Product plan in `docs/` | MET | `docs/ALLOY_PLAN.md` |
| Opens a real place from OpenStreetMap | MET in tests, **live server not called** | `plan/test/ui.mjs` opens an area through a canned map server reply; by hand, a real extract of central Helsinki was read. This sandbox cannot reach any map server |
| Streets, junctions and plots change through typed, undoable, lockable steps over an untouched map | MET | `plan/test/plan.test.mjs` |
| Simulated drivers on the plan | MET | `plan/test/sim.test.mjs`; `npm run validate` |
| Options compared with the same traffic, with a range and a verdict | MET | "every option gets the same traffic", "two options are simulated side by side". The first version let a closed street's traffic vanish; it now moves to the ways in that are left |
| Checked against something outside this repository | PARTLY | Published figures and SUMO 1.29: `plan/validation/RESULTS.md`. **No real street with counts** |
| Prompt on the user's own key | MET in tests, **no live model called** | A canned provider reply: the key goes to the provider only, a bad step is refused, the key is not in the plan file |
| Works by touch at phone and tablet size | MET in a simulated browser, **no device** | `plan/test/ui.mjs` at 390 × 844; by hand at 844 × 390, 820 × 1180 and 1180 × 820. Pen not tried |
| Credit for map data stays visible, exports name the licence | MET | Both test files |
| Install and offline | NOT STARTED, on purpose | Comes from the shared setup in #92 |

## Commands

From `plan/`: `npm test` (39 pass), `npm run validate` (13 figures inside their bands), `npm run build` (one page, 1.7 MB), `npm run test:ui` (5 pass, headless Chromium with software graphics).

## Needed from the shared packages (not changed here)

1. The model connection in `packages/core/src/ai.js` apart from Forge's own instructions. Importing it brings about 100 KB of enclosure code and names `d3-delaunay`, which `plan/build.mjs` stubs out.
2. A document base (typed steps, undo, locks, file versions) without enclosures.
3. A site format shared by Plan and Build.

## Owner questions

Name; licence of `plan/`; street data for the paid version; one counted junction; web address. All in `docs/ALLOY_PLAN.md`.
