# CC-8 status: E8 mounts and templates as extensions (roadmap F6)

Branch `claude/cc-8-mount-extensions`, stacked on CC-6 (`claude/cc-6-parts-meaning`, draft PR #69, at cc65b0d81), which sits on CC-5 (#68) and CC-4 (#67). None of the three is merged, so merge #67, #68 and #69 first or review only the E8 commit.

**Why E8 runs before E5.** The plan order puts CC-7 (E5) first. CC-7 is blocked: it waits on an owner design note and on CX-4 being merged. E8 does not use any E5 code, so CC-8 ran now. CC-7 is skipped, not done.

## Done list

Done when a template and a style pack install, change the loop's output measurably, and uninstall without breaking a saved project.

| Done item | State | Proof |
| --- | --- | --- |
| Rail-mount housing (DIN rail), shipped as an extension | MET | `forge/examples/ext/din-rail`. `forge/test_mounts.mjs`: "din-rail: on every architecture it fuses to the base as one valid solid ...", "din-rail: the clip spans the rail across the long side ..." |
| Wall mounts, shipped as an extension | MET | `forge/examples/ext/wall-mount` (round holes or keyholes, M3/M4/M5). "wall-mount: on every architecture ...", "wall-mount: keyholes hang on screw heads ..." |
| Desk mounts, shipped as an extension | MET | `forge/examples/ext/desk-stand` (level feet or a tilt). "desk-stand: on every architecture ...", "desk-stand: tilt raises the rear feet ..." |
| One style pack, shipped as an extension | MET | `forge/examples/ext/style-workshop` ("Workshop", data only). "style pack: Workshop changes the built shell, survives a redesign, and remove_style puts back exactly what was there" |
| A template and a style pack install | MET | "install: the four sample packages install ...", "install: a bad template or style pack refuses the whole install ..." |
| ... change the loop's output measurably | MET | "loop: the design loop with a scripted model that applies the clip and the pack ...": three more scorecard rows, more plastic (cm³), the clip and the pack in the exported project, the critic given the pack's rubric. The rules path and the benchmark judge too: each per-mount test asserts more volume, a bigger outer box, one more feature and more rows than the same design without it, and the board still passes `judge` with its architecture's required rows. |
| ... uninstall without breaking a saved project | MET | "REMOVAL: save, uninstall, reopen ...": the reopened project loads and builds valid (one solid), warns that "DIN rail clip" needs "DIN rail mount", shows an advisory "Needs" row, passes the built-in rows and keeps every field (the style stays: its values are in the document). Reinstalling gives the same volume and the clip's rows back. |

Each piece has ops (`apply_template`, `remove_template`, `apply_style`, `remove_style`), checks, AI text (system prompt lines and `project.templates`, both only when something is installed), and rules words ("DIN rail", "top-hat rail", "wall mount", "keyhole", "desk stand", "desk feet", "tilted 20 degrees", "workshop style"; "remove the DIN rail", "remove the style pack").

**Architectures.** All three mounts work on sleeve, clamshell, snap and slide (tested on all four). They go on the base body (the Shell); on the two-part cases nothing of a mount crosses the parting face.

**Verify role.** There is no subagent tool here, so I did a separate pass myself from the Done list only. I used other boards (S07 with rear connectors, S04 with connectors over the edges), words the tests do not use ("a one-piece case for this board", "a two-part case that screws together", "make a case with top and bottom halves", then "I want to mount this on a top-hat rail, and give it the workshop look"), and a fresh registry. In all three runs:
- the rules gave `apply_template` plus `apply_style`, and the case built as one valid solid with every row passing and "solid bodies are valid" last;
- the volume went up by about 3 cm³, three rows were added and the colour changed;
- after save, uninstall and reopen it built valid with the "Needs" row and the data kept;
- reinstalling gave the same volume back.

**Nothing installed, nothing changed.** Before any edit, I dumped these for the 9 synthetic boards on sleeve, clamshell, snap and slide (36 runs), and again after the last edit: the system prompt, the rules reply, log, features (ids aside), pcb, `projectForAI`, scorecard, metrics and bodies. The two dumps are byte-identical, and all 36 runs pass. `node tools/benchmark/run.mjs --no-real --architecture sleeve|clamshell|snap|slide` gives 9/9 PASS on each. Without a package recorded in a project, no package row is added. When a row is added, it goes before "solid bodies are valid", which stays last.

## What was built
- `forge/src/ext/templates.js`: the template and style pack registry, validated at install (a bad entry refuses the whole install). It also holds:
  - `enclosureFrame(P)`, the numbers a mount needs, taken from the document alone: outer box, flat bottom, straight side band, base top, material and allowable strain, and every opening it must leave clear (connector openings with room for the plug, vents and other cuts, and a clamshell's case screws with room for the screwdriver);
  - the four ops;
  - `reapplyStyle`;
  - the AI text and the rules reader `planTemplates`.
- Manifest: `contributes.templates[]` (`kind: "mount"`, featureType declared with `"frame": "enclosure"`, words, options, ai, architectures, quality, source in words) and `contributes.stylePacks[]` (set, radiusScale, color, rubric). Documented in `docs/EXTENSION_API.md` (regenerated, "Templates and style packs").
- Resolver: a frame feature type's `expand(values)` gets `values.frame`. Checks get `input.frame`, and the bodies carry `solids`.
- Four packages, all under the Alloy Paid Commercial Licence, packed by `build.mjs` and listed under Settings > Extensions > sample:
  - **DIN rail clip** (TH35-7.5, EN 60715 typical values):
    - a fixed hook, and a snap latch (an arm checked for strain against the material) or a second hook to slide it on;
    - windows over bottom vents;
    - a hole through the clip for each clamshell case screw;
    - the latch is tried on both sides and from both ends to keep clear of the screws.
  - **Wall mount ears**:
    - four ears flush with the bottom, placed clear of the side ports;
    - a strip of extra wall above each ear where there is room;
    - round holes, or keyholes with a head pocket;
    - typical ISO 273 / ISO 7045 sizes.
  - **Desk feet**: four feet, moved inward until clear of openings and screws; level, or tilted (rear feet taller); a stability estimate and a check that the bottom vents still get air.
  - **Workshop style pack**: cell texture (density 1.4, 0.6 mm deep, 1.4 mm lands), corner radii x0.6, safety orange, and a critic rubric.
- Wiring:
  - `model.js` (ops, `frame` on package types, `project.templates` for the AI);
  - `registry.js` (validate, register and unregister);
  - `manifest.js` (schema);
  - `resolve.js` (frame, solids, row order);
  - `vents.js` (`cutBoxes`);
  - `assembly-design.js` (a redesign keeps the pack's corners);
  - `local-prompt.js` (template words first, then the rest as before);
  - `ai.js` (prompt lines);
  - `ext/ui.js` (samples).

## Break findings (each is now a test)
- A keyhole ear taller than a clamshell's base reached into the lid's wall, and "lip clearance between the halves" failed. The part of an ear inside the wall now stops under the parting face.
- Desk feet at the corners sat under a clamshell's screw heads ("screw engagement: the counterbore is blocked"). The frame now lists the case screws with room for the screwdriver. Feet and ears avoid them, and the DIN clip gets a hole through.
- Ears whose strip of extra wall ran up past a low side port could not be placed. The strip is now added only where it is clear.
- A screw hole cut through the DIN latch arm split the base into two solids. The latch now goes in after the holes, so it is never cut. A latch that cannot keep clear of a screw fails "fused and clear" and says to use `latch: slide`.
- Sweeping all 9 boards x 4 architectures x 3 mounts (108 builds), the defaults fail honestly in 6 cases, and each row names the fix:
  - the snap latch on the S02 and S06 clamshells: `latch: slide` passes;
  - 8 mm feet on S02 clamshell and on S09 sleeve, clamshell and slide, whose bottoms are full of vents and screws: 4 or 5 mm feet pass.

  The other 102 pass everything.

## Tests
- `forge/test_mounts.mjs`: 18 tests, 18 pass (real kernel and real Worker host; about 4.5 min). Added to `npm test` and `npm run test:mounts`.
- `forge/test_ui_mounts.mjs`: Playwright smoke test on a phone viewport. It designs by prompt, installs the clip and the pack from the app's own files, asks "add a DIN rail clip, workshop style" by rules, removes the package and keeps building, with no requests off the origin. It SKIPS here (no browser). It is in the `npm test` chain and `npm run test:mounts-ui`.
- `test_ext.mjs` 30/30 and `test_parts_meaning.mjs` 22/22 pass. Full `npm test`: see the last section.

## Deviations
- Files outside `forge/src/ext` and `forge/examples/ext`: `forge/src/model.js`, `vents.js`, `assembly-design.js`, `local-prompt.js`, `ai.js` (wiring), `forge/build.mjs`, `forge/package.json`, `forge/tools/gen-extension-api.mjs`, `docs/EXTENSION_API.md` (generated) and the two test files. Nothing under `forge/src/loop/` was touched, and E8 did not need it.
- `apply_template` records the package in `P.extensions` when it is installed but not yet recorded, so a saved file says what it needs. It refuses when the person switched the package off in this project.

## Not done
- No Inspector form or button for templates; they are applied by the prompt, the model or the ops. The feature's fields can be edited in the Inspector like any package feature.
- The benchmark has no `--mount` option (CC-9 expects "rail mount"); the mounted runs are in `test_mounts.mjs`.
- No real model was called (none in the sandbox). The model path is proven by the prompt text, a scripted loop and the AI op validation, not by a real model choosing the ops.

## Open points (owner decisions)
- **Typical values.** The rail sizes (EN 60715 TH35-7.5: 35 mm, 1 mm flange, 27 mm hat) and the screw sizes (ISO 273 medium clearance; ISO 7045 / ISO 14583 pan heads) are typical values from memory of the standards. They are marked `typical`, with no link. Please confirm them or replace them with your drawings.
- **Estimates.** The latch strain, the stability margin (the outer box's centre, 15 % of the foot spacing) and the 3 mm of air for bottom vents are rules of thumb, labelled as estimates.
- **Print orientation.** On a clamshell, snap or slide base, the clip's hooks and the feet print as overhangs under the bottom face. No print-orientation row covers a mount yet.
- **Sleeve scorecard.** The sleeve's enclosure scorecard is computed on the generated shell. A mount's validity there is covered by "Produces a valid solid body" and its own "fused" row. "solid bodies are valid" is unchanged and stays last.
- **Recording the package.** Is it acceptable that `apply_template` records the package in the project, including when the AI applies it? See Deviations.
- **Critic rubric.** The style pack's rubric reaches the critic only through `project.templates` (the critic's instructions are unchanged).

## Conflict areas with other branches
`forge/src/model.js` (op switch, `projectForAI`), `forge/src/local-prompt.js` (`localPlan` is now a wrapper around the old body, `basePlan`), `forge/src/ai.js` (one prompt line), `forge/src/ext/{registry,resolve,manifest,api-spec}.js`, `forge/src/ext/ui.js` (SAMPLES), `forge/build.mjs` (sample list), `forge/package.json` (test chain) and `docs/EXTENSION_API.md` (regenerate after merging).

## Full test run
`cd forge && npm test` exits 0. `test_kernel.mjs` passes. The main `node --test` run has 859 tests: 848 pass, 0 fail, 11 skipped (10 need gmsh and 1 needs Playwright; none are in `test_mounts.mjs`). It includes `test_mounts.mjs` (18/18). The later suites (`test_shortcuts`, `test_gizmo`, `test_organic`, `test_organic_ops`, `test_hole_types`) all pass: 51 tests in total, 0 fail. Every `test_ui_*` script, including the new `test_ui_mounts.mjs`, prints SKIP here because the sandbox has no Playwright. They run in CI.
