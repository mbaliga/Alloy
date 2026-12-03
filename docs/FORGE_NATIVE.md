# Alloy Forge as an app (Android, iOS, iPadOS, Windows, macOS, Linux)

Phones and tablets: Capacitor shells (this page, up to "Desktop"). Windows, macOS and Linux: a Tauri 2 shell, see [Desktop](#desktop-windows-macos-linux) below.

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

## Desktop (Windows, macOS, Linux)

A [Tauri 2](https://tauri.app) shell in `forge/desktop/` around the same `forge/dist` build. Tauri uses the operating system's web view
instead of bundling a browser, so the app is the web build (about 34 MB, embedded in the binary and compressed) plus a few MB of Rust;
no Electron, no Chromium copy. There is no second UI, no telemetry and no backend; the only network call is the model endpoint the person
configured.

**Status, honestly.** On Linux (this repository's cloud sandbox) the Rust side was compiled with `cargo check` and a release build and a `deb` bundle were made (`npx tauri build --bundles deb`: a 10.9 MiB deb with the 34 MB web build embedded; the
system libraries came from `apt-get install libwebkit2gtk-4.1-dev ...`). The Linux binary was **launched under Xvfb** (virtual display, software rendering) in WebKitGTK 2.52: the Forge UI rendered
(starter design, header "Offline: ready"), and it ran for 25 s without crashing. **Nothing was run on Windows or macOS; the
Save as dialog, file association, single instance and the OCCT B-rep kernel inside the web view have never been exercised, and no real GPU
was involved.** `.github/workflows/forge-desktop.yml` builds unsigned
installers on all three systems; a green lane means the shell compiles and packages, not that the app is qualified.

### What is in `forge/desktop/`

| File | What |
|---|---|
| `src-tauri/tauri.conf.json` | window, `frontendDist: ../../dist`, content security policy, bundle targets, file associations, icons |
| `src-tauri/src/main.rs` | the whole native surface: `save_file`, `take_launch_files`, single instance, window state |
| `src-tauri/capabilities/default.json` | permissions the page has: core defaults, set window theme, window state. No file-system, shell or http permission |
| `src-tauri/icons/` | generated from `forge/brand/icon-512.png` with `npx tauri icon ../brand/icon-512.png` (a 512 px master: supply a larger one before a release, the Windows `.ico` and macOS `.icns` carry large sizes) |
| `package.json` | only the Tauri CLI (`@tauri-apps/cli`), build tooling |

The page reaches the shell through `src/native.js` (`nativePlatform()` returns `'desktop'` when Tauri's runtime is present, `'ios'` /
`'android'` in the Capacitor apps, `null` on the web). Nothing from `@tauri-apps/*` is bundled into the web build, and the browser build is
unchanged.

### What the shell adds to the web app

- **Saving.** Every export (STEP, STL, OBJ, 3MF, the report `.html`, the project `.alloy.json`) and the project "save" goes through one
  function (`download()` in `src/main.js`). In the desktop app it opens the system **Save as** dialog (suggested name filled in) and writes
  the file where the person chose; closing the dialog is a cancel. The bytes travel as the raw IPC body, not base64. On the web the same
  function falls back to the browser download, exactly as before (`test_native.mjs` checks detection, the dialog command, cancel,
  failure and the fallback).
- **Opening.** Import (STEP, STL, OBJ, project JSON) uses the page's own file input, which every one of the three web views turns into a
  native open dialog; there is nothing to add. Files the **operating system** hands the app (double-click, "Open with", drag onto the app
  icon, a second launch) are queued by the shell and read once through `take_launch_files`, then imported like a picked file. The shell
  only reads paths that came from the OS, with extensions `.step .stp .stl .obj .json` and a 512 MB cap; the page cannot ask it to read an
  arbitrary path.
- **File associations:** `.step`, `.stp`, `.stl`, `.obj`. Not done on purpose: `.3mf` (Forge exports it but cannot import it, so claiming it
  would open files the app then rejects) and `.alloy.json` (the project file; Windows and macOS associate by the last extension, so it
  would claim every `.json` file on the machine). Opening a project is Import > project, or drag the `.alloy.json` onto the icon.
  Associations apply to **installed** builds (msi, nsis, dmg, deb); the AppImage does not register them.
- **Single instance:** a second launch focuses the running window and passes its files to it.
- **Window size and position are remembered** (tauri-plugin-window-state).
- **No menu bar** on Windows and Linux. macOS keeps the default application menu, because without it Cmd+C, Cmd+V and Cmd+Q do not reach
  the web view.
- **Theme:** the window chrome (title bar) follows the app's light / dark setting (`setTheme` calls the window's `set_theme`).

### Security and network

The page is served from the app's own protocol (`tauri://localhost`; `http(s)://tauri.localhost` on Windows), embedded in the binary: no
remote URL anywhere in the shell. The content security policy (`tauri.conf.json`) allows what Forge needs and nothing more:
`script-src 'self' blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'` (the OCCT and Manifold kernels are WebAssembly and the page's own
`<meta>` policy in `index.src.html` already allows these), `worker-src 'self' blob:`, `img-src 'self' blob: data:`, and
`connect-src 'self' blob: data: https: http://localhost:* http://127.0.0.1:* http://[::1]:*` so a configured cloud provider (https), a local
Ollama or LM Studio (loopback http) or an Alloy Runner works. **`https:` is a wildcard over all https hosts**: it is as wide as the
user-configurable endpoint needs to be, and no narrower without breaking "bring your own provider". Plain `http://` to a non-loopback
host is blocked (a runner on the LAN needs https). `dangerousDisableAssetCspModification` is set for `script-src` and `style-src`
because Tauri would otherwise add nonces to them, and a nonce makes the browser ignore `'unsafe-inline'`. The API keys stay in the app's
web view storage on the device, as in the browser.

### Offline, and the service worker

The files are inside the app, so the kernel, the STEP reader and the analyses are on the machine by construction. As in the phone apps, the
web build's service worker (`src/sw.js`) is **not registered** inside the shell: `src/offline.js` sees `nativePlatform()` and the Settings
row reads "Works offline: built into this app". The reason is that service workers on custom protocols are not reliable across the three
web views (WebKitGTK and WKWebView do not give a custom scheme a service-worker scope; WebView2 serves the app over a virtual https host,
which could, but a different behaviour on one system would be worse than none). Found by reading the documentation and the code, **not by
running the app**.

### Web views and known differences

| | Windows | macOS | Linux |
|---|---|---|---|
| Web view | WebView2 (Chromium, evergreen) | WKWebView (WebKit, tied to the OS version) | WebKitGTK 4.1 (from the distribution) |
| WebAssembly (OCCT 22 MB, Manifold) | yes | yes | yes |
| Workers, blob workers | yes | yes | yes |
| WebGPU (Heat 3D, Structural, Airflow GPU paths) | normally yes, follows the WebView2 runtime | only on macOS versions whose WebKit ships it (macOS 26 and later); older: CPU fallback | not available in WebKitGTK as built by most distributions: CPU fallback |
| Rendering | Direct3D via ANGLE | Metal | OpenGL via the distribution's Mesa; some VMs and Wayland setups have a blank or slow WebGL canvas (try `WEBKIT_DISABLE_DMABUF_RENDERER=1`) |

The analyses use WebGPU when present and fall back to the CPU, so a missing WebGPU makes Heat 3D slower, not broken. The table is from the
vendors' documentation, **not from runs on those systems**. The first things to test on each: that the header does not say "kernel error"
(`.wasm` served with a MIME type the web view accepts: Tauri serves embedded files from its own protocol, and the OCCT glue falls back to
`ArrayBuffer` instantiation), that a 200 MB assembly does not exhaust the view's memory, and that Save as writes the file.

On Windows the installer uses the WebView2 bootstrapper (downloads the runtime if the machine lacks it; Windows 11 and current Windows 10
have it). For an offline install, change `bundle.windows.webviewInstallMode` to `embedBootstrapper` or `offlineInstaller` (adds up to
about 130 MB). On Linux the deb depends on `libwebkit2gtk-4.1-0`.

### Build locally

Needs Node 22+, Rust (stable, `rustup`), and per system:

| System | Prerequisites |
|---|---|
| Linux (Ubuntu 24.04 / Debian 13) | `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config file` |
| macOS | Xcode command line tools (`xcode-select --install`); for a universal build `rustup target add aarch64-apple-darwin x86_64-apple-darwin` |
| Windows | Visual Studio Build Tools with "Desktop development with C++", WebView2 (preinstalled on Windows 11); WiX is downloaded by the bundler for `.msi` |

```bash
cd forge
npm ci && npm run build            # the shell embeds forge/dist
cd desktop && npm ci               # the Tauri CLI
npx tauri build --bundles deb      # Linux: deb, appimage; Windows: msi, nsis; macOS: dmg, app
npx tauri build --no-bundle        # just the binary, src-tauri/target/release/alloy-forge-desktop
npm run check                      # cargo check only
npx tauri dev                      # needs a dev URL; use the build commands above instead
```

`npx tauri dev` is not set up (there is no dev server: Forge builds to static files); rebuild and run the binary.
Build output (`src-tauri/target/`, `desktop/node_modules/`) is gitignored and not committed.

### First run of an unsigned app

Nothing is signed or notarized in CI. Expect:

- **Windows:** SmartScreen "Windows protected your PC": More info, Run anyway.
- **macOS:** "cannot be opened because the developer cannot be verified" (and "is damaged" for a downloaded unsigned app): right-click the
  app, Open; or `xattr -dr com.apple.quarantine "/Applications/Alloy Forge.app"`.
- **Linux:** the AppImage needs `chmod +x Alloy*.AppImage`; the deb installs with `sudo apt install ./alloy-forge*.deb`.

### What the owner must supply

- **Apple:** a paid Developer ID Application certificate and notarization credentials. Add repository secrets `APPLE_CERTIFICATE`
  (base64 .p12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID`; the
  workflow passes them through and Tauri signs and notarizes when they are present.
- **Windows:** a code-signing certificate (an EV certificate or Azure Trusted Signing avoids the SmartScreen warning sooner) and a
  `bundle.windows` signing setting in `tauri.conf.json`; the workflow does not wire this because it depends on the vendor.
- **Linux:** nothing required (optionally a GPG-signed apt repository, Flathub or Snap listing).
- **Icons:** a larger master than the 512 px mark, and a monochrome / flat variant if wanted.
- **Updates:** there is no auto-updater (that would be a network call and needs a signing key); updating is installing a new build.
- **Identifier:** `com.asoc.alloyforge`, the same as the phone apps.

### Risks

- The Tauri major, the web views and the Rust crates move; `Cargo.lock` is committed so CI builds what was checked here.
- `https:` in `connect-src` (see above) and `'unsafe-inline'` / `'unsafe-eval'` in `script-src` are as wide as the web app itself needs today.
- A launch file is passed to the page as a JSON array of bytes: fine for typical STEP and STL files, slow for several hundred MB.
