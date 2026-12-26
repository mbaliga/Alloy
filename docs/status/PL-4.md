# PL-4 · Alloy Plan, "Start from a city"

Branch `claude/plan-city-start-1iyl3z`. Asked for by Madhav on 25 Dec 2026: "plan should start with selecting. a real city and drawing tools to select a region", and "By default, let the city be Hyderabad". Built on main `672d9b9`.

## Done list

| Done item | Status | Proof |
| --- | --- | --- |
| Plan opens on choosing a city, Hyderabad first | MET | `plan/src/city/start.js`, `plan/test/start-ui.mjs` |
| Search any city by name, with a few to start from | MET. 44,676 places: all with 10,000 people or more, and every place Overture calls a city. The search runs on the device | `plan/src/city/cities.js`, `plan/data/` |
| Carry on with an open or saved plan, and nothing overwritten by a new one | MET. The plan before goes into the version history as its own design | `start-ui.mjs`, "puts it in the history instead of over it" |
| Draw a rectangle and a free outline, move corners and sides after, area while drawing | MET. An outline can be tapped corner by corner or drawn in one go | `plan/src/city/region.js` |
| A clear word when the region is too large, with what to do | MET. Easy to 5 km², a warning to 10 km², refused above with "Make it fit" | `judge` and `judgeStreets` in `region.js` |
| Wards as regions, where the map has them | MET | `fetchWards` in `plan/src/city/source.js` |
| The plan is cut to the shape, and the edge does not distort the traffic | MET on four parts of Hyderabad | Table below |
| Link, file and sample still there, second to the city | MET, under "Other ways to start" | |
| Works by touch | MET at phone, iPad and desktop sizes in Chrome and in WebKit, Safari's engine. **Not tried on a real phone or iPad** | `start-ui.mjs` |
| Live servers | MET, once. On 25 Dec 2026 a check on GitHub's machines drew Bengaluru from OpenFreeMap with every tile there, and opened 13 km of its streets from the free street server after 40 seconds: busy at first, then an answer. The four tries before that only met a busy server | `npm run test:start -- --live`, by hand only |
| A busy street server | MET. The person sees it is busy, Plan asks again after a minute, twice, or as long as the server says, then leaves it to them. The region stays, also after a reload, with "Try again" | `start-ui.mjs`, `city.test.mjs` |

## Traffic at the edge

Vehicles an hour passing through, the same place opened as a square and cut to a drawn shape inside it:

| Place | Square | Cut to the shape |
| --- | --- | --- |
| Tolichowki, 1.5 km across | 1,259 | 1,179 |
| Charminar, 2.2 km | 6,178 | 5,961 |
| Charminar, 3.4 km | 9,441 | 8,684 |
| Hitec City, 2.2 km | 2,746 | 2,594 |

A cut makes fewer places where traffic enters (110 to 75 in Tolichowki), because streets that only clip a corner go.

## Also changed

`trimAt` in `plan/src/network.js` looked through every link at every junction. It now keeps a list by junction, with the same results: 264 km of streets are ready in 0.9 s where it took 5.6 s.

## Limits

- About 5 km² is what a laptop can simulate comfortably, since each driver is followed one by one.
- The city map needs OpenFreeMap to be up. If it is not, the page says so, and a map link or a file still opens.
- OpenStreetMap has few buildings in Hyderabad. A city pack has 1.4 million from Overture, and is the way recommended for a sold version: see "What a sold version needs" in [`docs/ALLOY_PLAN.md`](../ALLOY_PLAN.md).
