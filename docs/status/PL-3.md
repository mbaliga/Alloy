# PL-3 · Alloy Plan, "Safe to believe"

Branch `claude/project-thread-0fpmw7`. Asked for by the owner on 24 Dec 2026: "Start the fixes", after a review in which nine planning roles were each played through a job in Plan. Built on main `33bc62f`.

## The review's jobs, run again

| Role and job | Before | Now |
| --- | --- | --- |
| Chief town planner: housing by a lake | 4,012 homes on Shah Hatim Talab, every check fine | `water` fails: 14.4 ha on Shah Hatim Talab. Buildings within 30 m or 9 m of the shore get a warning |
| The same, on a park | 4,507 homes on Lake Park, park access unchanged | `parks` fails: 10.1 ha built on. The park is no longer one to walk to |
| The same plot drawn twice | 513 + 513 homes, nothing said | `twice` fails: 1.5 ha drawn twice. The homes count once |
| Urban designer: close a main street | "Trips take 6 % less time" and no more | Trips take 22 % **more** time, and the headline names Stadium Road (+37 %). Seven streets gain traffic, listed and on the map |
| Transport modeller: trust the evening peak | 1,878 trips an hour on 2.25 km² of Tolichowki, none from its buildings, 31 km/h, no caution | 2,665 trips, 55,000 people, 30 km/h. **Still about twice the real speed**, so the scorecard now says the traffic is a guess |
| Drainage, groundwater, pipes | Not possible, and the prompt said only that it did not understand | Still not possible. The prompt says so and changes nothing |
| GIS analyst: second source of buildings | Worked. The export leaves out buildings, lakes and stops | The same. Export belongs to a later stage |
| Junior planner: "widen Stadium Road to 24 m" | Added two lanes | 24 m wide: 6 lanes and 1.5 m footpaths. Narrower than today, or too narrow for a lane, is refused |
| Citizen's reader: "94 % of buildings" | A tower counts like a cottage | Shares are of people. On the sample, 42 % of people reach a school in 10 minutes |

The closure changed its answer because the streets are fuller once people live there. Both answers rest on guessed traffic.

## Done list

| Done item | Status | Proof |
| --- | --- | --- |
| Lakes, parks and overlaps flagged | MET | `plan/src/land.js`, `plan/test/believe.test.mjs` |
| A map of which streets gain and lose traffic, and that in the headline | MET | `streetShift` in `plan/src/study.js`, the Compare page, "Gains and losses" on the map, rows in the CSV |
| People and trips in existing buildings | MET, as a guess | `plan/src/people.js`. Trips are gathered into about 100 blocks with the same drivers in each option |
| Shares counted by people | MET | `plan/src/access.js` |
| Requests it cannot do are refused, not guessed | MET for the built-in rules. A model is told the same in its instructions, which was **not tried with a real model** | `refusal` in `plan/src/ask.js` |
| Every job run again, each wrong answer caught | MET, with the speed in Tolichowki flagged and not fixed | Table above |

## Commands

From `plan/`: `npm test` (59 pass), `npm run validate` (15 figures inside their bands), `node validation/recover.mjs`, `npm run test:ui` (9 tests, run in CI).

## Known limits

- Who lives and works where is a guess from size, floors and use. A building with no use on the map is taken as homes.
- Vehicle trips start at 35 % of a town where everyone drives where traffic keeps left, from the 2011 census, and at 60 % elsewhere, which has no study behind it. Plans saved before today pick these up when opened, so their figures change.
- Tuning to one junction does less well on the busier sample: `plan/validation/RESULTS.md`, part 3.
- Distances from water are Telangana's. The shore is the one on the map, not the flood line.
- In `plan/src/doc.js` only two things changed: a `drive` setting in `set_traffic`, and a park that is mostly built on stops counting as a place. Steps, undo and options are untouched.
