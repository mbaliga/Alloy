# @alloy/core

The UI-free web code that Alloy Forge runs on and Alloy Draft will import (step S3 of [the family plan](../../docs/ALLOY_FAMILY.md), milestone CORE-3). Plain ES modules: no DOM is built here, no view code, no network call beyond the model endpoint the user configures, no telemetry. Licensed under the [Alloy Paid Commercial Licence](LICENSE).

| Folder | What it holds |
| --- | --- |
| `src/expr.js` | The expression language of parameters (`makeScope`). |
| `src/model.js` and the `*-types.js`, `*-ops.js` modules it reads | The design document (`emptyProject`, `migrate`, `wizardProject`), the feature types and their fields, and the typed ops (`applyOps`) with the user's locks. The AI never edits geometry: it sends these ops. |
| `src/checks.js`, `src/organic-checks.js`, `src/bed.js` | The plain-code checks (print volume, interference, minimum wall). |
| `src/io.js`, `src/assembly.js`, `src/b64.js` | Reading STL, OBJ and STEP into the document's assets, and the assembly a STEP becomes. |
| `src/ext/` | The extension host: manifest check, package loader, the Worker sandbox and its API, the registry, templates and style packs. (The extension settings UI and panes stay in `forge/src/ext/`.) |
| `src/models.js`, `src/model-images.js`, `src/device-model.js` | The model connection every app shares (bring your own key): the providers, the key rules, `callModel` with the app's own instructions, `extractJSON`, images for providers that take them, the on-device model. Its import closure holds no enclosure code, so Plan, Build and Draft import it without Forge. |
| `src/ai.js` | Forge's prompts and the assist loop, on top of `models.js` (whose names it re-exports, so Forge's imports did not change). |
| `src/analysis/` | The document side of analyses: materials, loads and conditions, duty, risk history, setup. (The analysis runner, results and UI stay in Forge.) |
| `src/tokens.js` | The reader of [`packages/tokens`](../tokens) (machines, densities, theme). |
| `templates/pcb-enclosure/` | The PCB enclosure template the document model generates designs from. |
| `analysis/` | `materials.json` and the shared use profile (`shared/use-profile.js`), also bundled into the heat analysis packages. |

The enclosure domain (template, device, parts, ports) is here because `model.js` imports it; splitting a generic document core from it is left for when Draft needs it (see [docs/status/CC-11.md](../../docs/status/CC-11.md)).

## Using it

Import by relative path. The package has no install of its own: its one third-party import (`d3-delaunay`, in the template) is Forge's dependency. Under Forge, `forge/tools/link-packages.mjs` makes `packages/node_modules` a link to `forge/node_modules` (run on Forge's `npm install`, `npm test` and `npm run build`), and Forge's bundles resolve it through `nodePaths` in `forge/build.mjs`. A root workspace install (`npm install` at the repository root) works too.

`npm test` here runs `test/boundary.test.mjs` (the package imports only itself and `packages/tokens`, builds no UI, Forge keeps no copy of a moved module, `models.js` reaches no enclosure code, and [`packages/doc`](../doc) imports nothing outside itself), `test/core.test.mjs` and `test/models.test.mjs`. Forge's `npm test` runs both, and Forge's own suites test this code in depth.
