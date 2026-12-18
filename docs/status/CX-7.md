# CX-7 · DR-1 · 2D constraint solver

Branch `claude/cx-7-solver2d`. Run as the Codex lane by the lead Claude Code session. The design note `docs/notes/DR-1.md` was on `main`; the owner approved its recommendations (in-house JavaScript solver, no dependencies, Alloy Paid Commercial Licence, `symmetric` left to DR-2).

The solver is the new package `packages/solver2d` (`@alloy/solver2d`): plain ES modules, no dependencies, no DOM, synchronous, 57 KB of source. It makes no network call and sends no telemetry.

| DR-1 Done item | Status | Evidence |
| --- | --- | --- |
| A test corpus of sketches solves. | MET | `packages/solver2d/corpus/` holds 53 sketches. `test/corpus.test.mjs` solves each, compares the report with the sketch's `expect`, and checks every solved sketch with `test/check.mjs`, an independent measure written with plain geometry (atan2 for angles, centre-to-line distance for tangency). Every solved sketch is within 10^-6 mm and 10^-6 degrees. The corpus covers all ten constraint types and `fixed`, each alone and in every ref combination, and whole shapes: rectangles (fixed, floating, joined by coincidents), a 3-4-5 triangle, a slot, a rounded rectangle, a bolt circle, an L bracket with an inside fillet and a hole (fully constrained, dof 0), a zigzag chain and an S curve of two tangent arcs. |
| Over- and under-constrained states are reported with the entities involved. | MET | Under: `dof` and `free` (each point that can move and in how many directions, each free radius), `dof` is checked in 48 corpus sketches (26 of them with freedoms left) and `free` in 17. Over: `redundant` and `conflicts` with the blamed constraint id, the earlier constraints it leans on, and the entity ids. Corpus cases: a rectangle dimensioned twice (same width: redundant; different: conflict against `v1`, `v2`, `w`), one pair given two distances, a triangle with sides 1, 1 and 5, a third parallel, a triangle given all three turning angles (consistent: redundant; inconsistent: conflict), a distance between fixed points (blames the `fixed` constraint), a coincident between points fixed apart, a repeated coincident and a doubled `fixed`, equal radii that are both fixed. Degenerate input (zero-length line, a line whose ends were merged, an arc with its end on its centre, radius 0) is reported with its entity and never divided by. |
| Drag keeps constraints. | MET | `test/solver2d.test.mjs`, the five "drag:" tests. Every frame of each drag sequence is checked with `check.mjs`, and the dragged point never ends a frame farther from the cursor than it started. A rectangle corner with one freedom tracks the cursor's y on x = 40; a point on a fixed circle lands on the nearest point of the circle; a rounded rectangle stretched by a corner from 50 to 120 mm keeps every tangency and stays counter-clockwise; a fully constrained point stays put; a fixed point is refused; a frame on a conflicting sketch returns the previous frame with `ok: false`. |

## What was built

- `src/sketch.js`: validation (every error names its id; unknown types such as `symmetric` are errors) and `captureSigns`.
- `src/compile.js`: union-find merge of point-point coincidents and fixing, in document order; unknowns; one equation per constraint after one built-in equation per arc.
- `src/equations.js`: residuals with hand-written gradients, in millimetres.
- `src/linalg.js`: Cholesky in document order that skips dependent equations and keeps what they lean on; it follows row envelopes, so sketches built in order factor in near-linear time.
- `src/solver.js`: components, damped Gauss-Newton with the weighted least-change step, redundant and conflict classification, blame (including the `fixed` and merge constraints a conflict depends on), the not-converged search for the first prefix in document order that cannot be met, `free` by null-space projection, drag, and the public object.
- `README.md`: API, format, report, method, the choices the note left open, known limits and what is not supported.

Where the note was silent, the README says what was chosen. The ones worth a look:

- **Tangent at a shared endpoint** uses the endpoint form (the line is perpendicular to the radius at that end; two arcs: the centres and the end are in line). The note's "distance = radius" has its maximum exactly at the solution there, which lost rank and converged slowly in the first slot test.
- **Drag** makes up to three attempts per frame, each capped at 8 steps: hold the point exactly at the cursor after a predictor step linearised at the previous frame, then the note's weighted step (weight 10^4), then predictor plus weighted step. With the weighted step alone the point stopped about 10^-4 of the move short of a reachable cursor, and a cursor jump the constraints could not follow made the rounded rectangle frame fail.
- **`analyse()`** runs the same solve as `solve()` and keeps nothing, so redundant and conflict are judged after solving.

## Numbers

Node 22 in this sandbox, from the performance test:

| Measure | Result | Note's budget |
| --- | --- | --- |
| 200-equation sketch (100 lines, one component), cold solve | 5 to 8 ms | well under 1 s (task) |
| Drag frame, 200-equation component, median of 30 | 2.0 to 2.4 ms | under 4 ms on CI |
| 2,000 equations over 20 components, cold solve | 35 to 48 ms | under 100 ms |
| Source size | 57,367 bytes | under 60 KB |

The test asserts looser limits (1 s, 16 ms, 1 s) so a slow runner does not fail the merge chain; the measured numbers are printed in the test output. The phone frame time is not measured here; DR-2 has to measure it on a device.

## Tests

```sh
cd packages/solver2d && npm test
cd forge && npm run test:solver2d
```

71 pass, 0 fail, about 0.3 s. Forge's whole headless `node --test` list from `npm test`, with the two files appended, ran on this branch: 961 tests, 960 pass, 0 fail, 1 skipped, about 14 minutes; the browser scripts that follow it in `npm test` were not run here. The 71: 54 in `corpus.test.mjs` (53 sketches and the corpus size check) and 17 in `solver2d.test.mjs` (validation, API, signs, tangent side through large changes, drag, determinism over the whole corpus, perturbation, performance, source size and imports). Determinism: every corpus sketch solved twice gives identical JSON. Perturbation: seven solved shapes moved by up to 5 % (seeded, in the test only), five times each, all solve back to the same positions within 10^-6 mm.

## Outside `packages/solver2d`

- `forge/package.json`: the two test files appended to the end of the headless `node --test` list of `npm test` (as `packages/mcp` is run), and a `test:solver2d` script. Nothing reordered.
- `.github/workflows/check-licences.py` and its test: `packages/solver2d/LICENSE` listed. The file is a byte-identical copy of `packages/core/LICENSE`.
- `docs/status/CX-7.md` (this file).

No file in `forge/src` changed.

## Not done

- No `symmetric`, `midpoint` or `collinear` (DR-2, as approved).
- No Forge or Draft integration, no worker wrapper (DR-3, CC-14, DR-2).
- `forge.yml` still runs on every pull request but its push filter on `main` does not list `packages/**`, so a push that touches only the solver does not trigger it (same as `packages/mcp`). Not changed here.
- Exactly in-line starting poses read as conflicts (the note's "rank at the current geometry"); recorded in the corpus and the README.

## Verify

I reread the Done list and checked each item against the tests above. A fresh agent did not verify it: this session ran as the Codex lane inside one task.

## Owner decisions (Dec 18, 2026: "Go with your defaults")

All three keep the v1 behaviour described below; each can be revisited in DR-2 (CX-12) once Draft's UI uses the solver.

1. Exactly degenerate starting poses keep reporting a conflict; Draft avoids drawing exact collinear starts.
2. `free` stays per point (directions a point can move), not per independent freedom.
3. Blame for coincident merges stays structural for v1.

## Questions as they were put to the owner

1. **Exactly degenerate starting poses.** A sketch drawn with three corners exactly in line cannot leave the line and reports a conflict. Should the solver nudge such a pose (deterministically) before solving, or should Draft avoid drawing exact collinear starts? Today it reports, as the note says.
2. **`free` per point** says how many directions a point can move, possibly carrying other points, so the counts do not add up to `dof`. Is that what Draft's UI wants, or should it be per independent freedom?
3. **Blame for coincident merges** is structural: when a merge late in document order contradicts earlier equations, an earlier equation is named instead of the merge. Fine for v1, or should point-point coincidents become equations (exact blame, a little slower)?
