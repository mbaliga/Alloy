# @alloy/solver2d

The 2D sketch constraint solver shared by Alloy Draft and Forge sketches. Milestone DR-1 in `docs/BUILD_PLAN.md`; the design is `docs/notes/DR-1.md`.

Plain ES modules, no dependencies, no DOM, synchronous. It runs unchanged in Node, a worker or the main thread; the host decides where. It makes no network calls and sends no telemetry.

## API

```js
import { createSolver, validateSketch, captureSigns } from '@alloy/solver2d';

const s = createSolver(sketch);      // throws with ids on invalid input (err.errors)
s.solve();                           // solve; moves geometry only when the report is ok
s.solve({ free: false });            // the same, without listing what can still move: much quicker on a large sketch
s.analyse();                         // the same solve and report; never moves anything
s.setValue('k1', 42);                // change a distance, angle or radius; then solve()
s.dragStart('p3'); s.drag([x, y]); s.dragEnd();
s.positions();                       // { points: { id: [x, y] }, radii: { id: r } }
s.apply(sketch);                     // a new sketch with the solved numbers; the input is untouched

validateSketch(sketch);              // { ok, errors: [{ id, message }] }; never throws
captureSigns(sketch);                // a copy with every missing stored sign filled from the drawing
```

The solver keeps its own copy of the sketch. Same input, same output, to the last bit on one engine: no randomness, no clocks, fixed orders.

## Sketch format v1

```json
{ "v": 1,
  "points":   { "p1": { "x": 0, "y": 0, "fixed": true }, "p2": { "x": 40, "y": 0 } },
  "entities": { "l1": { "type": "line", "p1": "p1", "p2": "p2" },
                "c1": { "type": "circle", "c": "p3", "r": 5 },
                "a1": { "type": "arc", "c": "p4", "p1": "p5", "p2": "p6" } },
  "constraints": [ { "id": "k1", "type": "distance", "refs": ["p1", "p2"], "value": 40 } ] }
```

Millimetres and degrees. Ids are strings; a point and an entity may not share one. An arc runs counter-clockwise from `p1` to `p2`; its two radii are held equal by a built-in rule that counts toward the degrees of freedom and is never reported as a user constraint. The order of `constraints` is meaningful: when constraints disagree, the later one is named. `value` is a number; expressions are resolved by the host. Unknown entity or constraint types are validation errors.

| Type | Refs | Notes |
|---|---|---|
| `coincident` | point + point, line, circle or arc (any order) | Point-point merges the two points. On a line: the infinite line. On an arc: the arc's circle, not only its span. Concentric is coincident on two centres |
| `parallel`, `perpendicular` | two lines | Parallel allows opposite directions |
| `equal` | two lines, or two circles or arcs | Lengths or radii |
| `horizontal`, `vertical` | a line, or two points | |
| `tangent` | line + circle or arc; two circles or arcs | Stored `sign`, see below |
| `distance` | two points; point + line (any order) | `value` 0 or more. Optional `axis: "x"` or `"y"` on two points. Point-line and axis distances carry a stored `sign` |
| `angle` | two lines | Signed, counter-clockwise from the first line to the second, lines taken in their `p1` to `p2` direction |
| `radius` | a circle or arc | Optional `diameter: true` |
| `fixed` | one or more points or entities | Holds them where they are when the solver is created (a circle: centre and radius) |

A point may also carry `"fixed": true`. That is the same as a `fixed` constraint, except that it has no id to name in a report.

### Stored signs

The solver never picks a branch. Each signed constraint carries `sign`, `1` or `-1`:

- `tangent`, line and circle or arc: which side of the line the centre is on, `1` on the left going from `p1` to `p2`.
- `tangent`, two circles or arcs: `1` touching outside, `-1` touching inside.
- `distance`, point and line: which side of the line the point is on, as above.
- `distance` with `axis`: the sign of the second point's coordinate minus the first's.

Hosts call `captureSigns` when a constraint is made. A sign that is missing when the solver is created is taken from the geometry at that moment (after coincident points are merged) and kept for the solver's life; `apply` writes it back.

## Report

`solve()`, `drag()` and `analyse()` return the same object:

```js
{ ok,            // every constraint met within tolerance, no conflict, nothing degenerate
  dof,           // unknowns minus rank; 0 = fully constrained
  free:      [{ point, dof: 1 | 2 }, { entity, param: 'r' }],
  redundant: [constraintId],
  conflicts: [{ constraint, against: [constraintId], entities: [id] }],
  degenerate: [{ constraint, entity }],
  iterations, residual }
```

- `free` lists, in document order, every point that can still move and how many directions it can move in (perhaps carrying other points with it), then each circle whose radius can still change. A point is listed under its own id even when merged with others. An arc's radius moves through its points, so it has no entry of its own. The point counts do not add up to `dof`.
- `redundant`: constraints that add nothing new and are already met, in document order. A repeated coincident, or a `fixed` on something already fixed, is redundant too.
- `conflicts`: constraints that cannot be met together with earlier ones. `against` is the earlier constraints the conflicting one leans on, including any `fixed` constraint and point-point `coincident` (merge) it depends on; a point's own `fixed: true` has no id and is not listed. `entities` is the ids the conflicting constraint and its `against` constraints name in their `refs`, in that order without repeats, plus any arc whose built-in rule is involved.
- `degenerate`: a zero-length line, a zero radius, or a `distance` or `radius` of 0 between two points or on a circle. The constraint is left out of the solve, never divided by. `constraint: null` is an arc's built-in rule (an arc whose end sits on its centre).
- `iterations`: the largest number of Gauss-Newton steps any one component took. `residual`: the largest residual, in millimetres, at the pose the solve reached, also when it failed.

A failed solve changes nothing: the solver keeps the last good positions for every component, and the report describes the attempt.

## Method

1. **Compile.** Validate; merge point-point coincidents (union-find, in document order; a merged point sits at the mean of its points, or where a fixed one is); fix what is fixed; lay out the unknowns (free points' x and y, free circle radii); build one scalar equation per remaining constraint, after one built-in equation per arc.
2. **Split** the equations into connected components over the unknowns.
3. **Step.** Damped Gauss-Newton with a weighted least-change step: with residuals `r` and Jacobian `J`, solve `(J W^-1 J^T) y = r` and move by `-W^-1 J^T y`. The step is halved while the sum of squared residuals does not fall, and capped at a quarter of the sketch size. At most 50 steps.
4. **Rank and blame.** A dense Cholesky of `J W^-1 J^T`, taking equations in document order, skips any equation whose pivot is under 10^-10 of the largest diagonal entry. Skipped and met: redundant. Skipped and not met: conflict, blamed on the earlier equations it is a combination of (coefficients over 10^-6 of the largest). The factorisation follows each row's envelope, so a sketch built in document order costs close to linear time.
5. **Not converged** (an impossible sketch with no exact dependency, such as a triangle with sides 1, 1 and 5): the solver searches, by halving, for the shortest prefix of equations in document order that cannot be met, names its last equation, and blames the earlier ones that equation leans on at the pose reached (coefficients over 10^-3 of the largest). One conflict is reported.

Residuals are in millimetres. Directions are normalised by line lengths and multiplied by the sketch size `S`, the larger of the points' bounding box, the largest circle diameter and the largest distance or radius value. Converged means every residual under `10^-9 S`. A length or radius under `10^-9 S` is degenerate. Only arithmetic and square roots of the unknowns are used; an angle's cosine and sine are constants, exact at multiples of 90 degrees.

### Choices the design note left open

- `horizontal` and `vertical` use the plain coordinate difference, so they never become degenerate.
- `angle` uses `S g(d)`, where `d` is the error angle and `g` is `sin d` while `cos d >= 0` and `±2 - sin d` beyond that. `g` rises over the whole range, so the solve cannot settle on the reversed direction.
- **Tangent at a shared end.** Where a line and an arc, or two arcs, share an endpoint (after merging), "distance from centre equals radius" has its maximum at the solution, which loses rank and converges slowly. There the endpoint form is used instead: the line is perpendicular to the radius at that end, or the two centres and the end are in line. The stored sign is then not needed. A line ending on a plain circle (by a coincident) and tangent to it still uses the distance form, with that weakness.
- `fixed` holds what it names at the merged position when the solver is created.
- `analyse()` runs the same solve as `solve()` and keeps nothing, so redundant and conflicting are judged after solving, not at an unsolved pose.
- `iterations` is the largest over components, since components are independent.
- A solve is all or nothing across components.

## Drag

`dragStart(pointId)`, `drag([x, y])` per pointer move, `dragEnd()`. Only points can be dragged; dragging a fixed point throws an error with `code: 'fixed'`. Each frame starts from the previous frame's result and makes up to three attempts, each of at most 8 steps, keeping the first that meets every constraint:

1. Hold the point exactly at the cursor: a predictor step linearised at the previous frame (the least-change move that takes the point to the cursor), then Gauss-Newton with the point held.
2. The note's weighted step: the point at the cursor, its weight raised to 10^4, everything else yields.
3. The predictor with the weight, then the weighted step from where it lands. This catches cursor jumps the constraints cannot follow, where step 2 can wander.

A point that can reach the cursor lands on it; one that cannot stops near it; a fully constrained point stays put. If no attempt converges, the previous frame is kept and the report says `ok: false`. A sketch that already has a conflict cannot be dragged.

## Known limits

- **Rank is measured at the current geometry.** A degenerate pose can read as a freedom too many or too few. A 3-4-5 triangle drawn with its three corners exactly in line cannot leave the line, and is reported as a conflict; drawn a hair off the line it solves. Both are in the corpus.
- Blame for a point-point coincident is structural: merges happen before the equations, so when a merge late in document order contradicts earlier equations, an earlier equation is named instead of the merge.
- Dense factorisation per component. A single component beyond a few hundred equations built out of document order would cost more; a sparse factorisation is the next step if that matters.

## Not supported

Symmetric, midpoint and collinear constraints (DR-2). Splines and ellipses (a host may pin their control points to solver points). Inequalities. Expressions and parameters (the host resolves them to numbers). Inferring constraints while drawing. A UI or worker wrapper. Forge integration (DR-3, CC-14).

## Tests

```sh
cd packages/solver2d && npm test
# or, from forge (they also run in forge's npm test):
cd forge && npm run test:solver2d
```

`corpus/` holds the sketches, each `{ name, sketch, expect, then? }`. `test/corpus.test.mjs` solves each one, compares the report and the expected positions, and checks every solved sketch with `test/check.mjs`, an independent measure written with plain geometry (atan2 for angles). `test/solver2d.test.mjs` covers validation, the API, drag, determinism, perturbation back to the same branch, and performance.

## Licence

The [Alloy Paid Commercial Licence](LICENSE), as for the other shared packages. See [LICENSING.md](../../LICENSING.md).
