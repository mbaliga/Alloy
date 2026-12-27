# Alloy Tactics: product plan

A sand model on the screen. Armies plan on a tray of sand shaped like the ground, because people around it all see the same thing. Tactics is that tray, made from real heights, streets and buildings, with a clock. A spin-off from [Alloy Plan](ALLOY_PLAN.md) for India's armed forces, asked for by Madhav on 27 Dec 2026. Code: [`tactics/`](../tactics).

## The bet

Planning tools for forces are hard to read and need specialists. Games and films show the same ground so that anyone gets it in a second. **Tactics gives real ground that clarity, and never hides how sure it is.**

1. **Read at a glance.** One model, four looks, easy on the eyes for hours.
2. **More than one answer.** Several ways to search for a route and several ways to time it, side by side, so that a plan rests on a spread and not on one number.
3. **Two places, one clock.** Parties in different places move on the same time line.
4. **Nothing leaves the room.** The app and its ground are one file that asks no server for anything.

## What it does not do

It is for maps, ground, movement and working together: relief work, exercises, supply, getting people somewhere. **No weapons, ranges, effects, targets, strike planning, lines of fire or ways to stay hidden.** The exercise it opens with is invented: walkers snowed in above a lake in Ladakh.

What can be seen from a point is left out too, although it helps with radio, because it serves other uses as well. That is a decision to take on purpose, not by drift.

## First version

| Asked for | In it |
| --- | --- |
| 3D buildings and ground | 17 by 19 km at the western end of Pangong Tso in Ladakh, which it opens on; 6 by 4 km of Hyderabad with 29,000 buildings; 18 by 15 km round Panchgani and Wai |
| Light, dark, voxels | Light paper map; one solid colour with contour lines, in four colours; blocks in three sizes. Satellite picture as a fourth |
| Building markers | Nine kinds, on a building or on the ground. The building takes the mark's colour |
| Game-like movement | The ground rises, a new look sweeps across, a search spreads, a route draws itself, marks drop, columns move, short blips. All of it stops for people who ask their device for less motion |
| Same place in four views | Four looks, the last from above, or one look from four sides |
| Two places at once | Side by side, each with its own look, on one clock |
| All map layers | Fifteen: contours, shading, height tint, steep slopes, satellite, kilometre grid, main roads, small roads, paths, railways, water, buildings, ground cover, names, hospitals and schools |
| Ways to find a route | Six, below. "Race them" runs four at once |
| Ways to estimate time | Seven: three for vehicles, four on foot |

Also: how far one can get in a given time, closing a road, other ways round, arriving together, marked calls on the clock, military grid references, undo, plan file.

### Ways to find a route

| Name in the app | Method | Good at |
| --- | --- | --- |
| Even spread | Dijkstra, 1959 | Always the best route. Also gives times to everywhere |
| Aimed | A*, 1968 | The same route, usually with less looking |
| From both ends | Two-way Dijkstra | The same route, when both ends are far from the edge |
| Shortcuts | Contraction hierarchies, 2008 | The same route almost at once, after studying the roads. A closed road means studying again |
| Any angle | Theta*, 2007 | Open ground: a line a person would walk. Close to best, not guaranteed |
| Straight at it | Greedy search | Shown for contrast: fast and often wrong |

The first four give the same cost in every test. Madhav saw a video about these and did not name it, so this list is a guess at what it showed.

### Ways to estimate time

| Name in the app | From | Checked |
| --- | --- | --- |
| By road type | Alloy's own speeds for each kind of road | No |
| By bends and hills | Sideways pull in a bend (1.5 m/s²), and what the engine can lift | Against the formula only |
| As a column | The one above at nine tenths, plus the time for the rest to pass | Against the formula only |
| By slope | Tobler, 1993 | Published values |
| By climb | Naismith, 1892, with Langmuir | Published values |
| With a load | Pandolf, Givoni and Goldman, 1977 | The formula holds. Downhill counts as level |
| Steady pace | 4 km/h | |

How much trees, scrub or fields slow a walker is Alloy's own working value. 
**Thin air.** Walking times slow with height, for people who are used to it: `99.9 − 1.90 h − 1.12 h²` per cent of the strength at sea level, `h` in kilometres ([Bassett and others 1999](https://pubmed.ncbi.nlm.nih.gov/10589872/), [the formula as given here](https://www.trainingpeaks.com/blog/the-effect-of-racing-at-altitude/)). It gives 71 % at 4,300 m. Twelve Indian soldiers measured at Tangtse, 4,300 m, a valley away from the lake, had 70.8 % ([Chatterjee and others 2017](https://doi.org/10.1186/s40779-017-0113-x)). The formula comes from trained athletes and was read at second hand. That strength lost is pace lost, one for one, is Alloy's own simplification; with a load, the effort is lowered and the speed worked out from it. Newcomers, cold, wind and rests are not counted, and nor is the power engines lose. A steady pace ignores height, and says so.

**No time has been checked against a real march or a real drive.** That is the first thing a serious user will ask for.

## The law on maps of India

A reading of published rules, not legal advice.

- **India's outline.** Publishing a map of India that does not match the Survey of India's is an offence, with up to six months in prison, a fine or both ([Criminal Law Amendment Act 1961, section 2](https://www.mahapolice.gov.in/uploads/acts_rules/TheCriminalLawAmendmentAct,1961.pdf)). The Survey's own boundary files are [the standard to use](https://dst.gov.in/sites/default/files/Final%20Approved%20Guidelines%20on%20Geospatial%20Data.pdf). **Tactics draws no boundary at all**, and says nothing about where one runs. A box that a border or a disputed line crosses is refused. Pangong's is 16.5 km from the nearest such line on the open map. Plan's code draws only ward boundaries. OpenStreetMap draws India's outline differently, so any country map added later must use the Survey's file.
- **Military places.** India's [list of negative attributes](https://dst.gov.in/sites/default/files/Final%20List%20of%20Negative%20Attributes.pdf) (items 29 to 51) forbids naming military installations on a map or attaching any detail to their shape. OpenStreetMap does hold such places. `tools/make-area.py` refuses a box that touches land marked as military, and drops names that sound military. It did refuse the first box for Hyderabad, which was then moved. **Plan and Build do not filter this yet.**
- **Near a border.** The [2021 guidelines](https://dst.gov.in/sites/default/files/Final%20Approved%20Guidelines%20on%20Geospatial%20Data.pdf) say there is no list of forbidden areas, and set no wider rule for border country. The list of attributes does: items 47 to 51 add water works, bridges, roads and tracks of the forces **within 25 km of the International Boundary, the Line of Control or the Line of Actual Control**. Pangong is inside that. The open map does not say which roads or huts belong to the forces, so `make-area.py` there keeps only named roads, and lanes and buildings within 500 m of a named village. It drops service roads, bridges, tunnels, canals and the names of small roads. Two roads that run on towards the line are left out by name. In all, 77 stretches of road and 590 buildings were left out. The satellite picture is the public one and is not altered.
- **Frontier areas can be notified.** Under section 3 of the same 1961 act the Government can name an area next to the frontier, where harmful reports are an offence and entry needs a permit. Whether one covers Pangong was not checked. It matters to anyone who takes this there, not to a map with an invented rescue on it.
- **Names.** Place names are the open map's, in Latin letters, and "Ladakh" is the union territory. They have not been checked against Survey of India sheets.
- **What a user marks is another matter.** A plan with real posts in it is exactly what the list covers. It must stay on the owner's machines. Tactics keeps it in the browser and sends it nowhere.
- **Fine detail.** Data better than 1 m across or 3 m in height may be made and held only by Indian entities and only on machines in India. Today's heights and pictures are far coarser. A client's own survey may not be.

## What a defence buyer would need

| Need | Now | Next |
| --- | --- | --- |
| Works with no network | Yes, one file | Ground packs of any size, on a disk |
| Runs on their machines | Any modern browser with 3D graphics | Installer, signed builds |
| Their own maps | No | Survey of India sheets and boundaries, their heights and pictures |
| Sharing inside a closed network | Copy and paste of a plan | A small server they run, with roles and a record of who changed what |
| Proof of security | None | An outside audit, a list of every component, reproducible builds |
| Indian ownership of design and code | Own code, plus three.js (MIT) | Under the draft 2026 procurement rules, [an Indian entity must own and control the design and source, and local content rises to 60 %](https://corporate.cyrilamarchandblogs.com/2026/11/dap-2020-and-draft-dap-2026-a-comparative-analysis/). Still a draft in Nov 2026 |
| A way in | None | [iDEX](https://idex.gov.in/how-to-apply), the Ministry of Defence's scheme for start-ups |

## Symbols

Today's marks are Alloy's own. The aid post is a white plus on green, because the red cross is protected in law.

Two standards could be added. [MIL-STD-2525D](https://www.jcs.mil/Portals/36/Documents/Doctrine/Other_Pubs/ms_2525d.pdf) is the American one: "approved for public release, distribution is unlimited". NATO's APP-6 is close to it. [milsymbol](https://npmjs.com/package/milsymbol) draws both and is MIT licensed. India's forces have their own signs, and no openly published set was found, so a buyer has to supply them. Plan: marks as a pack that can be swapped.

## Look

A sand model cut out like a slab, on an empty table. Texture before colour: dots for trees, slant lines for fields, level lines for water. State is never shown by hue alone. The feel comes from holographic tables in films and from strategy games. No interface, name or mark is copied from any of them.

## Next

1. Try it on a real iPad, and with people who have planned on a sand model
2. Any place in India: choose it as Plan does, and pack it with one command
3. Check walking times against recorded walks, and driving times on two ghat roads
4. Survey of India boundaries, before any map wider than a district
5. Marks as packs, with 2525D first
6. Version history, from the shared package that Plan uses

## Open for the owner

- The licence: it carries Plan's paid licence for now
- Whether to show what can be seen from a point
