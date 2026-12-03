# Alloy Forge

Browser-based parametric CAD for electronics enclosures and small product design, with an AI-native editing workflow (bring your own key). Part of Alloy; the native Android slicer lives in the rest of this repo.

- **First visit**: Forge opens on a Raspberry Pi Zero 2 W built in code (outline and ports from Raspberry Pi's published mechanical drawing; heights, the chip and the 1.5 W heat are assumptions, see `templates/pi-zero-2w/SOURCE.md`). One prompt designs the enclosure around it, with no model: a request is read by rules (`src/local-prompt.js`) when none is configured. The enclosure comes with heat on the board, vents low and high, a desk mount and a drop, so the heat, airflow, heat 3D and strength analyses run straight away. The enclosure has openings for the connectors, and the exact scorecard is checked after every design by prompt: a design that fails it steps down (super compact, compact, normal, then a straight body) with the reason said. `?start=box` opens the old box and lid.
- **Compact by prompt** (`src/compact.js`, `src/compact-words.js`, `templates/pcb-enclosure/compact.js`): three levels, 0 normal, 1 compact (1.2 mm walls, 0.2 mm clearance, every wall that hugs a part at full thickness) and 2 super compact (the tightest the exact check allows: a wall that hugs a part is 1.05 mm, the check's own limit is 1.0). The margins, corner radius and chamfers are derived from the part boxes and the check's rule, not tuned to one board: sides are the margin, a corner needs `r - hypot(r-a, r-b) >= N`, and the front chamfer is trimmed until the lofted skin is at least N from every part vertex. Words (`small`, `tiny`, `tightest`, `minimal`, `as small as possible`, `super compact`, ...) are one list for the design test and the rules; "even smaller" / "tighter" step one level from the enclosure there is, and at the floor the reply says so with the numbers; "less compact" / "roomier" step back. After a design the reply gives the built envelope against the smallest this board allows and what limits it. At the compact levels the cap is a push fit (a 1 to 1.2 mm wall cannot hold a screw pilot; "with screws" brings bosses back for about 1.5 mm of height), the cell pattern is made shallower so 0.6 mm of wall is left under it, and a tapered body shortens its snout (12, 8, 5 mm). Real limits: the shell is a straight sleeve with no cradle rails at these levels, the walls are thin (1.05 to 1.2 mm), and the thermal and strength analyses have not been run for the smaller volume until you run them. `test_compact.mjs` (headless, on the starter, on boards built in code and on synthetic STEP assemblies) and `test_ui_compact.mjs` (browser) cover it.
- **Loops**: a library of design loops (a table of what is available and what has run, a history of runs, a canvas to design your own, import and export) with a default set in the A System of Cells language, such as the cell-structure external enclosure. See `docs/FORGE_LOOPS.md`.
- **Parametric core**: named parameters and expressions (`outL = inL + 2*wall`), an ordered feature tree, patterns, mirrors, lid/base split.
- **Enclosure wizard**: PCB size, standoffs and port cutouts generate a base, a lid with a lip and a reference PCB.
- **Objects / Features / Params panes**: bodies work as layers (show, solo, lock, colour, rename); features are the history.
- **Locks** on features, parameters and bodies, enforced in the data layer, so neither the gizmo nor the AI can change locked items.
- **Select and transform**: click to select a body; Move/Rotate gizmo with snapping writes deltas back into expressions so drags stay parametric. Transform feature: move, rotate, scale, shear, twist, taper, bend.
- **Words in any field**: type "twice the wall plus clearance" and the model turns it into an expression.
- **AI copilot**: the model returns structured ops that are validated, built, auto-repaired on failure and applied with one-tap undo. Anthropic or any OpenAI-compatible endpoint (OpenRouter, Ollama, …). The key stays in the browser and goes only to the endpoint you set; there is no backend.
- **Design loop** (Loop pane): iterate-until-the-checks-pass with a model. See below.
- **Import** STEP and STL; **export** STEP (planar B-rep faces on Manifold, true B-rep on OCCT), STL, OBJ and project JSON.
- **Inspect**: pick points, one-tap holes and bosses, measure, section view, mass and build-volume check.
- **Alloy rendering**: matte bodies, fog, a grid that blooms under the model and fades out, build-volume box, bodies turn grey when off the plate, light and dark themes.

## On a phone, a tablet and as an app

The editor works on phones (iPhone first, then Android), iPad and in landscape: safe areas (notch, home indicator), the on-screen keyboard, a compact view rail, and a side tab strip when the screen is short (`src/viewport.js`, `test_ui_phone.mjs` runs 7 device sizes). Add it to the home screen (iOS: Share > Add to Home Screen) and it runs full screen.

Native apps for **Android and iOS / iPadOS** are Capacitor shells around the same build (`forge/android`, `forge/ios`, `npm run native:sync`). They have not been built or run on a device by this repository's tests yet: see [docs/FORGE_NATIVE.md](../docs/FORGE_NATIVE.md) for what is verified, what is not, and what the owner has to decide before a store release.

## Works offline (no AI, no download)

After the first visit, Forge runs with no connection and with no AI model. A service worker (`dist/sw.js`, source `src/sw.js`, filled in by `build.mjs` through `tools/offline-manifest.mjs`) saves every file of the build on the device: the app, the OCCT kernel, the STEP reader, the nine analysis packages, the icons. The list is read from `dist/` itself, so a new lazily loaded file is covered automatically, and it carries a version hash of the contents. Cache first; a navigation falls back to the saved `index.html`; it never touches another origin (the app has none). A new build installs in the background and waits: the page shows "Update ready, reload" and switches only when asked.

- **Where to see it:** a hard-drive icon in the header menu (behind "..." on a phone; tap for the words) and a row in Settings: "Works offline: ready (32 MB)", "Saving for offline use: 12 of 24 files", "Works offline: not available in this browser", with a **Save again** button that fetches whatever is missing. It also asks the browser to keep the storage (`navigator.storage.persist()`), says if the device is out of room, and repairs itself quietly when files were cleared.
- **What it needs:** one visit over https (or localhost) with about 32 MB of free storage, and a browser with service workers. It is not registered inside the native shells, which carry the same files in the app.
- **Honest limits:** the first visit needs the network once. A browser can clear site storage under pressure unless it grants the persistence request (the row says which). Without an AI model the prompt reads a small vocabulary of rules (`src/local-prompt.js`); free-form requests need a model. When a file is missing the app says "This needs a file that is not saved on this device yet. Connect once and it will be kept." instead of a network error, and a prompt that could not be built says so and keeps the change undoable.
- **Tests:** `test_offline.mjs` (manifest covers every file in `dist/`, the hash changes with content, no cross-origin URL; the worker run against fake caches; the words; the state machine) and `npm run test:offline-ui` (`test_ui_offline.mjs`: load online, wait for the saved copy, go offline, reload, design on the starter board by prompt, run heat, airflow and strength, import a synthetic STEP assembly, design around it, run heat, export STEP and STL, with no failed request and only same-origin requests; an update waits until asked; a blocked worker is reported plainly).

## Analysis framework (A0)

With an analysis package installed and switched on, an **Analyze** tab appears: pick an analysis, set materials (per body; unassigned means PLA, said in every result), ambient, heat sources, mounts and loads (all saved in the project as typed ops), Run (progress and Cancel), read the summary and its **validity** (validated, estimate or experimental; experimental never decides a pass or fail), draw surface and voxel fields in the viewport with legend and probe, edit the limits of its checks, and export a report zip. Results are cached in the browser and never saved in the project. `npm run test:analysis` runs the validation suite (`analysis-validation/`); `npm run test:analyze-ui` is the browser smoke test. Material values are typical, not measured; each shows its quality and source. Bundled analysis samples: `sample-mass` (mass and centre of mass), `thermal-estimate` (A1: a thermal resistance network, with `thermal-estimate(target_C)` and `set-vents` AI tools; an estimate, see `docs/EXTENSIONS_SPEC.md` A1) and `thermal-3d` (A2: steady and transient heat conduction on a voxel grid, an extension with `compute.gpu`: WebGPU conjugate gradient with a CPU fallback, resolution draft / normal / fine with the voxel size and grid limits stated in every result, settings in the Analyze pane saved in the project; an estimate until the Elmer reference case exists, see `docs/EXTENSIONS_SPEC.md` A2). The shared voxel core is `analysis/voxel-core/` (A3 and A5 build on it); `npm run build:ext` regenerates `examples/ext/thermal-3d/main.js` from it (a test fails if it is stale).

**One tap, one sentence.** Every result opens with a plain sentence written from its numbers (`src/analysis/verdict.js`): "The board reaches about 60 °C (limit 85 °C) and the outside about 38 °C (touch limit 48 °C): looks fine." Before a run the pane says how long it will take on this device (`src/analysis/eta.js`: a guess from CPU timings, then what the last run here really took). The vents the heat analysis reads are **measured from the vent features** (`src/vents.js`) on every commit, so removing or widening them changes the temperature; a list entered by hand with the `set-vents` tool is never overwritten. A result that must not be read as an answer carries a reason (`invalid`): no heat source ("result is meaningless"), or an airflow grid too coarse to see the vents, which is refused up front instead of showing zero flow. A file with no power information runs on an **assumed 1 W**, said in the log and in every verdict, with a one-tap "Assuming 1.0 W: change". Heat 3D and Strength choose their grid automatically (draft without WebGPU). Test: `npm run test:analyses-ui` (several minutes; it prints the measured time of each analysis).

## Deploy (forge.asystemofcells.com)

Forge is static files: `npm run build` writes everything to `dist/` (about 32 MB; most of it is the Open Cascade WebAssembly, fetched only when the B-rep kernel is first used). There is no analytics and no backend apart from one opt-in function, Alloy credits (below). AI calls go from the browser to the endpoint each user configures.

One Vercel project, pointed at this repo:

- Root Directory: `forge`
- Framework preset: Other (settings come from `forge/vercel.json`: `npm ci`, `npm run build`, output `dist`, cache and security headers). File names are not content-hashed, so every file is served `max-age=0, must-revalidate`: browsers revalidate with the ETag and get a 304 when nothing changed, and never mix a new page with an old script
- Node.js: 20 or newer
- Domain: `forge.asystemofcells.com`, a CNAME in Cloudflare to the target Vercel shows (DNS only, not proxied, so Vercel can issue the certificate)
- Vercel Web Analytics: leave it off. Forge promises no telemetry.

Every push to `main` deploys; pull requests get preview URLs. The `.dev`/`.com` site projects are separate and unaffected.

### Alloy credits (invite-only AI, optional)

`forge/api/claude.js` is a Vercel function at `/api/claude`. It lets invited people use Forge's AI on the owner's Anthropic credits without their own key:

- The Anthropic key lives only in the function's environment. Browsers send an **access code**, never a key.
- It accepts requests only from Forge's own origin, only listed models, with `max_tokens` capped and request size limited, and best-effort 20 requests a minute per code.
- It never logs prompts or replies; it logs the code's name, model and token counts.
- In Forge, people choose **Settings → AI provider → Alloy credits (access code)** and paste their code.

Setup (owner):

1. In the Anthropic Console, create a **separate workspace** for Alloy credits, set its **monthly spend limit** (the hard cap; the function's own limits are only a first line), and create an API key in it.
2. In the Vercel project for Forge, under **Settings → Environment Variables** (Production), add:
   - `ANTHROPIC_API_KEY`: the workspace key.
   - `ALLOY_ACCESS_CODES`: comma-separated `name:code` pairs, e.g. `client:k7Qm-2fXa-9pLr`. Codes need at least 8 characters; make them long and random. Remove a pair to revoke it.
   - Optional: `ALLOY_MODELS` (default `claude-sonnet-5-5,claude-haiku-5-5,claude-opus-5-5`), `ALLOY_MAX_TOKENS` (default 4096), `ALLOY_ALLOWED_ORIGINS` (extra origins, e.g. a preview URL).
3. Redeploy. Without `ANTHROPIC_API_KEY` the function answers 503 and nothing is spent.

## Structural analysis (A3)

The **Structural** package (`examples/ext/structural`, bundled sample, an extension: it asks for `compute.gpu`) solves linear elasticity on a voxel grid: one 8-node hexahedron per solid voxel (with condensed incompatible modes, so a beam a few voxels deep does not lock), matrix-free Jacobi-PCG in a package Worker on WebGPU, with a CPU fallback and a smaller grid. In the Analyze pane add **mounts** (`fixed` holds the nodes of a face; `slider` holds only the displacement normal to it, for a symmetry plane) and **loads** (force, pressure, acceleration in g); the package settings add self weight, a drop or recoil preset (an equivalent quasi-static acceleration, with the assumption shown), a print axis for the FDM inter-layer knock-down and, through the AI tool `set-structural`, a simplified bolt preload. It reports displacement, stiffness, von Mises stress recovered over 2 voxels, a safety factor against yield, and states voxel size, solid voxel count, budget and the grid limits in the result and the legend. Stress, displacement and safety factor are surface fields per body, switched in the Analyze result list or the **Layers** sheet. The result is `estimate`: the bracket-against-Elmer reference (A4) does not exist, and a stress peak on a boundary voxel is flagged *edge artefact likely*. `npm run test:analysis` has its validation table (`analysis-validation/cases/structural.json`); `npm run test:analysis:slow` adds the cantilever at the quality fine (minutes); `npm run test:structural-ui` is the Playwright smoke test.

## Airflow (A5)

The **Airflow** package (`examples/ext/airflow`, bundled sample, an extension: it asks for `compute.gpu` and `scene.overlay`) simulates air around and through your design with the lattice Boltzmann method (D3Q19, Smagorinsky closure) on a lattice of voxels, in a package Worker on WebGPU with a CPU fallback and a smaller lattice. Set the **air speed** in the Analyze pane's Conditions (ambient) or the package setting, or add a **fan** (the `set-airflow` AI tool or the project data: centre, direction, radius, pressure rise, maximum flow), pick the resolution, and run. You get the speed, pressure and **dead-zone** fields, the velocity as arrows, **streamlines** (a layer of its own), the **flow in and out of each vent**, the through flow in L/s and cfm, and two checks with editable limits (dead-zone fraction, through flow). Every result states the voxel size, the lattice and its limits (128 cubed on a laptop GPU, 64 cubed on a phone with a warning, much smaller on the CPU), the scaling, and that the real viscosity of air is below what the lattice can carry at these sizes, so the simulated Reynolds number is lower than the real one.

**Natural convection** (setting mode, CPU only) adds a temperature lattice with Boussinesq buoyancy and the heat sources of the Conditions, with the bodies conducting in the same lattice. It is **experimental**: its checks are advisory and it never decides a pass or fail.

Honest limits: **phase 1 is an `estimate`**: the lid-driven cavity (Ghia), the cylinder Strouhal number and a channel flow pass, but the enclosure compared with OpenFOAM through the Runner has not been run (no OpenFOAM here; the Runner's OpenFOAM path is written and stub-tested only), so velocities are not claimed as validated. The WebGPU path was executed on a **software** adapter only: its speed on a real GPU is not known. No wall function, no radiation, no transient. See `docs/EXTENSIONS_SPEC.md` A5 done for the full list and `analysis-validation/` for the table.

## Alloy Runner (A4)

The **Alloy Runner** package (`examples/ext/runner`, bundled sample, an extension: it asks for `compute.remote` and no network host) sends the design to an **Alloy Runner you run yourself** (`../runner/`: a small HTTP service that meshes with gmsh and solves with Elmer) for structural and thermal results, and draws the solution on the surface of each body (`runner_von_mises`, `runner_displacement`, `runner_safety_factor`, `runner_temperature` in the Layers sheet). Enter the runner's address and token under Settings > Extensions > Alloy Runner and press **test**. Nothing is sent anywhere else: no telemetry, and the only address Forge talks to for this is the one you typed.

**Your geometry leaves the browser only when you press Run and then confirm.** The Analyze pane shows a consent dialog (the runner address, each body and its triangle count, the size, what is sent and what is not) the moment the package is about to upload; Cancel sends nothing. An AI tool, the design loop or a scorecard check can never upload, and a cached result sends nothing. The host adds the token; the package never sees it, and the AI key is never involved. The pane lists the jobs on the runner with progress, Cancel and Delete (these send no geometry). Settings: solver, mesh size, **mesh study** (a second solve at 1.5 times finer, reporting how much each result moved), keep job on the runner, and for thermal the air film coefficient.

Honest limits: **ElmerSolver was not available when this was built, so the Elmer path has not been run against real Elmer**; results come back `estimate` at best (validated needs a real solver, a converged mesh study and a qualification file from the runner's operator, which this repository does not ship); with the runner's simulated solver (protocol tests) results are `experimental` and say SIMULATED. Bodies are meshed separately and are not bonded; PCB heat sources are not sent (the result says how many watts that leaves out); the OpenFOAM path (flow jobs, a steady `simpleFoam` case) is written and tested against stubs only and Forge does not submit flow jobs; STEP is not implemented. See `../runner/README.md` and `docs/EXTENSIONS_SPEC.md` (A4 done). `npm run test:runner` runs the runner's own tests; `npm run test:runner-ui` is the browser smoke test (desktop and a 390 px phone, with a real runner on another port).

## Durability: joints, preload and creep (A6a)

The **Joint and creep** package (`examples/ext/joint-creep`, bundled sample, a plugin: it only reads the design) answers "will the bolt still be tight after a few years and a few thousand shots". Add the **duty profile** (Analyze > Duty profile: service life, shots, recoil peak, temperatures, humidity, safety factor on life) and the **joints** (Analyze > Joints: bolt, grade, torque or preload, friction, thread locker, what it clamps, insert), assign a material to the bodies, and run. The result is a list of **risk flags**, worst first, each with what could fail, where (a pin in the viewport), the numbers, a margin (capacity over demand: under 1 high, under the life safety factor medium, under 10 low), a confidence and a suggested fix; "Apply fix" commits it as one undoable step (a locked body refuses it). Flags join the scorecard: a high flag fails the design unless its confidence is low (then it is advisory); the table exports as CSV or markdown.

- The duty presets are **placeholders** (invented round numbers) and say so. Replace them with measured duty.
- Every plastic creep, modulus-against-temperature, yield-against-temperature and expansion value in `analysis/materials.json` is `typical`: a value for the class, not from a datasheet and not measured. **Typical data caps the confidence of the creep, slip, bearing, thermal and pull-out flags at low**, so they are advisory on a stock project. The assembly-utilisation flag depends only on the bolt grade strength (ISO 898-1 and 3506-1 constants in `src/analysis/durability.js`, not in `materials.json`) and the torque, so it is medium confidence and a high one can fail the loop on a stock project. Put your supplier's numbers in a project material (`set_material` with a `durability` block, quality `datasheet`) and the flags can gate. Missing data is a flag of its own (`data_gap`), never a silent default.
- Temperatures come from the Thermal 3D result at the joint when it has been run on this design, otherwise from the duty profile; the result says which.
- It is an estimate for ranking designs and finding mechanisms early: simplified VDI 2230, linear Findley creep by Boltzmann superposition with a reduced-time temperature shift (the temperature shift is a modelling choice, not a measured relaxation curve), no fatigue, no vibration. The validation cases (22 of 22 pass) are closed-form self-consistency checks, not published figures and not measurements.

**Worked example on the demo board** (invented board, `Template > PCB enclosure`, PETG for the Shell and the Cap, the placeholder preset "handheld, light use" = 5 years, 1 h a day, 100 shots a day at 500 g, -20 to 55 °C). The template marks the two M2 cap screws as joints (CAP1, CAP2: self-tapping A2-70 into the shell's screw pilots, 0.2 N·m, nut factor 0.2). The demo has no rail clamp, so a clamp cross-bolt was added by hand (CLAMP1: M3 8.8 x 16, 0.9 N·m, 6 mm of PETG over a 3 mm steel rail, no insert). The flags (all confidence **low**, so all advisory; run `A6A_PRINT=1 node --test --test-name-pattern="worked example" test_durability.mjs` to print them):

| Joint | Severity | Mechanism | Margin | What it says |
|---|---|---|---|---|
| CLAMP1 | high | creep | 0.36 | the PETG under the bolt creeps over 5 years (Boltzmann superposition) and the end-of-life preload is about a third of the clamp load needed |
| CLAMP1 | high | creep (bearing) | 0.14 | the head bears on PETG at 126 MPa against 17 MPa that keeps creep in check |
| CLAMP1 | high | self_loosening | 0.36 | each shot pushes 368 N across the joint (75 g at 500 g); the end-of-life clamp holds about a third of that |
| CLAMP1 | medium | preload_loss | 2.4 | installed preload is enough only while nothing has crept |
| CAP1, CAP2 | high | creep, self_loosening, preload_loss (pull-out) | 0.14, 0.14, 0.89 | the cap screws in 1.8 mm of PETG: the preload falls well below what is needed and the thread in the pilot is close to its shear limit |
| all | low or medium | data_gap | n/a | no wet/dry factors for PETG; embedding into plastic is not in the VDI table; the electronics mass is not counted; the assumed boss diameter, thread friction and the placeholder minimum clamp load are low-severity gaps |

The CLAMP1 creep flag proposes a **metal compression sleeve**; applying it takes the plastic out of the bolt load, the end-of-life preload stays at the installed value and the creep flag drops to info. The cap screws are not recoil-carrying parts in a real build (they hold a cap), so read their slip flag as showing the arithmetic, not as a finding about the demo.

## Extensions

Forge has one package format (`.alloyext`) and one host. **What a package asks for decides its tier**: a *plugin* (feature types, checks, importers/exporters, AI tools; no DOM) or an *extension* (its own pane, viewport overlays, GPU, a runner, a network host). Settings > Extensions: choose a file, a URL or a bundled sample, read the consent prompt (tier and every permission in words), install, and switch it on per project. Each package runs in its own Web Worker; every call it makes goes through a permission check in the host, and geometry changes are typed ops (`applyOps`: validated, lock-checked, undoable) like the AI's. Packages never produce geometry: a feature type returns built-in feature specs and the kernel builds them.

Removing a package never breaks a project. Its features stay in the file untouched, marked "needs <name>" and skipped in builds with a visible warning; its checks show as "needs <name>" rows that do not gate; reinstalling restores everything. Check rows with `validity: "experimental"` are shown but never decide the verdict.

- Authors: [docs/EXTENSION_API.md](../docs/EXTENSION_API.md) (generated from `src/ext/api-spec.js`, so it cannot drift), manifest schema in `src/ext/manifest.js`, two samples in `examples/ext/` (`sample-rib`: a plugin, `sample-probe`: an extension), `node tools/pack-ext.mjs <dir> <out.alloyext>`.
- Design and scope: [docs/EXTENSIONS_SPEC.md](../docs/EXTENSIONS_SPEC.md) (this is milestone X0).
- Integrity is tamper-evidence (a SHA-256 over the files and the manifest), not a signature. The Worker sandbox is defence in depth, not a hard boundary; see "Security model" in EXTENSION_API.md.

## Point at a part or a spot and improve it (no AI model needed)

Pick a connector (its row in Layers, or a click on it in the view) or tap a spot on the shell, then press **Improve this…** in the selection bar or in the right-click / long-press menu. The prompt opens with a chip naming what you pointed at ("USB data connector", "Shell, top face") and one-tap actions under it. Without a model the words go to the rules in `src/local-focus.js`, which turn them into typed ops (validated, lock-checked, undoable) and then run the exact fit check:

- a connector: *bigger opening*, *smaller opening*, *move the opening up / down / left / right* (add "2 mm"), *remove the opening*, *more room around this*, *add vents over it*. These write `pcb.portOverrides` and `pcb.partClearance`, which a redesign keeps (`set_port`, `set_part_clearance`).
- a spot on the shell: *add vents here* (or "add 7 vents here"), *add a hole here* ("4 mm"), *add a boss here*, *thicker here*, *add a rib here*, *remove this vent*. Vents and holes cut through the wall at that point; a boss, a patch and a rib are added to the outside.
- the Shell as a whole: *thicker / thinner walls*, *more / less room inside*.

A request that changes nothing says "Nothing changed: …"; a request the rules cannot read names the focus and lists what they can do. A model, when one is set, gets the same focus including the point and face. Honest limits: "up" and "left" are as the standard view of that side shows them, a moved opening does not move the connector (you are told when it stops covering it), and rules cannot place text, fillets or free shapes.

## Selection actions

Whatever mode you are in (Select, Pick or Measure), selecting a feature or body brings up a bar above the prompt with the actions that apply to it. Right-click on the model, or long-press on a phone, opens the same list as a menu.

| Action | Key | Feature | Body |
|---|---|---|---|
| Move / Rotate | G / R | drags the feature's position or rotation | dragging adds a move or rotate step at the end of the body's history, or extends the last one |
| Duplicate | ⌘D | copy 5 mm along x | copy placed beside it, on the plate and clear of other bodies |
| Copy / Paste | ⌘C / ⌘V | pastes into the selected body | pastes as a new body |
| Hide | H | suppress | hide |
| Isolate | I | | solo |
| Lock | L | lock | lock |
| Frame | F | frames its body | frames the body |
| Delete | ⌫ | remove | remove the body's features (not for bodies made by a split) |

Every action is one undoable step. Locked items keep Hide, Lock and Frame, nothing else.

## Design loop

The Loop pane (next to Objects / Features / Params) runs `loops/enclosure-design.loop.json`, a Loop Definition v2 graph executed by the vendored loop engine:

```
start > designer (model: typed ops) > build (applyOps + kernel) > check (verifier) > critic (model: style score) > gateway
        gateway: every hard check passes AND (no brief OR score >= threshold)  -> approve (you) -> export (one undoable commit)
                 otherwise                                                      -> back to designer with the findings
```

- **Checks** (`src/checks.js`, plain code, no model): no failing features; at least one body; no interference between a body and a reference or keep-out part (ops of kind `ref`, such as the PCB) or between bodies; minimum wall thickness (an estimate: inward rays cast from sampled surface triangles, default threshold 1.2 mm, set in the pane); every body fits `settings.printVolume` (X/Y centred, Z from 0). A rejected or unparseable model reply is itself a failed round (`ops_valid`) and is fed back.
- **Budgets**: rounds, tokens and cost (plus the loop file's own ceilings and a 900 s wall clock). Hitting one ends the run `STOPPED_BUDGET`; nothing is applied. Token counts use provider-reported usage when available and a characters / 4 estimate otherwise (marked `~`). Cost is only counted when you enter $/M-token prices.
- **Human gate**: the loop pauses for your approval before applying. "Rework" sends your note back to the designer. Stop cancels the run.
- **Variants: N** runs N independent loops in parallel (own budget each, different design direction, no per-variant approval), lists them best first, and "Use" applies the one you pick as a single undo step. Cost scales with N.
- **Locks** are enforced in the ops layer (`applyOps`) and checked again before anything is applied; a locked item is never changed by the loop.
- The model only returns typed ops. Nothing leaves the browser except the call to the model endpoint you configured.

Tests: `npm test` runs the kernel tests, `test_loop.mjs`, `test_thermal.mjs` (the A1 package: model behaviour, vents, mounts, runner, AI tools, check severity) `test_voxel_core.mjs` (the voxel core: triangle/box test, conservative voxelizer, enclosed air, active cells, PCG, grid policy, correlations against A1, WGSL structure), `test_thermal3d.mjs` (the A2 package: physics, boundary conditions, energy balance, runner and Worker, cancel, checks, the harness's reference and skipped-case handling) `test_structural.mjs` (the A3 package: element matrices, the WGSL structure and its node-gather form against the CPU operator, supports and loads, stress recovery, runner and Worker, cancel, checks, the AI tool, the harness's declared-divergence handling) `test_airflow.mjs` (the A5 package: the unrolled lattice kernel against the reference loop, conservation, walls and boundaries, thermal lattice and conjugate conduction, WGSL structure, vents, fans, streamlines, runner and Worker, cancel, checks, the AI tool) `test_runner.mjs` (the A4 package against a real runner server in this process with its simulated solver and the real gmsh: consent, progress, cancel, failures, the surface mapping, validity rules, checks, AI tools, the reference-file guard) and `test_analysis.mjs` (the analysis framework: materials, ops, results, cache, runner on a real Worker, check gating, loop budget, harness) and `test_ext.mjs` (the extension host: manifest, zip and integrity, a permission matrix over every API call, real Workers, ops and locks, the removal and reinstall round trip) and `test_occt.mjs` (OCCT: template styles, scorecards, STEP round trip, document v3, tagging, loop on the B-rep path) (mocked model, real kernel: iteration, gateway routing, budgets, locks, critic, approval, cancel, variants, checks). `npm run test:ui` (needs Playwright and a browser, see the file header) is a browser smoke test of the pane with a mocked model endpoint; `npm run test:thermal3d-ui` is the browser test of A2 with software WebGPU (GPU against CPU on the core and on the package, settings, transient, cancel, phone sheet); `npm run test:ext-ui` is the browser smoke test of the extension UI (install, consent, package feature and check, removal and restore, sandboxed pane, overlay legend and probe, phone sheet); `test_durability.mjs` (in `npm test`) covers A6a (durability data, duty and joint ops and locks, the risk flag type and its gating, the package maths and flags, data gaps, fixes, the Thermal 3D temperature, the worked example) and `npm run test:durability-ui` is its Playwright smoke test (duty, joints, Risk list, pins, Apply fix and undo, CSV and markdown export read back; desktop and 390 px). Like the other browser tests it is run by hand: `forge.yml` runs `npm test` and `npm run test:analysis` only, so the pin, phone and Apply fix behaviour has no CI gate.

`src/loop/` is vendored from `mbaliga/Shared-Libraries-asoc` `web/loop-engine` (source commit recorded in each file's header and in `src/loop/VENDORED.md`). Do not edit it here; `npm run vendor:loop -- <checkout>` re-vendors. The engine hashes the loop definition with `crypto.subtle`, which browsers expose on https and localhost only.

## Two kernels

`settings.kernel` (header selector) is `manifold` or `occt`.

- **Manifold** (default): watertight meshes, instant, for every classic feature type. No fillet or chamfer on existing edges, and curved surfaces export to STEP as facets.
- **OCCT** (Open CASCADE through [replicad](https://replicad.xyz)): true B-rep in a Web Worker, loaded only on first use (the ~22 MB wasm is fetched once and cached; the header shows a loading state). Gives lofts through filleted sections, exact booleans, exact distance queries, and a real B-rep STEP export (analytic cylinders and planes, not facets). It builds the classic primitives (box, cylinder, sphere, slot, hole, standoff, shell box, split, move/rotate), but not the mesh-only features (import, shear/twist/taper/bend, scale), which report a clear error and stay on Manifold.

## PCB enclosure (OCCT)

*Template menu > Raspberry Pi Zero 2 W enclosure* is the default sample: a real board (official mechanical drawing, assumptions in `templates/pi-zero-2w/SOURCE.md`) with port openings. *Template menu > PCB enclosure* opens an invented demo board with an `enclosure` feature. The feature is generated from the document's `pcb` block (document v3; v1/v2 files migrate on load):

- `pcb.components[]`: keep-out boxes or cylinders with a clearance class, an `insert` side (`rear` slides in from the back, `bottom` passes through the floor), a cradle, an optional edge slot, a wall rule, and flags: `sensitive`/`emitter` (with a direction and beam radius), `exposed` contacts, a switch `paddle`.
- `pcb.cutouts[]` (windows, harness channels), `pcb.supports[]` (ribs and blocks), `pcb.keep[]` (regions kept from an imported original solid).
- `enclosure` fields: style (`monolith`, `bullet`, `cell` with a Voronoi texture), wall, clearance, rear cap and fastener (M2, M2.5, M3), texture density; the `spec` object holds the frame and station tables (ruled lofts of filleted trapezoid sections). Frame: x = length (front at -x), y = up, z = width.

**From your own STEP**: *Import > PCB assembly* reads a STEP and lists its solids in Layers, and draws them while you tag. Tag each as board, component, keep-out, or keep original, then *generate keep-outs from boxes* (axis-aligned bounding boxes become `pcb.components`; an enclosure feature with a starter station table is added if there is none).

- **Preview**: the assembly is drawn as a reference ghost (the `ref` look), one tint per tag (STYLE.md tokens; the tag word and a swatch go with it), untagged parts neutral. It is view only: never in a build, check, analysis or export. The meshes are held in memory (`src/assembly.js`, keyed by asset id) as one merged buffer with per-part ranges, so any part count is two draw calls and a hover or a tag is a write into a vertex range; they are rebuilt from the saved STEP bytes when a project opens, and never stored in the project JSON. If the STEP bytes were dropped to fit browser storage (4 MB), the tags stay and the panel says *re-import to preview*.
- **Linking**: hover or focus a row to light its solid; click a solid in the view to select its row and scroll to it. *shown* hides the whole assembly, *untagged only* shows what is left to tag. For 4 or more parts a filter box appears, and `×N` tags every solid with the same name (`M3_NUT_1`, `M3_NUT_2`…) like this one.
- **Orient**: `↻X ↻Y ↻Z` turn the assembly 90° live and store the turn on the asset (`asset.orient`, an integer matrix). Keep-outs, kept regions and the B-rep kernel's kept solids all use that same matrix. A z-up export becomes y-up with one `↻X`.
- **Parts management** (`src/part-ops.js`, `src/parts-panel.js`, `src/part-words.js`; `npm run test:parts`, `npm run test:parts-ui`): the parts list is the top of the Layers panel for an imported board, the enclosure design form sits under it in a *Design enclosure* disclosure. Each row has the role swatch, name, size, tag, and visible **hide**, **delete** and **more** buttons (44 px on touch); *more* (or the selection bar) opens Move (typed millimetres, nudges of 1 and 0.1 mm, arrow keys in a field), Rename, Isolate, Frame, Split and Lock; selecting a part also puts a drag gizmo on it in the view. Everything is a typed op through `applyOps` (`set_part_visible`, `delete_part`, `restore_part`, `move_part`, `rename_part`, `set_part_locked`, `split_part`), so it is validated, lock-checked, undoable and available to the AI and the no-model rules ("delete the capacitor", "move this part 2 mm up", "hide the header"). A deleted part stays in the asset flagged `deleted` (so every index stays valid and undo is a restore); a move is stored as `part.offset` in the oriented frame (x length, y up, z width) and applies to the preview, the keep-outs made from tags, the kept regions of the build (`pcb.keep[].offset`) and so the analyses; deleting a part removes its keep-out, its opening and the heat on it. A part the enclosure was designed around that moves or goes sets `pcb.stale`: the Layers panel says the enclosure is out of date and **redesign** fits it again. **Split into separate solids** cuts a part by connected pieces of its mesh (pieces named `name 1..n`, found again from the STEP bytes when a project reopens); a part that is one connected solid says so and why. What a STEP gives as parts: one part per solid (occt-import-js), so many solids, a compound of solids, solids fused without touching and repeated instances all list one row per solid (a compound loses its own name: `part N`); one fused solid is one part.
- **A board that came in a case**: parts that cover the board's footprint and are hollow (mesh volume under 40 % of their box) or wrap it are tagged *original case*. They stay as a faint ghost, are never keep-outs, and their envelope and plastic are the baseline: after a redesign the Layers panel shows the new envelope and plastic against it, and the B-rep scorecard reports `vs_original_plastic_pct`.
- **Import starts a design**: *Import > PCB assembly* replaces the untouched starter (anything you edited asks first, and Undo restores it), guesses the orientation, the board, the parts that matter and the case, and fits the camera, so the first picture is already readable. The prompt placeholder says what to ask next.
- **Prompts can run analyses**: the model replies with `"run":"thermal"` (or `airflow`, `structural`) next to its ops; Forge runs it after the ops apply and prints the key numbers and the validity itself. Without the field nothing runs, so the model cannot claim a result. Ambient, heat and limits are set with `set_ambient`, `set_condition` and `set_limit` ops.
- **Refine in a loop**: after a design, *refine in a loop* opens the Loop pane with a goal and switches the thermal limits on as checks, so "cooler" is something the loop measures.
- **Design an enclosure around it**: the *design enclosure* panel in Layers (style: plain, tapered or cell pattern; space around the parts; wall; board heat in W) or the prompt ("design an enclosure around my board, 1.5 mm space, cell pattern, 3 W") run the same `design_enclosure` op (`src/assembly-design.js`): it guesses the orientation (board flat, long side along x, parts above it), tags the board and the parts that matter (small passives are left to the clearance; at most 40 components), generates the keep-outs, the shell and the cap, and sets the board heat for the analyses. Each guess is an ordinary undoable edit you can correct (re-tag, re-orient, `redesign`); existing tags and orientation are kept, and a locked enclosure is never touched.
- **Analysis up front**: *Analyze* is in the header (and the More menu on a phone) from the first minute. Heat, Airflow and Strength are built in: one press installs the bundled package (own code, same origin, no consent dialog; the Alloy Runner is not built in because it sends geometry out) and switches it on in the project with no scorecard checks, so it never changes a pass or fail until you add them. After a design, *next: heat / airflow* run it. Results keep their validity label (estimate or experimental).
- Tested headless (`test_assembly.mjs`, a synthetic STEP built with replicad) and in a browser (`test_ui_assembly.mjs`, desktop and phone, with a 200-part, 490k-triangle timing run; `test_ui_design.mjs`: import, design, heat and airflow from the header; `test_ui_demo.mjs`: the two client demos end to end with a mocked model, the loop, thermal by prompt and the phone path).

**Checks** (Check pane, and the design loop's check step whenever the kernel is OCCT): interference between each keep-out and the shell or cap (exact boolean volume), wall from each part to the outer skin (exact BRepExtrema distance, `clearance + extra`), emitter beam path clear, contacts exposed, switch travel free, rear insertion sweep clear, build volume in the print orientation (A1 mini 180 mm cube by default, `settings.printVolume`), plus volume, mass, envelope and overhang share (area of faces more than 45 degrees past the build direction, from the tessellation, so it is approximate). The result has the same shape as the reference checker's scorecard JSON. The sampled min-wall estimate of the mesh checks is not used on this path (distances are exact); a global min-wall metric is only reported when requested.

## Kernel limits

Manifold solids are watertight meshes, not NURBS B-reps (see above for the OCCT path). The OCCT path is slower: the template builds in about 3 s (monolith/bullet) and about 20 s (cell, 24 to 30 rounded cutters) in Node; in the browser the first build also pays the wasm download and compile. A wasm trap in Open CASCADE (rare, on degenerate parameters) marks the worker for restart and is reported as a failed feature with the stage name.

## Build and run

```
npm ci
npm run build    # writes dist/
npm test         # headless kernel + design-loop tests
npm run serve    # http://localhost:8765
```

Serve `dist/` over http(s); opening `index.html` from `file://` blocks the STEP reader's wasm fetch.

## Licence

Covered by the repository licence, [PolyForm Noncommercial 1.0.0](../LICENSE). Third-party components keep their own licences; see [THIRD_PARTY.md](THIRD_PARTY.md).
