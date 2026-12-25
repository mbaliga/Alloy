# Third-party components and data

Alloy Plan itself is under the [Alloy Paid Commercial Licence](LICENSE). It includes these components, which keep their own licences. The texts of the Leaflet and three.js licences are copied into every built page.

| Component | Licence | How it is used |
|---|---|---|
| [Leaflet](https://github.com/Leaflet/Leaflet) 1.9 | BSD-2-Clause | Panning, zooming and pinching the map; bundled into the page |
| [three.js](https://github.com/mrdoob/three.js) | MIT | 3D view; bundled into the page |
| `packages/core` (`ai.js`), `packages/tokens` | [Alloy Paid Commercial Licence](../LICENSE), [MIT](../packages/tokens/LICENSE) | Model connection and the shared theme; bundled into the page |
| `packages/history` | [Apache License 2.0](../packages/history/LICENSE) | Version history; own code, no third-party parts; bundled into the page |
| Alloy mark (`../forge/brand/`), icons (`src/ui/icons.js`) | Own work | Logo, favicon and tool icons |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |
| [SUMO](https://eclipse.dev/sumo/) | EPL-2.0 | A yardstick for `validation/sumo/`, installed separately by whoever runs that check. Not included, linked or shipped |

## Methods

The driver model is own code written from published descriptions: the Intelligent Driver Model (Treiber, Hennecke and Helbing 2000), MOBIL lane changing (Kesting, Treiber and Helbing 2007), Webster's signal timing (1958), gap acceptance and passenger car units. No code was taken from SUMO, A/B Street or any other simulator.

## Map data

**The city map** on the first page comes from [OpenFreeMap](https://openfreemap.org), which serves OpenStreetMap data in the [OpenMapTiles](https://openmaptiles.org) layout. Its terms allow commercial use and ask for this credit, which stays on the map: **OpenFreeMap © OpenMapTiles Data from OpenStreetMap**. Plan reads the data and draws it in its own colours. It includes no OpenMapTiles or OpenFreeMap style, code or font.

**The city list** (`data/cities.txt`) and **city packs** made with `tools/make-city.mjs` come from [Overture Maps](https://docs.overturemaps.org/attribution/): © OpenStreetMap contributors, Overture Maps Foundation, ODbL. A pack's streets also hold data from TomTom, and its buildings from Google Open Buildings (CC BY 4.0) and Microsoft (ODbL), all named in the pack's own licence file. The list ships with Plan under ODbL. Packs are not in this repository.

Streets, buildings and places a user opens come from OpenStreetMap: **© OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright)**. The credit stays on the map, on pictures and in exported files. The exports that carry map data say so and name the licence.

A user can add buildings from a file they downloaded. Plan ships none of these. It uses all of them under ODbL and adds the maker to the credit: Google Open Buildings (offered under CC BY 4.0 or ODbL), Microsoft building footprints (ODbL) and Overture Maps buildings (ODbL). `samples/sample-district.json` is invented by `tools/make-sample.mjs` and holds no OpenStreetMap data.
