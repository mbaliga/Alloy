# Alloy Forge as an app (Android, iOS, iPadOS)

Forge is a web app. The native apps are [Capacitor](https://capacitorjs.com) shells around the same `dist/` build: one codebase, bundled
into the app, working offline. There is no second UI, no telemetry and no backend; the only network call is still the model endpoint the
person configured. Source: `forge/capacitor.config.json`, `forge/android/`, `forge/ios/`, `forge/src/native.js`.

## What the apps are

| | Android | iOS and iPadOS |
|---|---|---|
| Project | `forge/android` (Gradle) | `forge/ios/App/App.xcodeproj` (one universal target: iPhone and iPad) |
| Identifier | `com.asoc.alloyforge` | same |
| Minimum | Android 7 (API 24), target API 36 | iOS 15 |
| Orientation | any | iPhone: portrait and both landscapes; iPad: all four |
| Web view | the system WebView (Chromium) | WKWebView (WebKit) |

The identifier `com.asoc.alloyforge` was chosen by the owner. **It cannot be changed after the first store upload.** It is set in `capacitor.config.json`, `android/app/build.gradle` (namespace and application id), the Android `MainActivity` package folder, `android/app/src/main/res/values/strings.xml` and the Xcode project.

## Build

Needs Node 22 or newer (Capacitor 8; Capacitor 9 needs Node 24, which Forge's CI does not use yet).

```bash
cd forge
npm ci
npm run native:sync       # build the web app, copy it into both native projects
npm run native:android    # sync, then open Android Studio
npm run native:ios        # sync, then open Xcode (macOS)
```

`android/app/src/main/assets/public` and `ios/App/App/public` are copies of `dist/` and are not committed. After changing the icon,
`npm run native:icons` regenerates every icon and splash image from `brand/icon-512.png` (a 512 px master, so the 1024 px App Store icon
is an upscale: supply a larger master before a release).

CI: `.github/workflows/forge-native.yml` runs `test_native.mjs`, builds an unsigned Android **debug APK** (artifact `alloy-forge-android-debug`)
and an unsigned **iOS simulator** build (artifact `alloy-forge-ios-simulator-unsigned`, a zipped `App.app` for the Simulator only; it does not
install on a phone). It builds; it does not run the app.

Version: one place, `forge/package.json`. Android `versionName` is its version and `versionCode` = major*10000 + minor*100 + patch (0.2.0 -> 200),
read in `android/app/build.gradle` (written here, not yet evaluated: no Android Gradle Plugin offline). The iOS lane passes `MARKETING_VERSION`
from it; `CURRENT_PROJECT_VERSION` (build number) stays in the Xcode project and must be raised for each TestFlight upload.

## What the shell adds to the web app

- **Saving files.** A phone web view has no `<a download>`. Export, the analysis report and the project file are written to the app cache and
  handed to the system share sheet (iOS: Save to Files, AirDrop, Mail; Android: Files, Drive, Share). `src/native.js`, tested headless
  (`test_native.mjs`) against a fake Capacitor.
- **Status bar** follows the light / dark theme; the splash screen is dismissed when the app is ready.
- **Safe areas, keyboard, landscape.** The phone layout (`src/viewport.js`, STYLE.md "Phones") reads the notch, the home indicator and the
  keyboard; the iOS shell sets `contentInset: never` so the page owns the whole screen and applies the insets itself.
- **Offline.** The shell serves the bundled files, so the kernel, the STEP reader and the analysis packages are on the device by construction (after `cap sync`, which copies them: `android/app/src/main/assets/public` is build output and is not committed). The web build's service worker (`src/sw.js`, see `forge/README.md` "Works offline") is deliberately not registered inside a shell: `src/offline.js` checks `nativePlatform()` and the Settings row reads "Works offline: built into this app". Not run on a device here.
- **Android back** (gesture or button): closes an open dialog, then a sheet or the prompt panel, then returns from Analysis / Loops to Design,
  then minimises the app (never exits). Uses the `@capacitor/app` plugin (added); `src/native.js` `mountBack`, tested in `test_native.mjs` and
  in `test_ui_native.mjs` with a fake plugin.
- **Safe areas on Android.** Capacitor 8 injects `--safe-area-inset-*` CSS variables (on WebViews where `env()` is unreliable); the page now reads
  `max(env(safe-area-inset-*), var(--safe-area-inset-*))`, so the bottom page-tab bar clears the gesture bar on both. `test_ui_native.mjs`
  checks an iPhone 15 Pro and a Pixel 7 with gesture navigation (Chromium; `env()` itself cannot be emulated, so the variables stand in).
- **Share names** keep their extension when long; `MIME` / `mimeFor` list the types (STL, STEP, 3MF, HTML report, JSON, ZIP). The Report .html and the
  3MF print plate use the same `download()` path as every export, so they go through cache + share sheet (tested).
- Nothing else: the same `index.html`, workers and WebAssembly as the browser.

## Verified and not verified

Verified here (a Linux sandbox with no Android SDK, no Xcode, no device):
- the web layout on 7 phone screen sizes in Chromium with emulated safe areas and keyboard (`npm run test:phone-ui`), and the iPad-sized
  touch viewport (`test_ui_ask.mjs`);
- the native bridge logic (`test_native.mjs`);
- the generated projects exist and carry the Alloy identifier, icons and settings.

**Not verified, and the first things to try on a real device:**
- that either native project **builds** (the CI lanes are the first test of that) and launches;
- **WebAssembly in the web views.** The B-rep kernel is a 22 MB Open CASCADE module loaded in a Worker. WKWebView serves local files from a
  custom scheme and may not give `.wasm` the right MIME type; Android's WebView serves them over `https://localhost`. If the kernel does not
  load, the symptom is the header saying "kernel error" and the Manifold kernel still working;
- **memory.** A 200-solid assembly with the preview and the B-rep kernel is heavy for an older iPhone; WebKit may kill the page;
- **WebGPU.** The analyses use it when present and fall back to the CPU; availability in each web view depends on the OS version;
- **iOS Safari-specific behaviour** (keyboard resize, rubber banding, pinch) was checked through CSS variables and Chromium emulation, not WebKit;
- the share sheet on Android 14+ and the file chooser for importing STEP files;
- a **local Alloy Runner on plain `http`**: the Android shell serves the app from `https://localhost`, so a `http://` runner address is
  mixed content and is blocked; use an `https` runner. iOS has the App Transport Security rule for the same reason.


## Models on the phone

The prompt can be read four ways (Settings > AI provider, or Settings > Models): a keyed cloud provider, a **local server** (Ollama, LM Studio,
llama.cpp: any OpenAI-compatible endpoint), **the device's own model**, or **no model** (the words are read by rules and the analyses run
as they always do, by arithmetic). The analyses never call a model.

- **Inventory.** `forge/src/models-snapshot.json` is a snapshot of the official GGUF models in the shared catalogue
  (`ai-catalogue/models.json` in the Nooz repository). Settings > Models > "Update list from GitHub" fetches the current file, only when the
  button is pressed. Names, sizes and download addresses are the catalogue's; the catalogue's own rule applies, a download is checked
  against its own checksum.
- **Built-in and downloaded models: the web side is done, the native side is not.** `forge/src/device-model.js` defines the contract the
  iOS and Android shells must implement as a Capacitor plugin named `DeviceLLM` (`status`, `generate`, `download`, `remove`). The plugin
  does not exist yet: nothing in this repository calls Apple Foundation Models (iOS 26 and later, Apple Intelligence devices), Android
  AICore / Gemini Nano, or an on-device llama.cpp engine. Until it does, choosing "This device" says so plainly and the app falls back to
  rules. Writing and verifying that plugin needs Xcode, an Apple Intelligence device, an Android device with AICore and a GGUF engine;
  none of them is available in the cloud sandbox.

## Making a signed release (steps for the owner; nothing here is signed)

Android (Play):
1. `keytool -genkeypair -v -keystore alloy-forge.jks -alias alloy -keyalg RSA -keysize 2048 -validity 10000` (keep it and its passwords out of the repo; back it up, or enrol in Play App Signing).
2. Add a `signingConfigs.release` block in `android/app/build.gradle` reading the keystore path and passwords from `~/.gradle/gradle.properties` or CI secrets, never from files in the repo.
3. `cd forge && npm run native:sync && cd android && ./gradlew bundleRelease` (the `.aab` Play wants). Upload in Play Console (internal testing first).

iOS (TestFlight):
1. Apple Developer Program membership; create the App ID `com.asoc.alloyforge` and an App Store Connect record.
2. Open `forge/ios/App/App.xcodeproj` in Xcode, set the Team under Signing and Capabilities (automatic signing), raise `CURRENT_PROJECT_VERSION`.
3. Product > Archive, then Distribute App > App Store Connect; test through TestFlight.
4. Supply a 1024 px icon master and screenshots; decide `ITSAppUsesNonExemptEncryption`.

## Not done in the shell (gaps)

- **Opening files into Forge** (STEP, STL, 3MF, project files from Files or "Open in"): no `CFBundleDocumentTypes` or Android intent filters are declared and no handler exists, so the app does not offer itself. Declaring types without a handler would be misleading. Import works through the in-app file picker.
- `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace` are not set: exports go to the cache and the share sheet, not the Documents folder, so they would show nothing in Files.
- Android manifest: only `INTERNET` (no location, camera or network-state). Info.plist has no usage-description strings.
- The Android keyboard and the prompt bar rely on WebView resize / `visualViewport` (`src/viewport.js`); not checked on a device.

## Before a store release (owner decisions, none made here)

- Apple Developer and Google Play accounts, signing keys and the privacy forms. The apps send nothing to Alloy; they call the
  model endpoint the person sets, so the privacy label is "data not collected by the developer" only if that stays true.
- **Export compliance (iOS).** The app uses only the system's HTTPS. Apple asks for a declaration (`ITSAppUsesNonExemptEncryption`); it is
  not set in `Info.plist` because it is a legal statement for the owner to make.
- Licence: the repository root and `forge/` are PolyForm Noncommercial 1.0.0. Capacitor and its plugins are MIT (see `forge/THIRD_PARTY.md`).
  Check that store distribution fits the licence terms you intend.
- App Store review guidelines on AI apps (an API key entered by the user, content generated by a model) and a review account if asked.
- Real icons: replace the 512 px source; add store screenshots.
- Android `allowBackup` is off, so the saved project and the API key are not copied into device backups. iOS keeps them in app storage.
