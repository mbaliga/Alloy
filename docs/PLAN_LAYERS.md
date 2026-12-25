# Bringing files into Alloy Plan

A site drawing, a surveyor's contours, a soil report or a scan goes on the map from **Layers**. Files are read in the page by [`packages/survey`](../packages/survey/README.md); nothing is uploaded.

## Which files, and why these

Public tenders in Telangana and national guidelines ask for drawings as DXF or DWG, boundaries as KML or shapefile, imagery and height models as GeoTIFF, and lists in Excel, mostly in UTM on WGS 84. None fixes the order of columns in a points file, so Plan works that out and shows it. DWG is closed: Plan says how to get a DXF.

| File | Goes |
| --- | --- |
| DXF, KML, KMZ, shapefile, GeoJSON | On the map as drawn, or coloured by any of its columns |
| CSV, Excel | Each row at its coordinates, coloured by any column |
| GeoTIFF | A photo on the map, or its numbers as colours or as heights |
| PNG, JPEG, WebP, scanned PDF | On the map, by its world file or by matching points |
| Contours, spot heights or a height grid in any of these | To the ground, in place of the free heights where they cover ([notes](PLAN_GROUND.md)) |

## Where a file goes

1. **The file names its grid** (`.prj`, GeoTIFF, KML): that is used.
2. **It gives numbers and no grid:** Plan tries UTM, the Indian state grids and the old Kalianpur grids. Only the ones that put the file on the open map are offered, and the page says which one was taken. The Kalianpur grids carry a warning of about 22 m, the stated accuracy of their shift to WGS 84.
3. **Neither:** the person matches two or three points. Two settle size, turn and spot. From the third on the error is shown, and a point that spoils the match is named. A drawing is never stretched to hide it.

A file whose place is known and is far away says how far, and offers to open the streets there.

## Measured data

- Columns are recognised by their usual names on Indian soil reports (the Soil Health Card fields, bearing capacity, groundwater) and get a proper label and unit. A unit the file does not give is marked as assumed.
- Low, medium and high use the limits of the ICAR Indian Institute of Soil Science. Laboratories differ, so the limits can be changed for each layer.
- **Between samples the value is an estimate and says so.** It is the average of the eight nearest samples, nearer ones counting more. Each sample is also left out in turn and estimated from the rest, which gives the "usually off by". With fewer than six samples, or when that test does no better than the plain average, nothing is coloured between them. Nothing is coloured further from a sample than one and a half times the usual gap.
- On 155 published soil samples from the Meuse flood plain the estimate explained a third to a half of the variation, and Plan filled the map; with the same values shuffled, 40 times for each metal, it never did.

## Data others publish

Plan ships none. SoilGrids 2.0 (CC BY 4.0) may be used with a credit, but one value covers 250 m, its makers advise against local use, and it has no phosphorus or potassium. The Soil Health Card portal, NBSS&LUP and Bhuvan do not allow reuse in a paid product without permission. A person who holds such data can open it; the layer keeps source, date and licence, and the credit shows on the map and on pictures.

## Not yet

Drawn PDFs, LandXML and LAS; layers in 3D; a try with a real survey from an Indian surveyor or laboratory.
