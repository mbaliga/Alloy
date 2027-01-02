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
| Building document | Levels, walls and their types, openings, floors, roofs, dormers, stairs, railings, columns, free volumes, repeats, and where a traced drawing lies. Millimetres. Any size can be a formula. Every change is a typed step with undo and locks | `alloy-build/src/doc.js` |
| Resolver | Joins walls at corners and tees, finds rooms, fits floors and roofs to the walls | `alloy-build/src/resolve.js` |
| Solids | Each part becomes a short list of Alloy modelling steps, built by the shared kernel. Only parts that changed are rebuilt | `packages/kernel`, `packages/core` |
| Outputs | 3D view, plan, section, elevation, schedules, sun, IFC, DXF, PDF, OBJ, STL | `alloy-build/src/` |

Because parts are Alloy modelling steps, the exact kernel Forge uses can build the same building later. That is the route to STEP and to a facade bracket opened in Forge.

## First version (22 Dec 2026)

**In:**

- Draw walls and rooms, place doors and windows, floors, roofs (flat, shed, gable, hip), stairs (straight, dog-leg), columns, free volumes, and volumes that cut
- Push and pull any flat face, by dragging or typing. Snapping to ends, middles, walls, alignments and a grid
- Several levels: a copy or an empty one goes on top, in between or below the ground
- Plan, four elevations and two sections, to scale, with room names, areas and dimensions, one at a time or as a set of sheets, A3 to A0, or Letter to Arch E in a building in feet
- Schedules of rooms, doors, windows and materials
- Sun position and shadows for any place and time, direct sun hours per window, and window-to-floor ratio per room
- A prompt bar that changes the building, on the user's own model key
- Touch and pen from the start: one finger draws, two move the view, a pen draws while fingers move the view. The layout fits a phone, a tablet and a desktop
- IFC4, DXF, PDF, SVG, OBJ and STL out. Files stay on the user's device

**Out, on purpose:** image rendering, IFC, DWG or SKP import, live multi-user editing, structural design, and any claim of code compliance.

## Stage B1, built (23 Dec 2026)

- Walls that curve, lean or have a sloping top. Glass walls in a frame. Wall types made of layers, six ready and any number of your own: one change to a type reaches every wall that uses it, and the layers show in the plan, the lists and IFC
- Stairs that turn, L-shaped and U-shaped, beside straight and dog-leg. Railings along a line, on a stair and round its opening. Dormers, gable or shed, that open the roof
- Copy, mirror, group, and live repeats: change the first window and the row follows
- A DXF or a picture under the model to trace, set to scale from one known length. The pointer catches the corners and lines of a DXF
- Point at a wall in plan and type how wide the room is to be
- The prompt bar knows all of it

**The proof.** The Honor, a house from a 1921 mail-order catalogue (public domain, 38 × 28 ft on two floors), was modelled from the two plans printed there, by pointer and keyboard only, in a simulated browser. It took about 270 actions and gave 19 doors and 3 plain openings, 31 windows, 22 rooms and closets, the turning stair, the roof, two chimneys and the porch. Built area came to 2,127 sq ft (197.6 m²) against 2,128 from the printed size. On the ground floor, five sizes were typed and the other printed sizes then came out within 3 inches. Upstairs, traced by eye alone, the rooms are within 7 inches. IFC and DXF of the house pass the same outside checkers with no issues. Left out: the curved eaves over its front windows, the basement and its stair, and the furniture.

**Limits.** Curved walls cannot lean or slope. A gable or shed roof needs a right-angled or convex outline. DWG has to be saved as DXF first. Lines in a DXF are traced, not turned into walls by themselves.

## Ten faults fixed after an architects' review (24 Dec 2026)

Build was tried on a house on a plot and on a 9,500 m² block, one role at a time. What an office would have sent back is fixed, each with its own test in `alloy-build/test/practice.test.mjs`:

| Was | Is |
| --- | --- |
| The ground line sat at the lowest floor | The ground has its own height. A raised floor stands on a plinth, a basement stays under the ground, and the porch columns reach it |
| A stair to a flat roof ran into the slab | It comes out through an opening, at the top of the roof |
| Door and window marks were counted again on each change | A mark belongs to its size for good, and the plans show it |
| A new project name changed every IFC id | Ids come from the building and the part. They last as long as the part does |
| Openings under a pitched roof were not joined to their walls in IFC | Every opening is |
| Every door in IFC was left-handed | Left or right, as drawn |
| Names in other scripts printed as question marks | They print in any script the device has a font for, in PDF and DXF |
| The number of a removed part was given to the next one | A number is used once |
| A room typed as 6 × 4 was 5.77 × 3.77 inside | It is 6 × 4 inside |
| Sheets could come out at 1:75, and plans did not say where the sections are cut | Scales are 1:20, 50, 100, 200, 500 and 1000. Plans carry the section marks |

A drawing set of a large building is also drawn a step at a time, so the page no longer freezes while it is made.

**Limits.** The filling under a raised floor is not drawn, and there are no steps up to it yet. PDF writing in other scripts is a one-colour picture that can be searched and copied, not a font. In a DXF, the program that opens it needs a font with that script.

## The ground, first part (24 Dec 2026)

Build now knows the plot it stands on. The site is kept in one format shared with Alloy Plan (`packages/site`): Plan owns what is outside the plot line, Build what is inside.

- A plot by its size or its corners, with a setback for each side, and limits on height, coverage and floor space ratio, measured on the built model as you design
- The ground from a survey file: contours, a sloping ground line in elevations and sections, and walls that go down to the ground where it falls
- Digging and filling for the lowest floor, worked out on the survey
- Neighbours that shade and are drawn, and are never counted or exported as the building
- A site plan that leads the drawing set, and the plot, ground and map position in IFC
- The site is in the version history: each setback, limit, neighbour and survey is compared and brought together by itself, and going back brings the old plot with it

**Rules it keeps.** Heights carry a grade: site survey, laser or drone, satellite. Digging is refused on satellite heights, and only a person can call heights surveyed. The limits are the ones you type, not a code check. A level more than half under the ground is left out of the floor space ratio, and city rules differ, so check yours.

**How the plot is measured.** Every figure comes from the solids of the whole building, not from one floor of it, and the same rule is behind the i on the Lists page, in the CSV and in what the model is told. Height goes from the average ground along the outside walls to the highest point there is, a ridge, parapet, railing or chimney. Ground covered is the building from straight above: every floor with its walls, and balconies, porches, outside stairs, columns and free shapes. Distances go from each side of the plot to the nearest of those, and the part is named. Eaves, courtyards, walls by themselves under 1.80 m and paving up to 0.30 m high are left out, and eaves that come nearer than a setback are said. Floor space is every floor with a roof or a floor over it. A part that cannot be built is in no figure, and then no limit is said to be kept.

**Not there yet.** Steps and ramps up to a raised floor, retaining walls, changed ground levels on the plot, city rule sets, and rain and drains, which come next.

## The night (25 Dec 2026)

The sun page is now **Sky**. It adds moonlight, starlight, haze and city light: how much reaches the ground and each window, with shadows in the 3D view. The models, what each was checked against, and what could come next are in [ALLOY_SKY.md](ALLOY_SKY.md).

## Ready for a first project (1 Jan 2027)

- **Sizes.** Every size box knows the most it can take, so 3600 in a building in metres is 3.6 m everywhere, and the page says how it was read
- **Levels.** A new level goes on top, between two others or under them all. The ground floor stays at its height, and no two levels share a name. A copied level, and the level a stair asks for, come with a floor. Where a level has rooms and no floor, that is offered when the first room is drawn or a stair comes up there, and a note under Lists adds it with one press
- **Stairs from above.** The plan of the floor a stair comes up to shows its steps through the opening and the way down
- **Where it is.** A building starts in Hyderabad. Sky says so under its heading, offers the city of the device's clock once, and knows some 140 cities by name, also by the names people still use. A town that is not among them needs its latitude and longitude before its name counts, and "London, Ontario" is asked about, not taken for London. The place goes into IFC only when a person has said it is right
- **The clock there.** In a city of the list the hours are those of the clock on the wall, summer time included on its days, and the page says "summer time" beside the hour. A place whose hours from UTC were typed keeps them all year
- **Roofs over odd outlines.** Eaves close over a recess narrower than they are, and stay open over what is wider. The parapet of a flat roof leaves out the side of the rooms that stand on the roof, so a door on to a terrace is free, and there is none on a ledge too narrow to stand on. **Roof** on an outline no gable fits puts up a hip or a flat one and says so. With no closed space yet, Floor and Roof add nothing and say what they need. A floor and a flat roof in the same place are named, with the button that removes the floor
- **Files that say what they are.** A DXF is in inches for a building in feet and in millimetres for any other. A file saved while an older version is on screen carries the name of that version
- **Feet and inches.** New parts start at sizes used there (an 8" wall, a 3'-0" × 6'-8" door), drawings use 1/4" = 1'-0" and its neighbours, sheets use US papers, and the CSV is in square feet and inches. A bare number is read the way it is said there, and the page tells when it was inches: a wall of 8, a riser of 7 and a door of 36 are in inches, a ceiling of 8 and a garage door of 16 in feet One unit after two sizes belongs to both: 30x40 ft is 30 by 40 feet, also in a building in metres, and that is said. A roof pitch can be typed as 6/12 or 6:12
- **Surveys.** Points or commas before the decimals, and any usual separator, in metres or feet. Columns are taken by their names, and only one without a name is guessed. What was read is shown before it counts, with any line left out, and east and north can change places. A survey on a grid of its own is brought under the building, and it says by how much; **Move it** in Site and plot shifts it by two points or by numbers. Contours, the site plan, the sections and IFC keep the survey's heights and say which of them the 0.00 of the plan is
- **Under the ground.** What of a window or door is under the ground has no sun and no daylight, and a note says so. A light well, walls round a space that is open to the sky, gives it back. Copying a level below the ground offers to leave the outside doors and windows out
- **Above the ground.** Copying a level up offers to leave the front door out. A door that still leads outside more than 0.60 m up, with no steps or landing before it, is in the notes, and so is a level that no stair comes up to once the building has stairs, and a stair that runs through a wall or comes up under one
- **Rooms behind one outline.** What is done to a room stays with it, also where its walls run on past it. A door or a window added to a room goes into its own stretch of wall, clear of corners and of what is there. A copy beside a room takes that stretch and no more, goes to a side with nothing on it, and offers the choices of two rooms that overlap when every side is taken. A room that is split leaves its name and use with the larger part. A room that has a use keeps it under another name; where the new name speaks of another use, that is offered
- **Rooms with an open side.** A gap in an outside wall, or a wall that goes, no longer takes the floor, the roof and the area of the room away. They stay as the walls had them, the page asks whether they are to, and a note says so until there is an answer. A kept open side moves with the walls round it, and goes when a wall is drawn there again. A space kept this way is outdoors for what stands behind it, and so is every space it runs on into, past another open side or up through a void: windows get daylight and sun, walls are outside walls in IFC, and the lists call it covered outdoor space, or open to the sky. It is in the floor space only where something is over it. Where a step does leave a part without a shape, that is said in the same line as what the step did
- **Rooms that become one.** When a wall between two named rooms goes, the page says which two are one now and what it is called. The larger one gives the name and the use. The other name waits, and comes back when a wall parts them again. Keep two rooms puts an open side between them
- **Branches and cut walls.** When two branches come together, a corner goes along only with a wall that moved. A wall that one side cut keeps its corner at the end of the piece that was cut off, so what the other side built from there, or put into that piece, stays where it was drawn
- **Versions in your units.** What is different between two versions, and what two branches disagree on, is said in the units of the building: a length from 30' to 32', a wall moved 0.50 m to the right
- **Traced drawings.** A few lines far from all the rest are left out, and that is said, so that they do not set the size. A large one is kept in the browser's database. One there is no room for is marked until there is a copy
- **Plans.** Names of rooms keep off the rings of the door and window marks, and the dashed line of the eaves stops at them
- **Sections.** **Cut at** over a section says where it is cut. Left blank, it goes through the stair or the middle

**Limits.** There are two sections, each straight across the building, placed by a number and not yet by dragging the mark on the plan. The list of cities is good to some 10 km: type the latitude and longitude of the plot for more. A survey is laid with its north straight up the plan, whatever North is set to.

## Stages after that

| Stage | What it adds | Done when |
| --- | --- | --- |
| B1. Design it (built) | Curved and sloped walls, wall types with layers, curtain walls, railings, dormers, groups and repeats, DXF and image underlay to trace | A real house of 200 m² can be modelled from its plan without leaving Build. Met on 23 Dec 2026, in a simulated browser |
| B2. Document it | Dimension and note tools that stay attached, details, several sheets, drawing register, revisions, tender schedules | One small project goes to a contractor from Build alone |
| B3. Exchange it | IFC import, DWG through DXF, SKP import, STEP through the exact kernel, open a part in Forge | IFC opens without errors in Revit, Archicad and Solibri |
| B4. Analyse it | Daylight, heat gain and loss, a structural sketch check, embodied carbon, room rules per city | Each result is checked against a published reference, as Forge does |
| B5. Show it and share it | Image rendering on the user's own key, walkthrough, a review link, live editing | A client can review without an account |

**On phones and tablets.** Build installs from the browser on iPhone, iPad and Android, and opens with no connection after that, like Forge and Draft. The setup is the one the family shares ([`packages/pwa`](../packages/pwa)). On a phone the header keeps undo, redo and settings, and History, File and Export are behind one button; on its side the pages become a strip at the left. Real devices are still to be tried.

Alloy Plan supplies the site: roads, plots and neighbours from OpenStreetMap. The two apps should share one site format from the start.

## Defaults chosen

| Choice | Default | Why |
| --- | --- | --- |
| Units | Metres shown, millimetres stored, feet and inches accepted | Site practice in India and most of the world |
| Wall | 230 mm outside, 115 mm inside, 3 m floor to floor. Which one a new wall is follows from where it comes to stand, side by side for a room, unless a thickness is typed | One-brick and half-brick walls |
| Pushing a wall | The walls in line above and below move too | Storeys stay stacked. A setting limits it to one level |
| Look | Light ground, white model, the family's shared tokens | A paper model reads better than a dark one here |
| Room targets | 9.5 m² habitable, 5 m² kitchen, window at least a tenth of the floor | Figures [reported for NBC 2016](https://infralens.in/knowledge/nbc-2016-part-3-development-control). Editable, shown as targets and never as approval. [NBC 2016 is reported as superseded by SP 7:2026](https://www.studiomatrx.org/students/housing/housing-standards), so check them before relying on them |
| AI | Bring your own key. Alloy supplies no model and no key | Decided for the family |
| Privacy | No account, no telemetry, no server | House rule |

## Decisions for Madhav

Decided on 23 Dec 2026: `alloy-build/` is under the [Alloy Paid Commercial Licence](../LICENSE), the same as Forge and Draft.

1. **Who comes first.** Recommended: practices of one to ten people doing houses and small buildings. The alternative is interior designers, who need finishes and furniture before IFC.
2. **Price.** Recommended: one perpetual price for all of it, below one year of SketchUp Pro. No free tier that blocks exports.
3. **Web address.** Recommended: `build.asystemofcells.com`, next to Forge. Nothing is deployed until you say so.

## Risks

- **Modelling feel.** SketchUp's snapping has had twenty years of tuning. If drawing feels worse in the first ten minutes, nothing else counts. Test with real architects before B2.
- **Roofs.** Hip and gable roofs work on right-angled and convex outlines. Others are still refused with a message.
- **IFC.** Files that validate can still import badly. B3 needs tests in the real programs.
- **Devices.** Touch and pen were built and tried in a simulated browser only. A real phone, a real iPad and Pencil come next.
- **Size.** The 200 m² house rebuilds in 20 to 80 ms after a change on a server processor. Larger buildings, and any building on a real phone, have not been measured.
