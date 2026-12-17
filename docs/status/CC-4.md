# CC-4 status: E3 clamshell architecture

Branch `claude/cc-4-clamshell`, from `main` at 71a44ad6. Draft PR.

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| "two-part case with screws" by prompt passes the exact scorecard on every benchmark board that has mounting holes | MET | `forge/test_clamshell.mjs` "E3 done: ..." builds all 9 synthetic boards from the prompt on the real kernel; `node tools/benchmark/run.mjs --no-real --architecture clamshell` 9/9 PASS (S01, S02, S03, S05, S06, S07 on their mounting holes) |
| Boards without mounting holes get edge clamps, and the reply says so | MET | same test (S04, S08, S09 pass on edge clamps and the reply says "This board has no mounting holes, so it gets edge clamps"); "rules: the reply says edge clamps exactly for the boards without mounting holes ..." |
| New checks: boss wall, screw engagement, lip clearance | MET | rows "boss wall around every screw pilot", "screw engagement", "lip clearance between the halves" in `forge/src/occt/clamshell-checks.js`; break tests "break: thin boss, too-short screw, zero lip clearance, too-low top, a vent through a boss, an emptied lid ..." each fail the right row |
| A new `architecture` field on the enclosure; the sleeve stays the default | MET | "architecture: a new field on the enclosure, sleeve by default ..."; "the sleeve is unchanged ..."; sleeve benchmark 9/9 PASS; a dump of log, features, pcb, scorecard and metrics for all 9 boards is byte-identical to `main` |

Verify role: no subagent tool was available to this session, so I did a separate pass myself from the Done list only, through public entry points (`localPlan` + `applyOps` + build + check), on all 9 boards. It also confirmed a locked enclosure refuses both `update_feature architecture` and `design_enclosure` from the AI. All passed.

## What was built
- `forge/templates/pcb-enclosure/clamshell.js`: the planner (pure numbers) and the generator. The parting plane is the board's top face. The base keeps the lip, and the lid carries the groove, with a 1.5 mm lip and a 0.2 mm gap. Holes mode puts a counterbored plinth and standoff in the base, a boss with a pilot in the lid, and pan-head screws up from below. Their length is chosen from stock lengths so engagement is at least 2 d, and the top is raised when it has to be. With fewer than 2 usable holes it uses edge clamps: a corner fence and pad in each half, plus case screws in end margins that lengthen the case.
- `forge/src/occt/clamshell-checks.js`: the three Done-list rows plus "board held in the clamshell" and "two halves, one solid each". They are measured on the final printed bodies, after vents and other cuts.
- `forge/src/clamshell-design.js`: reads mounting holes from the asset or the IDF drill table, sizes the case, and fits vents clear of screws and clamps.
- Wiring: the `architecture` field (`model.js`); `design_enclosure` option (`assembly-design.js`); build dispatch and lid body (`session.js`); scorecard rows inserted before the last row (`checks.js`); AI tool text (`ai.js`); rules words "two-part / clamshell / split case / halves / screwed together", and "one-piece / sleeve" to go back (`local-prompt.js`); `--architecture sleeve|clamshell` in `tools/benchmark/run.mjs`.
- Test data: mounting holes added to six synthetic benchmark boards in `forge/tools/synth-boards.mjs` (`HOLES`). S04, S08 and S09 have none on purpose. The sleeve ignores them.

## Deviations from the design
- The clamshell forces the normal size level (no compact) and a 1.6 mm minimum wall, and says so in the log. A thinner wall has no room for the lip and groove; below 1.6 the feature fails with that reason.
- The lip-to-groove gap measures 0.16 mm on the slanted end stations, not 0.2, because the station inset is not a true normal offset there. The check requires at least 0.1 mm, measured exactly.
- Two extra rows beyond the three asked for: "board held" and "two halves, one solid each". "solid bodies are valid" stays last; `OVERLAP_TOL` is unchanged.
- The dispatch is in `session.js`, not `generate.js`. The only change to `generate.js` is exporting `cellPrism`.
- A hole is not used when a part sits over it, when it is too small for an M2, or when its boss would break out of the case. Each case is reported.
- The lid's groove stops at bosses and clamp pads, so a boss near the wall keeps its full section. A break test (M3 holes 1 mm from the corners) found this.

## Not done
- No joints are recorded for the screws (`templateJoints`), so A6 does not see the clamshell screws yet.
- The private real-board benchmark cannot carry mounting holes from here, so it runs only as the sleeve.
- Bed fit still checks the assembled envelope, not each half.

## Open points
- S09 (connector on the rear edge, no holes): the opening takes the rear margin, so the rear has no case screw and the lip alone holds that end. The log, the warnings and the reply say so. Owner call: accept this, or widen the margin.
- The clamshell lid is the `Cap` body. `cap` and `fastener` settings still show; `fastener` sets the case screws in clamps mode, and in holes mode the size comes from the holes.
- Expect conflicts with PR #63 in `forge/src/occt/session.js`, `forge/src/occt/checks.js`, `forge/templates/pcb-enclosure/generate.js` (one `export`), `forge/src/assembly-design.js`, `forge/src/model.js`, `forge/src/ai.js`, `forge/src/local-prompt.js`, `forge/tools/benchmark/run.mjs` and `forge/package.json` (test list). Most of the logic is in the new files.
