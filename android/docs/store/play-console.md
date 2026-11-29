# Alloy Slicer: Play Console answer sheet

> Only the **deltas** from `Personal-Tracker/store/HOUSE_DEFAULTS.md`, in the shape of the
> csapp (Ping) sheet.
>
> Written 2026-11-29 from `claude/default-store-listings-u991hc` (base `f8f43357`): source,
> `android/app/build.gradle`, the manifest, `android/docs/GATE_STATUS.md` (newest entry
> 2026-10-25, head `67c464b`), `docs/SLICER_ROADMAP.md`, `android/THIRD_PARTY*.md`. Nothing
> was built, run or installed for this sheet and no device was available. Every behaviour
> below is "read from source", never "seen working".

| | |
|---|---|
| applicationId | `com.mbaliga.alloy` (permanent once published). A `.pilot` suffix is added **only** by the `alloyPhysicalPilot` CI lane (`applicationIdSuffix '.pilot'`, CI-debug-signed, native, unverified). That variant is evidence-collection only and must never be uploaded. |
| Version | `1.0` (versionCode `1`) |
| minSdk / targetSdk / compileSdk | `26` / **`35`** / `35`. See "Target API": Play needs 36. |
| Category | **Tools** (alternatives: Art & Design, Productivity; owner's call) |
| Contact email | `alloy@asystemofcells.com` |
| Website | `https://asystemofcells.com/alloy` |
| Privacy policy | `https://asystemofcells.com/alloy/privacy` (working copy: `privacy-policy.md`) |
| Publisher | A System of Cells |
| Store title | **Alloy Slicer** (the manifest label `app_name` is just **Alloy**; see Contradictions) |

**The owner must create, before submission:** the page `https://asystemofcells.com/alloy`, the
page `https://asystemofcells.com/alloy/privacy` (it must return 200 to a logged-out reader), and
the mailbox `alloy@asystemofcells.com` (it must deliver). None of the three is in this repo and
none was checked. The `/alloy` slug and the mailbox are the brief's proposals; confirm them.

## Where this stands

- The app builds and its Android acceptance suite passed on `67c464b` (222 connected tests,
  0 failures, 15 skipped, 2026-10-25). That is software QA only.
- **Slicing is not qualified to print.** The newest gate record reads "Android PASS, native
  instrumentation PASS, strict G3 FAIL / NO-GO" and "Status: NO-GO for printing and Handy
  handoff". All four G3 fixtures fail the 2 % print-time check; three miss the filament check
  by 2.03 to 2.65 %. G2 (source lineage) failed for the engine tree that ships; G4 runtime
  fidelity, G5 (Bambu TreeSupport3D), physical A1 Mini acceptance, A1 and P1S qualification,
  Bambu Handy acceptance, production signing and release approval are all open.
- Two newer commits (`be3feaf`, `0c0f17c`) changed a test constant and where probe artifacts are
  written. `GATE_STATUS.md` says neither has an exact-head native CI rerun. No gate changed.
- The ordinary build (`alloyNativeEngine` unset) ships **no native code** and uses the Java
  fallback engine (`LegacyOfflineEngine`: perimeters and clipped scanline infill, grid supports,
  all marked unverified). The native engine, STEP import and exact-solid modelling exist only in
  a native-enabled build. In the default build `PrinterReadiness` cannot report "can send", so
  **"Send to printer" does not appear**. The listing is written for that default build. If a
  native-enabled build is what you publish, the listing and policy must be re-read (see
  Open questions 1).
- Nothing has been submitted to Play. There is no upload key, no AAB lane that has run, and no
  `release/production-readiness.json` (only the all-PENDING template, which has 18 gates).

## Blockers before the first upload

1. **targetSdk is 35, Play requires 36.** New apps and updates must target API 36 from
   2026-08-31 (same rule as the csapp sheet; re-check Google's page at submit time). That date has
   passed. `android/app/build.gradle` also has `compileSdk 35`. Raising it is a code change this
   paperwork task did not make, and it needs a regression run (the acceptance suite targets 35).
2. **No signed, uploadable artifact.** CI signs with the Android debug key
   (`alloyCiDebugSign`) for QA. Production signing is listed "open" in `RELEASE.md`. The
   release-candidate workflow needs the organisation keystore secrets and a reviewed
   `production-readiness.json`. The production Gradle path (`alloyProductionRelease`) refuses to
   configure without that file and will not build until all 18 gates read PASS. Use Play App
   Signing and keep your key as the upload key.
3. **The production path cannot pass today**, by design: G3 fails and the physical gates are
   open. So the only honest Play track now is **internal testing** (or closed testing) of a
   build made without `alloyProductionRelease`. Decide whether that is acceptable (Open
   question 2).
4. **16 KB page size.** Play requires 16 KB-aligned native libraries for apps that target
   Android 15 and up. `ndkVersion` is `23.1.7779620` and the committed prebuilt libraries
   (`jniLibs/`, `occt/jniLibs/`) were not checked for alignment. The default build ships no native
   code, so this bites only a native-enabled build. Verify the AAB's `.so` alignment.
5. **`minifyEnabled false`** in release and `proguard-rules.pro` is a placeholder comment. Not a
   Play blocker. Noted because the csapp sheet checks it.
6. **Foreground service declaration.** The manifest declares three foreground services
   (`dataSync`, and `dataSync|connectedDevice`) and the matching permissions. Play Console asks
   for a declaration form per type, with a description and a short video, for apps targeting 14
   and up. See Permissions.
7. **Store assets are missing.** See `fastlane/metadata/android/en-US/images/README.md`.
8. **Licence obligations of distributing an AGPL-3.0 binary.** See Licences.

## Licences: what they mean for the listing

| Path | Licence | Meaning for Play | Meaning for F-Droid |
|---|---|---|---|
| `android/` | **GNU AGPL-3.0** (`android/LICENSE`), because the native tree is derived from SliceBeam, OrcaSlicer-Mobile, OrcaSlicer and PrusaSlicer | Distributing a binary on Play is allowed, but the AGPL requires the recipient to get the corresponding source. A store link to `github.com/mbaliga/Alloy` (folder `android`) is in the listing text. `THIRD_PARTY.md` says a native-enabled release "must ship the corresponding source offer". **No in-app licence or source-offer screen was found** (a search of `MainActivity.java` for AGPL, source and licence found only a model-catalogue note). Treat that as a gap. The Play terms and the AGPL's "no further restrictions" clause can clash for some apps; confirm with counsel, as `docs/CONSOLIDATION.md` D1 already says. | The licence qualifies in principle. **The tree does not**: it commits prebuilt binaries (about 40 `.so` files, prebuilt Boost and OCCT), which F-Droid will not accept, and the GMP/MPFR build is by script. Not a near-term path. |
| repository root, `forge/`, `docs/` | **PolyForm Noncommercial 1.0.0** | These are source-available, **not open source** (the licence restricts commercial use, so it is not OSI or FSF free). Do not call them open source anywhere. The Slicer listing does not rely on them. | Not eligible. |
| Bouncy Castle (`bcprov`, `bctls`) | Bouncy Castle licence (MIT style) | Fine. | Fine. |
| GMP and MPFR (LGPL-3.0+), libnoise (LGPL-2.1+), OCCT (LGPL-2.1 with exception), Boost, CGAL, OpenVDB, ICU | Their own | Native-enabled build only. Needs the complete component inventory and source offers that `THIRD_PARTY_NOTICES.md` says are still to be generated. | As above. |

The listing says "source code is published under the GNU AGPL-3.0" and names the engine lineage:
SliceBeam, OrcaSlicer-Mobile, OrcaSlicer and PrusaSlicer for engine code (all AGPL-3.0, per
`THIRD_PARTY_NOTICES.md`), and Bambu Studio's profile data for the printer and filament
profiles (each profile JSON records `bambulab/BambuStudio` commit hashes under `provenance`).
Bambu Studio is also the source of one adapted lightning-support pass inside the native tree. The
listing does not claim Bambu or Orca parity anywhere; the notices call the engine "experimental"
and "not Bambu Studio parity". Exact pins: SliceBeam `12b370c`, OrcaSlicer-Mobile `d996a9c`,
Bambu Studio `926a719` (for the lightning pass).

### Trademark

"Bambu Lab", "A1 Mini", "A1", "P1S" and "Bambu Handy" are Bambu Lab's marks. The listing uses them
only to say what the planning profiles describe, and says in its last paragraph that Alloy is
independent and not affiliated with, endorsed by or sponsored by Bambu Lab. Do not use Bambu's
logo, a photo of a printer or a Bambu Handy screenshot in any store graphic. Do not write
"official", "for Bambu Lab", "works with Bambu Handy" or "compatible" as a claim: no printer
acceptance and no Handy acceptance has happened (Handy handoff is NO-GO), and the app's own text
says "recipient compatibility is not yet verified". The app holds a `<queries>` entry for the
Bambu Handy package and a "Try Bambu Handy" share action; the listing does not mention either.
Whether Bambu is happy with the profile-derivation text is the owner's to confirm.

## App access

Choose **All or some functionality is restricted** and give instructions, or keep the house
default "all functionality available" if the owner accepts that printer pairing and Visualize are
optional extras (Open question 3). A reviewer needs no account:

| To see | Needs |
|---|---|
| Import, prepare, slice, inspect, export, project archive | Nothing. The app opens on an Alloy-authored example model; **Examples** reopens the others. |
| Printer discovery and pairing | A Bambu Lab printer on the same network in LAN/Developer Mode. A reviewer will not have one. Sending a job is locked in the default build whatever the printer. |
| Visualize (BYOK) | An HTTPS image-edit endpoint and key the reviewer supplies. Never give a reviewer your own key. Optional, off until used. |

## Data safety

Google's definition: any transmission off the device, to anyone, including a third party chosen by
the user. A System of Cells receives nothing, has no server the app talks to, and the app has no
analytics, ad or crash-reporting library (`app/build.gradle` has only Bouncy Castle, plus test
libraries). So "no data collected by us" is true. It is **not** the same as "no data leaves the
device". Declare for the build as it stands:

| Question | Answer |
|---|---|
| Collect or share any required user data types? | **Yes**, for the optional Visualize action only. Alternative if the owner reads Google's "user-initiated action to a service of the user's choosing" wording as covering it: No. Neither is a Google finding; re-read the live form wording. |
| Types | **Other user-generated content**: one rendered thumbnail of the open model (a bounded PNG, at most 8 MiB) and the prompt text, sent to the HTTPS endpoint the user enters, together with the model name. The user's own API key goes in the `Authorization` header. The STL/OBJ/3MF source, the project, printer credentials and the inventory are not sent (the app's own dialog says the same; the code builds only `model`, `prompt`, `size`, `n`, `response_format` and the image). If the owner prefers Google's closest label, "Photos" is wrong (it is a render, not a photo); "Files and docs" is the alternative. |
| Optional | **Yes.** It runs only when the user opens Visualize, enters an endpoint and key, and taps "Visualize with BYOK". |
| Purpose | App functionality |
| Processed ephemerally | Do not claim it. What the user's chosen provider keeps is not ours to promise. |
| Shared | **Recommend Yes** (the provider the user chooses), the same conservative stance as the csapp sheet. |
| Encrypted in transit | **Yes** for Visualize: the code requires `https`, disables redirects on the POST and on the image download, and rejects a non-HTTPS result URL. |
| Printer on the local network | Not declared as data shared with a third party: the recipient is the user's own printer, reached at an address the user pairs. Declared in the policy in full. Owner decision (Open question 4): the csapp sheet declared conservatively for the user's own mail host; if you do the same here, add "Other info" for the printer access code and serial, purpose App functionality, TLS, optional. Note the code pins the printer's TLS certificate for sending but uses the system trust store plus BCJSSE for the read-only probe, and that no physical printer test has ever run. |
| Data deletion | No account exists and the developer holds nothing. Uninstalling or Android's "Clear storage" removes everything the app stored. The app has some in-app deletes (for example inventory items); a general "delete my projects" control was not verified. Do **not** answer "Users can delete data in the app" until you have checked that every stored category (projects, cached models, printer credentials, visualization key) has a delete control. Exported files, shared copies and anything sent to the user's own endpoint are outside the app. |

Other App content answers are the house defaults: ads **No**, Advertising ID **No** (no ad
dependency; confirm with `./gradlew :app:dependencies | grep -i "play-services-ads\|AD_ID"` on the
release variant), financial / health / news / government / COVID **No**, target audience **18 and
over**, no store presence for children.

## Permissions

Read from `app/src/main/AndroidManifest.xml`. Libraries add none today (the only dependencies are
Bouncy Castle and test artifacts); re-check the merged manifest of the AAB.

| Permission | Used by | Why, and what was verified |
|---|---|---|
| `INTERNET` | `ByokVisualizationProvider` (HTTPS), `BambuLanTransport` (TLS sockets to the printer), `BambuPrinterDiscovery` (UDP) | Visualize and printer traffic. Cleartext to the internet is off (`usesCleartextTraffic="false"`). |
| `ACCESS_NETWORK_STATE` | **No code reference found** (no `ConnectivityManager` use) | Declared but apparently unused. Remove it or say why. |
| `CHANGE_WIFI_MULTICAST_STATE` | `BambuPrinterDiscovery` creates a `MulticastLock` ("alloy-bambu-discovery") | SSDP printer discovery on the LAN. The scan is bounded (5 s default). |
| `CHANGE_NETWORK_STATE` | **No code reference found** | Declared but apparently unused. It is one of the permissions Android accepts as a prerequisite for the `connectedDevice` foreground service type, which is probably why it is there; `CHANGE_WIFI_MULTICAST_STATE` also qualifies, so it can likely go. |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC` | `SliceJobService`, `BatchSliceJobService` (`dataSync`), `PrinterJobService` | Keeps a long slice or a batch alive when the phone rotates or the app is backgrounded. Needs a Play declaration. Android 15 caps `dataSync` services at about 6 hours in 24; not checked against a long batch. |
| `FOREGROUND_SERVICE_CONNECTED_DEVICE` | `PrinterJobService` (`dataSync|connectedDevice`) | Keeps a printer upload and telemetry session alive. In the default build sending is locked, so the declaration video can show only what exists; ask whether to drop this type until sending ships (Open question 5). |
| `POST_NOTIFICATIONS` | the three services' notification channels; `MainActivity` requests it at runtime | Shows slice and printer-job progress. No marketing notifications. |

`<queries>` names one package (`bbl.intl.bambulab.com`, Bambu Handy) so the app can see whether it
is installed. It is not `QUERY_ALL_PACKAGES`. No storage, location, camera, microphone, contacts
or Bluetooth permission is requested. File access is through the system picker and the Storage
Access Framework.

Exported components: `MainActivity` (launcher, plus VIEW and SEND filters for model MIME types
including `application/octet-stream` and `application/zip`, so it appears in the share sheet for
many unrelated files; it ignores unsupported content). The share provider and the three services
are not exported. `allowBackup="false"`, so Android Auto Backup does not copy app data.

## Target API and platform behaviour

- `targetSdk 35`. Play needs **36** (Blocker 1). Behaviours that change at 36 (edge-to-edge
  enforcement opt-out removed, predictive back default) were not assessed for this Views app.
- Foreground services start from user actions; the Android 14+ typed-service rules are met on
  paper (types are declared on all three), not tested.

## Content rating, UGC and AI content

- Questionnaire: `Utility, Productivity, Communication, or Other`; every question **No**,
  including user-generated content sharing, location sharing and unrestricted internet browsing.
  The app opens only HTTPS pages on `bambulab.com` hosts (capability source links) and the
  third-party model source pages in the community catalogue, both through the user's browser.
  Expect Everyone; the rating is IARC's output.
- AI: the optional Visualize action produces an AI-edited image on the user's own request.
  Google's AI-generated content policy asks for in-app reporting or flagging for apps that generate
  content with AI; there is no report UI. Whether a user-supplied-endpoint image tool is in scope is
  unresolved; check what Console asks (same open item as the csapp sheet).
- Safety: this app prepares files for heated machines. The listing, the app and the learning pages
  already say not to print unchecked output. Keep that wording through any edit.

## Listing gate

No device was available. Every row below is something the listing says, which an owner device check
must clear before the copy is uploaded. The right-hand column is what the repo itself says about the
claim. Do not upload until each row is ticked or the sentence is cut.

| Listing claim | Repo evidence | Status |
|---|---|---|
| "Early preview ... not qualified ... sending is locked" | `GATE_STATUS.md` NO-GO; `PrinterReadiness` fail-closed | True from the documents. On device: confirm no Send action is visible in the exact build you upload. |
| Import STL, OBJ and 3MF from the picker and share sheet, ZIP bundles | README; tests | NEEDS-DEVICE-VALIDATION (share-sheet entry especially: wide MIME filters) |
| Named parts, solids in STL selectable | README | NEEDS-DEVICE-VALIDATION |
| Built-in example models | `assets/models/` | NEEDS-DEVICE-VALIDATION |
| Scale, tilt, rotate, move, arrange | README | NEEDS-DEVICE-VALIDATION (touch gestures) |
| Mesh check and conservative repair | README | NEEDS-DEVICE-VALIDATION |
| Scale to a known dimension | `MODEL_LIBRARY.md` | NEEDS-DEVICE-VALIDATION |
| Undo and redo kept with the project | README | NEEDS-DEVICE-VALIDATION |
| Planning profiles A1 Mini, A1, P1S, editable recipes, marked unverified | 12 profile JSONs, all `"verified": false` | NEEDS-DEVICE-VALIDATION (the "unverified" wording must be visible) |
| Slice offline with the built-in engine; basic grid supports marked unverified | `LegacyOfflineEngine`, `SupportEngineStatus` | NEEDS-DEVICE-VALIDATION; confirm the shipped build really has native disabled |
| Layer-by-layer inspection | README | NEEDS-DEVICE-VALIDATION |
| Slice several plates, export one ZIP | `BatchSliceJobService` | NEEDS-DEVICE-VALIDATION |
| Export `.gcode.3mf` through the picker, share to another app | README | NEEDS-DEVICE-VALIDATION |
| Save and reopen `.alloy.zip` | README | NEEDS-DEVICE-VALIDATION |
| Workshop inventory, offline learning pages | `InventoryStore`, `assets/learn/` | NEEDS-DEVICE-VALIDATION |
| "If you pair a printer, the app talks to it over your own network" | `BambuPrinterDiscovery`, `BambuLanTransport` | **No physical printer test has run** (`BAMBU_LAN_TRANSPORT.md`: "physical-printer gate not yet executed"). The sentence says what the code does, not that it works; consider cutting it. |
| Visualize sends one picture and a prompt to the user's HTTPS endpoint | `ByokVisualizationProvider`, dialog text | NEEDS-DEVICE-VALIDATION against a real endpoint |
| Source is AGPL-3.0 at `github.com/mbaliga/Alloy`, folder `android` | `android/LICENSE`, `THIRD_PARTY.md` | True from the repo. Confirm the URL is public and stays so. |

**Cut from the listing (not claimed because the documents do not support it):** printing or direct
send; "qualified", "accurate", "matches Bambu Studio / OrcaSlicer"; A1 and P1S as supported printers
(only "planning profiles"); Bambu Handy; supports, tree supports, Arachne; STEP import and exact
modelling (native build only); speed claims; anything about physical results; foldable and tablet
layouts (stage 2 not verified); the visual-review build and its owner-supplied meshes.

## Open questions for the owner

1. **Which build goes to Play?** The default build (Java engine, no native code) or a
   native-enabled build. The listing is written for the default one. A native build adds STEP
   import, exact modelling, AGPL engine linkage and the 16 KB question, and its G2 lineage gate
   has failed.
2. **Internal or closed testing only, until G3 and the physical gates pass?** That is the only
   track consistent with the gate record. Account type decides the closed-test rule (a personal
   account created after 2023-11-13 needs 12 testers for 14 days before production access; the
   csapp sheet records the same open point).
3. **App access wording** (restricted with instructions, or house default).
4. **Declare the printer LAN traffic in Data safety or not.**
5. **Keep `connectedDevice`, `ACCESS_NETWORK_STATE` and `CHANGE_NETWORK_STATE`?** Both look unused today.
6. **Raise targetSdk to 36**, who does it and when.
7. **applicationId.** `com.mbaliga.alloy` is a personal namespace; every other published or
   planned app in the house uses `com.asoc.*` (csapp was renamed from `com.mbaliga.csapp` to
   `com.asoc.ping` before publishing for this reason, and Forge is `com.asoc.alloyforge`). It is
   permanent once uploaded.
8. **Store title vs `app_name`.** Change the string to "Alloy Slicer" or keep "Alloy".
9. **In-app licence screen and source offer** for the AGPL binary; counsel's view on AGPL and Play.
10. **The icon.** Whether `branding/alloy-logo.png` may be reused outside the app and who drew it.
11. **Bambu's view** of the listing's profile-derivation and trademark text, if you want it.
12. **Public listing or not**, since the product is flagged NO-GO for its main purpose.

## Contradictions found in the repo

- `docs/SLICER_ROADMAP.md` says the readiness template "has 17 gates, all PENDING"; the template
  file and the Gradle check both have **18**.
- `android/README.md` says the optional native path "embeds the pinned Orca libslic3r engine";
  `OFFICIAL_ORCA_G2_PORT_PLAN.md` says the shipping engine is not integrated with official Orca,
  and G2 rejected the tree that ships (the roadmap's own section 6, items 4 to 6).
- `android/README.md` says the app "intentionally does not expose a one-tap Print action", yet
  the UI has "Send to printer", "Pause print", "Cancel print" and "Try Bambu Handy" buttons, all
  behind readiness checks that are fail-closed in an unverified build. Consistent in effect, not
  in wording.
- `app_name` is "Alloy"; the product is "Alloy Slicer" in every other document.
- The manifest declares `ACCESS_NETWORK_STATE` and `CHANGE_NETWORK_STATE`, but no code uses either.
- `android/THIRD_PARTY.md` calls the Slicer's licence AGPL "because the engine it links is", but
  the default build links no engine. The AGPL still applies to the source tree.
- The README says the `ByokVisualizationProvider` "does not upload the STL"; the policy and the
  Data safety row above say the same, but the thumbnail is a render of the user's model, so the
  geometry's shape is visible to the provider. Stated plainly in the policy.

## Pre-submit checklist

- [ ] Decide the build, the track and the title (Open questions 1, 2, 8)
- [ ] Raise targetSdk and compileSdk to 36; re-run the acceptance suite
- [ ] Create the website page, privacy page and mailbox; confirm 200 and delivery
- [ ] Create the upload keystore; run the release workflow; build an AAB
- [ ] Inspect the AAB: merged manifest, permissions above, 16 KB alignment, no owner-supplied assets
- [ ] Run `ON_DEVICE_MVP_CHECKLIST.md` on a phone; tick the Listing gate rows
- [ ] Fill the foreground service declarations (and videos)
- [ ] Add an in-app licence and source-offer screen (code change; not done here)
- [ ] Render a 512 px icon and 1024 x 500 feature graphic; take screenshots of Alloy-authored models only
- [ ] Re-check Google's target-API rule and the live Data safety wording
