# Alloy Build: product plan

Architecture in the Alloy family. Model a building by pushing and pulling it, and the plans, sections, elevations, schedules and IFC come from that same model. Code: [`alloy-build/`](../alloy-build). (The folder is not called `build/` because the repository ignores that name as build output.)

## The bet

SketchUp won architects because anyone can push a face. It loses them on the next step, when the model has to become drawings. **Build keeps the push and pull, and makes the thing being pushed know what it is.** Pull a wall and the rooms, the floor, the roof, the areas and every drawing follow.

Three promises, in order:

1. **As quick as SketchUp for the first hour.** Draw, type a size, push, pull. In a browser, on a phone too, with nothing to install and no account.
2. **No second drawing.** A plan is a cut through the model. A change is made once.
3. **Clean handover.** IFC with real walls, doors and spaces, DXF with real layers, PDF to scale.

## What architects use SketchUp for, and where it lets them down

They use it early: concept, massing and small-practice design work, where [firms reach for SketchUp or Rhino to test form quickly](https://blog.chaos.com/architecture-software-stack-professional-firms). They also use it live, in front of a client: one architect says clients are impressed when he can ["draw in sketchup as they watch"](https://forums.sketchup.com/t/can-sketchup-keep-up/197864?page=9).

| Where it breaks | Evidence | What Build does |
| --- | --- | --- |
| The model does not become drawings | An architect leaving in Feb 2025: ["it continues to fall flat on the ability to turn all this good stuff, into industry standard 2D documentation"](https://forums.sketchup.com/t/layout-sketchup-sad-goodbye/312465), naming line weights in section and vector hatches | Plans, sections and elevations are computed from the solids as vectors, with cut lines heavier than lines beyond |
| Work is done twice | An engineer built and sells a €199-a-year SketchUp add-on because he was ["tired of drawing his own buildings twice"](https://www.marketscale.com/industries/architecture-and-design/archeform-bim-11-targets-small-practices-that-draw-every-plan-twice.md) | One model, no separate drawing file |
| LayOut is slow | ["Drawing a line, zooming in and out, saving or going to the next page is so painfully slow"](https://forums.sketchup.com/t/layout-2026-is-horribly-slow/342249?page=2) (Nov 2025) | Drawings are made on demand in the same page |
| IFC carries shapes, not a building | A Sept 2026 report says the export holds [geometry, a proxy class and GUIDs, and drops custom properties](https://forums.sketchup.com/t/sketchup-ifc-export-is-not-bim-ready/350104) | Walls, openings, doors, windows, slabs, roofs, stairs and spaces go out as their own IFC classes with quantities |
| Drawings and IFC cost more, every year | LayOut, extensions and IFC start at [Pro, about $399 a year; Go, about $129, has none of them](https://sketchup.trimble.com/en/plans-and-pricing) | One perpetual licence, with everything in it |
| AI makes objects, not buildings | SketchUp AI [renders pictures, generates single objects and answers help questions, on monthly credits](https://aecmag.com/cad/trimble-introduces-sketchup-ai) | AI edits the building through typed, undoable steps, on the user's own key |

These are vendor pages, trade press and forum posts. They show what hurts, not how many people it hurts. Five interviews with small practices would be the next evidence to get.

## Who else is there

| Tool | In a browser | Price ([Oct 2026 listing](https://www.archivinci.com/blogs/best-revit-alternatives-for-architects)) | The gap |
| --- | --- | --- | --- |
| Snaptrude | Yes | Free for one project without exports; Pro $600 a year | Closest rival. Subscription; the free plan exports nothing |
| Qonic | Yes | Per project, free start | Coordination and delivery of IFC more than design |
| Rhino 9 | No | $995 once | Free form, not building parts |
| Archicad 30 | No | About $2,414 a year; perpetual licences end after 2026 | Full BIM: heavy and costly for a small practice |

**The open position is a browser tool a small practice owns outright.** Archicad ending perpetual licences makes that timely.

## How it works

One typed document holds the building. Everything else is computed from it.

| Layer | What it does | Where |
| --- | --- | --- |
| Building document | Levels, walls, openings, floors, roofs, stairs, columns, free volumes. Millimetres. Any size can be a formula. Every change is a typed step with undo and locks | `alloy-build/src/doc.js` |
| Resolver | Joins walls at corners and tees, finds rooms, fits floors and roofs to the walls | `alloy-build/src/resolve.js` |
| Solids | Each part becomes a short list of Alloy modelling steps, built by the shared kernel. Only parts that changed are rebuilt | `packages/kernel`, `packages/core` |
| Outputs | 3D view, plan, section, elevation, schedules, sun, IFC, DXF, PDF, OBJ, STL | `alloy-build/src/` |

Because parts are Alloy modelling steps, the exact kernel Forge uses can build the same building later. That is the route to STEP and to a facade bracket opened in Forge.

## First version

**In:**

- Draw walls and rooms, place doors and windows, floors, roofs (flat, shed, gable, hip), stairs (straight, dog-leg), columns, free volumes, and volumes that cut
- Push and pull any flat face, by dragging or typing. Snapping to ends, middles, walls, alignments and a grid
- Several levels, copied up with one step
- Plan, four elevations and two sections, to scale, with room names, areas and dimensions, one at a time or as a set of sheets from A3 to A0
- Schedules of rooms, doors, windows and materials
- Sun position and shadows for any place and time, direct sun hours per window, and window-to-floor ratio per room
- A prompt bar that changes the building, on the user's own model key
- Touch and pen from the start: one finger draws, two move the view, a pen draws while fingers move the view. The layout fits a phone, a tablet and a desktop
- IFC4, DXF, PDF, SVG, OBJ and STL out. Files stay on the user's device

**Out, on purpose:** image rendering, curved walls, layered wall build-ups, IFC, DWG or SKP import, live multi-user editing, structural design, and any claim of code compliance.

## Stages after that

| Stage | What it adds | Done when |
| --- | --- | --- |
| B1. Design it | Curved and sloped walls, wall types with layers, curtain walls, railings, dormers, groups and repeats, DXF and image underlay to trace | A real house of 200 m² can be modelled from its plan without leaving Build |
| B2. Document it | Dimension and note tools that stay attached, details, several sheets, drawing register, revisions, tender schedules | One small project goes to a contractor from Build alone |
| B3. Exchange it | IFC import, DWG through DXF, SKP import, STEP through the exact kernel, open a part in Forge | IFC opens without errors in Revit, Archicad and Solibri |
| B4. Analyse it | Daylight, heat gain and loss, a structural sketch check, embodied carbon, room rules per city | Each result is checked against a published reference, as Forge does |
| B5. Show it and share it | Image rendering on the user's own key, walkthrough, a review link, live editing | A client can review without an account |

**On phones and tablets.** Build installs from the browser on iPhone, iPad and Android, as the rest of the family will. The install and offline setup is shared across the family and starts with Forge, so this folder has none of its own yet.

Alloy Plan supplies the site: roads, plots and neighbours from OpenStreetMap. The two apps should share one site format from the start.

## Defaults chosen

| Choice | Default | Why |
| --- | --- | --- |
| Units | Metres shown, millimetres stored, feet and inches accepted | Site practice in India and most of the world |
| Wall | 230 mm outside, 115 mm inside, 3 m floor to floor | One-brick and half-brick walls |
| Pushing a wall | The walls in line above and below move too | Storeys stay stacked. A setting limits it to one level |
| Look | Light ground, white model, the family's shared tokens | A paper model reads better than a dark one here |
| Room targets | 9.5 m² habitable, 5 m² kitchen, window at least a tenth of the floor | Figures [reported for NBC 2016](https://infralens.in/knowledge/nbc-2016-part-3-development-control). Editable, shown as targets and never as approval. [NBC 2016 is reported as superseded by SP 7:2026](https://www.studiomatrx.org/students/housing/housing-standards), so check them before relying on them |
| AI | Bring your own key. Alloy supplies no model and no key | Decided for the family |
| Privacy | No account, no telemetry, no server | House rule |

## Decisions for Madhav

1. **Licence of `alloy-build/`.** Recommended: the Alloy Paid Commercial Licence, the same as Forge and Draft. Build would sell on the same terms, and code can move between them. Until this is decided the folder says "licence not yet decided", which grants nobody any rights.
2. **Who comes first.** Recommended: practices of one to ten people doing houses and small buildings. The alternative is interior designers, who need finishes and furniture before IFC.
3. **Price.** Recommended: one perpetual price for all of it, below one year of SketchUp Pro. No free tier that blocks exports.
4. **Web address.** Recommended: `build.asystemofcells.com`, next to Forge. Nothing is deployed until you say so.

## Risks

- **Modelling feel.** SketchUp's snapping has had twenty years of tuning. If drawing feels worse in the first ten minutes, nothing else counts. Test with real architects before B2.
- **Roofs.** Hip and gable roofs work on right-angled and convex outlines. Others are refused with a message until B1.
- **IFC.** Files that validate can still import badly. B3 needs tests in the real programs.
- **Devices.** Touch and pen were built and tried in a simulated browser only. A real phone, a real iPad and Pencil come next.
- **Size.** Large buildings have not been measured on a phone.
