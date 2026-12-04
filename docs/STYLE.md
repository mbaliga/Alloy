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
- **Panel tabs, icons only, one row:** Layers, Params, Check, Loop, Analyze (and Extensions when installed), each with a tooltip and an accessible name, and a word under each icon on a touch screen or with Settings > Show labels (a tooltip never shows on touch).
- **Pages and pop-out (src/popout.js).** The page bar has three tabs, MODEL, LOOPS, ANALYSIS, in that order (icons only under 600 px). The selected page is the main surface. Any unselected tab can be dragged up out of the bar (a ghost follows the pointer; Shift+Enter, the context-menu key or a right-click do the same from the keyboard) and becomes a window over the current page: it IS the tab, popped out. The tab keeps its place and shows a popped state (accent ring and a dot); the window has a title bar (drag), Minimise (Esc), Pop in (docks it back into the bar) and a corner grip (resize), is clamped between the header and the page bar, and is remembered per page in this browser (`af.popout`). Selecting a popped tab pops it in and makes it the main surface; the page that was selected is then a normal tab. At most two windows at once on a desktop; under 700 px a popped tab is a docked half-height sheet above the bar (one at a time, 44 px controls). Content moves, it is never copied: MODEL re-seats the one viewport (one WebGL context), ANALYSIS moves its pane, LOOPS moves its surface. On the Loops page the Model window is the Model tab popped out.
- **The compass is part of the viewport corner.** The axes triad has no backdrop; on a window at least 1200 px wide the right column (readout above, triad below, the ISO label on the triad's baseline) sits one `--gap` above the page bar, flush at the bottom right. Narrower windows lift it above the prompt stack. The navigation bar stays at mid height.
- **Loops page:** the loop is the page. On the Loops tab the loop graph fills the area between the header and the bottom bar on a soft dot grid (24 px dots, dark and light tuned; it pans with the graph). The controls are one compact glass card at the left (a Loop controls toggle; closed by default on a phone), the model sits in a framed glass window (title bar with the project and loop name, an outcome selector, minimise and close; draggable and resizable inside the page, remembered as `af.loopwin`; a half-height docked sheet that minimises to a chip on a phone). The one viewport is re-seated into the window and put back on leaving. A Canvas | List switch shows the chronological activity (newest first, toggle for oldest first; a grid with arrow keys and Enter; selection follows into the canvas and the window). **Bloom** (Settings, on by default, `af.bloom`) is a soft glow on the live parts only: the running step, the chosen run, the active wires and a faint haze on the dots near them; it is static under reduced motion and absent when off. Estimates stay labelled estimates (mass uses an assumed density).
- **Tool bar and prompt, bottom centre, one row:** the tool bar (icons only: Select, Pick, Measure, Move, Rotate, and Add, the one accent-filled icon) with the prompt beside it. The sparkle opens the prompt as a full panel that grows upward with the tool bar staying beside it on the same row, with **Pick** (click a part in the view) and **Select** (what is selected) to focus the request on one body, step or imported part; the focus is shown as a chip, sent to the model, and is guidance, never a lock. On a phone it is still one row: the tools are one 44 px button at the left (a flyout above the row holds the seven), the prompt box takes the rest (10 px gutters, 44 px targets). After a pick the panel folds to the compact bar with the focus chip, and the one-tap actions run along ONE sideways-scrolling row (at most 44 px) above it, so the picked point is never covered. `forge/test_ui_prompt.mjs` measures it.
- **Chrome follows the AutoCAD arrangement, on one grid.** Tokens (`--edge` 16 px, 10 px on a phone; `--gap` 8 px; `--top` the first row under the header, measured) set every margin: the header cluster, the Inspector card, the right column and the bottom bar all end at `--edge`, and panels start at `--top`, so nothing overlaps the header. **Bottom bar:** one continuous rounded glass bar inset by `--edge`, layout tabs (Design, Analysis, Loops) at the left as rounded pills (14 px radius, 8 px gaps, label padding 8 x 16, the active one a filled glass pill with accent text and a soft shadow, the others transparent), status items at the right. Status items are icons only (OVLY, PERSP/ORTH, GRID, SNAP, SECT, EDGE, UNIT, theme, sound, settings): the name is a tooltip on hover and a bubble on a long press (about 450 ms) on touch (`src/longpress-tip.js`), `aria-label` is always set and the pressed state is a tinted pill with accent colour. The units readout and the kernel chip stay as short text; the kernel state ("building...") sits next to the chip, never floating. **Right column**, bottom-anchored above the bar and right-aligned to `--edge`: the stats readout, the view toolkit (a live axes triad in place of a UCS icon; tips look along an axis, the ISO corner is the default view) and the navigation bar (Orbit, Pan, Zoom, Centre; Centre frames the selection, or everything when nothing is selected). One control for each job: the projection toggle is only in the status bar, Centre and the default view are different things and each exists once. Units (mm, cm, m, in, ft, decimals, deg/rad) are set from UNIT; geometry stays in mm (`forge/src/units.js`).
- **The grid (one for every periphery element; tokens in `forge/src/page-tabs.js`, enforced by `forge/test_ui_align.mjs`).** `--edge` is the margin from the window on all four sides (16 px; 10 px under 900 px wide). `--gap` is the space between neighbours (8 px; 6 px under 900 px wide, so the model keeps its height). `--ctl` is the control size (40 px with a mouse, 44 px on touch). `--bar-pad` is the padding of every bar (4 px). `--bar-h` = `--ctl` + 2 x `--bar-pad` is the height of every bar row (48 px / 52 px): the two header groups, the tools pill, the prompt pill, the page bar, the one-line note. `--bar-r` is the one corner radius (20 px) for every bar and card. `--pad-x` = `--bar-pad` + 8 px = 12 px is the inset of text in cards, which puts the text under the first icon above or below it (the ink of an icon sits about 8 px inside its button); the Inspector and the left panel use it. Widths: `--lp-w` (340 px, 372 px on touch) is the width of the logo group and of the left panel; `--rw` (364 px, 400 px on touch) is the width of the header cluster and of the Inspector card (same left and right edge). **The bottom stack is one column from `--edge` to `--edge`:** the one-line note, the reply card, the selection bar, the prompt + tools row and the page bar all have the same left and right edge. The note has a leading `i` slot and the reply a leading mark, each `--ctl` wide, so their text starts at the same x as the prompt placeholder (the sparkle button has the same width). The prompt pill and the tools pill are one row of the same height, radius and centre (prompt first, filling the row; tools at the right); under 600 px the tools pill is a full row above the prompt. The first and last control of every bar sit `--bar-pad` from its edge. The left panel and the right column stop above the stack (`--bot-top`, measured), so nothing overlaps it. **Right column:** the readout, the triad and the navigation bar end at the right margin; the navigation bar sits at mid height unless the triad needs the room (`--rail-top`), and a short window (under 761 px high) shrinks the triad; under 521 px high the navigation bar lies flat under the header and the triad and readout give way. A sheet on a compact screen (Inspector, panels) is a card from `--edge` to `--edge` above the page bar, with the same radius. **Status bar:** icons on one centre line shared with the tabs, 2 px apart; separators are 16 px high with `--gap` on each side. **Units readout:** the unit and the smallest step it shows, such as `mm · 0.01`. Test the grid with `npm run test:align-ui`: it lists the boxes by id for every viewport, theme, edge mode (vignette or boxes) and state, and prints the distinct edges when there are too many (4 left, 4 right).
- Phone: the bar is 56 px tall, the status bar sits behind a single `...` at the right of the tab row and opens as a sheet; the right column sits right above the prompt stack and steps aside while a sheet is open.

## Phones (iPhone first, then Android)

- Safe areas are respected: nothing under the notch, the home indicator or the landscape side insets. The layout reads them from custom properties (`--sat --sab --sal --sar`) so they can be tested.
- The header names the product and the project separately: `FORGE` (the product) sits above the project name, both beside the Alloy mark, so a project called "Enclosure" is never read as the product's name.
- Fields are 16 px on a phone (iOS Safari zooms the page below that); tap targets are 44 px on touch.
- The on-screen keyboard lifts the prompt above it and the tab bar gives way while typing.
- Landscape phone: the tab bar becomes a strip on the left, panels open beside it, the tool bar and the prompt share one row. A big phone on its side keeps the desktop layout fitted to the free height.

## Interaction

- Short square-wave blips on menu moves and actions (Nintendo-style), toggleable in settings.
- Every action is undoable. AI edits show a one-line log of what changed with an Undo link.
- Locks are visible on the item (feature, parameter, body, layer) and enforced in the data layer.
- State is never encoded by hue alone: pair colour with luminance, an icon or a label.
- Phone-first: every panel works as a bottom sheet under 900px wide; tap targets ≥ 44px on any touch screen (see Reach and clarity).

## Reach and clarity (checked by `forge/test_ui_ux.mjs`)

The bar: a person who has never seen Forge reaches the next step without help and reads every word on the surface.

- **The reply card never hides the model.** Forge's answer is a compact card: the first sentence only (one or two lines), Undo and the next steps on one row, the notes (log lines, the rest of the text, the "no AI model" note, the other next steps) behind a `details` toggle that is closed by default. It is capped at 22% of the height on a phone (24% on a desktop, never taller), shrinks to a single line by itself after a few seconds when nothing is wrong (a problem, a failed check or an error never collapses by itself), comes back with a tap, has a close button, and steps aside entirely while a part is being picked. Nothing outside the card catches taps meant for the model.
- **The open prompt panel stays under a third of a phone screen.** While Pick is on, the panel keeps only its focus row and the dock and sheets step aside, so the whole model can be tapped.
- **Next steps are three, in plain words:** Heat, Make smaller, Point at a part. Anything else (airflow, refine in a loop, packages' own steps) is one tap away under `details`. Every next step tells the truth about the kernel: while the model is still building the strip says `building… N s`, and a step you tap waits (the chip reads "waiting for the build…") and runs by itself when the solid lands; it is never lost and never runs on the old board. If the build produced no solid, the card says so.
- **Plain words on the surface** (`forge/src/labels.js`, pure and unit tested). Ids never reach the screen: `max_component_temp <=` reads "Hottest part within limit", `SURFACE_TEMPERATURE:SHELL` reads "Surface temperature (Shell)", `IN:REAR` reads "fits in from the rear", a REF tag reads "reference" with "Reference (not printed)" in its tip, "PCB parts, 6 keep-outs" reads "Board parts (kept clear), 6 parts". A title never repeats itself ("Thermal estimate" once). Numbers are shown at the precision a person reads (60.1 °C, not 60.144), a residual like 4e-7 W reads "about 0". What an analysis does lives behind its `i` tip, not in a paragraph. Each kernel card carries one sentence ("Exact curves (slower to start)", "Fast, faceted"). A term that has to stay (estimate, validated, experimental, same as last run) has an `i` tip.
- **The 44 px rule follows the pointer, not the screen width.** On any `(pointer: coarse)` device (an iPad too) every visible control is at least 44 x 44: header icons, panel tabs, view rail, chips, selection chips, rows. The `i` tip keeps a 15 px glyph with a 44 px hit area (negative margins keep the line it sits in). The test asserts this over every visible interactive element at the iPad touch viewport and the phone, with each panel open.
- **Labels without hover.** A tooltip never shows on touch, so: the panel tabs show a word under the icon on touch; a long press on any icon button shows its name in a small bubble; Settings > Show labels is the first item of Settings (and "Show labels" is in the "…" menu on a phone).
- **First screen.** One calm line says what to do ("Describe the enclosure you want, or tap one"), the three examples have short names (their full sentence is the tip and is what is sent), the prompt placeholder is cut at a word boundary to fit its line (never clipped mid-word), the project name may take two lines on a phone instead of truncating, and the model keeps at least 45% of the height on first load: the middle 60 % x 60 % of the view holds only the canvas (the hint and the no-key note are ONE slim line above the bar, the note a chip inside it; the line collapses after the first interaction or 15 s, and the no-key note then stays alone as the same slim line). On a tablet the left panel stays open and the model is centred in the free part of the view.
- **"No AI model" is said once**, as a small badge in the prompt panel ("rules, no AI") and in the card's details, not as a warning on every reply.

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
