# CC-7 status: E5 real part shapes

Branch `claude/cc-7-real-part-shapes` from `main` (with CR-1). Design note: `docs/notes/E5.md`, with the owner's answers 1a (accept the small size gain) and 2a (a large STEP dropped from autosave is fine for now; IndexedDB is a later session). No new dependency. Nothing under `forge/src/ecad/`.

## Done list (docs/BUILD_PLAN.md, E5)

| Done item | Status | Evidence |
| --- | --- | --- |
| The exact interference and wall checks run against part shapes | **Met** (with `partShapes: 'real'` on the board; box stays the default) | `test_shapes.mjs` "checks against shapes": a post turned 30 degrees about x and z. Against the real-mode shell its box overlaps material by more than 1 mm³, its bound B-rep solid does not; the wall measured from the solid is at least the box's; every row carries `measured: 'shape'` and its detail says "measured on the part's shape". Box mode rows are word for word as before. Parts that cannot use a solid are checked as their outline or box and the row says why (STEP not in the saved project, not bound, over 400 faces, a cluster). |
| On a board with a tall angled part the envelope is smaller than the box version | **Met**, by the margin the note predicted (owner answer 1a) | `test_shapes.mjs`: (a) a 20 mm cylinder lying along x near an edge, compact level 1: no larger on any axis, height 12.8 -> 12.6 mm, outer volume 26416 -> 25936 mm³; the box corner fails the wall that the solid passes. (b) the turned post: height 19.9 -> 18.8 mm, outer volume 41046 -> 38921 mm³. All exact checks pass in both. All-box plans are number for number what main makes (`fixtures/e5-box-plans.json`, made from `origin/main` by `tools/e5-box-plans.mjs`: every benchmark board and the starter, levels 0 to 2, screws, monolith and bullet). |
| An imported STEP body can take a fillet | **Met** on the OCCT kernel | `test_shapes.mjs`: a 20 x 20 x 10 STEP block through the `import` feature, vertical edges filleted at r = 1 and 2.5: valid, volume lower by (4 - pi) r² h within 0.5 %; scale 2 gives 32000 mm³. An STL or OBJ on OCCT fails in plain words ("a mesh builds on the Manifold kernel only..."). |
| Import time for the 200-part test assembly is reported | **Met** for Node; **Chrome not measured** (no browser in this sandbox) | Below. |

## How it works (as the note says)
- STEP bytes (`asset.stepB64`) stay the only stored B-rep. `asset.sig` (hash of the whole base64) and stable part keys `name#ordinal` are added on import; the signature used for caches is always made from the bytes held.
- Per board switch `pcb.partShapes: 'box' | 'real'` through the typed op `set_part_shapes` (validated, undoable, refits through the ops layer, respects a locked enclosure). Reachable by the in-app AI and the tool registry; named in the prompt, the tool description and `docs/EXTENSION_API.md`.
- In real mode a single part or keep-out gets a convex y-z outline (at most 12 points, skipped when it buys under 10 %) next to its box; the keep-out is that outline extruded along x and grown by the clearance; a prism that fails falls back to the box with a warning naming the part. The compact planner measures skin distance at the outline's points.
- The checks bind each part to one B-rep solid (greedy, unique, size and volume tolerances) and measure interference and wall on the placed solid (turned parts included).
- UI: a PART SHAPES chip row (BOX / REAL) under the assembly, explanation behind an `i` tip; files over 8 MB or 400 solids say why REAL is not offered until asked.

## 200-part assembly (`node tools/e5-measure.mjs --build`, Node 22, this sandbox)
Synthetic board 180 x 120 with 199 parts (chips, standing caps, rolls along x, identical nuts), made in code: STEP 2.27 MB (3.03 MB base64).

| Step | ms |
| --- | --- |
| Preview read (occt-import-js) | 2446 |
| B-rep read (replicad `importSTEP`) | 1019 |
| Bind 200 parts to 200 solids (0 unbound) | 30 |
| Outlines for all 200 parts | 43 |
| `design_enclosure` box / refit to real | 1268 / 1220 |
| Build box / real | 6065 / 4059 |
| Exact check box / real (38 components: 32 on solids, 6 cluster boxes) | 3579 / 3420 |

Peak RSS 684 MB. Targets in the note: outlines under 100 ms (43), binding under 3 s (0.03 s), real check within 2 s of box (faster here). The check does not pass on this synthetic layout in either mode (same rows); it is a timing fixture, not a design. Bundle: `app.js` +8 KB, `occt-worker.js` +6.7 KB, `timing.js` +5.7 KB.

## Benchmark
`npm run benchmark`: rules 9/9 (real-model run skipped, no key). `node tools/benchmark/run.mjs --architecture clamshell --no-real`: 9/9. Same as before this branch.

## Tests
- `npm test` headless list (76 files incl. new `test_shapes.mjs`, 11 tests): 1043 tests, 1042 pass, 0 fail, 1 skipped (as on main), exit 0 (`node --test --test-concurrency=4`). One failure on the way (a stale preview for swapped bytes under a stored signature, `test_assembly.mjs`) was fixed by always hashing the bytes. `test_kernel.mjs`: exit 0.
- Playwright: `test_ui_shapes.mjs` (phone 390 x 844, touch: import a code-made STEP, design, tap REAL then BOX, rows change, plan comes back) is in the `npm test` chain. **Not run here: no Chromium in this sandbox; it skips without Playwright.** CI must run it.

## Not done / limits
- Clamshell, snap and slide cavities and clusters keep boxes; outlines are convex (no concave keep-outs), sections do not follow the shadow (note: out of scope).
- A project reopened after autosave dropped a STEP over 4 MB checks against outlines and says "import it again" (owner 2a). No re-import flow.
- Preview read still on the main thread.
- `docs/FORGE_ROADMAP.md` still says B-rep on import is "not yet"; left for T2 / close-out, as CR-1 did.
