# Alloy Forge mobile

Alloy Forge as Android and iOS apps: a [Capacitor](https://capacitorjs.com) shell around the
built web app in `../forge/dist`. The native projects are `android/` and `ios/`. The copies of
the web app inside them are build output and are gitignored.

- App id (both platforms): `com.asoc.alloyforge`. It becomes permanent once uploaded to Google
  Play or App Store Connect.
- Build the web app and copy it into both projects: `npm ci && npm run sync` (Node 22).
- Android release: `.github/workflows/forge-android-release.yml` (manual or `forge-v*` tag). Secrets:
  `ALLOYFORGE_UPLOAD_KEYSTORE_B64`, `ALLOYFORGE_UPLOAD_KEYSTORE_PASSWORD`,
  `ALLOYFORGE_UPLOAD_KEY_ALIAS`, `ALLOYFORGE_UPLOAD_KEY_PASSWORD`.
- iOS: the Xcode project is generated and committed; building, signing and TestFlight upload
  need a Mac or a macOS runner and have not been run.

Not verified on a device: loading the WebAssembly CAD kernel (about 30 MB) in a phone WebView,
memory use, the AI copilot's cross-origin calls to a model endpoint (a WebView can be blocked
by CORS where a browser is not), and the Runner consent flow.
