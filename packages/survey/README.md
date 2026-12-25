# Survey files

Reads the drawings, surveys and measured data people bring to an Alloy app, in the page, with no library and no server. Used by Alloy Plan; Alloy Build reads DXF through it.

`openFiles([{ name, bytes }])` finds out what a file is from its contents and returns plain records (see the top of [`src/open.js`](src/open.js)). A file it cannot open is a `FileError` whose message is a sentence for the person.

| File | Reads |
| --- | --- |
| `src/dxf.js` | ASCII DXF: lines, polylines, arcs, splines, blocks, points and texts, with heights |
| `src/kml.js`, `src/zip.js` | KML and KMZ, with the pictures laid on the ground in them |
| `src/shp.js` | Shapefiles, as a ZIP or as their parts picked together |
| `src/geojson.js` | GeoJSON, also one feature to a line |
| `src/table.js`, `src/xlsx.js` | CSV and text in any separator, Excel; finds the columns that say where |
| `src/tiff.js` | GeoTIFF: photos and grids of numbers, over `packages/site/src/tiff.js` |
| `src/picture.js` | PNG, JPEG, WebP, GIF, BMP with a world file, and scanned PDF pages |
| `src/crs.js` | Map grids: UTM, the Indian state grids (EPSG 7755 to 7787), the old Kalianpur 1975 grids, web maps, and the common ones in a `.prj` |
| `src/place.js` | Puts a drawing on the map from matched points, with the scale and the error |
| `src/fields.js` | What a column measures: the Soil Health Card fields, their units, and the ICAR limits for low, medium and high |
| `src/estimate.js` | The value between samples, how far off it usually is, and when not to estimate at all |

What it does not open, and says so: DWG, drawn (not scanned) PDF, LAS, LandXML, IFC, GeoPackage, `.xls`.

Every file is untrusted. Sizes, counts and unpacked lengths have limits (`LIMIT` in [`src/err.js`](src/err.js)), nothing in a file is run, and no address in a file is fetched.

## Tests

`node --test packages/survey/test/*.test.mjs`. The grids are compared with PROJ 9 (`test/files/proj.json`) and agree to a millimetre. The test files are written by [`tools/make-files.py`](tools/make-files.py) with the programs most such files come from (GDAL, pyshp, openpyxl, ezdxf). All their contents are invented except `dem.tif`, a corner of the Copernicus height model (see `plan/THIRD_PARTY.md`). No one's survey is in this repository.
