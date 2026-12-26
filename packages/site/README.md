# @alloy/site

One site for Alloy Plan and Alloy Build: where it is on the map, the ground, the plot and its limits, the neighbours, and what meets it at the plot line. Plain modules, no library, no network. Licensed under the [Alloy Paid Commercial Licence](LICENSE).

**The plot line is the border.** Plan owns what is outside, Build what is inside. Each works without the other.

| File | What it holds |
| --- | --- |
| `src/map.js` | WGS 84 / UTM grids (EPSG 326zz and 327zz), there and back, and a sheet turned from map north |
| `src/terrain.js` | A surface from survey points and breaklines: heights, slope, contours, cut and fill |
| `src/ground.js` | A grid of heights: contours, hollows, a survey laid into free heights, a grid as text for a file |
| `src/relief.js` | How height looks in every app: one scale that reads without its colours, the light on slopes, numbers on lines |
| `src/tiff.js` | A small GeoTIFF reader that fetches only the pieces it needs |
| `net/heights.js` | The only file that uses the network, and only when an app calls it: free heights for a place |
| `src/site.js` | The format, its checks, setbacks, the use of a plot against its limits, and the two messages |

## The format, version 1

Metres on the sheet, x right and y up the page. Heights are metres above the sheet's 0.

| Field | What it is |
| --- | --- |
| `frame` | `{ epsg, e, n, north, height, datum }`: the map position of 0,0, where map north lies (degrees clockwise from up the page), and the height that 0 stands for |
| `terrain[]` | `{ id, grade, source, date, licence, vertical, points: [[x, y, z]], breaks: [[[x, y, z]]], edge }` |
| `plot` | `{ id, outline, source, limits: { setbacks, height, coverage, far, rules } }`. Setback i is for the side from corner i to the next |
| `neighbours[]` | `{ id, outline, base, height, source }`. They shade and are drawn. They are never counted |
| `links[]` | `{ id, kind, at, level, size, capacity, pressure }` where a road, main, sewer or drain meets the plot |
| `water` | `{ groundwater, flood, soakage, storm: { name, minutes, depth: [mm per step] } }` |

- **Where a number comes from.** `{ value, low, high, basis, source, date }`, with basis measured, computed, published or assumed. A bare number is read as assumed.
- **Grades of ground.** A is a site survey, B laser or drone, C satellite. `groundFor(site, use)` refuses a floor level or a drain on anything but A.
- **Two messages.** `plotBrief(site)` is what Plan sends. `readAnswer(answer)` checks what Build sends back, with the flow at the plot line over time.

## Checked

The grid against the meridian arc added up step by step, the surface against planes, a cone and wedges worked by hand, 20 sets of 40 random breaklines. Not checked: a real survey file, and grids other than UTM, which are kept but not calculated.
