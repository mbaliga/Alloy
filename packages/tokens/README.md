# Alloy shared tokens

Plain JSON that every Alloy app reads. Nothing here is code. Licensed [MIT](LICENSE) (owner's decision, 20 Dec 2026), so the AGPL Slicer can use it too.

| File | What it holds | Who reads it |
| --- | --- | --- |
| `machines.json` | Printers: id, bed X and Y, build Z, nozzle, the slicer's support threshold. Materials: filament density for the materials both apps use, each with the Slicer profile and field it was taken from. `default_machine` and `default_material` are what Forge uses when a project names none. | Forge (`packages/core/src/tokens.js`, at build time). The Slicer is checked against it by `android/ci/validate_machine_tokens.py`. |
| `theme.json` | `ui`: the dark and light role colours (`--ink`, `--acc`, `--glass`, ...). `palette`: fixed colours that read the same in both themes. `viewport`: the 3D view's two themes, its fixed colours, axis colours and the body palette. `slicer`: the Slicer's own window colours. | Forge (build puts the CSS custom properties into the page). The Slicer's `res/values/colors.xml` is generated from it by `android/ci/generate_android_colors.py`. |
| `alloy.config.schema.json` | JSON Schema for a white-label `alloy.config.json`: product name and wordmark, theme overrides, default machine and material, model providers (never keys), bundled extensions, feature flags. | Nothing yet. The loader is step S5 (Forge milestone F7). |

## Rules

- Change a value here, never a copy of it. Forge's `test_tokens.mjs` fails if a bed size, a density or a theme colour is written into Forge's source again, and the Slicer's checks fail if a profile or the generated colours disagree.
- A density must be the value of the Slicer profile it cites (`source.profile`, `source.field`). Change the profile first, then this file.
- Colours are `#rrggbb` (lower case) or, for glass, `rgba(r,g,b,a)`. Pure black and white are neutrals and are not tokens.
- Adding a key is safe. Renaming or removing one breaks a reader: search Forge (`pal('...')`, `var(--pal-...)`, `VC.`) and `android/` first.
