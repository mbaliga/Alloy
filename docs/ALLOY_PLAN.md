# Alloy Plan: product plan

Urban planning in the Alloy family. Open a real place, change its streets and plots, and watch simulated drivers use both versions. Code: [`plan/`](../plan).

## The bet

Planners draw in one tool, model traffic in another that only specialists can run, and explain both in a third. So the traffic answer arrives weeks after the drawing, when it is expensive to change anything. **Plan puts the drawing and the drivers in one document.** Move a kerb and the cars respond while you are still holding it.

Three promises, in order:

1. **A real place in a minute.** Choose a city, draw round the part you mean, and get its streets, buildings and stops, with nothing to install and no account.
2. **An answer you can defend.** Every option gets the same drivers, several times over, and Plan says "no clear change" when that is the truth.
3. **Nothing hidden.** Every guess is marked as a guess and can be replaced with a count.

## Who else is there

| Tool | What it does | The gap Plan goes for |
| --- | --- | --- |
| PTV Vissim | The professional standard for simulated traffic. [Price by quote, in tiers by number of signals](https://www.ptvgroup.com/en/products/ptv-vissim/pricing) | Specialist desktop software. Not where a street is designed |
| SUMO | Free, open, trusted in research ([EPL-2.0](https://eclipse.dev/sumo/)) | Set up through files and scripts. No planning, no plots |
| Autodesk Forma | Browser tool for early site design: sun, wind, noise, area. [Subscription, $59 to $85 a month on Autodesk's page](https://www.autodesk.com/products/forma-site-design/overview) | No simulated traffic on its feature list. Rented, not owned |
| Autodesk InfraWorks | [Roads, traffic simulation, drainage and flooding in one model](https://www.autodesk.com/jp/products/infraworks/features). The nearest in scope | Heavy desktop software |
| Autodesk Forma Street Design | [Streets in the browser, handed on to Civil 3D](https://www.autodesk.com/blogs/forma/2026/09/15/introducing-autodesk-forma-street-design/). Announced in September 2026, closed beta | No traffic simulation mentioned |
| A/B Street | Free game-like street simulator on OpenStreetMap, the closest in spirit | [Its own author's look back](https://a-b-street.github.io/docs/project/history/retrospective/index.html) calls the scope too broad and says nobody was using it |

**The open position:** design and drivers together, in a browser, light enough for an architect, owned outright. A/B Street's lesson is taken seriously: stay on one job, comparing options for a neighbourhood, and do not try to be a whole-city model.

## First version

**In:**

- Plan opens on a city, Hyderabad by default. Search 44,676 cities and towns, draw a rectangle or a free outline, or tap a ward, and that region becomes the plan. A map link, coordinates, a map file and the invented sample are still there, second to the city
- Streets: lanes, widths, footpaths, cycle tracks, parking, speed, one-way, closed. The street is drawn in section, to scale, against the real gap between its buildings. Where they stand on one side only, as along a lake, half the street is held against that side. A new roundabout is held against them too, with its lane and footpath, and its card gives its size
- Footpaths, cycle tracks and parking are read from the map where it has them, with the width it gives or a usual one: 1.5 m for a footpath or a cycle lane, 2 m for a cycle track, 2 m for cars parked along the kerb. Plan has the same on both sides of a street, so what the map has on one side only is shared over both. The `i` beside each says whether the map told it. A turning lane in the middle is not driven through and not counted in the width, and the card says that it is there. Bus lanes come off the lanes that cars share in the same way. A road with only a number goes by that number, one with a name answers to its number too, and a ramp is called one
- Bollards, blocks and gates that are locked or private cut a street for cars at that point, and people on foot go on. The map has a bar there, the card says so, and the message and the checks say how many there are. One that stands on a junction is left out and counted, because the map does not say which street it shuts, and so is a mini roundabout, which opens as give way. They can be taken out again, on the card or with "remove the bollards" or "open this street to cars", and new ones put in with "put a bollard on Mill Lane", in the middle of the street or 8 m from the junction that is named. Both are one step, in an option or as a correction of the map. A street that is drawn to a bollard, or a roundabout next to one, leaves it between the same two sides: it moves a few metres along its street. A divided road takes none
- New streets that join the streets and footpaths they touch, bridges, and four kinds of junction: signals with green times, give way, all give way, roundabout
- A crossing is one thing, all its corners together. Where a divided road is crossed at two or four corners, one step puts signals, an all-way stop or a roundabout on the whole crossing, just as signals on the map do
- At give way one street goes first: the larger kind, then the one that goes straight on, then the one with more lanes, then the higher speed limit, then the divided road, then the first by name. Stop and give-way signs on the map come before that rule, and the user's own choice on the card before the signs
- Plots: use, floor space ratio, coverage, setback, height limit. Plan works out floors, homes, jobs, people, parking and the trips they make. A small plot starts with a smaller setback, the widest that still leaves room for the share that may be built on, and one that is too narrow to build on is said to be. Redevelop puts a plot where a building stands, with the floor space the building has, and a house stays one home until more is asked for; whether it has a street is judged by the one that building has, since the map does not show the land that goes with it. For a school these are the staff only: the children brought to it are not simulated, and the card and the comparison say so
- Options side by side, with undo and locks. The map as it was opened is never overwritten. The plan and each option carry a name of the user's own
- Corrections of the map: where OpenStreetMap is wrong or out of date, a street or a junction is put right on its card under Today. That holds in Today and in every option, is kept in the file and the history, and can be taken out again. Typed words correct only the street or junction on that card and say so; what they ask of any other place starts an option. A model cannot do it
- One street is the pieces of one name that hang together. Two streets apart from each other that share a name stay two, on the map, in the list, in a request and in a comparison
- A divided road is drawn as two one-way lines and is one street all the same. In a request, on the card, in the checks, in the list and for a model, "4 lanes" and "30 m wide" are both sides together, a new lane goes to the side with fewer, one way turns one side round, two way is what it is already, and reverse is refused. Footpaths, cycle tracks and parking are counted once, at the outer edge of each side. The check against the gap between buildings holds both sides against it, without the strip between them. With one side tapped, "this street" means both and "this side" the one. Where more than two lines run side by side, Plan asks which one is meant
- A file of streets that does not say where its area ends, such as a saved Overpass answer, holds whole streets that stick out past it. Plan works the box out from the streets that reach into it, cuts there as it does for an area it fetches itself, and says so
- A signal on the map belongs to the junction it stands at or before, so a side street close by gets none of its own. Signals for people crossing do not work the junction beside them
- Drivers: each follows, changes lane, takes gaps, obeys signals and may re-route. They drive on through a change that does not touch them, such as a name, a lock or a tree. Cars, two-wheelers, auto-rickshaws, buses and trucks, calm to pushy. A lane-free setting for Indian streets, where two-wheelers filter
- People, jobs and trips in the buildings that already stand, guessed from their size, floors and use and marked as a guess. A house on the map is one home, however large, and so is each house of a terrace that is drawn by itself
- Outlines of more buildings from a file. Lots, wards, land uses and Plan's own plots are pieces of land and are refused, and where the middle shape is over 2,000 m² Plan asks first
- Comparison with the same drivers in each option, 95 % ranges and a plain verdict. Stop keeps the runs that every option has, and Run again goes on from there. What the figures rest on is behind the `i`, all but the one thing to know first. The headline names the street that takes on the most traffic, and the map shows which streets gain and lose. Where traffic locks up today, an option is said to let it through only when 85 % of the trips arrive in every run. Under that the headline gives the two shares, and when fewer arrive than today it says so
- Who goes where is settled on today's streets and holds in every option. A trip that an option leaves no way for is not turned into a shorter one: it is left out and counted. Above 1 % of all trips the headline says how many, and nothing in that option counts as better. Some of them would go round outside the map, which a larger area shows. A new link between parts that have no way to each other today gets no new trips, and the comparison says so
- A count sheet that is closed half filled in keeps what was typed, on the device beside the plan, and the junction's card says so. The page asks before it closes only while something on a sheet is not stored yet. The sheet has no column for rickshaws where the drivers have none
- While a street or a plot is being drawn, Undo takes back its last point. Another page or tool puts the drawing down and its own tool takes it up again. One that is called off comes back with Undo, as does a region on the first page. Undo and redo say what they took back or did again. Their keys work from a slider, a list and the emptied prompt too; in a field something was typed in they belong to the words. Delete takes out whatever has Remove on its card
- A tuning counts as a count only when 85 % of the turns fit. Below that the message, the card, the check and the comparison say how many do, and that the traffic is still a guess. Where it fits, they say what share of the trips was counted, and that the rest is a guess. Counts typed in at the ways in are told the same way, as a share of the trips: with all of them in, what the buildings make is still a guess. The check is met when half the trips rest on a count, however they were counted, and from 95 % there is no more to say
- A count belongs to the busy hour it was made in, morning or evening. The ways in, the junction counts and the tuning of each are kept apart. In an hour with none of its own Plan goes by its guess, and the switch, the cards, the check and the comparison say that the counts are of the other one
- A scorecard: cut-off streets, those left with only their own edge of the map among them, streets too wide for their gap, buildings in the way, plots that cannot hold what is asked, anything on water, on a park or on another plot, park space, whether the traffic is counted or guessed, and the share of people within a ten-minute walk of transit, food, schools and parks. A plot set to school counts as a school to walk to
- 3D with the real sun and shadows by date and hour
- A prompt bar. Where most speed limits on the map are in miles an hour, a speed typed without a unit is too, and the reply says so. It reads common requests by itself, refuses the ones Plan cannot do and says why, and takes anything else to the user's own model key, one key kept for each provider. The reply tells every change that was made, then what was so already and which pieces of a street stayed as they were. A width asked for together with something else is the width of the street when all of it is done, or the request is refused. "Widen to" never makes a street narrower or takes a lane away, and "narrow to" the other way round. A model gets 90 seconds and can be stopped. A request may be several sentences, or a list with a comma before its "and". What holds for every option, such as the busy hour, is said to. A name may be followed by "and" with something else to do. Every change is a typed step that is checked and can be undone
- Plan file, GeoJSON, CSV and picture out, each with the map's credit. The GeoJSON has the width of every street and what it is made of, the stops and places that were added, and where bollards or a gate stop cars. The CSV has the 95 % range of each figure and of its change. Files stay on the user's device. When the browser cannot store the plan, Plan says so, marks it in the header and asks before the page closes. A history it has no room for is told of once and marked on the History card until a version fits again, and it can still be saved as a file, with the last changes in it
- Touch from the start: layouts for phone, tablet and desktop, one finger to draw. The map moves so that what a card is about is seen beside it, and back when the card closes. Light or dark as the device is set, until one is chosen

**Out, on purpose:** whole-city demand models, transit timetables, people walking across the street, noise, air, drainage, live multi-user editing, and any claim of approval or code compliance.

## How far the drivers can be trusted

Details and numbers: [`plan/validation/RESULTS.md`](../plan/validation/RESULTS.md).

| Checked | Result |
| --- | --- |
| Published engineering figures, 23 rows from small test roads | All inside their bands. A lane leaves a green light at 1,714 cars an hour (1,500 to 2,000 seen in the field) |
| SUMO, same trips on central Helsinki's streets | Close up to busy traffic: 93 to 100 % of links agree. **They part once streets are full** (62 to 81 %) |
| Busy give-way crossings | A little hopeful: trips take 4 to 22 % less time than in SUMO |
| Tuning to a count | Finds a made-up truth again at six of seven junctions. At the seventh, where two busy roads cross, 75 % of the turns fit and not 85 %. On busy streets a queue can still be off, 20 m in the worst of twelve, and how closely drivers follow is found poorly |
| Indian mixed traffic | Two figures from Indo-HCM only. Wide roads come out about a third too generous |
| Junctions where all give way | **Not checked.** The app says so on the card and in the comparison |
| **A real street with real counts** | **Not done** |

So today Plan can say which option is likely better. It cannot say how long a queue on a given road will be.

## Map data, and what it means for a paid product

This is a reading of the published rules, not legal advice.

**OpenStreetMap data can be used in a product that is sold.** The [ODbL licence](https://osmfoundation.org/wiki/Licence_and_Legal_FAQ) asks for two things:

- **Credit.** "© OpenStreetMap contributors" stays visible on the map, on pictures and in exports. Plan does this.
- **Share alike, for data only.** If someone publishes an improved copy of the street data, that copy stays under ODbL. [Pictures and reports can carry any licence](https://osmfoundation.org/wiki/Community_Guidelines/Produced_Work_-_Guideline). Work kept in-house has no duty to share.

Plan keeps the planner's own work as steps on a separate layer over an untouched map. [Layers of a different kind are generally not caught](https://osmfoundation.org/wiki/Community_Guidelines/Horizontal_Map_Layers_-_Guideline), so plots and analysis stay the client's. Streets are the exception: new or changed streets mixed with OpenStreetMap's are the same kind of thing, so if that street file is published as data it goes out under ODbL. The export says so.

**The free servers are the real limit, not the data.**

| Service | Rule | What Plan does |
| --- | --- | --- |
| OpenStreetMap picture tiles | [No guarantee, commercial use can be cut off, no bulk or offline copies](https://operations.osmfoundation.org/policies/tiles/) | Uses none. Plan draws its own map |
| Main Overpass server (street data) | [For the OpenStreetMap community, commercial use discouraged](https://wiki.openstreetmap.org/wiki/Overpass_API) | Not used |
| [Private.coffee Overpass](https://overpass.private.coffee) (street data) | Free, commercial use allowed, no set limit, asks to be told of more than 10 requests a second, no promise that it stays up | Default for now. The address can be changed in Settings. It was busy on the first four tries on 25 Dec 2026 and answered on the fifth, after one wait. Plan waits as long as the server says, tries twice more in plain sight, and keeps the region for later |
| [OpenFreeMap](https://openfreemap.org) (the city map) | [Free, commercial use allowed, no limit on views, credit required, no guarantee](https://openfreemap.org/tos/). No bulk or offline copies | Draws the first page's map from it, in Plan's colours. Nothing is stored |
| [Public Nominatim](https://operations.osmfoundation.org/policies/nominatim/) (place search) | No search-as-you-type, one request a second, commercial apps warned off | Not used. Plan carries its own list of cities and searches it on the device |

### What a sold version needs

Both free servers allow selling Plan. Neither promises to answer, and a customer who has paid will not accept "the server is busy". Three ways out, prices read on 25 Dec 2026:

| Way | Cost | Good for |
| --- | --- | --- |
| **Our own city files.** `plan/tools/make-city.mjs` turns Overture's open data into plain files for one city, map and buildings included, that any web host can serve. Hyderabad is 115 MB and takes about a minute | Hosting only. No server to run | **Recommended.** A set list of cities, always up, and far more buildings in India than OpenStreetMap has |
| A paid street server, [Geofabrik](https://geofabrik.de/data/overpass-api.html) | EUR 40, 80 or 160 a month for 10,000, 100,000 or 1 million requests, paid by the year, without VAT | Anywhere in the world. Its key needs a small relay of ours, since a key in a web page is public |
| A paid map, [MapTiler](https://www.maptiler.com/cloud/pricing/) | From USD 30 a month. The free plan is not for commercial use | Only if OpenFreeMap stops or proves unreliable. It can also be [run on our own server](https://github.com/hyperknot/openfreemap) |

So: own files for the main cities, the paid street server for everywhere else once there are customers there. No provider has been signed up for or paid.

**Offline.** After one visit Plan opens with no connection: the page, the sample district and the list of cities are kept on the device by [`packages/pwa`](../packages/pwa/README.md), 4.2 MB in all. A plan holds its own copy of the streets, so the plan that was left opens at once and works: its streets, traffic, checks, comparisons and 3D, and its heights if they were fetched before. What needs the web is a new area, its heights, and the map of a city on the first page. The service worker keeps only files of Plan itself. Nothing from the map, street or height servers goes into it, because their terms allow no offline copies (see the table above); a city pack that came with the page is kept only on a page that may ask no server at all.

**India.** Buildings are often missing from OpenStreetMap: one study found [about 9 % of buildings mapped in South Asia](https://pmc.ncbi.nlm.nih.gov/articles/PMC10326063/). So Plan can now add the missing ones from a second source: a [Google Open Buildings](https://sites.research.google/open-buildings/), [Overture](https://docs.overturemaps.org/attribution) or Microsoft file the user opens. All three can be used under ODbL, the same terms as OpenStreetMap, so the mix can be sold as below, with each maker credited. The outlines are traced by software, so Plan drops the unsure ones and never replaces a building already mapped. Fetching them without a file needs our own server, as street data does.

## How it is built

| Layer | What it does | Where |
| --- | --- | --- |
| Map reader | Streets, buildings and places, with a note of what the map did not say | `plan/src/osm.js` |
| First page | City search, the city map, drawing the region, cutting the streets to it | `plan/src/city/` |
| Plan document | Options as typed steps, undo, locks | `plan/src/doc.js` |
| Network and drivers | Lanes, turns, signals, then each driver every half second | `plan/src/network.js`, `sim.js`, `demand.js` |
| Study | Repeated runs, the same traffic for each option, ranges | `plan/src/study.js` |
| Plots, checks, walking | Plain code, no AI | `plan/src/zoning.js`, `checks.js`, `access.js` |

**Shared with the family:** colours and theme (`packages/tokens`), and the connection to AI models (`packages/core`).

**Not shared, and why:** `packages/kernel`. It makes exact solids for manufacture. A district is thousands of simple blocks, and drawing those directly is lighter. A single plot can go to Alloy Build later, which does use it.

**Asked of the shared packages** (not changed here, another line of work owns them):

1. Split the model connection in `packages/core/src/ai.js` from Forge's own instructions. Plan has to load about 100 KB of enclosure code to reach it.
2. A document base (typed steps, undo, locks, file versions) that knows nothing of enclosures. Plan and Build each wrote their own.
3. One site format for Plan and Build: plot outline, setbacks, height limit, neighbours, north.

## Stages after that

| Stage | What it adds | Done when |
| --- | --- | --- |
| P1. Trust it | One real junction with counts, tuning from a user's own counts, a better give-way model, a second source for buildings | Simulated flows are within GEH 5 on 85 % of a counted junction's turns, and the result is published either way. **Built on 23 Dec 2026 except the junction itself**, which needs a count from the street: [counting sheet](../plan/docs/counting-sheet.html) |
| Safe to believe | What a planning review found misleading: lakes, parks and overlaps flagged, streets that gain and lose traffic shown and named, people and trips in existing buildings, shares counted by people, requests it cannot do refused | Every job of the review is run again and each wrong answer is caught. **Built on 24 Dec 2026**: [done list](status/PL-3.md) |
| Start from a city | Choose a city, draw the region, get its streets cut to that shape | A region of any city can be drawn and opened on a phone, tablet and desktop, and the cut edge does not distort the traffic. **Built on 25 Dec 2026**: [done list](status/PL-4.md) |
| P2. Design with it | Kerbs, turning lanes, medians, bus lanes and stops, crossings, people walking, trace over a drawing | A real street redesign can be drawn to concept level |
| P3. Plan with it | Local rule sets by city, land use across a whole area, phasing, areas and cost tables | A neighbourhood plan can be tested against one city's published rules |
| P4. Send it | A review link, printed boards, a plot opened in Alloy Build with its limits, DXF and Shapefile | A client can compare two options without an account |
| P5. Widen it | Transit, noise, shade and heat, drainage | Each result is checked against a published reference, as Forge does |

**On phones and tablets.** Plan installs from the browser on iPhone, iPad and Android like the rest of the family ([APPS.md](APPS.md)): Settings, On this device. A new version is fetched in the background and waits until you take it, and your plan is put away first. On an iPhone or iPad the installed app starts empty, so save the plan as a file and open it there. The name of the app's store on the device (`alloy-plan`) and the `id` in `plan/brand/manifest.webmanifest` must never change: each would make a second app on every device.

## Defaults chosen

| Choice | Default | Why |
| --- | --- | --- |
| Name | Alloy Plan | Plainest word for it. "Plot" is one thing inside it |
| Look | Light map, quiet buildings, one green for what changes | Traffic and changes should be the loudest thing on the page |
| Traffic at the edges | A guess by kind of road, marked as a guess: 1,800 vehicles an hour in and as many out for a motorway of three lanes each way, 900 for a trunk road and 450 for a primary one of two, 210 for a secondary and 110 for a tertiary road of one, 30, 15 and 4 for the small ones, more with more lanes | There is no free source of counts. The figures were set by hand so that, lane for lane, a larger road always gets more. None comes from a count. The user can type theirs in |
| Traffic when a street closes | Moves to the nearest ways in that are left. How it gets there is outside the map and in no figure, so above 2 % of the trips the comparison says how many and asks for a larger area, and above 5 % no time saved counts as better | Otherwise closing a road would look like a cure |
| Drivers | Lane-keeping where traffic keeps right, mixed where it keeps left. One switch | A rough guess at the place. It suits India and not Britain or Japan |
| Homes and jobs | One home a house, else 90 m² a home, 4 people, 14 m² of office a job, 0.45 car trips a home in the peak where everyone drives | Placeholders to be replaced per city. New plots and existing buildings use the same ones |
| Trips made by vehicle | 35 % of that where traffic keeps left, 60 % elsewhere. One slider | [34 % of trips to work in 72 Indian cities](https://pmc.ncbi.nlm.nih.gov/articles/PMC7197754) were by two-wheeler, car or auto (2011 census). The 60 % has no study behind it |
| Distance from water | 30 m from a lake of 10 hectares or more, 9 m from a smaller one or a stream | [Telangana's building rules](https://www.deccanchronicle.com/southern-states/telangana/hydraa-demolitions-all-you-want-to-know-about-ftl-buffer-zone-1819329). A warning, not a local rule book |
| Park space | 10 m² a person | [Reported from India's URDPFI guidelines](https://www.indianbureaucracy.com/?p=370699) |
| First city | Hyderabad | Madhav's choice, 25 Dec 2026 |
| Area size | Up to 5 km² runs well. Up to 10 km² opens with a warning, and beyond that Plan refuses and offers to shrink the region. The same goes for 150 and 300 km of streets | Drivers are simulated one by one |
| Streets at the region's edge | Kept to 25 m beyond the line, and a street that leaves and comes back within 150 m is kept whole. Where a street is cut, traffic enters and leaves | On four parts of Hyderabad, traffic on the main roads stayed within 8 % of a square cut around the same place |
| AI | Bring your own key. Alloy supplies no model and no key | Decided for the family |
| Privacy | No account, no telemetry. Only the map and street servers and the user's own model provider are called. The city search stays on the device | House rule |

## Decisions for Madhav

1. **Name: Plan or Plot.** Recommended: Plan.
2. **Licence of `plan/`. Decided on 23 Dec 2026:** the [Alloy Paid Commercial Licence](../plan/LICENSE), as for Forge and Draft.
3. **Street data for the paid version.** Recommended: our own city files on a plain web host, the main cities first, and a paid street server for the rest of the world later. Costs are under "What a sold version needs".
4. **A real junction to test against.** One junction in Hyderabad, one peak hour, vehicles counted by turn, and the signal times. The [counting sheet](../plan/docs/counting-sheet.html) fits on one page. This is worth more than any feature on the list.
5. **Web address.** Recommended: `plan.asystemofcells.com`, next to Forge. Nothing is deployed until you say so.

## Risks

- **Being believed too much.** Moving cars look true. The guard is plain labels, ranges and the P1 check. If P1 goes badly, Plan should say so and sell the design side first.
- **Map gaps.** Lane counts are often missing. Plan says how much it filled in, and a wrong guess changes the answer.
- **Scope.** This category has swallowed good projects. Each stage has to be useful alone.
- **Devices.** Touch was tried in a simulated browser only. A real phone, iPad and pen come next.
- **Live map requests.** The first page and opening a region were tested with stand-ins for both servers, and with real Hyderabad data carried as files. On 25 Dec 2026 a region of Bengaluru was opened from the real servers, map and streets, after four tries that only met a busy street server.
