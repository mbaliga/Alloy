# Alloy house style (canon)

New UI work in any Alloy product is checked against this file. The current Forge editor is the reference implementation.

## Character

- Futuristic and fast, a little edgy like a sci-fi interface, but organic ("organic silicon"). Not grim: keep the canvas bright enough to read.
- Minimal and spacious. Few bounding boxes; panels are glass over the canvas, not boxed tiles. Form conveys function.
- Mostly monochrome; one accent marks what's active or selected.
- No decorative lines crossing the work area. Empty space is not wasted, but nothing is added just to fill it.

## Surfaces (as built in Forge)

- Dark and light themes, switchable. Dark ground `#0e1215`, light ground `#eef1f3`.
- Glass panels: translucent, `backdrop-filter: blur(16px)`, 20px radius, no borders.
- Accent: mint `#8ff0c4` (dark), `#11916a` (light). Warning `#ffb86b`, error `#ff7b7b`.
- Edge vignette for control legibility; the canvas centre stays bright.
- Viewport (Alloy slicer look, shared by Forge and Slicer): matte low-contrast bodies, geometry dissolving into background-coloured fog with no visible horizon, a grid that blooms under the model and fades to nothing, the build volume as a faint dashed box, and a body turns grey when it leaves the build volume.
- Hyle tokens (violet `#8E7BFF`, radium `#CCEC75`) are available as a theme preset through white-label theme tokens; they are not the default here.

## Type and copy

- Labels: monospace, uppercase, wide letter-spacing, 10–11px. Body: system sans, 13–14px.
- `/` may divide header items; menu items are separated by space alone; sequential steps use `>` chevrons.
- Explanatory copy lives behind an `i` tip, never on the surface. Copy must not read as AI-written: short hints only.

## Layout (Forge)

- **Header, right:** undo and redo, New and Template, then the group Analyze, Export, Import, then Settings. Icons only on desktop (Settings > Show labels brings the words back); on a phone New, Template, Analyze, Export and Import live behind the "…" menu, Settings stays.
- **Panel tabs, icons only, one row:** Layers, Params, Check, Loop, Analyze (and Extensions when installed), each with a tooltip and an accessible name.
- **Tool bar and prompt, bottom centre, one row:** the tool bar (icons only: Select, Pick, Measure, Move, Rotate, and Add, the one accent-filled icon) with the prompt beside it. The sparkle opens the prompt as a full panel above the tool bar, with **Pick** (click a part in the view) and **Select** (what is selected) to focus the request on one body, step or imported part; the focus is shown as a chip, sent to the model, and is guidance, never a lock. On a phone the prompt sits under the tool bar.
- **View rail, right edge, vertical and centred:** the current view (click cycles; the chevron opens all views, Fit and the view cube), Fit all, then the icon toggles (Orthographic, Snap, Edges, Section; the Section axis and offset fly out to its left), Overlays, then Theme and the kernel state (Mesh or B-rep, with its status words to the left while there is something to say). Other floating panels (Inspector, legend, stats) step left of the rail.
- Phone: the rail is a slim strip at the right edge, sheets cover it, targets stay 44 px.

## Phones (iPhone first, then Android)

- Safe areas are respected: nothing under the notch, the home indicator or the landscape side insets. The layout reads them from custom properties (`--sat --sab --sal --sar`) so they can be tested.
- The header names the product and the project separately: `FORGE` (the product) sits above the project name, both beside the Alloy mark, so a project called "Enclosure" is never read as the product's name.
- Fields are 16 px on a phone (iOS Safari zooms the page below that); tap targets are 44 px on touch.
- The view rail is compact on small or short screens: the essentials stay in the column (view, Orthographic, Snap, Edges, Section, Overlays), the rest sit behind "more". The column never runs under the tool bar and scrolls instead of squeezing its buttons.
- The on-screen keyboard lifts the prompt above it and the tab bar gives way while typing.
- Landscape phone: the tab bar becomes a strip on the left, panels open beside it, the tool bar and the prompt share one row. A big phone on its side keeps the desktop layout fitted to the free height.

## Interaction

- Short square-wave blips on menu moves and actions (Nintendo-style), toggleable in settings.
- Every action is undoable. AI edits show a one-line log of what changed with an Undo link.
- Locks are visible on the item (feature, parameter, body, layer) and enforced in the data layer.
- State is never encoded by hue alone: pair colour with luminance, an icon or a label.
- Phone-first: every panel works as a bottom sheet under 900px wide; tap targets ≥ 40px.

## Brand marks

- Products are named "Alloy Forge", "Alloy Slicer", "Alloy Draft". Wordmark: `ALLOY` in the accent plus the product name in the muted ink, monospace, letter-spaced.
- White-label builds replace name, wordmark and theme tokens through `alloy.config.json`; nothing else in the UI hard-codes the brand.

## Colour coding (Forge, one colour per category, never by hue alone)

Every category has one token, defined for both themes in `forge/index.src.html` and checked by `forge/test_audit.mjs` (4.5:1 for tag text on the ground, 3:1 for marks on the worst-case glass over a lit model). A colour is always paired with an icon, a word, a shape or a line style, so it still reads in greyscale and for colour-blind users. The cut, reference and transform hues are chosen from different hue families (pink, cyan, violet, yellow-green) and also differ in luminance order and in icon.

| Category | Token (dark / light) | Paired with |
|---|---|---|
| Body (identity) | the body's own colour, from the kernel palette or the colour field | always the body name; the same swatch on the layer row, the stats legend and the viewport mesh. It identifies, it never carries state |
| Add (default step) | `--dim` | no tag; the nested row under its body |
| Cut / subtract | `--c-cut` `#f08ac0` / `#a3266f` | scissors icon and the word CUT |
| Reference | `--c-ref` `#35e0ff` / `#00667d` (Hyle provenance cloud) | eye icon, the word REF, the ghost drawn translucent in the viewport |
| Transform and split | `--c-xf` `#a593ff` / `#5b3fd1` (Hyle accent) | move or split icon and the mode word |
| All bodies | `--c-all` `#cfe46a` / `#566400` | layers icon, the word ALL, its own group |
| Selected | `--acc` mint (`#8ff0c4` / `#0b7a58`) | the row fill and a lit icon |
| State: locked | `--ink` on a filled lock | filled lock icon that stays visible (luminance, not hue) |
| State: hidden / suppressed | `--dim`, strike-through | eye-off icon that stays visible |
| State: warning | `--warn` `#ffb86b` / `#8f5200` | warning words and the triangle icon |
| State: error | `--bad` `#ff7b7b` / `#b32626` | the `!` mark and the error text |
| Analysis validity: validated | `--v-ok` `#5bbf7a` / `#1b7a43` | solid outline and a check mark |
| Analysis validity: estimate | `--v-est` = `--warn` | dashed outline and an approx mark |
| Analysis validity: experimental | `--v-exp` (grey) | dotted outline and a question mark; never decides a pass or fail |

Toggles come in two forms (`forge/src/toggles.js`). The **icon toggle** sits on the view rail and is a physical key: the feature's own icon on a raised key that stands up when off and sits pressed in (lower, inset shadow, green icon) when on, with no disc or button chrome (Orthographic, Snap, Edges, Section); the icon is the label, the name and shortcut are in the tooltip and the aria-label. The **disc toggle** (Hyle) sits beside a text label or field (settings): on is a green disc with a long white pill, off is grey with a dot, red when off is a negative outcome. State is always shape and colour together. The slanted `#`/`*` cap switch is retired. The **kernel chip** on the rail opens a panel of two side-by-side illustrated cards, Mesh and B-rep; the card in use is outlined. The **theme** button sits in the header beside Settings.

## Confirmations

Destructive actions (delete step, delete body or layer group, New, template, open project, remove package, revert a loop result) open a styled dialog, never `window.confirm`. It names exactly what will be lost, puts focus on Cancel, closes on Esc, and has a danger-styled confirm button with an icon and a word. "Don't ask again this session" is offered for deletes only (undo exists), never for New, template or open project. The Delete key asks the same way.

## Icons and Hyle

One icon set: Lucide (ISC), inlined, 2 px stroke on a 24 px grid. Where Hyle ships a glyph (plus, check, close, chevron-down, layers, copy, sun, moon) Forge uses the Hyle one, drawn sharp (miter joins, flat caps). Hyle tokens in use: signal colours, provenance cloud cyan and accent violet for categories. The default palette stays Forge's mint and ground (see Surfaces); Hyle is applied through tokens, not as a swap.
