# Alloy Tactics

A sand model of real ground on the screen, for planning movement and working together. What it is for, what it leaves out and why: [`docs/ALLOY_TACTICS.md`](../docs/ALLOY_TACTICS.md).

Under the [Alloy Paid Commercial Licence](LICENSE), as Plan is, until the owner decides. Other people's code and data: [`THIRD_PARTY.md`](THIRD_PARTY.md).

```
cd tactics
npm ci
npm test             # routes, times, movements, plan file
npm run build        # dist/index.html, the whole app in one file. Without areas/ it builds two invented places
npm run serve        # http://localhost:8768
PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome npm run test:ui
```

## Where things are

| Path | What |
| --- | --- |
| `src/area.js` | One area: heights, cover, streets, buildings, grid references |
| `src/net.js` | The road network, and open ground as a grid. Both give the same arrays |
| `src/search.js` | The six ways to find a route, other ways round, reach |
| `src/time.js` | The seven ways to estimate time |
| `src/moves.js` | A route in time: where it is at any moment, arriving together |
| `src/doc.js`, `src/marks.js` | The plan with undo, and the kinds of mark |
| `src/ui/shaders.js`, `world.js` | The four looks and the model on the graphics card |
| `src/ui/stage.js`, `camera.js`, `overlay.js` | Panes, touch, movement, and what is written over the model |
| `src/ui/app.js` | Everything a person can press |
| `tools/` | Making an area from open data, and the invented ones |

## A real place

```
node ../plan/tools/make-city.mjs "Pangong" IN 78.15,33.78,78.55,34.12 /tmp/lake
node tools/names.mjs /tmp/lake 78.15,33.78,78.55,34.12
LEAVE='Chartse|Marsimik' python3 tools/make-area.py /tmp/lake 78.29,33.87,78.475,34.045 areas/pangong.json "Pangong Tso" "Ladakh" S2B_44SKC_20261005_0_L2A

node ../plan/tools/make-city.mjs "Panchgani" IN 73.725,17.865,73.905,18.005 /tmp/pack
node tools/names.mjs /tmp/pack 73.725,17.865,73.905,18.005
SMALLEST=70 python3 tools/make-area.py /tmp/pack 73.728,17.868,73.902,18.002 areas/panchgani.json "Panchgani and Wai" "Maharashtra" S2C_43QCV_20251114_0_L2A

node ../plan/tools/make-city.mjs "Hyderabad" IN 78.42,17.40,78.48,17.445 /tmp/city
node tools/names.mjs /tmp/city 78.42,17.40,78.48,17.445
CITY=1 SMALLEST=25 PIC=5 STEP=20 python3 tools/make-area.py /tmp/city 78.422,17.4065,78.478,17.443 areas/hyderabad.json "Hyderabad, Banjara Hills" "Telangana" S2C_44QKE_20251118_0_L2A
```

The last word is a Sentinel-2 picture with no cloud. Add the place to `areas.json`. Area files are map data under their own licences and never go in this repository. A box that touches land marked as military is refused, and so is one that a border or a disputed line crosses. Within 25 km of such a line only what is plainly civilian is kept: see the law part of the plan.

## What leaves the browser

Nothing. The page asks no server for anything, and the browser test fails if it does. Plans stay in the browser until someone copies them out.
