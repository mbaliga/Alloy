# @alloy/pwa

What an Alloy web app needs to be an app on an iPhone, iPad, Android device or computer: it installs from the browser, runs from its own copy with no connection, updates only when the person asks, and keeps their work. Forge uses all of it; Draft, Build and Plan take it up with the steps below. Plain ES modules, no dependency, no network call of its own, no telemetry. Licensed under the [Alloy Paid Commercial Licence](LICENSE).

What each device can and cannot do, with sources, is in [docs/APPS.md](../../docs/APPS.md).

| File | What it does |
| --- | --- |
| `src/sw.js` | The service worker. Saves every file of the build, checks each against the build's hash, copies unchanged files from the version already on the device, and waits to be told to take over. |
| `src/offline.js`, `src/offline-words.js` | The state of the offline copy and of updates, and the words for it, for the install state and for where the work is kept. |
| `src/install.js` | Whether this window can be installed: the browser's own prompt, steps to show, or neither. |
| `src/keep.js` | The person's project in IndexedDB, with errors reported; and a guard for a project that keeps closing the app. |
| `src/tabs.js` | Two tabs of one app: the one that is behind asks before it saves over the other. |
| `src/save-file.js` | Saves a file: the share sheet inside an iPhone or iPad app, a download everywhere else. |
| `src/platform.js` | Which device this is, and `openFilePickers()`, without which iOS greys out `.step` and `.stl`. |
| `src/back.js` | The Android back button closes an open sheet before it leaves the app. |
| `tools/service-worker.mjs` | Writes `dist/sw.js`. Runs last in the build. |
| `tools/check-app.mjs` | Reads `dist/` and names whatever would stop the app installing well. |
| `tools/icons.py` | Makes the iPhone and Android icons from a transparent master. |

## Adding it to an app

The example is Draft. Replace `draft`, `Draft` and `alloy-draft`.

**1. Give the app its own address**, such as `draft.asystemofcells.com`. Apps that share an address share one storage allowance, and clearing one clears them all. If two must share an address, give each its own folder and keep the ids below different.

**2. Page head.** iPhone and iPad take the icon and title from here, not from the manifest.

```html
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-visual">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="apple-touch-icon.png" sizes="180x180">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Draft">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
```

**3. Manifest.** Copy `forge/brand/manifest.webmanifest`; change `name`, `short_name` (12 letters at most) and `description`. **Never change `id` after a release:** every device would see a second app. The colours come from `packages/tokens` (`manifestWithTokens` in `packages/core/src/tokens.js`).

**4. Icons.** `python3 packages/pwa/tools/icons.py <master.png> draft/brand` writes the opaque iPhone icon and the Android one with its safe margin. Keep transparent 192 and 512 px icons beside them.

**5. Build.** After every other file is in `dist/`:

```js
import { writeServiceWorker } from '../packages/pwa/tools/service-worker.mjs';
writeServiceWorker('dist', { app: 'alloy-draft' }); // names this app's caches: never change it either
```

**6. Start-up.** Forge's version of this is in `forge/src/main.js` (`boot`), `forge/src/offline.js` (drawing the state) and `forge/src/app-ui.js` (the Settings rows and the install sheet).

```js
import { createOffline } from '../../packages/pwa/src/offline.js';
import { createInstall } from '../../packages/pwa/src/install.js';
import { createKeep, createStartGuard } from '../../packages/pwa/src/keep.js';
import { openFilePickers } from '../../packages/pwa/src/platform.js';

const keep = createKeep({ name: 'alloy-draft' });
const saved = await keep.load();                 // { text, at } or null
// after every change:      keep.save(JSON.stringify(document))
// after a file export:     keep.exported(JSON.stringify(document))
// keep.state.error is 'quota' or 'blocked' when the work is NOT on the device: say so

openFilePickers();
const offline = createOffline({ beforeReload: async () => { keep.save(current()); return keep.flush(); } });
offline.subscribe(draw); addEventListener('load', () => setTimeout(offline.start, 600)); // after the first screen
const install = createInstall({ app: 'Draft' }); // state.how: 'prompt' -> prompt(); 'steps' -> show steps(); 'none'
```

**7. Save every file through `saveFile(blob, name, { askTap })`.** `<a download>` strands an installed iPhone app on a preview with no way back.

**8. Test.** Put `assert.deepEqual(checkApp('dist', { app: 'alloy-draft' }), [])` in the build test, and copy `forge/test_ui_devices.mjs` for the device pass (WebKit for iPhone and iPad, Chromium for Android).

## Rules for the screens

- Fields are 16 px or larger, or iOS zooms in when one takes focus. Touch targets are 44 px.
- Keep controls inside `env(safe-area-inset-*)`. Measure the keyboard with `visualViewport`: iOS covers the page instead of resizing it (`forge/src/viewport.js`).
- Nothing may need hover: a finger has none. A pen held above the screen does on recent iPads.
- A tap allows a finger to roll 10 px, a second finger is never a tap, and a palm beside a pen is ignored: use `forge/src/taps.js`.
- Say where the work is kept, and offer a file copy. In Safari the browser deletes it after 7 days without a visit.
- Expect memory to run out on a phone. Free what is not on screen, and wrap the start with `createStartGuard`.

`npm test` here runs the headless tests; Forge's `npm test` includes them.
