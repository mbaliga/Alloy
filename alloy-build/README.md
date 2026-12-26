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
| Draw a room | **Room**, press at one corner, then the other, or type `6x4`: the clear size inside its walls |
| Raise the floor above the ground | Tap the level twice and set its height, or Settings, **Ground outside** |
| Push or pull | **Push**, drag any face, then type the distance to correct it |
| Type a size | Type while drawing. `3.2`, `3200mm`, `12'6"` and `1+2.5` all work |
| Set a room's width | **Push** in plan view, point at the wall from inside the room, press, type the clear size |
| Draw a curve | **Wall**, choose Curved: two ends, then where its middle goes |
| Trace a drawing | File, **Trace a drawing**: a DXF, PNG or JPEG. Tap both ends of a length you know and type it |
| Repeat or copy | Select, then Copy, Repeat, Mirror or Group. A repeat follows its original |
| Move the view | Drag empty space, or right-drag while drawing. Scroll to zoom. On touch, two fingers. With a pen, fingers move the view |
| Change it in words | Settings, pick a provider and add your own key, then use the prompt bar |
| See the night | **Sky**, then Next full moon or Next dark night. Set the haze and the city light of the place lower down |
| Set up the site | File, **Site and plot**: draw the plot or type `12x18`, set its setbacks and limits, open a survey (lines of east, north, height). Draw a volume next door, select it and tap **Neighbour** |
| Get drawings out | Export: PDF set, IFC4, DXF, SVG, CSV, OBJ, STL |

A named size (Settings, Parameters: `bay = 3600`) works in any size box, also in a formula.

## Code

| File | What it holds |
| --- | --- |
| `src/history.js` | What the shared version history ([packages/history](../packages/history/README.md)) needs to know of a building |
| `src/doc.js` | The building document and every typed step that can change it: checks, locks, undo safety |
| `src/resolve.js`, `src/parts.js`, `src/solids.js` | Wall joints, rooms, floors, roofs and stairs, then solids from `packages/kernel` |
| `src/land.js` | The plot, the ground and the neighbours, from the shared format in [packages/site](../packages/site/README.md) |
| `src/path.js` | Straight and curved wall lines |
| `src/dxf-in.js`, `src/trace.js` | Reading a DXF, and drawings under the model |
| `src/project.js`, `src/drawings.js`, `src/paper.js`, `src/ink.js` | Cuts and hidden-line removal, drawings, then SVG, PDF and DXF. Writing in any script for the PDF |
| `src/ifc.js`, `src/meshfile.js`, `src/schedule.js`, `src/sun.js` | IFC4, OBJ and STL, lists, sun |
| `src/skylight.js`, `src/skypanel.js`, `src/skyview.js` | The night: light on each window, the Sky page, and moonlight and stars in the 3D view. The sky itself is [packages/sky](../packages/sky/README.md) |
| `src/ai.js` | What the model is told, and the retry when a change is refused. The model only sends typed steps |
| `src/relief.js` | Contours and ground shading in the 3D and plan view: the survey's own, or free satellite heights as surroundings ([notes](../docs/PLAN_GROUND.md)). Fetched only when switched on |
| `src/view.js`, `src/tools.js`, `src/room.js`, `src/snap.js`, `src/panels.js`, `src/app.js` | The 3D view, the drawing tools, snapping, panels and the interface |

## Test it

```
npm test                                        # model, drawings, files; no browser
PLAYWRIGHT=... CHROME=... npm run test:ui       # desktop, tablet and phone sizes in a real browser engine
```

What has and has not been checked:

| Checked | How |
| --- | --- |
| Joints, curves, layers, rooms, roofs, dormers, stairs, railings, repeats, volumes | Exact volumes and areas in `npm test` |
| IFC of both samples, a building with every kind of part, and a real 200 m² house | `ifcopenshell` validation with the express rules, by hand: no issues |
| DXF of the same | `ezdxf` audit, by hand: no errors |
| The ten faults an architects' review found | One test each in `test/practice.test.mjs` |
| Plot, setbacks, contours, digging, survey files | Areas, wedges and planes worked by hand in `test/land.test.mjs`. Survey files are made up, not from a surveyor |
| DXF in | One file written by `ezdxf`, compared with its own extents |
| A real house from its printed plan | The Honor, 1921, 198 m²: see the product plan |
| Sun | A published worked example, within 0.05° |
| Moon, stars, haze, city light | Published tables and measurements: see [ALLOY_SKY.md](../docs/ALLOY_SKY.md) |
| Drawing, typing, pushing, touch, export, light and dark | Headless Chromium with software graphics and simulated touch |
| A building of 1,500 parts on 14 floors | Timed by hand in a simulated browser: a window change 0.2 s, an A1 drawing set 10 s |
| **Not checked** | Light levels at night against a meter on a real site; a real phone, tablet or pen; Safari and Firefox; Revit, Archicad or Solibri; a live model with a real key; DXF files from AutoCAD, Revit or Archicad |

Room targets are numbers to design against. They are not a code check.
