# Alloy Forge: Play Console answer sheet

> Only the **deltas** from `Personal-Tracker/store/HOUSE_DEFAULTS.md`, in the shape of the
> csapp (Ping) sheet.
>
> Written 2026-11-29 from `claude/default-store-listings-u991hc` (base `f8f43357`): `forge-mobile/`
> (Capacitor 8.6.3 shell, Gradle files, manifest, workflow `forge-android-release.yml`), the
> `forge/` source it wraps, `forge/README.md`, `forge/THIRD_PARTY.md`, `docs/FORGE_ROADMAP.md`.
> Nothing was built or run for this sheet and no device was available. Every behaviour below is
> "read from source".

| | |
|---|---|
| applicationId | `com.asoc.alloyforge` (permanent once uploaded; `forge-mobile/README.md` says the same) |
| Version | `0.2.0` (versionCode `1`) |
| minSdk / targetSdk / compileSdk | `24` / `36` / `36` |
| Category | **Tools** (alternatives: Productivity, Art & Design; owner's call) |
| Contact email | `alloyforge@asystemofcells.com` |
| Website | `https://asystemofcells.com/alloyforge` |
| Privacy policy | `https://asystemofcells.com/alloyforge/privacy` (working copy: `privacy-policy.md`) |
| Publisher | A System of Cells |

**The owner must create, before submission:** the page `https://asystemofcells.com/alloyforge`,
the page `https://asystemofcells.com/alloyforge/privacy` (200 to a logged-out reader) and the
mailbox `alloyforge@asystemofcells.com` (must deliver). None of these is in this repo and none was
checked. The slug and mailbox are the brief's proposals; confirm them.

## Where this stands

- Forge is a "working beta" web app (`README.md`, 2026-11-25). The Android app is a Capacitor
  shell around `forge/dist`: one `BridgeActivity`, no Capacitor plugins
  (`capacitor.plugins.json` is `[]`), permission `INTERNET` only.
- The web app builds and has headless Node tests and Playwright smoke tests on desktop
  Chrome (`docs/FORGE_ROADMAP.md`: "No real-browser or mobile run yet" for OCCT; only headless
  Chrome). **Nothing has run in an Android WebView.** `forge-mobile/README.md` itself lists as not
  verified on a device: loading the roughly 30 MB WebAssembly CAD kernel in a phone WebView,
  memory use, the AI copilot's cross-origin calls to a model endpoint (a WebView can be blocked
  by CORS where a browser is not), and the Runner consent flow.
- **The roughly 30 MB WebAssembly kernel has not been tested in a phone WebView.** The assets
  are `occt/replicad_single.wasm` (about 22 MB, per the roadmap), `occt-import-js.wasm` and the
  Manifold WebAssembly in `app.js`. Whether they load, how long they take, and whether the app
  survives the memory on a mid-range phone are all unknown. The listing says "not yet tested
  across a range of phones" for this reason; the stronger fix is a device run before upload.
- Nothing has been submitted to Play. No upload key is documented in the repo; release signing
  reads `ALLOYFORGE_KEYSTORE_PATH`, `ALLOYFORGE_KEYSTORE_PASSWORD`, `ALLOYFORGE_KEY_ALIAS` and
  `ALLOYFORGE_KEY_PASSWORD` from the environment, and without the path the release is **unsigned**
  (`app/build.gradle`). Whether the CI secrets exist is not known from the repo.

## Blockers before the first upload

1. **Export from the Android app probably does not work.** Forge exports by creating a Blob URL and
   clicking an `<a download>` link (`forge/src/main.js`, function `download`). Capacitor 8.6.3's
   Android sources contain no `DownloadListener`, and the shell installs no Filesystem or Share
   plugin, so a download from the WebView most likely does nothing. This is the core output of a
   CAD app (STL, OBJ, STEP, project JSON). **The listing therefore does not claim any export.** Fix
   needs code (a plugin and a branch in `download`), which this task did not do. Test on a phone
   before changing the copy.
2. **The signed-bundle workflow looks mismatched to the project.**
   `forge-mobile/android/app/capacitor.build.gradle` sets Java 21 source and target
   compatibility, and `forge-android-release.yml` installs **Java 17**. Capacitor 8 needs 21. If
   that is right, the bundle step fails with an unsupported release version. Unconfirmed; the
   workflow has no recorded successful run. Also, `forge-mobile/README.md` says the workflow
   triggers on a `v*` tag, but the file triggers on **`forge-v*`** (and on manual dispatch).
3. **No uploadable artifact.** No signed AAB exists. The workflow produces a signed AAB and APK as
   workflow artifacts and never uploads to Play. Let Play manage the app signing key and keep this
   one as the upload key.
4. **Backup is on.** `android:allowBackup="true"`. The app keeps its project, settings and (if the
   user ticks Remember) the AI key and the Runner token in the WebView's local storage, which is in
   the app's data directory. Android Auto Backup can copy that data to the user's Google account.
   Whether the WebView's storage is included in a backup was not verified. The policy says the
   storage is not encrypted by the app and states the backup possibility plainly. The fix is to set
   `allowBackup="false"` or add backup rules (code change, not done here). **The listing's and
   the web README's "stays on the device" wording must not be strengthened until then.**
5. **Cleartext and local models.** The manifest sets no `usesCleartextTraffic` and no network
   security config, and Capacitor's `allowMixedContent` is false with the app served from
   `https://localhost`. At targetSdk 36 plain `http://` is blocked by default. So the web README's
   example of a local model at `http://localhost:11434/v1` (Ollama) will likely not work in this
   app, and a Runner on a plain-http LAN address likely will not either. Not tested. The listing
   says only "over HTTPS".
6. **The "Claude (built in)" provider is a dead option on Android.** It works only when the page
   is hosted where `window.claude` exists (`forge/src/ai.js`); the dropdown still lists it, and the
   error message is "Built-in Claude is only available on the hosted page". The default provider is
   Anthropic with a key, so first-run is fine, but a reviewer may tap it. Decide whether to hide it
   in the app build.
7. **`FileProvider` paths are broad.** `res/xml/file_paths.xml` declares `external-path` with path
   `.` (the whole shared storage root) and `cache-path`. The provider is not exported, so nothing
   outside the app can reach it without a grant, and no code in the shell uses it. Capacitor's
   template default; consider narrowing it.
8. **`minifyEnabled false`** in release. Not a Play blocker.
9. **Store assets are missing.** See `fastlane/metadata/android/en-US/images/README.md`.
10. **Version labels disagree.** `versionName` is `0.2.0`, `forge-mobile/package.json` is `0.1.0`,
    and the Cordova `config.xml` widget says `1.0.0`. Only `versionName`/`versionCode` reach Play.

## Licences: what they mean for the listing

| Path | Licence | Meaning |
|---|---|---|
| repository root, `forge/`, `forge-mobile/` shell code, `docs/` | **PolyForm Noncommercial 1.0.0** | **Source-available, not open source** (the licence limits commercial use, so it is neither OSI-approved nor free software). Never write "open source" or "free software" for Forge. The licensor (the owner) may distribute a free listing on Play; users get the app only for noncommercial purposes. Say so (the listing does). A Play listing that is free for everyone is a decision about the commercial-use story: `docs/ALLOY_FAMILY.md` plans a paid commercial edition and a white-label edition, and a company installing the free app from Play for work is outside the licence. Decide whether to say so in-app. |
| F-Droid | | **Not eligible**: F-Droid requires a free-software licence (`HOUSE_DEFAULTS.md` 6.1). Do not add F-Droid metadata expectations. The `fastlane/` layout is for Play only here. |
| three.js (MIT), Manifold (Apache-2.0), replicad (MIT), d3-delaunay (ISC) | permissive | Bundled in `app.js` and `occt-worker.js`. Licence texts: the repository keeps notices in `forge/THIRD_PARTY.md`; the build copies two LGPL texts into `dist/` (`LICENSE.occt-import-js.txt`, `occt/LICENSE.replicad-opencascadejs.txt`). Whether the MIT and Apache notices are reachable inside the installed app is **not verified**. |
| occt-import-js, replicad-opencascadejs (Open CASCADE) | **LGPL-2.1** (with the OCCT exception) | Shipped as separate, unmodified files. `forge/THIRD_PARTY.md` explains replaceability as "replace those two files and reload". **In an Android APK that is not possible for a user** (the app is signed and its assets are read-only). Whether that satisfies the LGPL's relinking intent is a question for counsel; the source offer is the repository link. |
| Fonebrew loop-schema concepts | `LICENSE-PENDING` upstream | `forge/THIRD_PARTY.md` says the licence "is to be confirmed before any redistribution outside this repository". **Publishing on Play is redistribution outside the repository.** Resolve before upload. |

"Alloy Slicer" is licensed differently (AGPL-3.0); nothing is shared between the apps.

## App access

The house default "All functionality is available without special access" is true for everything
except the AI copilot, which needs the reviewer's own key and endpoint, and the optional Runner,
which needs a server the reviewer does not have. Recommended: choose **All or some functionality
is restricted** and give these instructions, or keep the house default if the owner accepts that
AI and Runner are optional extras (Open question 3). Never give a reviewer your own key.

| To see | Needs |
|---|---|
| Parameters, features, enclosure wizard, viewport, checks | Nothing |
| AI copilot | An API key and HTTPS endpoint of the reviewer's own (Settings, AI provider) |
| Runner analysis | A server running `runner/`; skip |

## Data safety

Google's definition: any transmission off the device, including to a third party the user chose. A
System of Cells receives nothing and runs no server the app uses. The code has no analytics,
advertising or crash-reporting dependency (the shell's only dependencies are AndroidX and
Capacitor). So "we collect nothing" is true. It is **not** "nothing leaves the device". Declare for
the build as it stands:

| Question | Answer |
|---|---|
| Collect or share any required user data types? | **Yes**, for the optional AI copilot. (Alternative: No, if the owner relies on the user-initiated-action wording. Neither is a Google finding. Re-read the live form.) |
| Types | **Other user-generated content**: on each AI request, the design document as the model sees it (`projectForAI`: parameters, features, bodies, settings, plus a build summary and the current selection), the chat history, and what the user typed; for "words in a field", that field's context. The design loop sends several such requests in a row after the user starts it. Imported STEP or STL geometry is not sent as a mesh, but the design's feature list and parameter names may describe it. The API key goes in a header to the same address. If you consider the user's text prompts a separate type, add "Other user-generated content" only (one type covers both). |
| Optional | **Yes.** There is no AI request until the user enters a key and sends a request. |
| Purpose | App functionality |
| Processed ephemerally | Do not claim it. |
| Shared | **Recommend Yes** (the AI service the user configures), as in the csapp sheet. |
| Encrypted in transit | **Yes** only if the user enters an `https` address, which the app does not enforce (any base URL is accepted, including `http://`; at target 36 Android blocks plain http, so in practice it is https). Answer Yes; state the caveat to the owner. |
| Runner | Geometry (triangle meshes of the bodies, with counts) and the Runner token go to the address the user typed in Settings, only after the user presses Run and confirms a dialog. An AI tool, the design loop or a scorecard check cannot upload (`forge/README.md`). Treat it under the same "Other user-generated content", optional, user-chosen recipient. Not exercised on a device or against a real solver. |
| Extensions | The user can install a package from a file or a URL. A URL install sends a plain GET (no credentials, no referrer) and so shows the user's IP address to that host. Installed packages run in Workers and can call the network only through permissions the user approved at install. This is user-installed third-party code; the policy says so. |
| Data deletion | There is no account and the developer holds nothing. Uninstalling or "Clear storage" removes the stored project, settings, key (if remembered), Runner token, installed packages and cached results. The app has Forget-key behaviour (the Remember box) but a general "delete my data" control was not verified. Do **not** answer "Users can delete data in the app" without checking. Anything an AI provider or a Runner received is outside the app. |

Other App content answers are the house defaults: ads **No**, Advertising ID **No** (no ad
dependency), financial / health / news / government / COVID **No**, target audience **18 and over**.

## Permissions

Read from `forge-mobile/android/app/src/main/AndroidManifest.xml`. Re-check the merged manifest of
the AAB.

| Permission | Why |
|---|---|
| `INTERNET` | The AI copilot's request to the endpoint the user enters; the optional Runner; an extension download by URL the user types; extension network permissions the user approved. |

No other permission is declared. The WebView file chooser (for STEP and STL import) uses the system
picker and needs no storage permission. No camera, microphone, location, notification or Bluetooth
permission. `MainActivity` is exported as the launcher only. The app uses a WebView
(Android System WebView must be installed and recent; the README does not say which version the
WASM and WebGPU paths need).

## Target API and platform behaviour

- `targetSdk 36` meets Play's rule that new apps and updates must target 36 from 2026-08-31 (same
  page the csapp sheet cites; re-check at submit time).
- 16 KB pages: the shell has no native libraries of its own (the CAD engine is WebAssembly in
  assets). Capacitor 8.6.3 AARs were not inspected for `.so` files. Confirm on the AAB.
- Edge-to-edge is enforced at 36. The template theme and the web app's safe-area handling were not
  checked on a device.

## Content rating, UGC and AI content

- Questionnaire: `Utility, Productivity, Communication, or Other`, every question **No**.
  Expect Everyone; the rating is IARC's output.
- AI: the copilot generates edits to the user's own design on the user's request. Google's
  AI-generated-content policy asks for in-app reporting or flagging for apps that generate content
  with AI, and scopes out productivity features that improve an existing feature. There is no report
  UI. Unresolved, same as the csapp sheet.

## Listing gate

No device was available. Every claim below needs an owner check on a phone before upload. Do not
upload until a row is ticked or the sentence is cut.

| Listing claim | Repo evidence | Status |
|---|---|---|
| App starts and the viewport renders in the Android shell | `forge-mobile/README.md` lists WebView loading as not verified | **NEEDS-DEVICE-VALIDATION. Blocking.** |
| Loads the WebAssembly kernels (about 30 MB total) and builds a design | not tested in a WebView | **NEEDS-DEVICE-VALIDATION. Blocking.** Record load time and memory. |
| Parameters and expressions; ordered features; patterns, mirrors, lid/base split | `forge/README.md`, `npm test` | NEEDS-DEVICE-VALIDATION |
| Enclosure wizard | README | NEEDS-DEVICE-VALIDATION |
| Bodies as layers; locks | README | NEEDS-DEVICE-VALIDATION |
| Move and rotate with snapping, written back as expressions | README | NEEDS-DEVICE-VALIDATION (touch gestures) |
| Checks: print volume (default 180 mm cube), interference, min wall estimate | `src/checks.js` | NEEDS-DEVICE-VALIDATION |
| Pick, measure, section, volume and mass | README | NEEDS-DEVICE-VALIDATION |
| Light and dark themes | README | NEEDS-DEVICE-VALIDATION |
| AI copilot with Anthropic or an OpenAI-compatible HTTPS service | `forge/src/ai.js` | **NEEDS-DEVICE-VALIDATION. CORS in a WebView is explicitly unverified.** |
| Key and design go only to the address entered; choose not to remember the key | `ai.js`, Remember checkbox | Code-true; confirm on device and check what Android backs up (Blocker 4). |
| Typed ops, validated, one-tap undo, locks respected | README | NEEDS-DEVICE-VALIDATION |
| "Words in a field" | README | NEEDS-DEVICE-VALIDATION |
| Open STEP and STL | README | NEEDS-DEVICE-VALIDATION (WebView file chooser, STEP wasm) |
| Runner: sent only after Run and confirm | `forge/README.md`, `api.js` consent check | Code-true; consent flow explicitly unverified on device |
| Licence and credits paragraph | `forge/THIRD_PARTY.md`, `LICENSE` | True from the repo. Fonebrew licence pending (see Licences). |

**Cut from the listing (not claimed):** any export (STL, OBJ, STEP, project JSON), see Blocker 1;
local models and Ollama (Blocker 5); the built-in Claude option; the analysis packages (thermal,
structural, airflow), which `forge/README.md` marks `estimate` and which ran only on a software
WebGPU adapter; the Runner solving anything (Elmer never ran); true B-rep, fillets, STEP export
quality (no FreeCAD check, README roadmap); the PCB enclosure template and tagging (the OCCT
kernel is unverified on phones); the design loop; speed claims; "works offline" (nothing proves
every asset loads offline in the shell, though all are bundled); the client engagement mentioned
in `docs/ALLOY_FAMILY.md`.

## Open questions for the owner

1. **Is a preview acceptable on Play at all** before a device run proves the WebAssembly kernel
   loads? The sheet recommends internal testing only until it does.
2. **Fix export** (Filesystem and Share plugin, or another route) before listing, or ship without
   it and say so.
3. **App access wording** (restricted with instructions, or house default).
4. **Set `allowBackup` to false** (or add backup rules); decide who edits `AndroidManifest.xml`.
5. **Hide "Claude (built in)"** in the Android build.
6. **Fonebrew `LICENSE-PENDING`:** resolve before redistributing on Play.
7. **Java 17 vs 21 in the release workflow** and `v*` vs `forge-v*` in the README; run the workflow
   once.
8. **A free Play listing under PolyForm Noncommercial:** confirm that is the intended commercial
   story; whether to add an in-app notice about commercial use.
9. **Category** (Tools, Productivity or Art & Design) and the exact web address slug.
10. **Icon and graphics.** Only the Capacitor template icon exists.
11. **Public listing or internal track**, and the account type (closed-test rule for a personal
    account created after 2023-11-13: 12 testers for 14 days).

## Contradictions found in the repo

- `forge/README.md` and root `README.md` say the only network calls are to the model endpoint the
  user configures (the Slicer adds a printer). The same README documents the Runner (a second
  user-set address) and installing an extension from a URL (a third kind of request), and the
  extension API has an `api_net_fetch`. `CLAUDE.md`: "no backend calls besides the model endpoint".
  All are user-initiated, none is ours, but the sentence is not exact.
- The web README says "the key stays in the browser"; in the Android shell `allowBackup` is true.
- `forge-mobile/README.md`: workflow triggers on a `v*` tag; the workflow file triggers on
  `forge-v*`.
- Java 17 in the workflow vs Java 21 in `capacitor.build.gradle` (above).
- Version `0.1.0` (package.json), `0.2.0` (Gradle), `1.0.0` (Cordova widget).
- The web README suggests Ollama at `http://localhost:11434/v1`; the Android shell very probably
  cannot reach plain http (Blocker 5).
- `forge/THIRD_PARTY.md` says the OCCT LGPL files can be replaced and the page reloaded; true for a
  hosted site, not for a signed APK.

## Pre-submit checklist

- [ ] Run the app on a phone: kernel load, a build, the AI copilot against a real endpoint (Listing gate)
- [ ] Decide export; implement it if the listing is to claim it
- [ ] Decide `allowBackup`, the dead Claude option, the Java version and the tag pattern
- [ ] Resolve the Fonebrew `LICENSE-PENDING` note
- [ ] Create the website page, privacy page and mailbox; confirm 200 and delivery
- [ ] Create the upload keystore and repository secrets; run the workflow; inspect the AAB (manifest, permissions, 16 KB, assets)
- [ ] Render a 512 px icon and a 1024 x 500 feature graphic; take real screenshots of the demo template
- [ ] Re-check Google's target-API rule and the live Data safety wording
