# The ground in Alloy Plan and Alloy Build

Two switches in both apps, alone or together: **Contours** (lines of equal height) and **Heights** (the ground shaded from low to high). On the map and in 3D.

## Where heights come from

| Source | One height every | Nine in ten within | Closest line it supports | Reached |
| --- | --- | --- | --- | --- |
| A survey the person adds | as measured | 5 cm (grade A), 20 cm (B, laser or drone), or what its report says | 10 cm, 50 cm | From a file |
| Copernicus GLO-30, 2011 to 2015 | 30 m | 4 m, and 2 m between places near each other | 5 m | Through a server of your own, or packed into an area file |
| SRTM, February 2000, in the Terrain Tiles | 30 m | about 9 m, and 5 m between places near each other | 10 m | Directly from any page |

- Copernicus figures are the ones its maker states. The SRTM figure between nearby places is from the 2.7 m root mean square error found for its reworked edition in built-up areas (Scientific Data 2024, s41597-024-03091-9, nine test areas), times 1.645. The 9 m is a careful reading of its mission figures.
- **Both see roofs and trees**, so built-up streets read a little high. FABDEM takes them out, but its free edition is not for commercial use as far as we know; ask Fathom for terms and a price before relying on it.
- At Tolichowki, Hyderabad, the two sources read here agree within 2.4 m (one standard deviation) and 0.3 m on average.

## A survey file

- **Points** as text or CSV, one on a line. With a heading, columns go by it: Easting, Northing and Elevation, or Latitude, Longitude and Height, in any order, beside any others. Without one they are read as x, y, height, and a first column that only numbers the points is left out, also when the numbers have gaps. Commas, semicolons, tabs, decimal commas and quoted numbers with thousands in them all work. A heading such as `Elevation (ft)` says the unit: feet, centimetres and millimetres are turned into metres, and the card says so. -999, -9999 and the other usual marks for no height are left out.
- **Where the points are** is worked out from the numbers: metres from the middle of the map, latitude and longitude, or UTM on WGS 84 in the zone of the map or the one beside it. Another map grid is refused, with the zone it should be saved in.
- **Nothing goes in unseen.** Plan first shows how many heights it read, their range, the ground they cover and how it read them, and warns when they lie outside the map or stand more than 12 m off the free heights. It fetches those for the check when they are not there yet, and says so when they do not arrive.

## Rules

- **No line closer than the heights support without saying so.** A step is supported when nine in ten heights lie within half of it. The automatic step never goes below that. The person may choose a closer one: those lines are dashed and the card says why.
- **A reading is as fine as it is true:** whole metres from satellites, centimetres from a survey, always with "give or take".
- **A slope smaller than the heights can tell apart is said to be so.**
- **A better grade wins** where surveys overlap, then the newer one. Free heights are bent to meet a survey at its edge, over 90 m, so there is no cliff that is not there. A survey with its own zero is moved as one piece onto the free heights, and both numbers are shown.
- **Hollows** (lower ground inside a closed line) carry short strokes pointing down into them.
- The colour scale gets lighter all the way up, for every kind of colour blindness; a test holds it to that.
- In 3D the ground is true to scale, never stretched. Streets, plots, buildings and vehicles stand on it. The light on the slopes is raised so that a gentle city still shows its shape.

## In Build

- With a survey, the lines and the shading are the survey's own. The site plan always draws its contours, as before.
- Without one, the switches show the **surroundings**: free heights 150 m each way, drawn level under the building. They never move a floor, a plinth, a drawing or a figure, because 30 m heights cannot say how one plot slopes.
- `alloy-build/src/relief.js` gives its two switches as `switches`; they stand on the canvas and in the **View** list (`src/viewlist.js`).

## For rain

`ground.rough` is the untouched grid (`nx`, `ny`, `dx`, `z`, row 0 in the south), the shape the rain trial takes. `hollows(grid)` gives the depth at which each cell would hold water with no drain. Neither is shown as a result: 30 m heights are too coarse to say which street floods.

## Open choices

1. **Copernicus for everyone.** A page cannot read the public store directly. `plan/tools/heights-worker.js` passes it on. On Cloudflare's free plan that is 100,000 requests a day (an area takes about 4), or 5 USD a month for more. Or keep a copy of India's files, about 15 to 20 GB, in our own storage, at well under a dollar a month. Until then Plan uses the Terrain Tiles, which are coarser in truth though not in spacing.
2. **Bare ground.** Buying heights without roofs and trees, or finer ones, is worth asking about when rain starts.
