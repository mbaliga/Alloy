# SL-1: Slicer engine comparison and decision record

Date: 2026-12-17. Step: SL-1 in `docs/BUILD_PLAN.md` ("Close the engine decision").

This note compares the three engine routes in plain words, records the owner's
decision, and says what is still needed before SL-1 can be called done. It is a
planning note. It changes no code and no gate.

**No gate threshold moves.** The 85 % source-lineage threshold (G2) and the 2 %
print-time and 2 % filament tolerances (G3) stay exactly as they are. Nothing
in this note proposes loosening them, and no later step should.

## 1. Where the numbers come from

Short names used below: **Roadmap** is `docs/SLICER_ROADMAP.md`. The rest are
in `android/docs/`: **Evaluation** (`UPSTREAM_EVALUATION.md`), **Lineage
audit** (`G2_SOURCE_LINEAGE_AUDIT.md`), **Port plan**
(`OFFICIAL_ORCA_G2_PORT_PLAN.md`), **Gate log** (`GATE_STATUS.md`) and
**Integration note** (`NATIVE_ENGINE_INTEGRATION.md`).

No gate was re-run for this note. Every number is quoted from those files.
The newest evidence is from 2026-10-25.

## 2. The three routes

All three are AGPL-3.0. Alloy Slicer is AGPL-3.0 for that reason, and it stays
so whichever route is taken. The third-party notices and the credit chain
(SliceBeam, OrcaSlicer-Mobile, OrcaSlicer, PrusaSlicer / Slic3r, BambuStudio)
must be kept. See `android/THIRD_PARTY.md` and `android/THIRD_PARTY_NOTICES.md`.

### Route 1: the OrcaSlicer-Mobile fork tree (what the optional engine is today)

**What it is.** The engine tree taken from
`CodeMasterCody3D/OrcaSlicer-Mobile@d996a9c`, a one-maintainer fork of
SliceBeam that swaps in an Orca `libslic3r`. It lives in
`android/app/src/main/jni/libslic3r/` and is built only when
`-PalloyNativeEngine=true` is passed. The docs class it `legacy-unverified`.

**Gate evidence.**

- G2 lineage: **FAIL**. First audit (2026-08-23): 250 of 488 common files
  match, 51.23 % (Roadmap, section 2). Re-audit (2026-10-18): 314 of 479,
  65.55 %, with 157 files different and 8 missing at the best candidate commit
  (Lineage audit). Both are below the unchanged 85 % threshold.
- G3 parity: **FAIL** at the unchanged 2 % (Gate log, 2026-10-25, run
  40066724622). All four fixtures fail print time. The 2026-10-24 entry gives
  the time gaps: cube 14.37 %, supported overhang 17.68 %, thin wall 13.23 %,
  travel obstacle 9.49 %. Filament misses by 2.03 to 2.65 % on three fixtures.
- What does work: it builds in CI, and the app passed 222 instrumentation
  tests with 0 failures (Gate log, 2026-10-25). That is software QA only.
- G1 has no recorded pass (Roadmap, section 3).

**Work left.** A file-by-file review of all 479 mapped files, then restoring
them one coherent change at a time (Lineage audit, "Prioritized review").
Every row in the retained manifest is still `UNREVIEWED`. Then G3 again.

**Risks.** Six sampled files have no exact match anywhere in official Orca
history, so their origin may never be provable. Raising the percentage by
copying files over is explicitly ruled out by the audit. The fork has one
maintainer and calls itself alpha. Even at 85 % the G3 gap would remain.

### Route 2: SliceBeam "Path B" (PrusaSlicer-derived core)

**What it is.** `utkabobr/SliceBeam@12b370c`, an Android slicer built on a
PrusaSlicer core, with experimental Orca profile import. It was the first
fallback in the Evaluation and was "activated" on 2026-08-23.

**Gate evidence.**

- G3 parity: **FAIL** at the strict 2 %. Example: cube print time +6.31 % and
  filament +13.21 % against Orca 2.4.2 reference slices (Roadmap, section 2).
  The Roadmap quotes these from the `stage1-*` branches, which are archived
  and not on `main` (`docs/CONSOLIDATION.md`).
- G1 for it did not pass (Roadmap, section 2).
- The documents call it "not parity-qualified, not printer-ready".

**Work left.** Make a PrusaSlicer core produce Orca's output for Bambu
profiles within 2 %. That means porting Orca behaviour into a different
engine, with no end in sight.

**Risks.** It is a different slicer from the reference. A 13 % filament gap
is not a tuning problem. Bambu profile fields can fall back silently to Prusa
defaults, which G4 forbids. This route cannot reach parity without a
threshold change, and thresholds do not change.

### Route 3: a clean Android port of official OrcaSlicer

**What it is.** The official OrcaSlicer source, pinned at commit `ff9ce434`
as the submodule `android/third_party/orca-official`, built for Android as its
own target with a new, narrow JNI layer (Port plan).

**Gate evidence.**

- Source snapshot: done. The pinned source and its licence notices are
  verified by a manifest (Port plan, stage 1).
- Compile and link probe: **PASS** on 2026-10-13 (run 38365197013). The exact
  official `libslic3r` source list built as a separate ARM64 static target and
  linked into a probe library (Port plan, stage 2).
- That is all. The probe is "not integrated". There is no JNI adapter, no
  slice, no G2 run on the imported tree, and no G3 or G4 result.

**Work left** (Port plan, stages 2 to 5): finish the Android build closure as
a separate target, write the JNI adapter, then run G2, G3 and G4 against the
same official desktop revision. Bambu TreeSupport3D (G5) and the physical
printer gates come after.

**Risks.**

- Size. The Port plan counts 384 changed, added or removed files between the
  current tree and official `src/libslic3r`.
- The G3 gap may partly survive. Some of it is not about engine lineage: the
  two sides report different time metrics (`model_printing_time` against
  `estimated_printing_time`), the startup purge is not modelled, and the Bambu
  template hooks add conditional travel (Gate log). Those need fixing on any
  route.
- Build weight. The native CI job has a 360 minute limit
  (`.github/workflows/alloy-native-build.yml`).
- New dependencies (OpenCV, libnoise) each need a licence notice.

### Side by side

| | Route 1: Mobile fork | Route 2: Path B | Route 3: official port |
|---|---|---|---|
| G2 lineage (85 %) | FAIL, 51.23 % then 65.55 % | not the Orca engine at all | not run; source is the pinned official tree |
| G3 parity (2 %) | FAIL, time 9.49 to 17.68 % | FAIL, cube +6.31 % time, +13.21 % filament | not run |
| Runs on a phone today | yes, optional build | no | no, compile and link only |
| Provenance | partly unprovable | clear, but wrong engine | clear by construction |
| Licence | AGPL-3.0 | AGPL-3.0 | AGPL-3.0 |
| Can it pass without moving a threshold | unlikely | no | the only route where it is plausible |

## 3. Decision

**Decision: route 3, official OrcaSlicer port (owner, 2026-12-17).**

Why, in short: routes 1 and 2 have each failed a gate that the documents say
must not be loosened. Route 3 is the only one whose source lineage is clean by
construction, and it compares like with like at G3, because the phone and the
desktop reference run the same pinned source.

What the decision does **not** say:

- It does not say route 3 has passed anything. It has passed a compile and
  link probe only.
- It does not promote any engine. `NATIVE_ENGINE_VERIFIED` stays false.
- It does not allow printing. The Slicer stays NO-GO for printing and for
  Bambu Handy handoff until G3 passes (Roadmap, section 5).

Routes 1 and 2 are rejected. Their code keeps its AGPL notices while any of
it stays in the repository.

## 4. What SL-1 still needs to close

SL-1's Done list has two parts. The first, "one route is chosen and
recorded", is met by this note. The second, "the rejected trees are removed
from the shipping build", is **not met yet**.

### 4.1 What "the rejected trees" are in this repository

| Tree or switch | Route | In a build today? |
|---|---|---|
| `android/app/src/main/jni/libslic3r/` (about 630 files) | 1 | Only with `-PalloyNativeEngine=true`. It is the `slic3r` target in `android/app/CMakeLists.native.txt`. |
| `android/app/src/main/jni/slicebeam/` (JNI bridge, `beam_native.cpp`) | 1 and 2 lineage | Only with the same flag. |
| `android/app/src/main/jni/libslic3r_old/` (about 530 files) | 2, by its PrusaSlicer headers | **No.** `CMakeLists.native.txt` does not name it, and nothing else in `android/` does. It looks like dead source. CX-11 should confirm before deleting. |
| Gradle flags `alloyNativeEngine`, `alloyNativeEnginePrebuiltDir`, `alloyNativeEngineVerified`, `alloyPhysicalPilot` in `android/app/build.gradle` | 1 | They select and label the route 1 engine. |
| Workflows `path-b-g1-slicebeam-source-build.yml`, `path-b-g2-prusa-provenance.yml`, `g1-orca-mobile-source-build.yml`, `g2-orca-engine-provenance.yml` | 1 and 2 | Manual-only lanes whose red result is the recorded status. |
| Route 2 helpers such as `android/parity/build_path_b_prusa_config.py` and `android/ci/identify_slicebeam_prusa_engine.py` | 2 | Tooling only. |

Two facts matter for timing:

1. **The default build already ships no native engine.** With the flag off,
   `jniLibs.srcDirs` is empty and the app uses `LegacyOfflineEngine`, the
   Java fallback. The only lane that packages route 1 into a release-shaped
   APK is `.github/workflows/android-release-candidate.yml`, which passes
   `-PalloyNativeEngine=true`.
2. **Route 3's probe still leans on route 1.** The probe needs
   `alloyNativeEngine=true`, lives in the same CMake file, and compiles one
   file from the legacy tree (`jni/libslic3r/MeshBoolean.cpp`). The native
   STEP importer and OCCT booleans are also behind the same flag.

### 4.2 Proposed timing: two steps

**Step A, now (small, safe).**

- Delete `libslic3r_old/` once CX-11 confirms nothing builds from it.
- Retire the two Path B workflows and the route 2 helper scripts, or mark
  them archived. Keep the notices.
- Take route 1 out of the release-candidate lane: the release candidate
  builds without `alloyNativeEngine` until route 3 is ready.
- Fix the document contradictions in 4.3.

After step A, no shipping build contains a rejected tree. Route 1 remains in
the repository only as an opt-in evidence build.

**Step B, later (the real removal).** Delete `jni/libslic3r/`, the SliceBeam
JNI bridge and the legacy flags when route 3 has a working JNI adapter and has
passed G2 and the smoke slice (Port plan, stage 3 and the G2 part of stage 4).
Until then route 1 is the only engine that produces G3 evidence, runs the
pilot fixtures and hosts the STEP importer, and the route 3 probe builds
beside it.

**Recommendation: step A now, step B when route 3 passes G2 and slices.**

### 4.3 Document contradictions to fix (from Roadmap, section 6)

1. `UPSTREAM_EVALUATION.md` still shows G2 "not passed" and G3 and G4
   "blocked". G2 failed and G3 has been run. Add the decision and a pointer
   to this note.
2. `G1_BOOTSTRAP.md`, `LINUX_ALTERNATIVES.md`, `LINUX_DESKTOP.md` and
   `V1_IMPLEMENTATION.md` call Path B "current". It is rejected.
3. `OFFICIAL_ORCA_G2_PORT_PLAN.md` cites run 37739472063 and an
   "authoritative" G2 verdict in `GATE_STATUS.md`. The current gate log has
   neither. Restate G2 in the gate log with both numbers (51.23 % and
   65.55 %) and say which run each came from.
4. `android/README.md` says the app "embeds the pinned Orca `libslic3r`".
   Say plainly that it is the OrcaSlicer-Mobile fork tree, rejected at G2.
5. `NATIVE_ENGINE_INTEGRATION.md` opens with a status from 2026-10-11 that
   says the build "is still running". Replace it with the decision.
6. `NO_SUPPORT_PLA_PILOT.md` tells the reader to wait for a stale run.
7. `STAGE_1_IA.md` says both "Implemented" and "Once explicitly approved".
8. `SLICER_ROADMAP.md` itself: section 2 says the engine decision is not
   closed, and S1 is open. Update both once step A is merged.

### 4.4 Open questions for the owner

1. **Removal timing.** Is the two-step timing in 4.2 acceptable as meeting
   SL-1's "removed from the shipping build"? The strict alternative is to
   delete the route 1 tree now. The app would still slice with the Java
   fallback, so it would not be left with no engine at all. But it would lose
   every native feature until route 3 lands: Arachne walls, tree supports,
   STEP import, OCCT booleans, the G3 evidence run and the pilot fixtures. It
   would also break the route 3 probe as it is wired today.
2. **Release candidate lane.** Is it right that the release-candidate workflow
   builds without a native engine until route 3 is ready?

## 5. Outline of CX-11 (SL-2: the parity gate on route 3)

`BUILD_PLAN.md` gives SL-2 one Done item: "Strict parity passes on all
fixtures in CI", thresholds unchanged. The Roadmap puts G2 before G3 (S2
before S3), so CX-11 has to carry both.

**Order of work.**

1. **Build closure.** Turn the compile and link probe into a real, separate
   `official-orca` shared library for arm64, with no file borrowed from the
   legacy tree. Record each new dependency and its licence.
2. **JNI adapter.** A new JNI namespace and version, so a legacy library
   cannot be loaded as the official one by mistake. Keep Alloy's bounded
   model staging, typed recipe serializer, cancellation, output limits and
   G-code safety scanner.
3. **Smoke.** Model read, slice, cancel and package validation on the ARM64
   emulator.
4. **G2.** Run the lineage audit on the imported tree against the pinned
   official commit. It must reach 85 % or more. Any Android change is an
   explicit, reviewed patch series, not an edit in place.
5. **G3.** Run the four fixtures (cube, supported overhang, thin wall, travel
   obstacle) against the same official desktop revision. First settle the
   known non-lineage causes: one agreed time metric on both sides, the
   startup purge modelled from the pinned machine sequence, and travel
   ordering explained. Then compare at the unchanged 2 %.
6. **Record.** Link the passing runs in `GATE_STATUS.md`, then do step B of
   4.2.

**Rules that carry over.** Do not loosen the 85 % or 2 % limits. Do not copy
or suppress Bambu macros to make numbers match. Do not add a fixed filament
constant. Do not stub official behaviour to get a build through. A green
build is not a qualified print.

**Does it need a heavier machine than a cloud task? Yes, in part.**

- The cloud sandbox has no Android SDK or NDK (`CLAUDE.md`). It cannot build
  the engine, run the emulator or produce G3 evidence. A cloud session can
  write CMake, JNI and tooling, and run the Python parity tests under
  `android/parity` and `android/ci`.
- Builds and gates run in GitHub Actions. The native job runs on a hosted
  `ubuntu-24.04` runner with a 360 minute limit, and it already builds the
  legacy engine, the probe, OpenCV, GMP and MPFR. Each try can take hours, so
  the loop is slow: expect a few attempts a day at best.
- If the official build plus instrumentation does not fit in 360 minutes, or
  the loop is too slow to converge, CX-11 needs the owner's own machine (or a
  self-hosted runner) with the Android SDK 35 and NDK 23.1.7779620 and a
  dependency cache. `BUILD_PLAN.md` already warns of this for CX-11.
- G3 is judged in CI either way. A local pass does not count until the CI
  lane shows it.

**Not in CX-11.** G4, G5, the physical pilot (SL-4), signing and release.
