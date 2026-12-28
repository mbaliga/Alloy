# Alloy Draft

Precision 2D drafting in the browser: Figma's ease, AutoCAD's precision. The scope is in [docs/DRAFT_SPEC.md](../docs/DRAFT_SPEC.md); this folder grows one item of the spec's v1 cut at a time.

**Built so far (v1 item 1):** an infinite canvas with pan and zoom (wheel, trackpad, pinch, one-finger drag), rulers on the top and left in the drawing's unit with the pointer tracked on both, guides pulled from the rulers (snapped to the grid, typed in any unit, locked, removed by dragging back), a square grid that coarsens instead of turning grey and a pixel grid at high zoom in pixel drawings, units (mm, cm, in, pt, px; every field takes `12mm`, `0.5in`, `1 1/2 in`), pages, and light and dark themes from the shared tokens. The drawing stays on the device: no account, no server, nothing sent.

**Item 2:** frames with presets (paper, icons, screens and social), frames inside frames, groups, a layers panel (nesting, rename, reorder by drag, show and hide, lock, solo, colour tag), the Select, Frame and Hand tools, picking by tap, Shift and marquee, moving with smart guides and equal gaps, sizing by eight handles, holding Alt to measure, a card to type position and size, layout grids per frame and guides that belong to a frame. It works like Alloy Build's tools: one Select tool, other tools go back to it after one use (tap twice to keep one), the size shows on the canvas and opens the card when tapped, a row of choices sits beside the selection, right-click or press and hold opens a menu at the pointer, every action has a key (`?` lists them), double tap goes inside, two-finger tap undoes and three-finger tap redoes. A tap with the Frame tool places a frame the size you used last.

**Item 3:** rectangles (with round corners), ellipses, lines, the pen (tap for corners, drag for curves, tap the first point to close), the pencil (a stroke becomes a few smooth curves) and text typed straight onto the canvas; a fill and a stroke on every shape (colour, opacity, width, dashes in the file), text size, font, weight and alignment. Double-click a path to drag its points and handles, or text to retype it. Each kind of shape starts in the style you last gave it, remembered on this device.

**Item 4:** combine shapes (union, subtract, intersect, exclude, with holes kept), align them to each other or to their frame, space three or more evenly, snap to the corners, middles and centres of what is already drawn and to the points of paths while drawing, and type a line's length and angle. Offset a copy out or in, trim a line back to what crosses it, and round a sharp corner of a path.

**Item 5:** files. Open and save drawings as `.alloy-draft`, bring in SVG and DXF (dropped on the page, opened, or SVG pasted from Figma or Illustrator), and export the picked layers or the page as SVG, DXF, PDF or PNG, all at true size. Draft installs as an app on phones, tablets and computers and runs with no connection.

**Item 6:** parameters, constraints and dimensions. Name values in the Parameters panel and use them in dimensions, such as `width / 2`; dimension lengths, angles, radii and diameters with the Dimension tool or Shift+D; make lines level, upright, parallel, square, equal or touching, join ends and fix layers in place. Every change is solved again with the shared 2D solver, and a change the constraints cannot meet is refused in words.

**Item 7:** Figma files and AI. Open a `.fig` saved from Figma (File, Save local copy): its pages, frames, shapes, text, fills and strokes come in as Draft layers, and what Draft cannot carry is listed. Press `/` and say what to change: the model you set up in Settings (bring your own key; it stays in the browser) returns typed steps that are checked like your own, keep locks and constraints, and undo in one step. Agents on your computer can use the same steps through `bin/draft-mcp.mjs`:

```sh
claude mcp add alloy-draft -- node /path/to/alloy/draft/bin/draft-mcp.mjs --root .
```

**Item 8:** to Forge. In the File sheet, Forge saves the picked layers (or the page) as an `.alloy-sketch` file. Open it in Alloy Forge (Open, or drop it on the window) and each shape becomes a sketch on the XY plane beside your features, ready to extrude, revolve or sweep: rectangles, rounded rectangles, circles and ellipses as Forge's own shapes, paths as point tables where rounded corners and arcs stay true arcs, open paths as open sketches, holes as sketches of their own. Text stays behind, and the note says so. The drawing's lower left corner (or the frame's) is the sketch's origin, the right way up.

```sh
npm ci
npm test          # units, view maths, the document and its ops (Node)
npm run build     # dist/: the page (one file), its icons, manifest and service worker
npm run test:ui   # the built page in Chrome on a desktop and a phone (PLAYWRIGHT and CHROME, as in CI)
```

| File | What it does |
|---|---|
| `src/units.js` | Reading and writing lengths in any unit. The drawing stores millimetres. |
| `src/view.js` | The camera (pan, zoom about a point, fit, 100 %), ruler marks, grid lines, guide picking. No DOM. |
| `src/doc.js` | The drawing and its ops on `packages/doc`: units, grid, pages, guides, frames, groups and their layer settings. Locks hold for every actor; only a person unlocks. |
| `src/presets.js` | Frame sizes: paper, icons, screens and social. |
| `src/shapes.js` | Shapes: exact curve boxes, what a tap hits, moving and scaling, pencil smoothing, text measuring. No DOM. |
| `src/booleans.js` | Combining shapes on their outlines (polygon-clipping). |
| `src/edit.js` | Offset, trim and fillet. No DOM. |
| `src/scene.js` | Finding layers, their boxes, what a tap or a marquee picks. No DOM. |
| `src/forge-sketch.js` | The picked layers as Alloy Forge sketches (`.alloy-sketch`): quick shapes kept, arcs found in curves. No DOM. |
| `src/geom.js` | Smart guides, equal gaps, measuring and resizing by a handle. No DOM. |
| `src/svg.js` | SVG out, and SVG in through a small XML reader (paths, arcs, transforms, units). No DOM. |
| `src/dxf.js` | DXF R12 out, DXF in (bulges, arcs, text, splines). No DOM. |
| `src/pdf.js` | A vector PDF at true size, written by hand. No DOM. |
| `src/constraints.js` | Constraints and dimensions on the shared solver: the points and sides of each layer, solving a page, measures, where dimensions are drawn. No DOM. |
| `src/fig.js` | Figma files in: a kiwi reader that takes the schema from the file, zstd, zlib, deflate and ZIP unpacking, and Figma layers to Draft's. No DOM. |
| `src/ai.js` | What the model reads (the ops and the drawing) and how its answer becomes one change. No DOM. |
| `src/mcp-tools.mjs`, `bin/draft-mcp.mjs` | The tools for agents: open, import, read, change, save and export, inside one folder. |
| `src/files.js` | What a file is, what an export holds, file names, placing what came in. No DOM. |
| `src/ui/actions.js` | Every action in one list: the menu at the pointer, the row beside the selection, the keys and the `?` list read it. |
| `src/ui/layers.js` | The layers panel. |
| `src/ui/main.js` | The page: canvas, rulers, tools, selection, cards, bottom bar, settings, the File sheet, install and offline. |
| `brand/manifest.webmanifest` | Draft as an installed app. Never change its `id`. |

World coordinates are millimetres with y pointing down, as in SVG and PDF, so the rulers grow right and down.

Licensed under the [Alloy Paid Commercial Licence](LICENSE); see [THIRD_PARTY.md](THIRD_PARTY.md).
