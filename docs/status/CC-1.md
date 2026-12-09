# CC-1 status: T1 no silent invalid solids

Branch `claude/awesome-rubin-w97sxz`. Draft PR: not ready to merge (see "Open").

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| Validate after every B-rep feature; an invalid result fails the feature with a plain message | MET | `guardValid` and `plainError` in `forge/src/occt/session.js`; `test_modelling.mjs` "T1: fillet radius 2.5 and 3 ..." and "T1: a failed feature rolls back every body it touched ..." |
| The scorecard's solid-body row reads validity | MET | `bodies` row in `check()`, `runChecks` in `forge/src/checks.js`, new last row "solid bodies are valid" in `forge/src/occt/checks.js`; "T1: the design-loop checker and the enclosure scorecard read validity too" |
| Fillet radius 2.5 and 3 on a 10 x 10 x 4 box fails cleanly | MET | "T1: fillet radius 2.5 and 3 on a 10 x 10 x 4 box fails cleanly and leaves the box" |
| Sweep along a bulge-arc path is valid or fails | MET (fails) | "T1: a sweep along a bulge-arc path ..." asserts the failure, because the kernel builds an invalid solid for this path |
| Hollow on a ruled loft is valid or fails | MET (valid) | "T1: hollow on a ruled loft is valid or fails", closed and open |
| Closed hollow on a filleted box works or gives a plain message, never raw kernel text | MET | "T1: closed hollow on a filleted box works ..."; works when the wall is below the rounding radius (inner offset closed with `makeSolid`), plain message otherwise |
| A project holding an invalid body fails its check | MET | "T1: a project holding an invalid body fails its check, and the solid-body row reads validity" |

## Changes beyond the plain reading of the row
- `hollow` accepts the native shell only when it is valid, else uses the offset method (the rules-planner case "round top edges, hollow open top" built an invalid solid before and builds a valid one now).
- `keep_from` results are validated and rolled back like other features.
- `test_occt.mjs`: scorecard row count 14 to 15 (the new validity row). Not a tolerance change.

## Test state
- `test_keep`, `test_modelling`, `test_occt`: 60 pass, 0 fail.
- Full `npm test`: **NOT GREEN.** `test_compact.mjs` board "thin board, no tall parts (30 x 18)" fails at the tightest level: the rear Cap is an invalid solid. This is a pre-existing silent invalid solid that the new check exposes.
  - Cause: the cap's default `edgeFillet` 0.8 mm is too large for that section (0.6 mm or smaller gives a valid cap).
  - Fix is in `forge/templates/pcb-enclosure/generate.js` (`buildCap`), outside the CC-1 row paths. Not made. Proposed: retry with a smaller fillet when the filleted plate is invalid.
  - Because that failure stops the chained `npm test`, the browser (`test_ui_*`) tests did not run on this branch.

## Open
- The template fix above, then rerun the full suite including the UI tests.
- The independent verify agent found one regression in my first commit (`keep_from` returned early); fixed in 89751cc7 and covered by `test_keep.mjs`.
- Not done: validating the enclosure shell and cap as a feature (the scorecard row and the `bodies` check flag them after the fact instead).
