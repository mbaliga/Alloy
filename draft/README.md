# Alloy Draft

Precision 2D drafting in the browser: Figma's ease, AutoCAD's precision. The scope is in [docs/DRAFT_SPEC.md](../docs/DRAFT_SPEC.md); this folder grows one item of the spec's v1 cut at a time.

**Built so far (v1 item 1):** an infinite canvas with pan and zoom (wheel, trackpad, pinch, one-finger drag), rulers on the top and left in the drawing's unit with the pointer tracked on both, guides pulled from the rulers (snapped to the grid, typed in any unit, locked, removed by dragging back), a square grid that coarsens instead of turning grey and a pixel grid at high zoom in pixel drawings, units (mm, cm, in, pt, px; every field takes `12mm`, `0.5in`, `1 1/2 in`, and a comma for the decimals; a grid that was not set by hand goes to a round step of the unit, and a new drawing starts in the unit chosen last), pages, and light and dark themes from the shared tokens. Pages are added, renamed and deleted from the choices beside the page's name. The drawing stays on the device: no account, no server, nothing sent.

**Keeping the drawing:** it is saved as you work, at least every two seconds while changes go on, and once more when the page is hidden or closed. A path half drawn or words half typed are put by too when the page is hidden, and are there again if it never comes back. A drawing that cannot be read or opened is never saved over: it waits, or goes whole into **Recent drawings** in the File sheet, where New, Open and the example also put the drawing they replace. When two windows are open, the one that is behind shows the newer drawing, or asks which of the two to keep when both changed; the other goes to Recent drawings. A drawing opened from there and put back takes the place of its older version. Undo keeps what each step changed, up to 200 steps or about 48 MB, and goes to the page it works on. When nothing can be saved (no room, storage blocked), the header says "Not saved" until it can, and the File sheet says why and what to do.

**Item 2:** frames with presets (paper, icons, screens and social), frames inside frames, groups, a layers panel (nesting, rename, reorder by drag, show and hide, lock, solo, colour tag), the Select, Frame and Hand tools, picking by tap (inside an outline too: the smallest one round the place), Shift and marquee, moving with smart guides and equal gaps, sizing by eight handles, holding Alt to measure, a card to type position and size, layout grids per frame and guides that belong to a frame. It works like Alloy Build's tools: one Select tool, other tools go back to it after one use (tap twice to keep one), the size shows on the canvas and opens the card when tapped, a row of choices sits beside the selection, right-click or press and hold opens a menu at the pointer, every action has a key (`?` lists them), double tap goes inside, two-finger tap undoes and three-finger tap redoes. On a touch screen a tool acts when the finger lifts, so a second finger always turns it into a zoom; once a pen has been used, fingers only move the page while a drawing tool is picked, and a hand resting on the screen does nothing. Copy, cut and paste (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`) work between pages and windows and put SVG on the clipboard for other programs. A layer dropped on a frame goes into it, and one dragged off leaves it. A tap with the Frame tool places a frame the size you used last. **Pick several** (Shift+S, the menu, the row on a touch screen, or the Layers panel, which then shows ticks) makes every tap add a layer or take it away. With the keyboard alone, pick a tool, press Enter to place its shape in the middle of the view, then use the arrows and the size card.

**On the screen:** a wide window has the layers and files at the left and the cards at the right beside the tools, one at a time; opening one moves the picked shape, or the whole drawing when nothing is picked, out from under it. Under 900 px a card is a sheet over the page bar. On a phone the tools are a row with their names above the page bar (More holds the rest), a sheet takes their place, and a finger held on an icon reads its name. Ink that would be lost on the page of a dark or a light theme is shown in a colour that can be read, and the card says so; the drawing and every export keep the real colour, which the card names.

**Item 3:** rectangles (with round corners), ellipses, lines, the pen (tap for corners, drag for curves, tap the first point to close; the page says how a path ends, and one that is not ended yet is in every file all the same), the pencil (a stroke becomes a few smooth curves) and text typed straight onto the canvas; a fill and a stroke on every shape (colour, opacity, width, and solid, dashed or centre line), text size, font, weight and alignment. Double-click a path to drag its points and handles, or to tap a side and give it a size or hold it level, upright or square to another; double-click text to retype it. A rectangle keeps its corner radius whatever size it is given; the corners and letters of a group grow only when both of its sides grow alike. The card works on many layers and on groups too: it shows "Mixed" where they differ and changes only what you type. A rectangle or an ellipse can be turned into a path to edit its points. Each kind of shape starts in the style you last gave it, remembered on this device; the first ones are a thin black line without a fill, so a hole on a plate is seen at once, here and in every file.

**Item 4:** combine shapes (union, subtract, intersect, exclude, with holes kept) and take them apart again (Ctrl+Alt+A: the outside and each hole as a layer of its own), align them to each other or to their frame, space three or more evenly, while drawing and sizing, land on guides first, then on the corners, middles and centres of what is already drawn, then on the grid, and type a line's length and angle. Offset a copy out or in (a circle stays a circle, and no part of the copy is nearer than the distance, but for a few hundredths of a millimetre where curves are cut, so a step or a hole too small for it goes), join lines that meet end to end into outlines, each run by itself (Ctrl+J), trim a line or an outline back to what crosses it (in the group a file came in as, too), round a sharp corner of a path, turn layers by quarters or by a typed angle, and mirror them. Curves stay curves through all of this: results keep true arcs, or lie within a hundredth of a millimetre. Text stays level, and a frame turns by quarters only. Dimensions and constraints stay on the points they were put on.

**Item 5:** files. Open and save drawings as `.alloy-draft`, bring in SVG and DXF (dropped on the page, opened, or SVG pasted from Figma or Illustrator), and export the page, or only the picked layers when you choose that, as SVG, DXF, PDF or PNG, all at true size, with the drawing's dimensions on them (a switch in the File sheet leaves them off). On paper their letters are 2.5 mm, rows that would run into each other at that size are moved apart, and a number stands where no line of the part runs through it. A DXF is in millimetres, which the note says. Layers and colours are kept: groups and frames name the layers, a frame's outline is on `FRAME` and dimensions are on `DIMENSIONS`, so a laser cutter can skip both. A round hole is a circle. What a frame hides is left out of DXF and Forge files too. DXF blocks are opened, what the file marks as hidden is left out and counted, drawings in map coordinates are brought to the middle, and the letters of older CAD programs are read by the code page the file names. Several pages can go out as one PDF. An outline that ends where it starts is closed. An SVG that gives no size says how wide it came in and can be read at 72 units to the inch instead, and a DXF that names no unit can be read in inches or millimetres. The groups and layers of an SVG stay, with their names; hidden ones come in hidden. A dimension that a frame's edge cuts off is named when you export. What could not come in from a file is listed and stays on the screen until you close it. Draft installs as an app on phones, tablets and computers and runs with no connection.

**Item 6:** parameters, constraints and dimensions. Name values in the Parameters panel and use them in dimensions, such as `width / 2` or `width - 1 1/2in`; dimension lengths, angles, radii and diameters with the Dimension tool or Shift+D (a round hole in a combined shape as well: its dimension shows the size, and takes one once the shape is taken apart); make lines level, upright, parallel, square, equal or touching, join ends and fix layers in place. Every change is solved again with the shared 2D solver, and a change the constraints cannot meet is refused in words. A dimension sizes a shape from its first point; one between two shapes moves one of them whole and changes neither, and the one around the other stays. An outline keeps its own form when one of its sizes is set: level and upright sides stay so, square corners stay square, round corners, bevels and small parts keep their size, and the long sides take up the difference. An angle is the one inside the corner; drag its label to another side for the other one. A dimension that the others settle already is made reference only. Only when the dimensions leave no other way does a size or a form change, and then it is said. A size typed for a dimensioned shape changes the dimension. Changing the drawing's unit changes no size: parameters keep the unit they were written in, and the card says which; a plain number in a dimension is in the drawing's unit.

**Item 7:** Figma files and AI. Open a `.fig` saved from Figma (File, Save local copy): its pages (side by side), frames, shapes, text with its lines, fills and strokes come in as Draft layers, and what Draft cannot carry, such as masks, is left off and listed. Press `/` and say what to change: the model you set up in Settings (bring your own key; it stays in the browser) returns typed steps that are checked like your own, keep locks and constraints, and undo in one step. Agents on your computer can use the same steps through `bin/draft-mcp.mjs`:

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
| `src/units.js` | Reading and writing lengths in any unit, feet and metres too, with sums, fractions (`5 1/2` or `5-1/2"`) and brackets. The drawing stores millimetres. |
| `src/view.js` | The camera (pan, zoom about a point, fit, 100 %), ruler marks, grid lines, guide picking. No DOM. |
| `src/doc.js` | The drawing and its ops on `packages/doc`: units, grid, pages, guides, frames, groups and their layer settings. Locks hold for every actor; only a person unlocks. |
| `src/presets.js` | Frame sizes: paper, icons, screens and social. |
| `src/shapes.js` | Shapes: exact curve boxes, what a tap hits, moving and scaling, pencil smoothing, text measuring. No DOM. |
| `src/curves.js` | Sides, arcs and curves as edges: where they meet, cutting them, moving them sideways. No DOM. |
| `src/regions.js` | What a set of outlines encloses: combining and growing shapes with their arcs kept, and filling as SVG does. No DOM. |
| `src/booleans.js`, `src/clip.js` | Combining shapes; outlines too tangled for `regions.js` go to polygon-clipping, loaded when it is first needed. |
| `src/edit.js` | Offset, trim, fillet and joining lines. No DOM. |
| `src/exprs.js` | Units inside expressions. No DOM. |
| `src/sharing.js` | Versions of a drawing that share what did not change, and what an undo step weighs. No DOM. |
| `src/words.js`, `src/decode.js` | How much room words take in an export, and the letters of files that are not UTF-8. No DOM. |
| `src/turn.js` | Turning and mirroring. No DOM. |
| `src/clipboard.js` | Copied layers as data, and where a paste puts them. No DOM. |
| `src/scene.js` | Finding layers, their boxes, what a tap or a marquee picks. No DOM. |
| `src/forge-sketch.js` | The picked layers as Alloy Forge sketches (`.alloy-sketch`): quick shapes kept, arcs found in curves. No DOM. |
| `src/geom.js` | Smart guides, equal gaps, measuring and resizing by a handle. No DOM. |
| `src/svg.js` | SVG out, and SVG in through a small XML reader (paths, arcs, transforms, units). No DOM. |
| `src/dxf.js` | DXF R12 out, DXF in (bulges, arcs, text, splines). No DOM. |
| `src/pdf.js`, `src/pdf-fonts.js` | A vector PDF at true size, written by hand, and how wide its letters are. No DOM. |
| `src/dims.js` | The drawing's dimensions as lines and letters, for the exports. No DOM. |
| `src/colours.js` | Every way a file writes a colour, and how a lost one is made readable on the canvas. No DOM. |
| `src/example.js` | The example an empty Draft offers. |
| `src/constraints.js` | Constraints and dimensions on the shared solver: the points and sides of each layer, solving a page, measures, where dimensions are drawn. No DOM. |
| `src/fig.js` | Figma files in: a kiwi reader that takes the schema from the file, zstd, zlib, deflate and ZIP unpacking, and Figma layers to Draft's. No DOM. |
| `src/ai.js` | What the model reads (the ops and the drawing) and how its answer becomes one change. No DOM. |
| `src/mcp-tools.mjs`, `bin/draft-mcp.mjs` | The tools for agents: open, import, read, change, save and export, inside one folder. |
| `src/files.js` | What a file is, what an export holds, file names, placing what came in. No DOM. |
| `src/ui/actions.js` | Every action in one list: the menu at the pointer, the row beside the selection, the keys and the `?` list read it. |
| `src/ui/layers.js` | The layers panel. |
| `src/ui/places.js` | Where the cards, the notes and the row beside the selection go, so that nothing lies on anything else. No DOM. |
| `src/ui/icon.js` | The one set of icons (drawn in `index.src.html`), and how the page builds its elements. |
| `src/ui/keeping.js` | Keeping the drawing on this device: failed reads and saves, two windows, Recent drawings. No DOM. |
| `test/files/` | Small invented files like the ones people bring: a laser part, a site plan, old CAD letters, a logo. |
| `test/page.mjs` | The page on a small stand-in for the browser, so that pointers, keys, the clipboard and the store are tested in Node. |
| `src/ui/main.js` | The page: canvas, rulers, tools, selection, cards, bottom bar, settings, the File sheet, install and offline. |
| `brand/manifest.webmanifest` | Draft as an installed app. Never change its `id`. |

World coordinates are millimetres with y pointing down, as in SVG and PDF, so the rulers grow right and down.

Licensed under the [Alloy Paid Commercial Licence](LICENSE); see [THIRD_PARTY.md](THIRD_PARTY.md).
