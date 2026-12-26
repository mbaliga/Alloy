# Alloy Draft

Precision 2D drafting in the browser: Figma's ease, AutoCAD's precision. The scope is in [docs/DRAFT_SPEC.md](../docs/DRAFT_SPEC.md); this folder grows one item of the spec's v1 cut at a time.

**Built so far (v1 item 1):** an infinite canvas with pan and zoom (wheel, trackpad, pinch, one-finger drag), rulers on the top and left in the drawing's unit with the pointer tracked on both, guides pulled from the rulers (snapped to the grid, typed in any unit, locked, removed by dragging back), a square grid that coarsens instead of turning grey and a pixel grid at high zoom in pixel drawings, units (mm, cm, in, pt, px; every field takes `12mm`, `0.5in`, `1 1/2 in`), pages, and light and dark themes from the shared tokens. The drawing stays on the device: no account, no server, nothing sent.

```sh
npm ci
npm test          # units, view maths, the document and its ops (Node)
npm run build     # dist/index.html, one file
npm run test:ui   # the built page in Chrome on a desktop and a phone (PLAYWRIGHT and CHROME, as in CI)
```

| File | What it does |
|---|---|
| `src/units.js` | Reading and writing lengths in any unit. The drawing stores millimetres. |
| `src/view.js` | The camera (pan, zoom about a point, fit, 100 %), ruler marks, grid lines, guide picking. No DOM. |
| `src/doc.js` | The drawing and its ops on `packages/doc`: units, grid, pages, guides. Locks hold for every actor; only a person unlocks. |
| `src/ui/main.js` | The page: canvas, rulers, guide card, bottom bar, settings, keys. |

World coordinates are millimetres with y pointing down, as in SVG and PDF, so the rulers grow right and down.

Licensed under the [Alloy Paid Commercial Licence](LICENSE); see [THIRD_PARTY.md](THIRD_PARTY.md).
