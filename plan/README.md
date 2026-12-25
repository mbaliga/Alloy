# Alloy Plan

Urban planning in the browser. Open a real place, change its streets, junctions and plots, and watch simulated drivers use both versions. The product plan is in [`docs/ALLOY_PLAN.md`](../docs/ALLOY_PLAN.md).

This folder is under the [Alloy Paid Commercial Licence](LICENSE), as Forge is, by the owner's decision of 23 Dec 2026. Other people's code and the map data keep their own terms: see [`THIRD_PARTY.md`](THIRD_PARTY.md).

## Run it

```
cd plan
npm ci
npm test             # map reader, plan document, plots, walking, drivers
npm run build        # writes dist/index.html, the whole app in one file
npm run serve        # http://localhost:8766
npm run validate     # drivers against published figures, about 40 seconds
```

`npm run test:ui` runs the built page in a browser. It needs Playwright and Chrome: `PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome npm run test:ui`.

## Where things are

| Path | What |
| --- | --- |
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
| `src/land.js` | What a plot or a new street stands on: water, parks, other plots |
| `src/study.js` | Runs options with the same drivers and says whether the difference is real, street by street too |
| `src/zoning.js`, `src/checks.js`, `src/access.js` | What a plot holds, the scorecard, walking times |
| `src/ask.js` | The prompt: read by rules, or by a model on the user's own key. `test/words.test.mjs` lists what each sentence comes to |
| `src/place.js` | Streets, plots and stops typed into a form instead of drawn |
| `src/history.js` | Undo steps |
| `src/output.js` | GeoJSON and CSV |
| `src/ui/` | Map, 3D view, panels |
| `validation/` | What the drivers were checked against: [`RESULTS.md`](validation/RESULTS.md) |
| `docs/counting-sheet.html` | One page to print for counting at a real junction |

## What leaves the browser

Nothing, until you ask. Opening a place asks the map server in Settings for its streets. A prompt goes to the model provider you set, with your key. Plans are kept in the browser and saved as files.

The default map server, [overpass.private.coffee](https://overpass.private.coffee), is free and run by volunteers. It is fine for trying Plan and not for selling it: see "Map data" in the plan.
