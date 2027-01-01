# Alloy Forge roadmap

Goal for the client release: give the board (STEP) and a short brief, get several compact, good-looking, manufacturable enclosure variants in one or two prompts, each with a pass/fail scorecard, then refine and export.

Each milestone is one Claude Code session, one branch, one PR. "Done" means every acceptance item is true and tested.

**Status checked against main at `0933f1a8` by the Phase 1 close-out ([CC-9](status/CC-9.md)), from the status files in [`docs/status/`](status/), and brought up to `b83f0be7` (PRs #83 to #87 merged) before the close-out merged.** `[x]` built and tested. `[~]` partly built or verified with a stated gap. `[ ]` open. The browser smoke job runs point-and-improve, modelling, assembly and phone on every pull request (`forge.yml`, PR #59). The phone tests emulate viewports in Chrome. The other `test_ui_*` scripts skip in CI's headless job (no Playwright there), so a UI test not in the smoke job has run only where a session had a browser. `main` has no branch protection, so a red check does not block a merge by itself. "Not measured" means the acceptance measurement is still open.

## F0 · Monorepo and core extraction
**Status: package extraction pending (CORE-3, CC-11).** Forge owns the existing implementation under `forge/`, including the tool registry and CLI. Two new packages are on main outside Forge: `packages/mcp` (the MCP server, [CX-5](status/CX-5.md)) and `packages/solver2d` (the 2D constraint solver, [CX-7](status/CX-7.md)). `packages/core`, `packages/kernel` and a root npm workspace are pending. See the data-first plan in [Alloy family](ALLOY_FAMILY.md) (S1 to S5).

- Move shared code from `forge/src` into `packages/core` (expr, model/ops, ai, io) and `packages/kernel` (kernel interface + Manifold backend). Forge imports them; behaviour unchanged.
- Workspace build (npm workspaces), one `npm test` at the root running all packages.
- **Done:** Forge builds and passes its existing tests from the new layout; no UI change.

## F1 · B-rep kernel (Open CASCADE)
**Status: built for the enclosure path.** The original performance, interoperability and volume targets are still open.
- [x] OCCT backend (replicad + Open CASCADE wasm) selectable per document via `settings.kernel`, with Manifold as the base document default. Tests: `test_occt.mjs` and `test_ui_modelling.mjs`.
- [x] The browser loads OCCT in a Web Worker when a B-rep feature needs it. Tests: `test_ui_modelling.mjs` (switches kernels and builds in Chrome) and `test_offline.mjs` (worker fetch failure and recovery). The phone performance target below still needs measurement.
- [x] The two sets of curves say what they can do: the card for fast curves is off while a step needs exact ones and names the step, the step offers **Use exact curves**, and an imported mesh with gaps is drawn as a reference with **Close the gaps** (`test_step_words.mjs`, `test_kernel_tools.mjs`).
- [x] True B-rep STEP export. `test_occt.mjs` re-imports the exported analytic solids and checks their volume.
- [~] Classic features build on both kernels. `test_occt.mjs` checks the volume comparison at 3%. The original ±0.5% acceptance target still needs evidence.
- [~] User-facing fillet and chamfer selectors, hollow, loft, sweep, revolve and mirror are available (F8). Per-face shell thickness and draft on existing faces remain open. `test_modelling.mjs` covers feature builds and T1 rollback and plain failure messages. `test_keep.mjs` covers validity for kept-region cuts. The enclosure template's B-rep steps (all four styles, cap pocket and seat, seam, openings) now go through the same validity guard and fail the feature with a plain message (`test_t1_snapshot.mjs`, [CR-1](status/CR-1.md)). The scorecard also has "every body is one solid (no stray pieces)" before "solid bodies are valid" (`test_stray_solids.mjs`).
- [x] An imported STEP body keeps its B-rep on the OCCT kernel and can take a fillet: the `import` feature on a 20 × 20 × 10 STEP block takes r 1 and 2.5 vertical-edge fillets, valid, volume within 0.5 % of the closed form (`test_shapes.mjs`, [CC-7](status/CC-7.md)). An STL or OBJ on OCCT fails in plain words.
- [~] Real part shapes for the board (E5). With `pcb.partShapes: 'real'` (op `set_part_shapes`; box stays the default) the exact interference and wall rows measure each part's bound B-rep solid, and keep-outs follow a convex outline grown by the clearance (`test_shapes.mjs`). Open: the clamshell, snap-fit and slide-lid cavities keep boxes; outlines are convex; the preview read still tessellates through `occt-import-js` on the main thread; the 200-part import was timed in Node only (Chrome not measured); `test_ui_shapes.mjs` has not run in CI.

**Deferred or open (owner's list, plus what was not measured):**
- Shear, twist, taper, bend and scale, and mesh import, are not built on OCCT. They report a clear error and stay on Manifold.
- Tagged parts become axis-aligned boxes by default (real shapes are opt-in, above), and assemblies must be pre-oriented to the template frame.
- Sampled min-wall is off by default on OCCT (exact distances are used; a global min-wall is only reported when asked).
- The overhang share is approximate (from the tessellation).
- The cell style builds in about 20 s in Node (monolith and bullet about 3 s); in the browser the first build also pays the wasm download.
- Headless Chrome exercises the browser path, including emulated phone viewports. A physical mid-range phone run for the < 2 s, 1.5 mm-fillet target and the FreeCAD cylindrical/toroidal-face check are still open. The E9 timing page (below) measures the starter build on real devices; the owner's phone row is in (a high-end phone, starter build 2.37 s), the laptop row is still to come.

- Add an OCCT backend (opencascade.js or replicad) behind the kernel interface; Manifold stays for fast previews and mesh imports.
- New features: edge fillet and chamfer (by selector: "vertical edges of body X", "top outer edges"), draft angle, shell with per-face thickness, loft, sweep, revolve, mirror body.
- True B-rep STEP export (curved surfaces as surfaces, not facets); STEP import keeps B-rep when the OCCT backend is active.
- Kernel runs in a Web Worker; the UI never blocks.
- **Done:** a wizard enclosure with 1.5 mm fillets on all outer edges builds in < 2 s on a mid-range phone; exported STEP opens in FreeCAD with cylindrical/toroidal faces; existing features produce the same volumes (±0.5%).

## F2 · Design document v3 and the board
**Status: built for the enclosure job, with the gaps below.**
- [x] Document v3 with migration from v1 and v2 (`test_occt.mjs`), carrying a `pcb` block: keep-out components with clearance class, insert side, cradle, edge slot, wall rule and flags (sensitive, emitter, exposed contact, switch paddle), plus cutouts, supports and kept regions.
- [~] The schema is not the one written above. There is no `requirements` object and no `components` list of real imported parts; the `pcb` block stands in for them (part types in `pcb.partTypes`, part shapes in `pcb.partShapes`). A style pack is applied to the document by `apply_style` (F6) rather than referenced.
- [~] PCB import and solid tagging are available in Layers (`test_ui_assembly.mjs`). Tagged keep-outs feed the enclosure path (`test_occt.mjs`). Parts are tagged by type (`set_part_type`, a type select per part in Objects; `test_parts_meaning.mjs`), and mounting holes come from the board asset or the IDF drill table ([CC-4](status/CC-4.md)). Tagging individual faces remains open.
- [x] Component library extension format and the seeded library: `forge/examples/ext/component-library` (USB-C, micro-USB, JST-PH, barrel jack, tactile switches, LEDs, coin cells, LiPo pouches; 13 entries marked `typical`). `test_parts_meaning.mjs` ([CC-6](status/CC-6.md)). The values are typical, not measured; the owner has not confirmed them.
- [x] **Done criterion met:** tagging a part as USB-C produces the rows "opening passes the plug" and "plug path clear", which pass on a good opening and fail on a shifted one or a blocked path (`test_parts_meaning.mjs`, [CC-6](status/CC-6.md)).
- [x] IDF import (E6 part 1): an `.emn`/`.emp` pair becomes the same project a STEP import gives, with mounting holes and keep-outs marked (`test_idf.mjs`, `test_ui_idf.mjs`, [CX-3](status/CX-3.md)).
- [~] Board diff on re-import (E6 part 2): the ECAD op lists moved, changed, added and removed parts and marks the enclosure out of date (`src/ecad/idf-diff.test.mjs`), and the CLI's `--watch` uses it. In the browser, **Replace board file** on the assembly brings in a new revision (STEP, or an IDF pair) and keeps the tags and settings; the diff's words are in the reply ([CX-4](status/CX-4.md)).

- Schema v3 with migration from v2: `requirements` (exposed connectors, buttons, LEDs, keep-outs, min wall, process, target envelope), `components` (imported board + parts with real dimensions), `stylePack` reference.
- PCB import: assembled-board STEP; tag faces/regions as connector, button, LED, keep-out, mounting hole in the viewport.
- Component library extension format, seeded with common connectors (USB-C, JST-PH, barrel jack), tactile switches, coin cells, LiPo pouches.
- **Done:** importing a board STEP and tagging a USB-C port produces a requirement the checker can verify.

## F3 · Checks, rendering, scorecard
**Status: partly built (OCCT path).**
- [x] Deterministic checks in plain code (OCCT scorecard): interference of keep-outs with shell and cap (exact boolean volume), wall from each part to the outer skin (exact distance), emitter beam path, exposed contacts, switch travel, rear insertion sweep, build volume, plus volume, mass, envelope and overhang share. Reference checker scorecard shape and exact check cases are covered by `test_occt.mjs`. Solid validity is covered by `test_modelling.mjs` (T1).
- [x] Scorecard with hard checks and metrics and a separate critic score in the loop. Tests: `test_occt.mjs` and `test_loop.mjs`.
- [x] `test_occt.mjs` checks a blocked emitter, thin wall and interference in deliberately wrong fixtures. Its loop test fails a bad wall round and passes the corrected round.
- [x] Each architecture adds its own exact rows, inserted before "solid bodies are valid": clamshell boss wall, screw engagement, lip clearance, board held and two halves (`test_clamshell.mjs`, [CC-4](status/CC-4.md)); snap hooks engage, snap strain at assembly (estimate), slide rails, lid slides out and stops (`test_snap_slide.mjs`, [CC-5](status/CC-5.md)); USB-C opening and plug path, button travel and captive cap, light pipe, text prints and flat (`test_parts_meaning.mjs`, [CC-6](status/CC-6.md)); each mount's rows (`test_mounts.mjs`, [CC-8](status/CC-8.md)). Each has break tests that fail the right row.
- [~] Overhang is approximate (tessellation). The Manifold path has mesh estimates only (interference, a sampled min wall, build volume).
- [~] Fastener and boss rules exist for the clamshell's screws only (boss wall, screw engagement). A wall thickness map, bridging and min-feature checks and the moulding pack (draft, uniform wall, rib ratios; X-1) remain open. Bed fit checks the assembled envelope, not each half.
- [~] The registry and CLI render four headless SVG views for reports (`test_tools.mjs`, `test_cli.mjs`). The browser loop supplies rendered images to image-capable providers (`test_loop_images.mjs`). A shared worker render path for the critic and a style-pack rubric remain open.

- Deterministic check packs (plain code, no AI): interference with board and components, clearance, wall thickness map, port alignment and access, fastener and boss rules, 3D-print pack (overhang, min feature, bridging), moulding pack (draft, uniform wall, rib ratios).
- Headless rendering of standard views (iso, front, top, section) in a worker, for the critic and for reports.
- Scorecard per design: hard checks pass/fail, metrics (volume, envelope, mass), critic score.
- **Done:** a deliberately bad design (port blocked, 0.6 mm wall) fails the right checks with clear messages; fixing them turns the card green.

## F4 · Design loop
**Status: built on a vendored loop engine, with gaps.**
- [x] Loop runner (loop engine pinned at `7a6ea4b`): designer proposes typed ops, the kernel builds, checks run, an optional critic scores, a gateway routes; locks enforced; rounds, token, cost and wall-clock budgets; a human approval gate (approve or rework with a note); N variants in parallel, ranked, one applied as a single undo step. Tests: `test_loop.mjs` and the OCCT loop case in `test_occt.mjs` use a mocked model and the real kernel.
- [~] Variant list with scorecards and scores in the Loop pane (not a gallery of renders).
- [~] Loops page: the loop graph central on a dot grid, the model in a window with an outcome selector (previews results and variants without changing the project; rounds are summaries), a Canvas | List switch with a chronological activity list, and a Bloom glow (Settings). Tests: `test_loops_list.mjs` and `test_ui_loops_page.mjs`. A physical phone run is still open.
- [~] The shared registry and CLI are on main (PR #60), and the MCP server over the same registry (F5). The in-app agent uses the registry for `apply_ops` only; read, build, check, render and export in the app keep their own code ([CC-3](status/CC-3.md)). Tests: `test_tools.mjs` and `test_cli.mjs`.
- [~] The critic can receive build renders with supported models (`test_loop_images.mjs`). A style pack's rubric reaches the critic through `project.templates` (`test_mounts.mjs` "loop: ..."); the critic's instructions are unchanged and no render rubric with reference images exists.
- [ ] Per-role model selection (one model setting serves designer and critic).
- [ ] **Done criterion open:** three green variants from a tagged board and a one-line brief within the cap. The one real-model CLI run ([CR-1](status/CR-1.md)) asked for two variants on one synthetic board: 2 of 2 passed every hard check, 94,355 tokens, spend not priced. `test_loop.mjs` and `test_cli.mjs` cover scripted-model and rules workflows.

- Shared tool registry used by the in-app agent (and later MCP/CLI): read design, apply ops, build, check, render, export.
- Loop runner: designer proposes ops > kernel builds > checks run > critic judges renders against the style pack > revise. Stops when hard checks pass and the critic score clears the threshold, or at max rounds / spend cap. Fan-out of N variants in parallel.
- Human checkpoints: approve requirements, pick a variant, sign off before export.
- Variant gallery in the editor with scorecards; promote one to the main design.
- Per-role model selection and spend caps in settings.
- **Done:** from a tagged board and a one-line brief, 3 variants come back with all hard checks green within the cap; the run log shows each round's ops and check results.

## F5 · MCP server and CLI
**Status: CLI, `--watch` and the stdio MCP server shipped.** HTTP transport, MCP resources and a live model session are open.
- [x] `alloy-forge run` builds, checks and exports STEP, 3MF, scorecard and HTML for up to three variants without a browser. `test_cli.mjs` exercises the rules path on the B-rep kernel. Its model path is tested with an injected loop ([CC-3](status/CC-3.md)) and ran once against a real model ([CR-1](status/CR-1.md)).
- [x] `--watch` re-runs the loop when the board (or an IDF pair's library) is saved, and for IDF writes what moved to `summary.json` (`cli/watch.test.mjs`, [CX-4](status/CX-4.md)). A changed STEP board re-runs but gets no diff of what moved.
- [x] `packages/mcp`: the registry over stdio JSON-RPC, plus `read_ops_reference`, `new_project`, `open_project` and `save_project`. An MCP client builds, checks and exports an enclosure through it alone (`packages/mcp/test/mcp.test.mjs`, [CX-5](status/CX-5.md)). No model session has driven it; no HTTP transport, resources or prompts.

- `packages/mcp`: the tool registry over MCP (stdio; Streamable HTTP behind a token for self-hosting). Resources: design schema, style packs, check catalogue.
- CLI: `alloy-forge run --board board.step --brief brief.md --variants 3 --out out/`; and `--watch` to re-run when the board file changes (PCB revision loop), writing a diff report.
- **Done:** Claude Code can build, check and export an enclosure through the MCP server alone; changing the board STEP re-runs the loop and reports what moved.

## F6 · Extensions, style packs, templates
**Status: built (E8).** The X0 host, template and style-pack packages ship as extensions; the four enclosure architectures are built in.
- [x] Manifest validation, sandboxed worker, per-project controls and removal/reinstall of an extension-backed project are covered by `test_ext.mjs`. `test_ui_ext.mjs` exercises bundled installation, removal and rejection of corrupt files. URL installation is implemented.
- [x] Style pack format (`contributes.stylePacks[]`, documented in `docs/EXTENSION_API.md`) and one shipped pack, Workshop (`forge/examples/ext/style-workshop`). `test_mounts.mjs` "style pack: ..." ([CC-8](status/CC-8.md)).
- [~] Enclosure templates. The clamshell (with the screw-boss four-corner case as its mounting-hole mode), snap-fit two-part and slide lid are built-in architectures, not extensions ([CC-4](status/CC-4.md), [CC-5](status/CC-5.md)). The rail-mount housing ships as the DIN rail clip extension, with wall-mount ears and desk feet (`forge/examples/ext/din-rail`, `wall-mount`, `desk-stand`; `test_mounts.mjs`). There is no Inspector form for templates: they are applied by prompt, model or op.
- [x] **Done criterion met:** a template and a style pack install, change the loop's output measurably, and uninstall without breaking a saved project (`test_mounts.mjs` "install: ...", "loop: ...", "REMOVAL: ...", [CC-8](status/CC-8.md)). `test_ui_mounts.mjs` has not run in CI.
- [x] The DIN rail clip picks its latch by itself (`latch: auto`, the default): a snap latch where one is clear, slide-on where a case screw blocks every snap position, and the row says which and why. Desk feet pick their own size down to the package's 4 mm minimum. Every mount passes on every benchmark board and architecture ([CC-9a](status/CC-9a.md), PR #84).

- Full design in `docs/EXTENSIONS_SPEC.md`: one package system with two tiers (plugin, extension), host and API v1 (milestone X0), analysis framework (A0).
- Extension manifest (id, version, kinds, permissions), sandboxed host, install from a file or URL, enable/disable per project.
- Style pack format: proportions, radius scale, edge treatment, parting-line rules, surface patterns (vents, grip textures), colour/material presets, critic rubric with reference renders.
- Enclosure templates: clamshell, slide lid, snap-fit two-part, screw-boss four-corner, rail-mount housing (generic mounting interface).
- **Done:** a style pack and a template ship as extensions, change the loop's output measurably, and can be removed without breaking a saved project.

## A · Analysis track (after X0/A0, see `docs/EXTENSIONS_SPEC.md` §4)
**Status: A0 through A6e are on main.** The shipped manifests are under `forge/examples/ext/`. Analysis results retain their existing validity labels; only A2 returns `validated`, and only for its reference inputs. Passing closed-form fixtures and skipped external comparisons are recorded separately by `npm run test:analysis`.

| Milestone | Shipped and tested on main | Open evidence or scope |
| --- | --- | --- |
| A0 · Analysis framework | Materials, conditions, progress, result validity and scene overlays; analysis checks can feed the scorecard and loop. `test_analysis.mjs`. | Qualification belongs to each analysis package. |
| A1 · Thermal estimate | `xyz.mdhv.thermal-estimate` covers convection, conduction, vents and the temperature map. `test_thermal.mjs` and the `thermal-estimate.json` reference cases. | Results carry `estimate`. The A1/A2 handheld comparison now passes (4.4 % against 15 %, [A2-fix](status/A2-fix.md)). |
| A2 · Voxel core and thermal 3D | `xyz.mdhv.thermal-3d` covers voxelization and conduction through multiple materials, with board sub-layers for anisotropic boards. `test_voxel_core.mjs`, `test_thermal3d.mjs` and the `thermal-3d.json` reference cases (31 of 31 checks pass). Against a converged real-Elmer reference made in CI (`analysis-validation/reference/enclosure-elmer.json`, 104.65 °C) A2 reads 106.09 °C, 1.38 % against a 5 % tolerance. A run whose inputs match that case returns `validated` (owner decision, PR #82; [A2-ref](status/A2-ref.md)). | Every other input returns `estimate`. The reference sits about 0.3 % below an independent structured solve. |
| A3 · Structural | `xyz.mdhv.structural` covers the voxel elasticity solver, supports, loads, recovered stress (surface recovery and the hybrid voxelizer by default) and safety factor. `test_structural.mjs` and the `structural.json` reference cases; the default Kirsch case passes (3.84 % against 10 %). The CI job "A3 bracket against a fresh Elmer reference" passes: displacement 3.94 %, stiffness 3.79 % (5 %), peak stress 17.1 % (25 %) ([A3-fix](status/A3-fix.md)). | Results carry `estimate`: one result has one validity, and the spec has no per-metric validity. No bracket reference is committed, so the default harness skips `bracket-vs-elmer`. The conservative-voxelizer Kirsch case is a declared divergence. Modal and shock still use the conservative fill. |
| A4 · Alloy Runner | `runner/` and `xyz.mdhv.runner` are shipped. Real gmsh and the pinned real ElmerSolver run the thermal and structural reference cases in CI (`runner/test/elmer-real.test.mjs`, workflow "Runner with real Elmer"; [CX-8](status/CX-8.md)). Thermal jobs take PCB box parts, heat on parts and enclosed air ([CX-9](status/CX-9.md)), and opt-in second-order elements and thin-part refinement ([A2-ref](status/A2-ref.md)). | Elmer runs in CI only, not in the container or on the owner's machine. The runner's own `validated` needs an operator qualification file the repo does not ship. STEP input remains open. |
| A5 · Airflow | `xyz.mdhv.airflow` ships forced flow and CPU natural convection (experimental). `test_airflow.mjs` and the `airflow.json` reference cases cover cavity flow, the cylinder and the natural-convection cavity. Against a converged real-OpenFOAM reference made in CI (`enclosure-forced-vs-openfoam`, 0.966 L/s, [CX-10](status/CX-10.md), PR #83) Airflow reads 0.940 L/s, 2.6 % low against a 10 % tolerance, after the small-vent fix ([A5-fix](status/A5-fix.md), PR #87). A forced-flow run whose inputs match that case returns `validated` (owner decision, 20 Dec 2026). | Every other forced-flow input returns `estimate`; natural convection stays `experimental`. An explicit Normal forced run takes about 2 minutes. `chtMultiRegionFoam` and Forge submission of Runner flow jobs are open. |
| A6a · Joint, preload and creep | `xyz.mdhv.joint-creep` covers duty profiles, joint loads and located risk flags with typed fixes. `test_durability.mjs` and `durability-a6a.json`. | Shipped typical material data gives low confidence. No stock-project gate is claimed. |
| A6b · Fatigue, thermal cycling and humidity | `xyz.mdhv.fatigue` covers part mass, cycles, stress-life, damage and located advisory flags. `test_fatigue.mjs` and `durability-a6b.json`. | Bimetal-strip curvature and comparison with measured results remain open. Vibration and shock inputs come from A6c and A6d. |
| A6c · Modes and random vibration | `xyz.mdhv.modal` computes modal response and supplies vibration bands to fatigue. `test_modal.mjs` and `durability-a6c.json`. | Measured or independent solver comparison and real GPU speed are open. Mode shapes are static. Cradle stiffness classes, Q and PSD presets are placeholders. |
| A6d · Shock | `xyz.mdhv.shock` covers recoil/drop spectra and modal response and supplies peak acceleration to fatigue. `test_shock.mjs` and `durability-a6d.json`. | The pulse and rating presets remain assumptions. Strain-rate strength, drop damage accumulation and a measured comparison are open. |
| A6e · Risk register and loop | The register combines durability flags, priorities, history, a test plan, exports and loop input. `test_register.mjs`, `test_register_benchmark.mjs` and `test_ui_register.mjs`. | The benchmark detects regressions. Measured cross-solver validation and separately undoable history entries remain open. This browser script is outside the four-script CI smoke job. |

- **Done** per step: its validation cases pass within the stated tolerances, results carry an honest `validity`, and its checks join the scorecard and the design loop.

## F8 · Modelling tools
**Status: built with the gaps below.** Modelling features use the typed document ops, including validation, locks and undo. Tools are available in the Feature, Draw and Modify menus. They are described to the AI and available through the no-model rules planner. Shared profiles live in `src/profile.js`, with kernel implementations in `src/kernel-profile.js` and `src/occt/modify.js`. `src/body-ops.js` covers combine, mirror, pattern and align. Tests: `test_modelling.mjs`, `test_ui_modelling.mjs` and `test_ui_tools.mjs`.

Audit, before this milestone against the list a person expects (checked in the code on 2026-12-04):

| Tool | Before F8 | Now |
|---|---|---|
| 2D profile (sketch) | no | `sketch`: xy / xz / yz or a body face; rect, rounded rect, circle, ellipse, polygon, slot, points (lines and bulge arcs), spline; point table in the Inspector. Mesh and B-rep. |
| Extrude (taper, symmetric, through, add / cut) | no (box, cylinder only) | `extrude`. Taper is exact for circles, rectangles, regular polygons; a scale of the far end for other shapes. Mesh and B-rep. |
| Revolve | no | `revolve` (axis u or v, offset, angle). Mesh and B-rep. |
| Sweep | no | `sweep` (closed profile along an open sketch). B-rep is exact; the mesh kernel does not widen the profile at a bend (volume a few percent low, measured in `test_modelling.mjs`). |
| Loft | OCCT helper only (ruled, enclosure stations) | `loft` through 2+ sketches, ruled or smooth. Mesh (Catmull-Rom through resampled rings) and B-rep (different edge structures fall back to resampled polygons, with a warning). |
| Fillet, chamfer | OCCT helper `edgeTreat` (enclosure only), box `radius` | `fillet`: all / vertical / top / bottom / face / point-nearest edges, fillet or chamfer. B-rep only: the mesh kernel refuses with a reason. No variable radius. |
| Shell / hollow | OCCT helper (enclosure only), `shell_box` | `hollow` (wall, open face or closed cavity). B-rep only. A wall as thick as a rounding radius is refused. |
| Offset | no | `offset_body` (grow / shrink a body). B-rep only. Offset of a single face: not built. |
| Draft | no | Only as the taper of `extrude`. Draft of faces of an existing body: not built. |
| Mirror | `mirror` field (planes through the origin) | `mirror_body`: any plane position, join or new body. Both kernels. |
| Pattern | `pat` linear and polar | adds `grid` to the feature field and `pattern_body` (linear / polar / grid) for whole bodies. Path pattern: not built. |
| Boolean tool | features with op add / cut / intersect | `combine` (union / subtract / intersect, two bodies from pickers, named result, keep the tool or not). Both kernels. |
| Measure, section | yes: Measure mode (distance, hover card), section plane (`#sec-btn`) | unchanged. |
| Align, snap to face | the gizmo snaps while dragging; no typed op | `align` (min / centre / max / stack on chosen axes, to a body or the origin). Both kernels. |

- [x] Feature, Draw and Modify menus expose grouped creation actions with icons. `test_ui_tools.mjs` checks the three controls, typed actions and placement on desktop and phone.
- [~] Fillet can select the edge nearest a picked point. `test_modelling.mjs` verifies the resulting one-edge fillet. A dedicated pick-edge overlay and an end-to-end edge-pick test are open.
- [x] Every new type either attaches a gizmo or shows a reason (`test_ui_modelling.mjs`); sketches say how to place them.
- [~] Sketch holes (islands) are not supported: cut a second extrude instead.
- [~] A sketch on a body face uses the box face of the body as built so far, not a picked curved face.
- [ ] Variable-radius fillet, face offset, face draft, path pattern (FG-1), sketch constraints and dimensions (DR-3).
- [~] The 2D constraint solver for those sketches is on main as `packages/solver2d` (53-sketch corpus, over- and under-constrained reports, drag; `packages/solver2d/test/corpus.test.mjs`, [CX-7](status/CX-7.md)). Forge sketches do not use it yet.

## F7 · White-label and deployment
**Status: static build and offline support shipped.** A client-branded build driven by `alloy.config.json` remains open.
- [x] A static build can cache its app, kernels and built-in extensions after the initial visit. `test_offline.mjs` checks cache coverage and same-origin behavior. `test_ui_offline.mjs` exercises the offline design flow.
- [x] A chosen model that cannot be reached never ends a request: Forge's own rules design the case and the reply says so (`test_model_away.mjs`). On mobile data or with a data saver the 32 MB are saved only when asked for, and a browser without 3D graphics still hands over the saved project (`test_ready_or_not.mjs`, `test_ui_nographics.mjs`).
- [~] Air-gapped provisioning from first launch and config-only branding still need evidence. Model endpoints and remote extension addresses are user-configured integrations.
- [x] Licence switch (L-1): the approved Alloy Paid Commercial Licence is in each directory, checked in CI by the "Licences" workflow; the last commit under the old terms is tagged `pre-commercial-licence` (`2dd4b77e`, the first parent of the switch's merge) ([CX-L1](status/CX-L1.md)).
- [x] Licence keys (L-2): offline ECDSA-signed `.alloylicence` files unlock the Student, Personal, Commercial and White-label editions with no network request; a trial of under 32 days, then export is limited to the sample boards and `.json` saves; Student and Personal exports carry the edition ([CC-L2](status/CC-L2.md), PR #85). Forge cannot issue a real licence until the owner runs `forge/tools/licence/issue.mjs keygen` and commits the public key; the trial clause in the licence text is with the owner's lawyer.

- `alloy.config.json` drives name, wordmark, theme tokens, default providers/models, bundled extensions, feature flags.
- Static build for self-hosting (intranet, air-gapped option: no external fetches at runtime).
- **Done:** a client-branded build is produced from config alone, with no source edits.

## Benchmark (from F3 onward)
**Status: the synthetic benchmark is on main (PR #58); the rules reader passes every architecture; the model numbers are one old run.**
- [x] Nine synthetic boards have expected checks. The runner reports pass rate, rounds, tokens and spend and supports private board definitions outside the checkout. `tools/benchmark/benchmark.test.mjs` verifies the board set, pass criteria, reporting and private-board redaction. `--architecture sleeve|clamshell|snap|slide` judges each architecture with its own required rows.
- [x] Close-out run on main at `0933f1a8` ([CC-9](status/CC-9.md)), rules reader, 1 round per board, 0 tokens, $0:

| Architecture | Command | Pass rate | Rounds |
| --- | --- | --- | --- |
| Sleeve, default size | `npm run benchmark` | 9/9 (100 %) | 1 |
| Sleeve, `--compact 1` | `node tools/benchmark/run.mjs --no-real --compact 1` | 9/9 (100 %) | 1 |
| Sleeve, `--compact 2` (tightest) | `node tools/benchmark/run.mjs --no-real --compact 2` | 9/9 (100 %) | 1 |
| Clamshell (6 on mounting holes, 3 on edge clamps) | `--architecture clamshell` | 9/9 (100 %) | 1 |
| Snap-fit | `--architecture snap` | 9/9 (100 %) | 1 |
| Slide lid | `--architecture slide` | 9/9 (100 %) | 1 |
| DIN rail clip, defaults, on sleeve / clamshell / snap / slide | `--architecture <a> --mount din-rail` | 9/9 each (36/36; was 33/36 at the first close-out run) | 1 |
| Wall mount ears, defaults, on all four | `--mount wall-mount` | 9/9 each (36/36) | 1 |
| Desk feet, defaults, on all four | `--mount desk-stand` | 9/9 each (36/36; S02 clamshell auto 5 mm, S09 auto 4.5 mm) | 1 |

- [~] **First real-model numbers** (recorded by [CR-1](status/CR-1.md) in [RESULTS.md](../forge/tools/benchmark/RESULTS.md), on `claude/cr-1-reconcile` before decision 8a fixed the wall rows): model `claude-sonnet-5-5`, sleeve only, up to 4 rounds: **6/9 pass, 1.33 rounds on average, 276,794 tokens (exact), spend not priced** (no price variables set). Fails: S01 (step cap after 4 rounds), S04 (0 wall rows), S07 (3 wall rows). One run, no variance. No model run exists for the clamshell, snap-fit, slide lid or rail mount, nor on main after 8a: the close-out had no model key.
- [ ] The private real-board set: client STEP files stay outside the repository; their expected checks and a recorded run (any architecture) are open.

Every loop or kernel PR should report pass rate, rounds and spend against the benchmark.

## Phase 1 milestones (E1 to E9, `docs/BUILD_PLAN.md`)
Marked at the close-out from the status files on main. The plan's 100 % (every benchmark board, a one-line brief, the requested architecture, all hard checks green within the spend cap, and a pointed follow-up that changes only what was pointed at) is **not yet reached**: see the list at the end of [CC-9](status/CC-9.md).

| Id | Mark | Evidence | Short of done |
| --- | --- | --- | --- |
| E1 · Benchmark and a real-model run | [~] | [CC-2](status/CC-2.md), [CR-1](status/CR-1.md); `tools/benchmark/benchmark.test.mjs`; the table above | The model row exists once, for the sleeve, before 8a. |
| E2 · Tool registry and CLI | [~] | [CC-3](status/CC-3.md); `test_tools.mjs`, `test_cli.mjs` | The in-app agent uses the registry for `apply_ops` only. |
| E3 · Clamshell | [x] | [CC-4](status/CC-4.md); `test_clamshell.mjs`; benchmark 9/9 | Screw joints are not recorded for A6; bed fit per half. |
| E4 · Snap-fit and slide lid | [x] | [CC-5](status/CC-5.md); `test_snap_slide.mjs`; benchmark 9/9 each | Strain limits are typical values, not confirmed. |
| E5 · Real part shapes | [~] | [CC-7](status/CC-7.md); `test_shapes.mjs` | 200-part import not timed in Chrome; two-part cavities keep boxes. |
| E6 · Read the layout tool | [~] | [CX-3](status/CX-3.md), [CX-4](status/CX-4.md); `test_idf.mjs`, `idf-diff.test.mjs`, `cli/watch.test.mjs` | Re-import in the app does not show the diff. |
| E7 · Parts with meaning | [~] | [CC-6](status/CC-6.md); `test_parts_meaning.mjs` | "By model" is shown with scripted ops, not a real model. |
| E8 · Mounts and templates as extensions | [x] | [CC-8](status/CC-8.md), [CC-9a](status/CC-9a.md); `test_mounts.mjs`; benchmark `--mount`, 144/144 with and without each mount | Mount sizes are typical values, not confirmed. |
| E9 · Measured on real devices | [ ] | [CX-6](status/CX-6.md); `tools/timing/timing.test.mjs` | The page is built; the owner's rows are not pasted yet. |

## Device timings (E9)
**Status: the phone row is in (the owner's run, 19 Dec 2026); the laptop row is still to come.** Open `/timing.html` on the deployed Forge (`dist/timing.html` in a local build; the full name also works where Forge's offline copy is installed), type the device name and tap RUN TIMINGS. The page times the B-rep kernel load, the starter design build, warm rebuilds, the scorecard and the 3D heat analysis on that device, and shows one row. Paste that row below the header, one row per device. Needed: a mid-range phone and a laptop with a real GPU. `forge/tools/timing/timing.test.mjs` checks that pasted rows fit this table.

| Date | Device | Browser / OS | CPU / memory | WebGPU | Kernel load s | Starter build s | Rebuild s | Scorecard s | Heat 3D s | Heat 3D run | Guess s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19 | Redmagic 11 pro (phone) | Chrome 159 / Android 10 | 8 threads, 4 GB | qualcomm adreno-8xx | 0.37 | 2.37 | 2.37 | 1.38 | 2.59 | normal, GPU, 117,007 voxels | 7.20 |
