# Alloy Forge roadmap

Goal for the client release: give the board (STEP) and a short brief, get several compact, good-looking, manufacturable enclosure variants in one or two prompts, each with a pass/fail scorecard, then refine and export.

Each milestone is one Claude Code session, one branch, one PR. "Done" means every acceptance item is true and tested.

**Status checked against main at `7f7f2aec`.** `[x]` built and tested. `[~]` partly built or verified with a stated gap. `[ ]` open. The browser smoke job runs point-and-improve, modelling, assembly and phone on every pull request (`forge.yml`, PR #59). The phone tests emulate viewports in Chrome. "Not measured" means the acceptance measurement is still open.

## F0 · Monorepo and core extraction
**Status: package extraction pending.** Forge owns the existing implementation under `forge/`, including the tool registry and CLI. Shared packages and a root npm workspace are pending. See the data-first plan in [Alloy family](ALLOY_FAMILY.md) (S1 to S5).

- Move shared code from `forge/src` into `packages/core` (expr, model/ops, ai, io) and `packages/kernel` (kernel interface + Manifold backend). Forge imports them; behaviour unchanged.
- Workspace build (npm workspaces), one `npm test` at the root running all packages.
- **Done:** Forge builds and passes its existing tests from the new layout; no UI change.

## F1 · B-rep kernel (Open CASCADE)
**Status: built for the enclosure path.** The original performance, interoperability and volume targets are still open.
- [x] OCCT backend (replicad + Open CASCADE wasm) selectable per document via `settings.kernel`, with Manifold as the base document default. Tests: `test_occt.mjs` and `test_ui_modelling.mjs`.
- [x] The browser loads OCCT in a Web Worker when a B-rep feature needs it. Tests: `test_ui_modelling.mjs` (switches kernels and builds in Chrome) and `test_offline.mjs` (worker fetch failure and recovery). The phone performance target below still needs measurement.
- [x] True B-rep STEP export. `test_occt.mjs` re-imports the exported analytic solids and checks their volume.
- [~] Classic features build on both kernels. `test_occt.mjs` checks the volume comparison at 3%. The original ±0.5% acceptance target still needs evidence.
- [~] User-facing fillet and chamfer selectors, hollow, loft, sweep, revolve and mirror are available (F8). Per-face shell thickness and draft on existing faces remain open. `test_modelling.mjs` covers feature builds and T1 rollback and plain failure messages. `test_keep.mjs` covers validity for kept-region cuts. The scorecard flags invalid shell or cap geometry from the enclosure template. The template itself still lacks feature-level rollback ([CC-1](status/CC-1.md)).
- [~] STEP import keeps B-rep when OCCT is active: not yet. STEP import still tessellates through `occt-import-js`; tagged parts then become boxes (below).

**Deferred or open (owner's list, plus what was not measured):**
- Shear, twist, taper, bend and scale, and mesh import, are not built on OCCT. They report a clear error and stay on Manifold.
- Tagged parts become axis-aligned boxes only, and assemblies must be pre-oriented to the template frame.
- Sampled min-wall is off by default on OCCT (exact distances are used; a global min-wall is only reported when asked).
- The overhang share is approximate (from the tessellation).
- The cell style builds in about 20 s in Node (monolith and bullet about 3 s); in the browser the first build also pays the wasm download.
- Headless Chrome exercises the browser path, including emulated phone viewports. A physical mid-range phone run for the < 2 s, 1.5 mm-fillet target and the FreeCAD cylindrical/toroidal-face check are still open.

- Add an OCCT backend (opencascade.js or replicad) behind the kernel interface; Manifold stays for fast previews and mesh imports.
- New features: edge fillet and chamfer (by selector: "vertical edges of body X", "top outer edges"), draft angle, shell with per-face thickness, loft, sweep, revolve, mirror body.
- True B-rep STEP export (curved surfaces as surfaces, not facets); STEP import keeps B-rep when the OCCT backend is active.
- Kernel runs in a Web Worker; the UI never blocks.
- **Done:** a wizard enclosure with 1.5 mm fillets on all outer edges builds in < 2 s on a mid-range phone; exported STEP opens in FreeCAD with cylindrical/toroidal faces; existing features produce the same volumes (±0.5%).

## F2 · Design document v3 and the board
**Status: partly built.**
- [x] Document v3 with migration from v1 and v2 (`test_occt.mjs`), carrying a `pcb` block: keep-out components with clearance class, insert side, cradle, edge slot, wall rule and flags (sensitive, emitter, exposed contact, switch paddle), plus cutouts, supports and kept regions.
- [~] The schema is not the one written above. There is no `requirements` object, no `components` list of real imported parts and no `stylePack` reference; the `pcb` block stands in for them.
- [~] PCB import and solid tagging are available in Layers (`test_ui_assembly.mjs`). Tagged keep-outs feed the enclosure path (`test_occt.mjs`). Direct tagging of connector, button, LED or mounting-hole faces remains open.
- [ ] Component library extension format and the seeded library (USB-C, JST-PH, barrel jack, tactile switches, coin cells, LiPo pouches).
- [ ] **Done criterion not met as written:** importing a board STEP and tagging a USB-C port does not yet produce a requirement the checker can verify. Tagged keep-outs do feed the checker.

- Schema v3 with migration from v2: `requirements` (exposed connectors, buttons, LEDs, keep-outs, min wall, process, target envelope), `components` (imported board + parts with real dimensions), `stylePack` reference.
- PCB import: assembled-board STEP; tag faces/regions as connector, button, LED, keep-out, mounting hole in the viewport.
- Component library extension format, seeded with common connectors (USB-C, JST-PH, barrel jack), tactile switches, coin cells, LiPo pouches.
- **Done:** importing a board STEP and tagging a USB-C port produces a requirement the checker can verify.

## F3 · Checks, rendering, scorecard
**Status: partly built (OCCT path).**
- [x] Deterministic checks in plain code (OCCT scorecard): interference of keep-outs with shell and cap (exact boolean volume), wall from each part to the outer skin (exact distance), emitter beam path, exposed contacts, switch travel, rear insertion sweep, build volume, plus volume, mass, envelope and overhang share. Reference checker scorecard shape and exact check cases are covered by `test_occt.mjs`. Solid validity is covered by `test_modelling.mjs` (T1).
- [x] Scorecard with hard checks and metrics and a separate critic score in the loop. Tests: `test_occt.mjs` and `test_loop.mjs`.
- [x] `test_occt.mjs` checks a blocked emitter, thin wall and interference in deliberately wrong fixtures. Its loop test fails a bad wall round and passes the corrected round.
- [~] Overhang is approximate (tessellation). The Manifold path has mesh estimates only (interference, a sampled min wall, build volume).
- [ ] Wall thickness map, fastener and boss rules, bridging and min-feature checks, the whole moulding pack (draft, uniform wall, rib ratios).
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
- [~] The shared registry and CLI are on main (PR #60). The in-app agent uses the registry for `apply_ops`. Broader in-app routing and MCP are open. Tests: `test_tools.mjs` and `test_cli.mjs`.
- [~] The critic can receive build renders with supported models (`test_loop_images.mjs`). Style packs and their render rubric are still open.
- [ ] Per-role model selection (one model setting serves designer and critic).
- [ ] **Done criterion open:** three green variants from a tagged board and a one-line brief within the cap have no recorded real-model run. `test_loop.mjs` and `test_cli.mjs` cover scripted-model and rules workflows.

- Shared tool registry used by the in-app agent (and later MCP/CLI): read design, apply ops, build, check, render, export.
- Loop runner: designer proposes ops > kernel builds > checks run > critic judges renders against the style pack > revise. Stops when hard checks pass and the critic score clears the threshold, or at max rounds / spend cap. Fan-out of N variants in parallel.
- Human checkpoints: approve requirements, pick a variant, sign off before export.
- Variant gallery in the editor with scorecards; promote one to the main design.
- Per-role model selection and spend caps in settings.
- **Done:** from a tagged board and a one-line brief, 3 variants come back with all hard checks green within the cap; the run log shows each round's ops and check results.

## F5 · MCP server and CLI
**Status: CLI shipped.** MCP transport and PCB revision watch are open.
- [x] `alloy-forge run` builds, checks and exports STEP, 3MF, scorecard and HTML for up to three variants without a browser. `test_cli.mjs` exercises the rules path on the B-rep kernel. Its model path is tested with an injected loop ([CC-3](status/CC-3.md)).

- `packages/mcp`: the tool registry over MCP (stdio; Streamable HTTP behind a token for self-hosting). Resources: design schema, style packs, check catalogue.
- CLI: `alloy-forge run --board board.step --brief brief.md --variants 3 --out out/`; and `--watch` to re-run when the board file changes (PCB revision loop), writing a diff report.
- **Done:** Claude Code can build, check and export an enclosure through the MCP server alone; changing the board STEP re-runs the loop and reports what moved.

## F6 · Extensions, style packs, templates
**Status: the X0 extension host is on main.** Style packs and template packages remain open.
- [~] Manifest validation, sandboxed worker, per-project controls and removal/reinstall of an extension-backed project are covered by `test_ext.mjs`. `test_ui_ext.mjs` exercises bundled installation, removal and rejection of corrupt files. URL installation is implemented. The full style-pack and template removal criterion remains open.
- [ ] Style pack format and any shipped style pack.
- [ ] The five enclosure templates. One template exists (the PCB enclosure, built in, not an extension).
- [ ] **Done criterion not met:** no style pack or template ships as an extension yet.

- Full design in `docs/EXTENSIONS_SPEC.md`: one package system with two tiers (plugin, extension), host and API v1 (milestone X0), analysis framework (A0).
- Extension manifest (id, version, kinds, permissions), sandboxed host, install from a file or URL, enable/disable per project.
- Style pack format: proportions, radius scale, edge treatment, parting-line rules, surface patterns (vents, grip textures), colour/material presets, critic rubric with reference renders.
- Enclosure templates: clamshell, slide lid, snap-fit two-part, screw-boss four-corner, rail-mount housing (generic mounting interface).
- **Done:** a style pack and a template ship as extensions, change the loop's output measurably, and can be removed without breaking a saved project.

## A · Analysis track (after X0/A0, see `docs/EXTENSIONS_SPEC.md` §4)
**Status: A0 through A6e are on main.** The shipped manifests are under `forge/examples/ext/`. Analysis results retain their existing validity labels. Passing closed-form fixtures and skipped external comparisons are recorded separately by `npm run test:analysis`.

| Milestone | Shipped and tested on main | Open evidence or scope |
| --- | --- | --- |
| A0 · Analysis framework | Materials, conditions, progress, result validity and scene overlays; analysis checks can feed the scorecard and loop. `test_analysis.mjs`. | Qualification belongs to each analysis package. |
| A1 · Thermal estimate | `xyz.mdhv.thermal-estimate` covers convection, conduction, vents and the temperature map. `test_thermal.mjs` and the `thermal-estimate.json` reference cases. | Results carry `estimate`. The A1/A2 enclosure comparison has a documented divergence. |
| A2 · Voxel core and thermal 3D | `xyz.mdhv.thermal-3d` covers voxelization and conduction through multiple materials. `test_voxel_core.mjs`, `test_thermal3d.mjs` and the `thermal-3d.json` reference cases. | Results carry `estimate`. The enclosure comparison against Elmer is skipped pending a real solver reference. |
| A3 · Structural | `xyz.mdhv.structural` covers the voxel elasticity solver, supports, loads, recovered stress and safety factor. `test_structural.mjs` and the `structural.json` reference cases. | Results carry `estimate`. The Elmer bracket comparison is skipped. The plate-with-a-hole case using the default voxelizer has a documented divergence. |
| A4 · Alloy Runner | `runner/` and `xyz.mdhv.runner` are shipped. `test_runner.mjs` and the Forge workflow's Runner job exercise real gmsh with a simulated solver and test Elmer adapter handling with a stub. | No real Elmer qualification or reference result. STEP input and a validated container run remain open. |
| A5 · Airflow | `xyz.mdhv.airflow` ships forced flow (estimate) and CPU natural convection (experimental). `test_airflow.mjs` and the `airflow.json` reference cases cover cavity flow, the cylinder and the natural-convection cavity. | The two external enclosure comparisons are skipped. OpenFOAM case generation and stub tests exist. A real OpenFOAM run, `chtMultiRegionFoam` and Forge submission of Runner flow jobs are open. |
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
| Extrude (taper, symmetric, through, add / cut) | no (box, cylinder only) | `extrude`. Taper is exact for circles, ellipses, rectangles, regular polygons; a scale of the far end for other shapes. Mesh and B-rep. |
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
- [ ] Variable-radius fillet, face offset, face draft, path pattern, sketch constraints and dimensions.

## F7 · White-label and deployment
**Status: static build and offline support shipped.** A client-branded build driven by `alloy.config.json` remains open.
- [x] A static build can cache its app, kernels and built-in extensions after the initial visit. `test_offline.mjs` checks cache coverage and same-origin behavior. `test_ui_offline.mjs` exercises the offline design flow.
- [~] Air-gapped provisioning from first launch and config-only branding still need evidence. Model endpoints and remote extension addresses are user-configured integrations.

- `alloy.config.json` drives name, wordmark, theme tokens, default providers/models, bundled extensions, feature flags.
- Static build for self-hosting (intranet, air-gapped option: no external fetches at runtime).
- **Done:** a client-branded build is produced from config alone, with no source edits.

## Benchmark (from F3 onward)
**Status: the synthetic benchmark is on main (PR #58).**
- [x] Nine synthetic boards have expected checks. The runner reports pass rate, rounds, tokens and spend and supports private board definitions outside the checkout. `tools/benchmark/benchmark.test.mjs` verifies the board set, pass criteria, reporting and private-board redaction.
- [~] The recorded rules result is 9/9 at default and tightest sizes ([results](../forge/tools/benchmark/RESULTS.md)). A real-model benchmark run and recorded model numbers remain open. Client STEP files stay outside the repository.

The client reference set still needs its expected checks and a recorded run. Every loop or kernel PR should report pass rate, rounds and spend against the benchmark.

## Device timings (E9)
**Status: waiting for the owner's runs.** Open `/timing.html` on the deployed Forge (`dist/timing.html` in a local build; the full name also works where Forge's offline copy is installed), type the device name and tap RUN TIMINGS. The page times the B-rep kernel load, the starter design build, warm rebuilds, the scorecard and the 3D heat analysis on that device, and shows one row. Paste that row below the header, one row per device. Needed: a mid-range phone and a laptop with a real GPU. `forge/tools/timing/timing.test.mjs` checks that pasted rows fit this table.

| Date | Device | Browser / OS | CPU / memory | WebGPU | Kernel load s | Starter build s | Rebuild s | Scorecard s | Heat 3D s | Heat 3D run | Guess s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
