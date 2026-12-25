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
| Raise the floor above the ground | Tap the lowest level twice and set its **Level**: the whole building goes up with it. Or Settings, **Ground outside** |
| Give a floor or roof a shape of its own | Select it, **Give it its own outline**, then push its edges. **Follow the walls** goes back |
| Make a double-height room or a courtyard | Leave the floor off there (its own outline), or cut it and the roof away with a volume set to cut. The space counts as a void or as open to the sky: in no total, and windows onto a courtyard look outside. **Open, not a room** as a room's use says so yourself |
| Raise a wall past a flat roof | Give that wall its own height. The roof stays on the height most of its walls share, and a note names the others |
| Bring two branches together | History, **Bring in**. Walls that met still meet, doors and windows stay where they stand in the building, and a room that opened is named |
| Roof a low wing | Select the lower level and add a roof: it covers what no floor stands on, and stops at the taller part |
| Push or pull | **Push**, drag any face, then type the distance to correct it |
| Type a size | Type while drawing, then Enter or **OK**, or tap where it goes. `3.2`, `3200mm`, `12'-6"`, `6 1/2"` and `1+2.5` all work, and one that can be read in two ways says how it was read. After a push it corrects that push, until something else changes |
| Set a room's width | **Push** in plan view, point at the wall from inside the room, press, type the clear size |
| Draw a curve | **Wall**, choose Curved: two ends, then where its middle goes |
| Trace a drawing | File, **Trace a drawing**: a DXF, PNG or JPEG. Tap both ends of a length you know and type it |
| Repeat or copy | Select, then Copy, Repeat, Mirror or Group. A repeat follows its original |
| Work without a pointer | **L** lists every part, level by level. Choose one, then push a face, place a stair, column or free shape, or add a door, a window or a wall from it by typing. A typed room goes beside the others. With a stair, column or dormer in hand **Enter** places it at a free spot and opens its panel. With a wall or railing Enter starts it, the arrow keys turn it, a typed length draws each stretch and Enter again ends it. On a drawing, plus and minus zoom, the arrow keys move it and 0 fits it |
| Move the view | Drag empty space, or right-drag while drawing. Scroll to zoom. On touch, two fingers. With a pen, fingers move the view |
| Change it in words | Settings, pick a provider and add your own key, then use the prompt bar |
| Get drawings out | Export: PDF set, IFC4, DXF, SVG, CSV, OBJ with its materials, STL. Parts that cannot be built are named first, and in the file |

A named size (Settings, Parameters: `bay = 3600` in mm, or `bay = 3.6m`) works in any size box and while drawing, also in a formula. A bare number in a formula is in the building's unit where it is a length: in metres `bay-0.5` is half a metre less, and `bay*2` is twice. The box shows what it comes to. A parameter under 10 counts as a plain number. In the file, formulas are in mm.

Open in two tabs, Build saves from one of them: the other asks which building stays, and sets the other one aside.

## Code

| File | What it holds |
| --- | --- |
| `src/history.js`, `src/together.js` | What the shared version history ([packages/history](../packages/history/README.md)) needs to know of a building, and how walls, openings and rooms of two branches come together |
| `src/doc.js` | The building document and every typed step that can change it: checks, locks, undo safety |
| `src/resolve.js`, `src/parts.js`, `src/solids.js` | Wall joints, rooms, floors, roofs and stairs, then solids from `packages/kernel` |
| `src/path.js` | Straight and curved wall lines |
| `src/names.js` | Which room a name belongs to when walls move |
| `src/typed.js`, `src/size.js` | Typed sizes in one plain spelling, and formulas |
| `src/volumes.js` | Volumes with nothing counted twice where parts overlap |
| `src/place.js`, `src/bynumber.js` | Openings, rooms and faces by number, and the list of parts |
| `src/keep.js`, `src/provider.js` | The saved building, two tabs, and a key for each provider |
| `src/dxf-in.js`, `src/trace.js` | Reading a DXF, and drawings under the model |
| `src/project.js`, `src/drawings.js`, `src/paper.js`, `src/ink.js` | Cuts and hidden-line removal, drawings, then SVG, PDF and DXF. Writing in any script for the PDF |
| `src/ifc.js`, `src/meshfile.js`, `src/schedule.js`, `src/sun.js` | IFC4, OBJ and STL, lists, sun |
| `src/ai.js` | What the model is told, and the retry when a change is refused. The model only sends typed steps |
| `src/view.js`, `src/tools.js`, `src/room.js`, `src/snap.js`, `src/panels.js`, `src/menu.js`, `src/app.js` | The 3D view, the drawing tools, snapping, panels, menus and the interface |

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
| DXF in | One file written by `ezdxf`, compared with its own extents |
| A real house from its printed plan | The Honor, 1921, 198 m²: see the product plan |
| Sun | A published worked example, within 0.05°. Days with a sunset after midnight, with no sunset and with no sunrise |
| Random buildings | `npm test`: 60 made of random steps save, open again, and their volumes match the joined solid within 0.1 %. `SEEDS=600` tries more |
| Typed sizes, keys, menus, two tabs, room names, locks, missing parts | `npm test`; their steps in `test/ui.mjs` have not been run in a browser yet |
| Drawing, typing, pushing, touch, export, light and dark | Headless Chromium with software graphics and simulated touch |
| A building of 1,500 parts on 14 floors | Timed by hand in a simulated browser: a window change 0.2 s, an A1 drawing set 10 s |
| Buildings at an angle, leaning walls, dormer windows, low wings, mirrored and layered walls | `npm test`: `test/shape.test.mjs` and `test/sheets.test.mjs` |
| Voids, courtyards, floors over a part of a level, flat roofs on uneven walls | `npm test`: `test/open.test.mjs` |
| Two branches together | `npm test`: `test/together.test.mjs`, also random work on both sides, compared with one person doing it all |
| **Not checked** | A real phone, tablet or pen; Safari and Firefox; Revit, Archicad or Solibri; a live model with a real key; DXF files from AutoCAD, Revit or Archicad |

Room targets are numbers to design against. They are not a code check.
