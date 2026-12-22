# Third-party components

The licence of Alloy Build itself is not yet decided (see the [README](README.md)). It bundles these components, which keep their own licences:

| Component | Licence | How it is used |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | MIT | 3D view; bundled into `app.js` |
| [Manifold](https://github.com/elalish/manifold) (`manifold-3d`) | Apache-2.0 | Mesh boolean kernel (WASM); bundled into `app.js` |
| [d3-delaunay](https://github.com/d3/d3-delaunay) | ISC | Reached through the shared packages; bundled into `app.js` |
| `packages/core`, `packages/kernel` | [Alloy Paid Commercial Licence](../LICENSE) | The shared document tools, model connection and modelling features; bundled into `app.js` |
| Alloy mark (`brand/`), icons (`src/icons.js`) | Same as this repository, own work | Logo, favicon and tool icons |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |

The sun position follows the equations of the NOAA solar calculator; the test checks it against the worked example in Reda and Andreas (NREL, 2004). The IFC, DXF and PDF writers are own work, written from the published formats.
