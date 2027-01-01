# Alloy Plan

Urban planning in the browser. Choose a city, draw the region to work on, change its streets, junctions and plots, and watch simulated drivers use both versions. The product plan is in [`docs/ALLOY_PLAN.md`](../docs/ALLOY_PLAN.md).

This folder is under the [Alloy Paid Commercial Licence](LICENSE), as Forge is, by the owner's decision of 23 Dec 2026. Other people's code and the map data keep their own terms: see [`THIRD_PARTY.md`](THIRD_PARTY.md).

## Run it

```
cd plan
npm ci
npm test             # map reader, plan document, plots, walking, drivers
npm run build        # writes dist/: index.html, the whole app in one file, and what makes it an app to install
npm run serve        # http://localhost:8766
npm run validate     # drivers against published figures, about 40 seconds
```

`npm run test:ui` runs the built page in a browser, and `npm run test:start` its first page. `test/layout.test.mjs` needs no browser: it works out from the style sheet where the bars and cards of each page land at 19 screen sizes. The two browser runs need Playwright and Chrome: `PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome npm run test:ui`.

## Where things are

| Path | What |
| --- | --- |
| `src/city/start.js` | The first page: choose a city, draw a region, open it |
| `src/city/cities.js`, `data/` | The city search and its list. The search runs on the device and sends nothing |
| `src/city/region.js`, `src/city/cut.js` | The region's shape and size, and cutting the streets to it |
| `src/city/source.js` | Where the map, the streets and the wards come from |
| `src/city/mvt.js`, `draw.js`, `layer.js` | The city map, drawn in Plan's own colours |
| `src/city/pack.js`, `tools/make-city.mjs` | One city carried as files, for a page that may ask no server |
| `src/osm.js` | Reads OpenStreetMap streets, buildings, land and places, and fills in what the map does not say |
| `src/where.js` | Which side traffic keeps, anywhere, which drivers an area opens with, and reading a place from a link or two numbers |
| `src/doc.js` | The plan document. An option is a list of typed steps over the map; the map itself is never changed. Corrections of it are steps too, kept under Today and run before each option's own |
| `src/vet.js` | Checks a plan file before it is opened, and the plan after every change |
| `src/keep.js` | The plan saved on this device, with several tabs open too |
| `src/street.js`, `src/find.js` | Which pieces are one street, and the list of all there is to choose |
| `src/network.js` | Lanes, turns, junction paths, signals, which corners are one crossing and who gives way |
| `src/sim.js`, `src/demand.js` | The drivers, and who drives where |
| `src/count.js`, `src/tune.js` | Counts made at junctions, and tuning the drivers and trips to all of them together |
| `src/footprints.js` | Adds missing buildings from a Google, Microsoft or Overture file |
| `src/people.js` | Who lives and works in the buildings that stand today, and their trips |
| `src/ui/map.js`, `src/ui/labels.js` | The map: the still layer, the drivers over it, and the names over both, each in a place of its own |
| `src/ground.js`, `src/ui/ground.js`, `src/ui/ground3d.js` | The ground: heights, contours, a survey over free heights, and how they are drawn ([notes](../docs/PLAN_GROUND.md)) |
| `src/survey.js`, `src/utm.js` | A surveyor's points: which column is which, and where they are |
| `src/land.js` | What a plot or a new street stands on: water, parks, other plots |
| `src/study.js` | Runs options with the same drivers and says whether the difference is real, street by street too |
| `src/zoning.js`, `src/checks.js`, `src/access.js` | What a plot holds, the scorecard, walking times |
| `src/ask.js` | The prompt: read by rules, or by a model on the user's own key. `test/words.test.mjs` lists what each sentence comes to |
| `src/providers.js`, `src/say.js` | The model settings, one set for each provider, and what an error is called in plain words |
| `src/place.js` | Streets, plots and stops typed into a form instead of drawn |
| `src/undo.js`, `src/history.js` | Undo steps, and what the version history needs to know of a plan |
| `src/output.js` | GeoJSON and CSV |
| `src/opens.js`, `src/said.js` | What Plan opens, what it says about a file it does not, and the middle of one that is too big |
| `src/shares.js` | Shares that come to 100 %: kinds of vehicle, tempers of drivers |
| `brand/` | The manifest of the installed app. Its `id` never changes |
| `src/ui/` | Map, 3D view, panels |
| `validation/` | What the drivers were checked against: [`RESULTS.md`](validation/RESULTS.md) |
| `docs/counting-sheet.html` | One page to print for counting at a real junction |

## What leaves the browser

Nothing, until you ask. Opening a place asks the map server in Settings for its streets. Switching contours or heights on, opening 3D, or adding a survey, which is held against them, asks the height store for the area's heights once; they are then kept on the device. A prompt goes to the model provider you set, with your key. Plans are kept in the browser and saved as files.

The first page is the one exception: it asks [OpenFreeMap](https://openfreemap.org) for the map of the part of the city you look at. Typing in the city search sends nothing. Opening a region, or asking for the wards, sends the region's box to the street server.

The default map server, [overpass.private.coffee](https://overpass.private.coffee), is free and run by volunteers. Its rules allow commercial use, but it promises nothing and can be too busy to answer: Plan then says so, waits and tries again. See "Map data" in the plan for what a sold version needs.

## One city as files

```
node tools/make-city.mjs "Hyderabad" IN 78.28,17.27,78.62,17.57 /some/folder
OUT=/another/folder node build.mjs --pack /some/folder --only
```

The first line reads Overture's public files (about a minute, 115 MB for Hyderabad) and writes the map, streets, buildings and wards of that box. The second builds a page that carries them and asks no server. Without `--only`, the page uses the files where they reach and the servers elsewhere. The files are map data under ODbL and never go in this repository.
