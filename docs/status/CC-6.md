# CC-6 status: E7 parts with meaning

Branch `claude/cc-6-parts-meaning`, stacked on CC-5 (`claude/cc-5-snap-slide`, draft PR #68, at 140206578), which is stacked on CC-4 (`claude/cc-4-clamshell`, draft PR #67). It contains every CC-4 and CC-5 commit, so merge #67 and #68 first or review only the E7 commit. CX-3 (IDF reader) is on main and not needed by this work.

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| A component library extension (USB-C, micro-USB, JST-PH, barrel jack, tactile switches, LEDs, coin cells, LiPo pouches) | MET | `forge/examples/ext/component-library` (13 entries, all marked typical with the kind of source in words). `forge/test_parts_meaning.mjs`: "library: the package installs as a plugin, carries all eight kinds of part ...", "library: every entry makes a sane requirement in words ...", "library: a bad entry refuses the install; install and remove ..." |
| Button cap with travel | MET | "by model (sleeve) ...", "by model (clamshell) ...", "by rules (sleeve, clamshell, snap, slide) ..." pass the rows "presses the switch through its T mm travel" and "free in its hole and held captive"; "break (features): too little proud fails travel ...", "break (features): no flange fails "held captive", no clearance fails "free" ..." |
| Light pipe | MET | the same good runs pass "light pipe over LED1: from the LED to the outer face, free in its hole"; "break (features): ... a far light pipe fails ..." |
| Engraved or embossed text | MET | the good runs pass "prints" and "flat on the face with 0.6 mm of wall behind it" (engraved by the rules and the model; embossed in the verify pass); "break (features): ... thin strokes fail "prints"", "... text off the face fails "flat"" |
| Tagging a part as USB-C produces a requirement the checker verifies (opening size, plug clearance) | MET | rows "USB-C receptacle J1: opening passes the plug (12.35 x 6.5 mm + 0.3 mm)" and "... plug path clear for 12 mm" pass on the good case; "break (USB-C): an opening out of line fails "opening passes the plug"; a block outside fails "plug path clear"" |
| "Add a button over SW1" works by rules | MET | "by rules (sleeve / clamshell / snap / slide): tag J1 as USB-C, add a button over SW1, label this port USB, light pipe for LED1: valid with passing checks" (the phrase gives exactly `{ op: add_button, part: SW1 }`) |
| "Label this port USB" works by rules | MET | the same four tests (the phrase gives `{ op: add_text, text: USB, port: J1 }`) |
| Both work by model | MET, with the limit below | "by model: the system prompt names the E7 ops and the AI sees the library"; "by model (sleeve)" and "by model (clamshell)": the ops the prompt describes, applied as a model reply (actor ai), validate, build and pass every E7 row. No real model was called (none in the sandbox), so this proves the op path and the prompt text, not that a given model emits those ops. |

**Verify role.** No subagent tool was available, so I did a separate pass myself from the Done list only, with a different board (USB-C on the short front edge, two switches, an SMD LED) and words the tests do not use ("make an enclosure for this board", "mark USB1 as a USB-C port", "make a two-part case with screws"). Sleeve and clamshell: the USB-C rows passed, "add a button over SW1" and "label this port USB" gave ops that built with every check passing and "solid bodies are valid" last; model-style ops with extra fields (`d: 6, proud: 1.2`; an embossed "pwr" on the top) passed; shifting the opening 2 mm failed both USB-C rows. It found two wording faults (a passing "prints" row read like a failure; the sleeve row said "1 clear"), and the reply said a lid's button goes in "before the board"; all three are fixed.

**Existing architectures unchanged.** Before any edit I dumped log, features (ids aside), pcb, scorecard, metrics and the rules reply for the 9 synthetic boards on sleeve, clamshell, snap and slide (36 runs), and again after the last edit: identical, 36 of 36 passing. `node tools/benchmark/run.mjs --no-real --architecture sleeve|clamshell|snap|slide`: 9/9 PASS each.

## What was built
- `forge/examples/ext/component-library/`: the library package (manifest and an empty `main.js`; plugin tier, `doc.ops` only). It ships with Forge (packed by `build.mjs`), installs in the background from the app's own files once an enclosure exists, and is listed as a sample in Settings > Extensions.
- `forge/src/part-types.js`: the library registry (validated at install; a bad entry refuses the install), tags (`set_part_type`, copied into `pcb.partTypes`, lock-checked), the plug geometry, openings grown to the plug overmould plus clearance, the room an internal plug or a pouch needs, and type guesses from name and size (always said).
- `forge/src/meaning-fields.js`, `meaning-types.js`: the `button_cap`, `light_pipe` and `text` feature types and the ops `add_button`, `add_light_pipe`, `add_text`; spots for text clear of openings, vents and holes; `meaningPrompt()` for the system prompt.
- `forge/src/stroke-font.js`: a single-stroke font drawn here (A to Z, 0 to 9, - + . / : _), no font file and no dependency.
- `forge/src/occt/meaning-build.js`: the geometry (cap through the wall with a flange hanging under a lid or in a pocket in a solid wall, at least 0.8 mm of wall left; light pipe with a collar; text cut or fused on a flat face) and the check rows, spliced before "solid bodies are valid".
- `forge/src/meaning-words.js`: the rules ("tag/mark J1 as USB-C", "add a button over SW1", "light pipe for LED1", "label this port USB", "engrave|emboss X on the top|lid|front|..."); also read when a part is pointed at.
- Objects pane (`forge/src/pcb-ui.js`): a type select per part when a library is installed, with the requirement behind its i tip.
- Wiring: `model.js` (ops, types, `part_library` for the AI), `ai.js` (op text), `session.js` (build and rows; the cavity uses the tagged room), `assembly-design.js` and `port-ops.js` (openings and frame), `port-edges.js` (an internal connector gets no opening), `ext/registry.js` (install and remove), `ext/api-spec.js` and `docs/EXTENSION_API.md` (library entry format), `local-prompt.js` and `local-focus.js` (rules).

## Architectures
All four. Sleeve: through the Shell's top. Clamshell, snap and slide: through the lid (Cap). Tested by rules on all four and by model on sleeve and clamshell. Sleeve adds "the board slides in under the button caps and light pipes"; slide adds "the lid slides in with its button caps and light pipes clear of the parts".

## Break findings (each is now a test)
- `add_light_pipe` and `add_button` ignored `gap`, `flange` and the other optional fields, so a broken pipe or a flangeless cap built as the default and passed. They are now read and range-checked.
- A light pipe starting far above the LED grew its collar into the wall and reported "inside the Shell" instead of the real fault. The collar is left off when the rod starts above its pocket, and the gap is reported first.
- A cap with no clearance round its stem passed "free in its hole" (touching surfaces have no overlap volume). New limit, a tightening: at least 0.1 mm round a cap's stem and 0.02 mm round a pipe.
- An internal JST plug and a pouch's swell were only made by the envelope at the next design, so the cavity still covered them and the rows failed. The build now uses the tagged room for the cavity (no change when nothing is tagged: the dumps are identical).

## Tests
- `forge/test_parts_meaning.mjs`: 22 tests, 22 pass (real kernel; about 80 s). Added to `npm test`.
- `forge/test_ui_parts_meaning.mjs`: Playwright smoke on a phone viewport (design by prompt, library installed, tag USB-C and label the port by rules, no requests off the origin). It SKIPS here (no browser in the sandbox); it is in the `npm test` chain and `npm run test:parts-meaning-ui` like the other UI tests.
- Full `cd forge && npm test`: exit 0. `test_kernel.mjs` passed; the main `node --test` run had 841 tests, 830 pass, 0 fail, 11 skipped (no Playwright, no gmsh in the sandbox, as before); the later node suites passed 11/11, 4/4, 13/13, 11/11 and 12/12; the 38 Playwright UI scripts, the new one included, printed SKIP (no browser here).

## Deviations
- Files outside `forge/src` and `forge/examples/ext`: `forge/build.mjs` (packs the library), `forge/package.json` (tests), `forge/tools/gen-extension-api.mjs` and `docs/EXTENSION_API.md` (the library entry format, generated), and the two test files.
- `forge/src/main.js`: installs the library in the background once an enclosure exists (same pattern as the heat package's prewarm; same origin, no consent dialog, nothing in the project changes).
- `src/tools.js` is unchanged: there is no Text tool in the creation menu. Text, buttons and pipes are added by the prompt, the model or the ops; the Inspector edits them.

## Not done
- A flexure (living-hinge) button style; only the floating, flange-captive cap.
- A pin-hole feature: the switch row accepts a pin hole that is already there but there is no op to make one.
- Text on curved faces: the flat row fails them honestly.
- The private real-board benchmark was not run.

## Open points (owner decisions)
- The library values are typical values recalled from public specifications and datasheet conventions (USB-C plug overmould 12.35 x 6.5 mm, tactile switch travel 0.25 mm, CR2032 20 x 3.2 mm, pouch swell 10 %), marked `typical` with the kind of source, no URL. Confirm or replace them with values from the parts you use.
- The library installs without a prompt like the built-in analyses. Say if it should instead wait for a tap.
