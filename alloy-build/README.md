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
| Add a storey or a cellar | **+ Level**: a copy of the level in hand or an empty one, on top, above it or below all. A copy has a floor; on an empty level it is offered with the first room |
| Draw a room | **Room**, press at one corner, then the other, or type `6x4`: the clear size inside its walls |
| Raise the floor above the ground | Tap the lowest level twice and set its **Level**: the whole building goes up with it. Or Settings, **Ground outside** |
| Give a floor or roof a shape of its own | Select it, **Give it its own outline**, then push its edges. **Follow the walls** goes back |
| Make a double-height room or a courtyard | Leave the floor off there (its own outline), or cut it and the roof away with a volume set to cut. The space counts as a void or as open to the sky: in no total, and windows onto a courtyard look outside. **Open, not a room** as a room's use says so yourself |
| Raise a wall past a flat roof | Give that wall its own height. The roof stays on the height most of its walls share, and a note names the others |
| Roof a low wing | Select the lower level and add a roof: it covers what no floor stands on, and stops at the taller part |
| Change a part | Pick it. Its shapes, handles and sizes are on it: tap a shape, pull a handle, tap a size and type |
| See everything that fits a part | Right-click it, or press and hold |
| Move a wall, a door, a stair | Drag it. It catches on corners, middles and what it lines up with; Ctrl lets go of that |
| Join, cut or part rooms that overlap | Draw one over the other and choose. The mark on the plan opens the choices again |
| Cut a wall in two, or open a gap | Point at the wall and use the small row, or `S` and `Shift+S` |
| Make a car port, a porch or an open passage | Delete the wall, or break a gap in it. The room keeps its floor, roof and area, and the page asks: **Keep the floor and roof** or **Take them away**. Until you say, a note names it, and it counts as indoors. Once kept it is covered outdoor space: windows and doors behind it look outside, and it is not in the floor area. Later the room's card has **Take them away** too |
| Open one room to the next | Break a gap in the wall between, or delete it. The page says which rooms are one now; the larger gives the name and the use. **Keep two rooms** leaves an open side between them, so each keeps its name, area and checks |
| Find a tool | **More**, or `/`, and type a few letters. `?` lists every shortcut; on a screen without keys Settings has **Gestures** instead |
| Undo by touch | Tap with two fingers; three to do it again |
| Go on with one tool | Tap it twice. Otherwise it goes back to Select after one use |
| See what it has learned | Settings, **What Build has learned**: change a line, forget it, or switch learning off |
| Push or pull | **More**, **Push a face** or `P`: drag any face, then type the distance to correct it |
| Type a size | Type while drawing, then Enter or **OK**, or tap where it goes. Or tap a size on a part. `3.2`, `3200mm`, `12'-6"`, `6 1/2"` and `1+2.5` all work, a bare `900` for a door or `4000x3000` for a room is taken as millimetres also in a building in metres, and one that can be read in two ways says how it was read. After a push it corrects that push, until something else changes |
| Set a room's width | In plan, tap inside the room, tap its width, type the clear size |
| Draw a curve | **Wall**, choose Curved: two ends, then where its middle goes |
| Trace a drawing | File, **Trace a drawing**: a DXF, PNG or JPEG. Tap both ends of a length you know and type it |
| Repeat or copy | Alt-drag, `Ctrl+D`, or the menu's **Arrange**: repeat, mirror, group. A repeat follows its original, and goes with it; **Remove only that one** takes out the one you tapped |
| Work without a pointer | `L`, or **More**, **List of parts**, lists every part, level by level. Choose one, then push a face, place a stair, column or free shape, or add a door, a window or a wall from it by typing. A typed room goes beside the others. With a stair, column or dormer in hand **Enter** places it at a free spot and opens its panel. A stair turns, or takes another shape, until it fits the largest room. With a wall or railing Enter starts it, the arrow keys turn it, a typed length draws each stretch and Enter again ends it. On a drawing, plus and minus zoom, the arrow keys move it and 0 fits it |
| Move the view | Drag empty space, or right-drag while drawing. Scroll to zoom. On touch, two fingers. With a pen, fingers move the view |
| Change it in words | Settings, pick a provider and add your own key, then use the prompt bar |
| Say where the building is | **Sky**, press the name under the heading. A large city brings its latitude, longitude and clock, with summer time on its days; any other town needs its latitude and longitude typed; until you say so, IFC leaves the place out |
| Place a section | **Drawings**, **Section A** or **B**, **Cut at**: the distance from the plan's zero point. Blank is where it shows most |
| See the night | **Sky**, then Next full moon or Next dark night. Set the haze and the city light of the place lower down |
| Set up the site | File, **Site and plot**: draw the plot or type `12x18`, set its setbacks and limits, open a survey (lines of east, north, height; it is shown as it was read, and where it will lie, before it counts; **Move it** shifts it afterwards). Draw a volume next door, right-click it and choose **Make it a neighbour** |
| Bring two branches together | History, **Bring in**. Walls that met still meet, also where the other side cut one of them, doors and windows stay where they stand in the building, and a room that opened or a wall that came out longer or shorter is named |
| Get drawings out | Export: PDF set (each sheet at the largest usual scale that fits; sections stay together with the list of rooms down to 1:100), IFC4, DXF, SVG, CSV, OBJ with its materials, STL. Parts that cannot be built are named first, and in the file |

A named size (Settings, Parameters: `bay = 3600` in mm, or `bay = 3.6m`) works in any size box, and while drawing once the first point is there, also in a formula. A bare number in a formula is in the building's unit where it is a length: in metres `bay-0.5` is half a metre less, and `bay*2` is twice. The box shows what it comes to. A door or window takes `0.9x2.4`, width and height, for that one opening; `0.45*2` is a sum. A parameter under 10 counts as a plain number. In the file, formulas are in mm.

Open in two tabs, Build saves from one of them: the other asks which building stays, and sets the other one aside. **Not now** keeps what the second tab does apart, until you choose.

Build installs from the browser on a phone, a tablet or a computer, and then opens with no connection: Settings, **On this device**, says whether it is ready and has the button. Where a browser has no 3D graphics the model page says so, and the drawings, lists, files and the prompt go on working.

## Code

| File | What it holds |
| --- | --- |
| `src/history.js`, `src/together.js` | What the shared version history ([packages/history](../packages/history/README.md)) needs to know of a building, and how walls, openings and rooms of two branches come together |
| `src/doc.js` | The building document and every typed step that can change it: checks, locks, undo safety |
| `src/resolve.js`, `src/parts.js`, `src/solids.js` | Wall joints, rooms, floors, roofs and stairs, then solids from `packages/kernel` |
| `src/land.js` | The plot, the ground and the neighbours, from the shared format in [packages/site](../packages/site/README.md) |
| `src/opened.js` | Rooms that a step opens or makes one: an open side takes the place of the wall until the person has answered, and where two rooms are to stay two |
| `src/path.js` | Straight and curved wall lines |
| `src/names.js` | Which room a name belongs to when walls move |
| `src/typed.js`, `src/size.js` | Typed sizes in one plain spelling, the most each field takes, and formulas |
| `src/words.js`, `src/dom.js` | What the page says: parts by name, sizes in the building's unit. And how its elements are made |
| `src/volumes.js` | Volumes with nothing counted twice where parts overlap |
| `src/place.js`, `src/bynumber.js` | Openings, rooms and faces by number, and the list of parts |
| `src/keep.js`, `src/provider.js` | The saved building, two tabs, and a key for each provider |
| `src/dxf-in.js`, `src/trace.js` | Reading a DXF, and drawings under the model |
| `src/shelf.js` | Where traced drawings are kept: small ones with the building, large ones in the browser's database |
| `src/survey.js` | Survey files: which column is what, the unit, and where the points lie under the building |
| `src/cities.js` | Cities by name and by time zone, so a place can be given without a connection |
| `src/sheetset.js` | The set of sheets on the page, drawn a step at a time and kept while nothing changes |
| `src/project.js`, `src/drawings.js`, `src/paper.js`, `src/ink.js` | Cuts and hidden-line removal, drawings, then SVG, PDF and DXF. Writing in any script for the PDF |
| `src/actions.js` | The one list of what can be done to a part, a room or the canvas. The menu, the row beside a part, the shortcuts and the key list all read it |
| `src/surface.js`, `src/beside.js`, `src/picker.js`, `src/bar.js` | Working on the thing itself: the rows and offers beside it, picking and dragging, the tool bar and search |
| `src/grips.js`, `src/lineup.js`, `src/rooms.js`, `src/nudge.js`, `src/edits.js` | Handles and sizes, what a drag catches on, rooms read back from walls, what is offered after a step, and cutting and joining walls. Plain rules, no AI |
| `src/kit/` | Handles over a canvas, keypad, menu at the pointer, touch gestures and habits. They import nothing from Alloy, so they can move to `packages/` |
| `src/learned.js` | Which values are worth learning, and how each is said |
| `src/ifc.js`, `src/meshfile.js`, `src/schedule.js`, `src/sun.js` | IFC4, OBJ and STL, lists, sun |
| `src/skylight.js`, `src/skypanel.js`, `src/skyview.js` | The night: light on each window, the Sky page, and moonlight and stars in the 3D view. The sky itself is [packages/sky](../packages/sky/README.md) |
| `src/ai.js` | What the model is told, and the retry when a change is refused. The model only sends typed steps |
| `src/fit.js` | Where the camera stands so that a picked part is in the part of the window a card leaves free |
| `src/fades.js` | Rows that scroll sideways fade out at the end that goes on |
| `src/relief.js` | Contours and ground shading in the 3D and plan view: the survey's own, or free satellite heights as surroundings ([notes](../docs/PLAN_GROUND.md)). Fetched only when switched on |
| `src/flatview.js` | What stands in for the 3D view where the browser has none |
| `tools/app-files.mjs`, `brand/` | The page, icons, manifest and service worker of the installed app, from [packages/pwa](../packages/pwa/README.md) |
| `src/view.js`, `src/tools.js`, `src/room.js`, `src/snap.js`, `src/panels.js`, `src/menu.js`, `src/app.js` | The 3D view, the drawing tools, snapping, panels, menus and the interface |

## Test it

```
npm test                                        # model, drawings, files; no browser
PLAYWRIGHT=... CHROME=... npm run test:ui       # desktop, tablet and phone sizes in a real browser engine
```

`test/jobs.mjs` does twelve everyday jobs the way somebody new might try them, at iPad, phone and desktop size, and counts presses and tries that lead nowhere. Give the workflow a `base` commit to compare two versions. They are scripted runs, not tests with people.

What has and has not been checked:

| Checked | How |
| --- | --- |
| Joints, curves, layers, rooms, roofs, dormers, stairs, railings, repeats, volumes | Exact volumes and areas in `npm test` |
| IFC of both samples, a building with every kind of part, and a real 200 m² house | `ifcopenshell` validation with the express rules, by hand: no issues |
| DXF of the same | `ezdxf` audit, by hand: no errors |
| The ten faults an architects' review found | One test each in `test/practice.test.mjs` |
| Plot, setbacks, contours, digging, survey files | Areas, wedges and planes worked by hand in `test/land.test.mjs`, and the plot table for each kind of roof, for upper floors, balconies, porches, stairs and posts, against sizes worked by hand. Survey files are made up, not from a surveyor |
| DXF in | One file written by `ezdxf`, compared with its own extents |
| A real house from its printed plan | The Honor, 1921, 198 m²: see the product plan |
| Sun | A published worked example, within 0.05°. Days with a sunset after midnight, with no sunset and with no sunrise |
| Moon, stars, haze, city light | Published tables and measurements: see [ALLOY_SKY.md](../docs/ALLOY_SKY.md) |
| Random buildings | `npm test`: 60 made of random steps save, open again, and their volumes match the joined solid within 0.1 %. `SEEDS=600` tries more |
| Typed sizes, keys, menus, two tabs, room names, locks, missing parts | `npm test`; their steps in `test/ui.mjs` have not been run in a browser yet |
| Drawing, typing, pushing, touch, export, light and dark | Headless Chromium with software graphics and simulated touch |
| A building of 1,500 parts on 14 floors | Timed by hand in a simulated browser: a window change 0.2 s, an A1 drawing set 10 s |
| Shapes beside a part, menu, offers, sizes, shortcuts, habits, press and hold, two-finger undo | Headless Chromium, in plan and 3D, light and dark, at desktop, tablet and phone size |
| Buildings at an angle, leaning walls, dormer windows, low wings, mirrored and layered walls | `npm test`: `test/shape.test.mjs` and `test/sheets.test.mjs` |
| Voids, courtyards, floors over a part of a level, flat roofs on uneven walls | `npm test`: `test/open.test.mjs` |
| What is typed, placed and copied: stairs that fit, rooms that keep their names and sizes, units typed back as shown | `npm test`: `test/handling.test.mjs` |
| A first project: sizes in millimetres, surveys with decimal commas, levels below and between, the stair from above, the place, feet and inches, large drawings to trace | `npm test`: `test/project.test.mjs` |
| Numbers as they are typed in a building in feet, surveys with named columns on any grid, heights of the survey on the drawings, openings under the ground, towns off the list | `npm test`: `test/feet.test.mjs`, `test/survey.test.mjs` |
| What the page says, asks and keeps: messages, dialogs, a failed request, two windows, no WebGL | `npm test`: `test/page.test.mjs` runs the whole page on a small document of its own, `test/page.mjs` |
| Type, corners, contrast, install files | `npm test`: `test/look.test.mjs` |
| What stands where on a phone, a phone on its side, a tablet and a desktop, finger sizes, lost graphics, no connection | `test/ui.layout.mjs`, in a real browser |
| Roofs on any outline at any width, a floor under every level, the use of a room under another name, a typed plot, marks on a plan | `npm test`: `test/storeys.test.mjs` |
| Rooms that a step opens, and what is said of a step that took something away | `npm test`: `test/opened.test.mjs` |
| Names of levels after one goes, one copy out of a row, a split clear of doors, glass under the ground, stray lines in a DXF | `npm test`: `test/levels.test.mjs` |
| Two branches together | `npm test`: `test/together.test.mjs`, also random work on both sides, compared with one person doing it all |
| **Not checked** | The new tools with a person who has not seen them. Light levels at night against a meter on a real site; a real phone, tablet or pen; Safari and Firefox; Revit, Archicad or Solibri; a live model with a real key; DXF files from AutoCAD, Revit or Archicad |

Room targets are numbers to design against. They are not a code check.
