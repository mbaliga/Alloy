# PWA-1 · Forge as an app on iPhone, iPad and Android

Branch `claude/alloy-pwa-ng2i25`, stacked on `claude/cc-11-core-kernel` (#90). Asked for by the owner on 22 December 2026: the web app route on all three. No change to modelling, analysis or licence rules, and no dependency added.

| Item | Status | Where |
| --- | --- | --- |
| Install from the browser | Done: a button on Android and desktop Chrome, steps on iPhone and iPad | `packages/pwa/src/install.js`, `forge/src/app-ui.js` |
| Safe updates | Done: files are checked against the build, only changed files are downloaded, an app left open looks for an update when it comes to the front (at most hourly), the project is saved before the reload | `packages/pwa/src/sw.js`, `offline.js` |
| The project survives | Done: a project over 4 MB used to lose its board on reload and now returns whole; a failed save is said in Settings; Settings shows where the project is and when it was last saved to a file | `forge/src/work.js`, `packages/pwa/src/keep.js` |
| A project that closes Forge twice is set aside and offered | Done | `createStartGuard`, `offerAside` in `forge/src/main.js` |
| Saving and picking files on iPhone and iPad | Done: share sheet in the installed app; the file picker no longer filters by extension on phones and tablets | `save-file.js`, `platform.js` |
| Finger, pen and palm on the 3D view | Done | `forge/src/taps.js` |
| Android back button closes a sheet first | Done where Chrome has `CloseWatcher` | `packages/pwa/src/back.js` |
| Setup for Draft, Build and Plan | Done | `packages/pwa/README.md` |
| Limits, Figma, store options, device checklist | Done | `docs/APPS.md` |
| Runs in the engines those devices use | Done in CI: WebKit as iPhone 17, iPhone SE, iPad Pro 11 and iPad Mini, Chromium as Pixel 9 and Galaxy Tab S9; offline and updates in Chromium | `forge/test_ui_devices.mjs`, `forge/test_ui_offline.mjs` |
| Run on a real iPhone, iPad and Android device | **Not done**: needs the owner's devices | `docs/APPS.md`, "Try it on real devices" |

## Left open

1. **The native shells** (`forge/ios`, `forge/android`): keep building on every change, only on request, or remove. Suggested: on request.
2. **Store listings.** Suggested: none now.
3. **One icon for the whole family.** Every Alloy app would show the same wordmark on the Home Screen, told apart only by its name.
