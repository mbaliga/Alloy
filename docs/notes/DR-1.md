# DR-1 design note: 2D constraint solver

**Draft by Claude for the owner's review; not yet approved.** Written for build session CX-7. Read from `origin/main` at `71a44ad6`.

## Decisions

1. **Package `packages/solver2d/`**, named `@alloy/solver2d`: plain ES modules, **zero dependencies**, no DOM, synchronous. It runs unchanged in Node, a worker or the main thread. The host decides where; the package has no worker of its own.
2. **Written in-house in JavaScript.** No WASM solver (see "Alternatives").
3. **Model:** points, lines, circles and arcs over one flat array of numbers; constraints are residual functions with hand-written gradients.
4. **Method:** split the sketch into independent components, then damped Gauss-Newton with a **weighted least-change step** per component. Hard constraints are met exactly; of all ways to meet them, the solver takes the one that moves the geometry least.
5. **Diagnosis by numeric rank, in document order.** A constraint that adds nothing new is *redundant*; one that cannot be met with those before it is a *conflict*. The constraint added later is the one named.
6. **Drag is the same step with weights:** the dragged point starts at the cursor and is made expensive to move; everything else yields.
7. **The solver never picks a branch.** Signs (which side, inside or outside, which way round) are stored on the constraint when it is made, and each solve starts from the current geometry.
8. **A failed solve changes nothing.** The caller gets the last good positions and a report.

## What exists today

- `packages/` holds only licence files (`core`, `kernel`, `tokens`, `conformance/step`); `draft/` holds only `LICENSE`. There is no root `package.json` and no workspace.
- Forge sketches (`forge/src/modelling-types.js`, type `sketch`) are fixed shapes or a table of points with bulge arcs. There are no constraints anywhere in `forge/src`; `docs/FORGE_ROADMAP.md` lists "sketch constraints and dimensions" as open.
- `docs/DRAFT_SPEC.md` asks for a solver in a worker that flags over-constrained items and never silently breaks them, with dimensions driven by Forge's expressions.

## Sketch format (v1, JSON, the same in Draft and Forge)

```json
{ "v": 1,
  "points":   { "p1": { "x": 0, "y": 0, "fixed": true }, "p2": { "x": 40, "y": 0 } },
  "entities": { "l1": { "type": "line", "p1": "p1", "p2": "p2" },
                "c1": { "type": "circle", "c": "p3", "r": 5 },
                "a1": { "type": "arc", "c": "p4", "p1": "p5", "p2": "p6" } },
  "constraints": [ { "id": "k1", "type": "distance", "refs": ["p1", "p2"], "value": 40 } ] }
```

Millimetres and degrees. Ids are strings. An arc runs counter-clockwise from `p1` to `p2`; its two radii are held equal by a built-in rule that counts toward the degrees of freedom and is never reported as a user constraint. The order of `constraints` is meaningful (decision 5). `value` is a number: expressions and parameters are resolved by the host before the solver sees them. Unknown types are a validation error, never ignored. Splines and ellipses stay outside the solver; a host may pin their control points to solver points.

**Constraints in v1:** the ten in the Done list, plus `fixed`.

| Type | Refs | Notes |
|---|---|---|
| `coincident` | point + point, line, circle or arc | Point-point is done by merging the two points, not by an equation. Concentric is this, on two centres |
| `parallel`, `perpendicular`, `equal` | two lines (`equal` also two circles or arcs) | |
| `horizontal`, `vertical` | a line or two points | |
| `tangent` | line + circle or arc; two circles or arcs | Carries a stored sign |
| `distance` | two points; point + line | Optional `axis: "x" or "y"`; point-line carries a stored side |
| `angle` | two lines | Signed, counter-clockwise from the first |
| `radius` | circle or arc | Optional `diameter: true` |

Residuals use only arithmetic and square roots of the unknowns (the sine and cosine of a given angle are constants), so results do not depend on an engine's trig. Direction residuals are divided by the line lengths and multiplied by the sketch size, so every residual is in millimetres.

## Numeric method

1. **Compile.** Validate; merge coincident points (union-find); drop fixed values from the unknowns; build the graph of unknowns and equations; split it into connected components. Untouched geometry is never visited.
2. **Step.** For a component with residuals `r` and Jacobian `J` (sparse rows, at most 8 entries each), solve `A y = r` with `A = J W^-1 J^T`, then move by `-W^-1 J^T y`. `W` is the diagonal of weights: 1 normally, 10^4 for a dragged point. `A` is dense, one row per equation.
3. **Factor in document order.** Cholesky on `A`, taking equations in the order they were written. A pivot under 10^-10 of the largest means that equation depends on earlier ones: skip it and remember which earlier equations it leans on. This one pass gives the step, the rank and the blame.
4. **Safeguards.** Halve the step while the residual does not fall. Cap any one step at a quarter of the sketch's size, so the geometry cannot jump to a mirror solution. Converged when the largest residual is under 10^-9 of the sketch size. At most 50 iterations for a solve, 8 for a drag frame.
5. **Degenerate input** (a zero-length line in a direction constraint, a zero radius) is reported with its entity, never divided by.

## Reporting

`solve()`, `drag()` and `analyse()` return the same object:

```js
{ ok,            // every constraint met within tolerance
  dof,           // unknowns minus rank; 0 = fully constrained
  free:      [{ point, dof: 1 | 2 }, { entity, param: 'r' }],
  redundant: [constraintId],                    // skipped, and already satisfied
  conflicts: [{ constraint, against: [constraintId], entities: [id] }],
  degenerate: [{ constraint, entity }],
  iterations, residual }
```

- **Under-constrained:** `dof > 0`. `free` lists the points and radii that can still move, found by projecting each unknown onto the null space of `J`.
- **Over-constrained:** a skipped equation whose residual is zero at the end is `redundant`. One whose residual is not zero is a `conflict`: `against` is the earlier constraints it leans on, `entities` is everything those constraints touch.
- Rank is measured at the current geometry. A degenerate pose (three points that happen to be in line) can read as one freedom too many or too few; the corpus holds such cases with the expected answer.

Counting equations on a graph (structural analysis) was considered and not used as the judge: it misses geometric redundancy, such as a third parallel or the third angle of a triangle.

## Drag

`dragStart(pointId)`, `drag([x, y])` per pointer move, `dragEnd()`. Each frame starts from the previous frame's result, moves the dragged point to the cursor, and runs the step with its weight raised. Constraints hold at every frame; the point stays at or near the cursor where they allow it; a fully constrained point stays put. If a frame does not converge, the previous frame is returned with `ok: false` and nothing jumps. Dragging a fixed point is refused.

## API

```js
import { createSolver, validateSketch, captureSigns } from '@alloy/solver2d';
const s = createSolver(sketch);      // throws with ids on invalid input
s.solve();  s.analyse();  s.setValue(constraintId, number);
s.dragStart(id);  s.drag([x, y]);  s.dragEnd();
s.positions();                       // { points: { id: [x, y] }, radii: { id: r } }
s.apply(sketch);                     // a new sketch with solved numbers; the input is untouched
```

`captureSigns(sketch)` fills the stored signs from the geometry as drawn; hosts call it when a constraint is created. Same input, same output, to the last bit on one engine: no randomness, no clocks, fixed orders.

## Budgets

- A drag frame on a component of 200 equations: under 4 ms in Node on CI, as a stand-in for 16 ms on a mid-range phone. The phone number is not measured here; DR-2 must measure it on a device.
- A cold solve of 2,000 equations spread over components: under 100 ms in Node.
- Source under 60 KB unminified. No dependency of any size.
- If a single component beyond about 300 equations turns out to matter, a sparse factorisation is the next step. Do not build it now.

## Alternatives considered

| Option | Why not |
|---|---|
| planegcs (FreeCAD's solver, as WASM) | LGPL-2.1-or-later as I recall it; **not checked for this note, confirm before any reuse**. It would put a second copyleft component, after Open CASCADE, at the centre of a product sold under the Alloy Paid Commercial Licence. It also boots asynchronously, and its diagnostics would have to be mapped back to our entities. Size not measured |
| SolveSpace `slvs` | GPL-3.0-or-later as I recall it (same caveat). Not compatible with the paid licence |
| Graph-constructive solving (rigid clusters) | Fast and explainable, but covers fewer cases and is far more code. Possible later, behind the same API |

## Test corpus

`packages/solver2d/corpus/*.json`, each `{ name, sketch, expect }`, run by `node --test`. At least 40 cases:

- each constraint type alone, in every ref combination;
- whole shapes: rectangle, slot, rounded rectangle (tangent arcs), 3-4-5 triangle, bolt circle;
- under-constrained: expected `dof` and `free`;
- redundant and conflicting: expected constraint ids and entities (a rectangle dimensioned twice; a triangle with sides 1, 1, 5);
- degenerate inputs;
- branch stability: a large dimension change keeps handedness and tangent side;
- drag scripts: a path of cursor points, constraints checked at every frame, a fixed point stays, no flip;
- determinism: two runs give identical JSON; perturb a solved sketch by up to 5 % (seeded, in the test only) and it returns to a valid solution on the same branch;
- the two performance budgets.

Tests are written from the Done list. Add `packages/solver2d/LICENSE`, list it in `.github/workflows/check-licences.py`, and add a CI job.

## Out of scope

Symmetric, midpoint and collinear constraints (the registry is open; DR-2 adds them). Splines and ellipses. Inequalities. Expressions and parameters. Inferring constraints while drawing. Any UI or worker wrapper. Forge integration (DR-3, CC-14). Sparse factorisation.

## Open questions for the owner

1. **Licence route.** This note chooses an in-house solver so that nothing copyleft enters Draft. If you would rather ship planegcs as a separately loaded LGPL component, the way Open CASCADE is today, say so before CX-7 starts: it changes the whole session.
2. **Licence of the package.** Default: Alloy Paid Commercial, like `packages/core`. `docs/BUILD_PLAN.md` says `packages/tokens` becomes MIT; should the solver follow it or stay paid?
3. **Scope.** `docs/DRAFT_SPEC.md` also lists symmetric among the constraints; DR-1's Done list does not. This note leaves it to DR-2. Move it into CX-7?
