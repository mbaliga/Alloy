# What the driver simulation has been checked against

**In short:** on small test roads the simulated drivers behave as published traffic engineering figures say they should, and on a real street map they agree closely with SUMO, a long-established open traffic simulator, given the same trips. **Nothing here has been checked against counts or speeds measured on a real street.** Until it is, use Plan to compare options, not to predict a queue length on a given road.

## 1. Against published figures

`npm run validate` runs these small made-up roads with three seeds each and fails if a figure leaves its band. The bands are wide because the published figures vary.

<!--table-->
| What | Alloy Plan | Unit | Published | Band | |
| --- | --- | --- | --- | --- | --- |
| Queue leaving a green light, one lane, 50 km/h | 1714 ± 36 | cars/h | 1,500 to 2,000 seen in the field, 1,900 ideal (FHWA Traffic Signal Timing Manual, 3.3) | 1500 to 2000 | in |
| The same, two lanes | 1665 ± 64 | cars/h a lane | as above (as above) | 1500 to 2000 | in |
| Time lost starting up | 0.8 ± 0.7 | s | about 2 (as above) | 0.5 to 3.0 | in |
| Mixed traffic leaving a green light, 7 m wide | 693 ± 81 | PCU/h a metre | 720 (Indo-HCM 2017, base saturation flow) | 540 to 972 | in |
| Mixed traffic leaving a green light, 10.5 m wide | 672 ± 102 | PCU/h a metre | 510 (Indo-HCM 2017, base saturation flow) | 383 to 689 | in |
| Delay at a signal, 200 cars/h | 19 ± 3 | s each | 15 (HCM 2000 control delay formula) | 11 to 23 | in |
| Delay at a signal, 400 cars/h | 22 ± 1 | s each | 19 (HCM 2000 control delay formula) | 13 to 28 | in |
| Delay at a signal, 600 cars/h | 27 ± 5 | s each | 26 (HCM 2000 control delay formula) | 18 to 40 | in |
| Side road joining the near lane, 400 cars/h on the main road | 857 ± 74 | cars/h | 846 from a stop line (HCM gap acceptance formula) | 592 to 1354 | in |
| Side road crossing, 400 cars/h on the main road | 582 ± 216 | cars/h | 541 from a stop line (HCM gap acceptance formula) | 379 to 866 | in |
| Side road joining the near lane, 800 cars/h on the main road | 712 ± 41 | cars/h | 654 from a stop line (HCM gap acceptance formula) | 458 to 1047 | in |
| Side road crossing, 800 cars/h on the main road | 317 ± 141 | cars/h | 320 from a stop line (HCM gap acceptance formula) | 224 to 513 | in |
| Turning off the main road across 400 cars/h | 975 ± 7 | cars/h | 1170 (HCM gap acceptance formula) | 760 to 1637 | in |
| Turning off the main road across 800 cars/h | 803 ± 58 | cars/h | 832 (HCM gap acceptance formula) | 541 to 1165 | in |
| Most one open lane carries, 50 km/h | 1692 ± 32 | cars/h | 1,700 (3,200 both ways) (HCM 2000, two-lane roads) | 1450 to 1950 | in |
<!--end-->

Where the published side comes from:

- **Leaving a queue, start-up time:** [FHWA Traffic Signal Timing Manual, chapter 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm).
- **Mixed traffic:** the base saturation flow of Indo-HCM 2017 (630 PCU an hour a metre below 7 m, 1,140 − 60w from 7 to 10.5 m, 500 above), read from [a set of lecture slides](https://www.slideshare.net/slideshow/248889022), not from the manual.
- **Delay at a signal:** the [HCM 2000 control delay formula](https://archive.nptel.ac.in/content/storage2/courses/105101008/572_Delay_A/point8/point.html).
- **Side roads:** the HCM gap acceptance formula with its usual base values (6.2 s and 3.3 s to join, 6.5 s and 4.0 s to cross). These four numbers were recalled, not looked up again.
- **An open lane:** HCM 2000 gives 3,200 cars an hour for both directions of a two-lane road ([FHWA HPMS manual, appendix N](https://www.fhwa.dot.gov/ohim/hpmsmanl/appn3.cfm)). The 1,700 for one direction was recalled.

What to read from it:

- Drivers on a **side road are bolder than the formula**, by about a third when crossing. The formula is for a stop line, Plan's drivers only give way, so some of that is right. How much is not known.
- Simulated drivers **start off a little too briskly** at a green light: under a second is lost, where about two is usual.
- **Wide roads with mixed traffic are too generous**: 10.5 m carries about 30 % more than Indo-HCM gives.

## 2. Against SUMO

`validation/sumo/export.mjs` writes Plan's network, trips, routes and signal times out for [SUMO](https://eclipse.dev/sumo/) 1.29, and `compare.py` runs it and compares. Both sides get the same trips on the same routes, so this tests how the drivers move, not how many there are or where they go. SUMO's own default drivers are used. GEH is the usual measure of how far two flows differ. Traffic models are commonly accepted when it is under 5 on 85 % of links.

Central Helsinki, about 300 links that carry traffic, OpenStreetMap streets, lane-keeping traffic. Three seeds unless noted, each measured over 15 to 30 minutes after a warm-up. Plan first, SUMO second.

| Traffic | Trips finished an hour | Seconds a trip | Average km/h | Links with GEH under 5 |
| --- | --- | --- | --- | --- |
| Light (0.4) | 669 / 675, 744 / 735, 711 / 711 | 238 / 249, 237 / 248, 233 / 239 | about 21.4 / 20.6 | 99 to 100 % |
| Normal (0.8) | 1,248 / 1,268, 1,300 / 1,276, 1,384 / 1,384 | 226 / 234, 249 / 257, 239 / 246 | 21.2 / 20.2, 20.6 / 19.7, 20.5 / 19.6 | 99 to 100 % |
| Busy (1.3) | 1,988 / 1,900, 2,064 / 2,040, 2,072 / 2,040 | 256 / 260, 257 / 269, 263 / 275 | 19.1 / 17.6, 19.6 / 18.3, 17.8 / 16.8 | 94 to 98 % |
| Near full (1.8), two seeds | 2,296 / 2,076, 2,328 / 2,128 | not kept | 15.0 / 12.1, 14.1 / 12.0 | 89 to 91 % |
| Over full (2.4), two seeds | 2,336 / 2,220, 1,760 / 1,876 | 319 / 324, 319 / 295 | 10.2 / 8.8, 9.4 / 8.0 | **79 to 83 %** |
| Jammed (3.0), two seeds | 1,948 / 1,812, 1,504 / 1,548 | 363 / 329, 346 / 293 | 7.9 / 6.9, 7.2 / 6.3 | **67 to 70 %** |

Single junctions, three seeds:

| | Trips finished an hour | Seconds a trip |
| --- | --- | --- |
| Busy crossroads with signals | 2,422 / 2,396, 2,472 / 2,416, 2,564 / 2,412 | 242 / 213, 245 / 241, 194 / 221 |
| Busy crossing, give way | 1,246 / 1,202, 1,242 / 1,234, 1,196 / 1,186 | **93 / 140, 94 / 122, 86 / 99** |

What to read from it:

- Up to busy streets the two agree closely.
- **Once streets are full they part**, and neither can be called right. The app says so when an option leaves many trips unfinished.
- **At a busy give-way crossing Plan is the more hopeful one**: its drivers lose 15 to 35 % less time. A plan that rests on such a junction needs a second look.
- Mixed, lane-free traffic was not compared with SUMO. It has only the two Indo-HCM rows above behind it.

The Helsinki extract is OpenStreetMap data (© OpenStreetMap contributors, ODbL) from the test files of the `pyrosm` Python package. It is not in this repository.

## 3. Not checked

- Any street with real counts, speeds or queue lengths. **This is the check that matters most**: one junction, one peak hour of counts by turn, and the signal times.
- How many trips there are and where they go. Traffic at the edges is a guess from the kind of road until a count is typed in. Trips from homes and jobs use one rate each.
- Buses with timetables, people walking across the road, on-street parking, and how people change to walking or transit when driving gets slow.
