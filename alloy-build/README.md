# Alloy Build

Architecture in the browser. Draw a room, push and pull it into a building, and read the plans, sections, areas and IFC from the same model. The product plan is in [`docs/ALLOY_BUILD.md`](../docs/ALLOY_BUILD.md).

Licensed under the [Alloy Paid Commercial Licence](LICENSE), like Forge and Draft. Third-party notices are in [THIRD_PARTY.md](THIRD_PARTY.md).

## Run it

```
cd alloy-build
npm ci
npm run build
npm run serve      # then open http://localhost:8766
```

`npm ci` also links the root `packages/` to this folder's dependencies. There is no server part, no account and no telemetry. The building is kept in the browser, and **Save a copy** writes it to a `.alloybuild` file.

## Use it

| To | Do this |
| --- | --- |
| Draw a room | **Room**, press at one corner, then the other, or type `6x4` |
| Push or pull | **Push**, drag any face, then type the distance to correct it |
| Type a size | Type while drawing. `3.2`, `3200mm`, `12'6"` and `1+2.5` all work |
| Move the view | Drag empty space, or right-drag while drawing. Scroll to zoom. On touch, two fingers. With a pen, fingers move the view |
| Change it in words | Settings, pick a provider and add your own key, then use the prompt bar |
| Get drawings out | Export: PDF set, IFC4, DXF, SVG, CSV, OBJ, STL |

A named size (Settings, Parameters: `bay = 3600`) works in any size box, also in a formula.

## Code

| File | What it holds |
| --- | --- |
| `src/doc.js` | The building document and every typed step that can change it: checks, locks, undo safety |
| `src/resolve.js`, `src/parts.js`, `src/solids.js` | Wall joints, rooms, floors, roofs and stairs, then solids from `packages/kernel` |
| `src/project.js`, `src/drawings.js`, `src/paper.js` | Cuts and hidden-line removal, drawings, then SVG, PDF and DXF |
| `src/ifc.js`, `src/meshfile.js`, `src/schedule.js`, `src/sun.js` | IFC4, OBJ and STL, lists, sun |
| `src/ai.js` | What the model is told, and the retry when a change is refused. The model only sends typed steps |
| `src/view.js`, `src/tools.js`, `src/snap.js`, `src/app.js` | The 3D view, the drawing tools, snapping and the interface |

## Test it

```
npm test                                        # model, drawings, files; no browser
PLAYWRIGHT=... CHROME=... npm run test:ui       # desktop, tablet and phone sizes in a real browser engine
```

What has and has not been checked:

| Checked | How |
| --- | --- |
| Joints, rooms, roofs, stairs, volumes | Exact volumes and areas in `npm test` |
| IFC of both samples | `ifcopenshell` validation with the express rules, by hand: no issues |
| DXF of both samples | `ezdxf` audit, by hand: no errors |
| Sun | A published worked example, within 0.05° |
| Drawing, typing, pushing, touch, export, light and dark | Headless Chromium with software graphics and simulated touch |
| **Not checked** | A real phone, tablet or pen; Safari and Firefox; Revit, Archicad or Solibri; a live model with a real key; buildings much larger than the samples |

Room targets are numbers to design against. They are not a code check.
