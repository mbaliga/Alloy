# What the driver simulation has been checked against

**In short:** on small test roads the simulated drivers behave as published traffic engineering figures say they should, and on a real street map they agree closely with SUMO, a long-established open traffic simulator, given the same trips. **Nothing here has been checked against counts or speeds measured on a real street.** Until it is, use Plan to compare options, not to predict a queue length on a given road.

**Which kinds of junction have been checked:**

| Kind | Checked? | Against what |
| --- | --- | --- |
| Signals | Yes | FHWA and HCM figures for a queue leaving and for delay, and SUMO at one busy crossroads |
| Give way, one street smaller or of the same kind | Set to the figure | The HCM gap formula, so section 1 no longer tests it from outside. SUMO at one crossing, where Plan is a little hopeful. One side road at a time, drivers who keep lanes |
| Roundabout, one lane round | Yes | The HCM 2010 and HCM 6 entry curves |
| **All give way** | **No** | Nothing. No published figure for it is in this repository, and none was made up. The app says so on the card and in the comparison |
| A divided road crossed at two or four corners | Not on its own | It runs on the same rules as the kinds above. That it does not lock up is tested, how much it carries is not |

## 1. Against published figures

`npm run validate` runs these small made-up roads with three seeds each and fails if a figure leaves its band. The bands are wide because the published figures vary.

<!--table-->
| What | Alloy Plan | Unit | Published | Band | |
| --- | --- | --- | --- | --- | --- |
| Queue leaving a green light, one lane, 50 km/h | 1714 ± 36 | cars/h | 1,500 to 2,000 seen in the field, 1,900 ideal (FHWA Traffic Signal Timing Manual, 3.3) | 1500 to 2000 | in |
| The same, two lanes | 1665 ± 64 | cars/h a lane | as above (as above) | 1500 to 2000 | in |
| Time lost starting up | 0.8 ± 0.7 | s | about 2 (as above) | 0.5 to 3.0 | in |
| Mixed traffic leaving a green light, 7 m wide | 692 ± 83 | PCU/h a metre | 720 (Indo-HCM 2017, base saturation flow) | 540 to 972 | in |
| Mixed traffic leaving a green light, 10.5 m wide | 686 ± 76 | PCU/h a metre | 510 (Indo-HCM 2017, base saturation flow) | 383 to 689 | in |
| Delay at a signal, 200 cars/h | 19 ± 3 | s each | 15 (HCM 2000 control delay formula) | 11 to 23 | in |
| Delay at a signal, 400 cars/h | 22 ± 1 | s each | 19 (HCM 2000 control delay formula) | 13 to 28 | in |
| Delay at a signal, 600 cars/h | 27 ± 5 | s each | 26 (HCM 2000 control delay formula) | 18 to 40 | in |
| Side road joining the near lane, 400 cars/h on the main road | 857 ± 74 | cars/h | 846 from a stop line (HCM gap acceptance formula) | 592 to 1354 | in |
| Side road crossing, 400 cars/h on the main road | 582 ± 216 | cars/h | 541 from a stop line (HCM gap acceptance formula) | 379 to 866 | in |
| Side road joining the near lane, 800 cars/h on the main road | 712 ± 41 | cars/h | 654 from a stop line (HCM gap acceptance formula) | 458 to 1047 | in |
| Side road crossing, 800 cars/h on the main road | 317 ± 141 | cars/h | 320 from a stop line (HCM gap acceptance formula) | 224 to 513 | in |
| The same where both streets are of one kind, joining the near lane, 400 cars/h | 857 ± 74 | cars/h | 846 from a stop line (as above) | 592 to 1354 | in |
| The same where both streets are of one kind, crossing, 400 cars/h | 582 ± 216 | cars/h | 541 from a stop line (as above) | 379 to 866 | in |
| The same where both streets are of one kind, joining the near lane, 800 cars/h | 712 ± 41 | cars/h | 654 from a stop line (as above) | 458 to 1047 | in |
| The same where both streets are of one kind, crossing, 800 cars/h | 317 ± 141 | cars/h | 320 from a stop line (as above) | 224 to 513 | in |
| Turning off the main road across 400 cars/h | 975 ± 7 | cars/h | 1170 (HCM gap acceptance formula) | 760 to 1637 | in |
| Turning off the main road across 800 cars/h | 803 ± 58 | cars/h | 832 (HCM gap acceptance formula) | 541 to 1165 | in |
| Most one open lane carries, 50 km/h | 1692 ± 32 | cars/h | 1,700 (3,200 both ways) (HCM 2000, two-lane roads) | 1450 to 1950 | in |
| Joining a roundabout, 300 cars/h coming round | 939 ± 40 | cars/h | 849 to 1032 (HCM 2010 and HCM 6, one lane) | 595 to 1238 | in |
| Joining a roundabout, 600 cars/h coming round | 663 ± 127 | cars/h | 660 to 797 (HCM 2010 and HCM 6, one lane) | 462 to 957 | in |
| Most a roundabout carries, four equal arms of 1 lane each way | 2207 ± 59 | cars/h | 2450 to 2743 (the same curves) | 1715 to 3291 | in |
| Most a roundabout carries, four equal arms of 2 lanes each way | 2148 ± 54 | cars/h | as above, as Plan draws one lane round (as above) | 1715 to 3291 | in |
<!--end-->

Where the published side comes from:

- **Leaving a queue, start-up time:** [FHWA Traffic Signal Timing Manual, chapter 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm).
- **Mixed traffic:** the base saturation flow of Indo-HCM 2017 (630 PCU an hour a metre below 7 m, 1,140 − 60w from 7 to 10.5 m, 500 above), read from [a set of lecture slides](https://www.slideshare.net/slideshow/248889022), not from the manual.
- **Delay at a signal:** the [HCM 2000 control delay formula](https://archive.nptel.ac.in/content/storage2/courses/105101008/572_Delay_A/point8/point.html).
- **Side roads and turns:** the HCM gap acceptance formula with its base values: 6.2 s and 3.3 s to join, 6.5 s and 4.0 s to cross, 4.1 s and 2.2 s to turn off the main road ([the study behind them](https://nap.nationalacademies.org/read/6340/chapter/8)). **Since 23 Dec 2026 the drivers are set to this formula, so these rows no longer test them from outside.** The SUMO rows below do. The formula describes drivers who keep lanes. How big a gap a rider in Hyderabad takes was looked for in Indo-HCM and not found.
- **Roundabouts:** the entry capacity of one lane into one lane round, 1,130 × e^(−0.001 v) in HCM 2010 and 1,380 × e^(−0.00102 v) in HCM 6, where v is the traffic coming round in cars an hour. For four equal arms with a third of the traffic going each way, v is the same as what one arm puts in, so the most in all is where the curve meets that line. Both curves were recalled, not looked up again. They describe United States drivers, and no Indian figure was looked for.
- **An open lane:** HCM 2000 gives 3,200 cars an hour for both directions of a two-lane road ([FHWA HPMS manual, appendix N](https://www.fhwa.dot.gov/ohim/hpmsmanl/appn3.cfm)). The 1,700 for one direction was recalled.

What to read from it:

- Drivers at **give-way junctions** now carry about what the formula says. Before 23 Dec 2026 they crossed a third bolder. Joining the far lane from a side road is still up to a quarter too generous, and crossing varies a lot from run to run.
- **Where two streets of one kind meet**, one goes first and the other waits, as at a real give-way line. The rows for it come out the same as for a smaller side road, as they should: once one street goes first the two cases are the same. Until 25 Dec 2026 nobody yielded there and drivers went in the order they came, so taking signals away between equal streets read as 20 to 39 % less time. Plan picks the street that goes first by a rule and the user can change it.
- **All give way** is measured and printed by the same command, but there is nothing here to hold it against. With 3,000 cars an hour from four sides about 1,900 get through on one lane each way and about 2,900 on two. Since 25 Dec 2026 every driver stops there first; before that they only slowed down, and an option with it read as 24 % less time on the sample district. Treat what it saves as unknown.
- **Roundabouts** carry a little less than the curves say, about a tenth under the older one. The gap grows with the traffic coming round: at 300 and 600 cars an hour Plan is on the older curve, and near 850 it lets in about a quarter fewer. Until 25 Dec 2026 they locked up at ordinary traffic: with 1,400 cars an hour on four arms of two lanes, one run in two came to a stop. Drivers now look round the ring before they join, wait while it is nearly full or their own way out is blocked, and those already on it keep moving. In the runs behind these rows nobody had to be taken off the road.
- **Plan draws one lane round**, whatever the arms, so wide arms gain nothing. A mapped ring under about 70 m across is also driven as one wide lane, since it is too short to change lanes on. A real roundabout with two lanes round carries more.
- A vehicle that stands still for four minutes with nothing but traffic in its way is taken off the road. The app counts them, says how many in the comparison, and calls an option where they pass 1 % of the trips locked up.
- Simulated drivers **start off a little too briskly** at a green light: under a second is lost, where about two is usual.
- **Wide roads with mixed traffic are too generous**: 10.5 m carries about a third more than Indo-HCM gives, just under the top of its band (689). Over twelve seeds it is 683 ± 20.
- **Two-wheelers stop at the line.** Until 25 Dec 2026 a two-wheeler could roll through a red light or a give-way line, because it stopped with its front wheel over it. Setting that right changed only the two mixed traffic rows, by less than they vary from run to run (673 ± 19 before, 683 ± 20 after, 10.5 m, twelve seeds).

## 2. Against SUMO

`validation/sumo/export.mjs` writes Plan's network, trips, routes and signal times out for [SUMO](https://eclipse.dev/sumo/) 1.29, and `compare.py` runs it and compares. Both sides get the same trips on the same routes, so this tests how the drivers move, not how many there are or where they go. SUMO's own default drivers are used. GEH is the usual measure of how far two flows differ. Traffic models are commonly accepted when it is under 5 on 85 % of links.

Central Helsinki, about 300 links that carry traffic, OpenStreetMap streets, lane-keeping traffic. Three seeds unless noted, each measured over 15 to 30 minutes after a warm-up. Plan first, SUMO second. Made before the changes of 25 Dec 2026 to roundabouts, to how trips are balanced to which junction a signal on the map belongs to, to who goes first between equal streets and to crossings of divided roads, and before the traffic guessed for primary roads was raised on 1 Jan 2027, and not made again since.

| Traffic | Trips finished an hour | Seconds a trip | Average km/h | Links with GEH under 5 |
| --- | --- | --- | --- | --- |
| Light (0.4) | 624 / 620, 640 / 620, 604 / 596 | 236 / 250, 234 / 248, 227 / 235 | about 21.4 / 20.5 | 99 to 100 % |
| Normal (0.8) | 1,252 / 1,268, 1,296 / 1,276, 1,384 / 1,384 | 227 / 234, 249 / 257, 240 / 246 | 21.2 / 20.2, 20.6 / 19.7, 20.5 / 19.6 | 99 to 100 % |
| Busy (1.3) | 1,976 / 1,900, 2,068 / 2,040, 2,068 / 2,040 | 258 / 260, 258 / 269, 264 / 275 | 18.9 / 17.6, 19.5 / 18.3, 17.8 / 16.8 | 93 to 96 % |
| Near full (1.8) | 2,360 / 2,076, 2,344 / 2,128, 2,252 / 2,068 | 282 / 276, 300 / 317, 306 / 298 | 15.2 / 12.1, 14.1 / 12.0, 12.6 / 10.6 | 89 to 92 % |
| Over full (2.4), two seeds | 2,324 / 2,220, 1,708 / 1,876 | 312 / 324, 296 / 295 | 10.6 / 8.8, 9.5 / 8.0 | **73 to 81 %** |
| Jammed (3.0), two seeds | 1,740 / 1,812, 1,416 / 1,548 | 347 / 329, 325 / 293 | 7.1 / 6.9, 7.1 / 6.3 | **62 to 63 %** |

Single junctions, three seeds:

| | Trips finished an hour | Seconds a trip |
| --- | --- | --- |
| Busy crossroads with signals | 2,234 / 2,396, 2,474 / 2,416, 2,514 / 2,412 | 299 / 213, 256 / 241, 202 / 221 |
| Busy crossing, give way | 1,234 / 1,202, 1,234 / 1,234, 1,192 / 1,186 | 109 / 140, 113 / 122, 95 / 99 |

What to read from it:

- Up to busy streets the two agree closely.
- **Once streets are full they part**, and neither can be called right. The app says so when an option leaves many trips unfinished.
- **At a busy give-way crossing Plan is still a little hopeful**: trips take 4 to 22 % less time than in SUMO. Before the change of 23 Dec 2026 it was 13 to 34 %. The price is that streets already jammed now agree a little less well than before (62 to 63 % of links, from 67 to 70 %).
- One of the three runs of the busy signal crossroads is 40 % slower than SUMO. That junction sits right at its capacity, where a small difference in how a queue starts decides whether it clears.
- Mixed, lane-free traffic was not compared with SUMO. It has only the two Indo-HCM rows above behind it.

The Helsinki extract is OpenStreetMap data (© OpenStreetMap contributors, ODbL) from the test files of the `pyrosm` Python package. It is not in this repository.

## 3. Tuning to a count

Plan can be tuned to a count made at one junction. `node validation/recover.mjs` tests the method on a made-up truth: other traffic at every way in, another mix of vehicles, drivers who follow 15 % closer. That truth is simulated and "counted" for half an hour. Tuning gets the count and nothing else. It is never given the queues to fit, so they are the test.

| Junction | Turns that fit before | after | Pace found (true: 0.85) | Queues, m: true / tuned |
| --- | --- | --- | --- | --- |
| Sample: Old Mill Road / Station Road | 92 % | 100 % | 0.93 | 35 / 21, 38 / 22, 19 / 20, 35 / 35 |
| Sample: Stadium Road / Temple Street | 75 % | 100 % | 0.87 | 48 / 51, 29 / 26, 28 / 35, 33 / 43 |
| Sample: Stadium Road / Station Road | 83 % | 75 % | 0.99 | 38 / 47, 43 / 44, 14 / 27, 36 / 56 |
| Helsinki: Bulevardi / Annankatu | 100 % | 100 % | 0.93 | 2 / 1, 5 / 6, 13 / 13, 1 / 3 |
| Helsinki: Uudenmaankatu / Yrjönkatu | 89 % | 100 % | 0.89 | 0 / 1, 0 / 0, 5 / 3, 0 / 0 |
| Helsinki: Fabianinkatu / Eteläesplanadi | 100 % | 100 % | 0.89 | 1 / 2, 3 / 1, 4 / 4 |
| Helsinki: Unioninkatu / Eteläinen Makasiinikatu | 100 % | 100 % | 0.91 | 0 / 1, 7 / 7, 1 / 2 |

A turn fits when GEH is under 5. Turns are fitted, so a high share there is expected. The Helsinki rows were made on 23 Dec 2026, when traffic came only from the edges. The sample rows were made again on 25 Dec 2026, with trips from the buildings and with trips balanced to what goes out as well as to what comes in: its streets are about three times as busy. They were made twice more the same day, and again on 1 Jan 2027, when the traffic guessed for a primary road went up from 150 to 450 vehicles an hour each way (it was less than a secondary road got). Stadium Road is one. The rows above are the last ones. **Where the two busiest roads cross, only 75 % of the turns fit after tuning**, under the 85 % mark, so the app would call that a guess. Eight of twelve queues come out within 10 m, the worst is 20 m too long. How closely drivers follow is found as 0.87 to 0.99 where the truth is 0.85. In the run before that all three junctions fitted, the worst queue was 16 m off and the pace was 0.73 to 1.06. One good fit on a busy street is not proof. **The truth here came from the same drivers, so this shows that the method works, not that the drivers are like real ones.** On quiet junctions the turns fit before any tuning, so choose a busy one. Following distance is found much less well than the rest, so do not read it as a fact about the drivers. With counts at several junctions Plan tunes to all of them together. That is tested to fit, but not in this table. A count that does not fit within the streets as mapped shows up as turns that miss, in the app too.

## 4. Not checked

- Any street with real counts, speeds or queue lengths. **This is the check that matters most**: one junction, one peak hour of counts by turn, and the signal times. The [counting sheet](../docs/counting-sheet.html) says how.
- How many trips there are and where they go. Traffic at the edges is a guess from the kind of road until a count is typed in. Trips from homes and jobs use one rate each, and who lives and works in existing buildings is a guess from their size, floors and use. **Speeds are likely too high**: on 2.25 km² of Tolichowki in Hyderabad the drivers averaged about 30 km/h before the guess for primary roads was raised on 1 Jan 2027, against [15 km/h in the city's evening rush](https://www.tomtom.com/traffic-index/city/hyderabad).
- **Junctions where all give way**, at any size. See the table at the top.
- How many a divided crossing lets through at give way. Where a bus has no room to wait between the two sides, about 12 m, Plan has drivers cross both at once; where it has, they wait in between.
- Buses with timetables, people walking across the road, on-street parking, and how people change to walking or transit when driving gets slow.
