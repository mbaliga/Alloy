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

| `packages/site` | [Alloy Paid Commercial Licence](../packages/site/LICENSE) | Heights, contours and the shared site format; own code, no third-party parts; bundled into the page |

## Ground heights

Plan ships no heights. When the person switches contours or heights on, or opens 3D, the page asks for the area's heights from one of these. The card names the source in use, its `i` holds the full notice, and pictures carry it.

| Source | Terms | How it is used |
|---|---|---|
| [Terrain Tiles](https://registry.opendata.aws/terrain-tiles) in Amazon's open data programme (Mapzen, tilezen/joerd) | No licence of its own; each source below asks for a credit ([list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)) | The source Plan reaches by itself. Over India it holds SRTM. No key and no service level: Amazon hosts it for free and could stop |
| SRTM, GMTED2010, 3DEP (USGS, NASA) | Public domain, credit asked | Inside the Terrain Tiles |
| [Copernicus GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) | "Copernicus DEM GLO-30-F, full, free and open": reproduction, distribution and adaptation, free of charge, worldwide and without limit in time. The notice below has to be shown, the no-liability line passed on, and no endorsement implied | Only through a server address in Settings, or packed into an area file by `tools/heights.mjs` |

The Copernicus notice, for heights that have been cut out and laid on a grid: *produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.*

The licence text has no clause about commercial use as such. It lists what anyone may do, without excluding it. A lawyer should confirm that reading before Plan is sold with these heights.

## Methods

The driver model is own code written from published descriptions: the Intelligent Driver Model (Treiber, Hennecke and Helbing 2000), MOBIL lane changing (Kesting, Treiber and Helbing 2007), Webster's signal timing (1958), gap acceptance and passenger car units. No code was taken from SUMO, A/B Street or any other simulator.

## Map data

**The city map** on the first page comes from [OpenFreeMap](https://openfreemap.org), which serves OpenStreetMap data in the [OpenMapTiles](https://openmaptiles.org) layout. Its terms allow commercial use and ask for this credit, which stays on the map: **OpenFreeMap © OpenMapTiles Data from OpenStreetMap**. Plan reads the data and draws it in its own colours. It includes no OpenMapTiles or OpenFreeMap style, code or font.

**The city list** (`data/cities.txt`) and **city packs** made with `tools/make-city.mjs` come from [Overture Maps](https://docs.overturemaps.org/attribution/): © OpenStreetMap contributors, Overture Maps Foundation, ODbL. A pack's streets also hold data from TomTom, and its buildings from Google Open Buildings (CC BY 4.0) and Microsoft (ODbL), all named in the pack's own licence file. The list ships with Plan under ODbL. Packs are not in this repository.

Streets, buildings and places a user opens come from OpenStreetMap: **© OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright)**. The credit stays on the map, on pictures and in exported files. The exports that carry map data say so and name the licence.

A user can add buildings from a file they downloaded. Plan ships none of these. It uses all of them under ODbL and adds the maker to the credit: Google Open Buildings (offered under CC BY 4.0 or ODbL), Microsoft building footprints (ODbL) and Overture Maps buildings (ODbL). `samples/sample-district.json` is invented by `tools/make-sample.mjs` and holds no OpenStreetMap data.
