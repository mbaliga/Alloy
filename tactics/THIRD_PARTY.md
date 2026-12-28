# Third-party components and data

Alloy Tactics itself is under the [Alloy Paid Commercial Licence](LICENSE). It includes these, which keep their own licences.

| Component | Licence | How it is used |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | MIT | 3D drawing; bundled into the page, with its licence text |
| [Lucide](https://github.com/lucide-icons/lucide) | ISC | Some of the tool icons |
| `packages/site` | [Alloy Paid Commercial Licence](../packages/site/LICENSE) | Map grid arithmetic; own code |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |

## Data, in area files made with `tools/`

No area file is in this repository. The page lists these credits under "sources".

| Source | Terms | What |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) through [Overture Maps](https://docs.overturemaps.org/attribution/), with buildings from Google Open Buildings (CC BY 4.0) and Microsoft | ODbL 1.0 | Streets, buildings, water, names |
| [Copernicus DEM GLO-30](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) | Free, worldwide, may be adapted. Notice below | Heights |
| [ESA WorldCover 2021](https://esa-worldcover.org) | CC BY 4.0 | Trees, fields, built-up land |
| [Copernicus Sentinel-2](https://sentinels.copernicus.eu) | Free and open, credit asked | Satellite picture |

*Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.*

## Methods

Own code from published descriptions: Dijkstra (1959), A* (Hart, Nilsson and Raphael 1968), contraction hierarchies (Geisberger and others 2008), Theta* (Nash and others 2007), Tobler's hiking function (1993), Naismith's rule (1892) with Langmuir's corrections, and Pandolf, Givoni and Goldman (1977).
