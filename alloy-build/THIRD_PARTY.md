# Third-party components

Alloy Build is covered by the [Alloy Paid Commercial Licence](LICENSE). It bundles these components, which keep their own licences:

| Component | Licence | How it is used |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | MIT | 3D view; bundled into `app.js` |
| [Manifold](https://github.com/elalish/manifold) (`manifold-3d`) | Apache-2.0 | Mesh boolean kernel (WASM); bundled into `app.js` |
| [d3-delaunay](https://github.com/d3/d3-delaunay) | ISC | Reached through the shared packages; bundled into `app.js` |
| `packages/core`, `packages/kernel` | [Alloy Paid Commercial Licence](../LICENSE) | The shared document tools, model connection and modelling features; bundled into `app.js` |
| Star list of [d3-celestial](https://github.com/ofrohn/d3-celestial), Copyright (c) 2015 Olaf Frohn | BSD-3-Clause | 5,044 stars in `packages/sky`; bundled into `app.js`. Full notice in [packages/sky/THIRD_PARTY.md](../packages/sky/THIRD_PARTY.md) |
| Alloy mark (`brand/`), icons (`src/icons.js`) | Same as this repository, own work | Logo, favicon and tool icons |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |

Ground heights round a site without a survey come from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles) on AWS when the person switches them on (over India: SRTM, public domain, courtesy of the U.S. Geological Survey), or from heights packed into the page. Sources, credits and terms are the ones in [`plan/THIRD_PARTY.md`](../plan/THIRD_PARTY.md). They are shown, not used for the building.

The night sky follows published papers, named in [docs/ALLOY_SKY.md](../docs/ALLOY_SKY.md). The sun position follows the equations of the NOAA solar calculator; the test checks it against the worked example in Reda and Andreas (NREL, 2004). The IFC, DXF and PDF writers are own work, written from the published formats.
