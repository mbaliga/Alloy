# Alloy Forge UX audit (30 Nov 2026)

Audited on forge.asystemofcells.com (main at the time), desktop 1440 × 900 and phone 390 × 844, with the default enclosure project. Measured against Nielsen's ten heuristics and common CAD/editor conventions (Figma, Onshape, Fusion, Shapr3D). Severity: **P0** blocks or misleads; **P1** slows people down or needs explaining; **P2** polish.

## Findings

| # | Where | Problem | Heuristic | Sev | Fix |
|---|---|---|---|---|---|
| 1 | Feature/object rows | The hollow square and the dot at the end of every row are unlabelled. Nobody can tell that one is lock and one is visibility, or which state they are in. | Recognition over recall; visibility of status | P0 | Lock and eye icons. Show them on row hover/focus; when a row *is* locked or hidden, its icon stays visible and filled. Tooltips name the action and the shortcut. |
| 2 | Row type glyphs | □ ⊙ ▭ before each name are unclear, and three different features share the same ▭. | Match with the real world | P1 | One icon per feature type (box, cylinder, hole, standoff, shell, cut, import, transform, enclosure), with the type in the tooltip. |
| 3 | Row tags | "CUT \*": the asterisk is unexplained. "REF" works, but only once you know it. | Recognition over recall | P1 | Explain the asterisk with a tooltip and the `i` tip, or replace it with a word. Keep the tag colours, and add the meaning in the tooltip. |
| 4 | Objects vs Features tabs | Bodies and features live in two separate tabs. There is no single place to see what makes what, to hide or lock a body with its features, or to reorder. | Consistency; flexibility | P0 | One **Layers** panel: bodies as groups, their features nested in history order, all-bodies (\*) steps under their own group, reference bodies marked. Each row has visibility, lock and a menu. Drag to reorder (history order; refused where it would break a dependency, with a reason). Multi-select with shift/cmd. |
| 5 | Views row (ISO TOP FRONT RIGHT FIT) | Five equal text buttons. There is no indication of which view you are in, and Back, Bottom and Left are missing. | Visibility of status; aesthetic/minimal | P0 | One **split button**. The face shows the current view (icon + name) and tapping it cycles the common views. A chevron opens a popover with every standard view (Iso, Top, Bottom, Front, Back, Left, Right), Fit, and a small view cube. Shortcuts 1–7 and F. |
| 6 | ORTHO | It is a toggle that looks like a view, and its state is easy to miss. | Visibility of status | P0 | A **Perspective / Orthographic** segmented toggle next to the view button, with the active side lit. Iso is a view, orthographic is a projection: keep both, and label them so. |
| 7 | SECTION OFF | The state reads as a label, not a control, and "OFF" is wording, not a toggle. | Visibility of status | P1 | A **Section** toggle with an on-state. When on, show its axis and offset inline (and reveal the plane handle). |
| 8 | Bottom-left tool rows | Three rows mix modes (Select/Pick/Measure), gizmo modes (Move/Rotate), a toggle (Snap), views, display (Edges, Layers) and section. Too much text, and the grouping is by row, not by meaning. | Aesthetic/minimal; consistency | P1 | One compact **tool dock** of icon buttons in groups: Modes · Transform (Move, Rotate, Snap) · View (split button, projection toggle) · Display (Edges, Section, Overlays). Tooltips show name and shortcut. Labels appear beside the icons only on wide screens or when "show labels" is on. |
| 9 | Top bar | NEW, TEMPLATE, MANIFOLD, + ADD, IMPORT, PCB STEP, EXPORT, theme and settings are all text, all the same weight. "MANIFOLD" is the kernel name (jargon) and looks like a button. "PCB STEP" is jargon. | Minimal design; match with the real world | P0 | Icons with tooltips. Primary actions first: **Add** (stays labelled as the main action). Then New, Template, Import (STEP/STL/OBJ, with "PCB assembly" as an option inside the import sheet), Export. Theme and settings are icon only. The kernel becomes a small status chip ("Mesh" / "B-rep", tooltip explains, click opens kernel settings), not a toolbar word. |
| 10 | Undo / redo | Tiny, low-contrast arrows at the top, hard to find and below touch-size. No disabled state you can read. | Visibility; user control | P0 | Clear undo/redo icons at 32 px (44 px touch), with readable disabled state and tooltips with shortcuts. Name the last action in the tooltip ("Undo Move Lid"). |
| 11 | Prompt bar | The send button is bright and active with an empty prompt. | Error prevention | P2 | Dim and disable it until there is text. Enter sends; Shift+Enter makes a new line. |
| 12 | Phone top bar | The mode row scrolls sideways with "ISO" cut off at the edge, and there is no sign that more exists. | Visibility of status | P0 | On phones, move tools into the dock (bottom, above the tabs) as icons. If anything must scroll, fade the edge and show a chevron. |
| 13 | Phone bottom tabs | "INS…" is cut off. Six text tabs don't fit 390 px. | Visibility; consistency | P0 | Icon + short-label tabs that fit (Layers, Params, Check, Loop, Inspect), with the rest under a More tab. |
| 14 | Touch targets | Several controls (undo/redo, row icons, view buttons) are under 44 × 44 px on phone. | Accessibility | P1 | 44 px minimum hit area on touch, even where the icon is smaller. |
| 15 | Contrast | Dim grey labels and icons on the dark ground: undo/redo and the row icons are below 3:1. | Accessibility | P1 | 4.5:1 for text, 3:1 for icons and focus rings, in both themes. Add visible keyboard focus rings. |
| 16 | Shortcuts | Shortcuts exist (G, R, F, ⌘D…) but are not discoverable. | Flexibility and efficiency | P2 | A `?` sheet listing them. Show the shortcut in every tooltip. |
| 17 | Empty inspector | "Select a feature or body" takes a full panel on desktop. | Minimal design | P2 | Collapse the inspector to a slim hint when nothing is selected. Expand on selection. |
| 18 | Favicon | A generic mint rectangle. | Recognition | P1 | The Alloy mark (SVG, 32 px PNG, 180 px apple-touch-icon). |

## What already works
- Typed, undoable changes, and locks that the AI cannot cross.
- The selection bar and right-click / long-press menu in every mode.
- Honest analysis status badges.
- The prompt bar is the obvious primary input. Body stats (size, mass) are glanceable.
- Phone: the canvas gets most of the screen; long-press works.
