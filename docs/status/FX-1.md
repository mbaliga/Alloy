# FX-1 · Forge packages: audit, three new ones, two styles, a catalogue

Branch `claude/forge-extensions`, from `main`. Asked for by the owner on 25 Dec 2026: extensions and themes for every app, audited and improved in rounds, each with its own page and logo. The pages, logos and store files are in `asystemofcells`, `extensions/alloy-forge/`. `forge/src/loop/` is not touched, no dependency is added, no licence, tolerance or validity label is changed.

## Done list

| Done item | Status | Proof |
| --- | --- | --- |
| The 14 packages that came with Forge are audited and their faults fixed | MET | Rounds below |
| Strain relief: a tongue that a cable tie holds the cable to | MET | `test_strain_battery.mjs`. On nine invented boards in four case types it fits 27 of 36 and says why it does not in the other 9 |
| Battery bay: AA, AAA or 18650 cells under the case | MET | `test_strain_battery.mjs`. It fits all 36 (nine invented boards, four case types) |
| Print cost: filament, supports, time and money before slicing | MET | `test_print_cost.mjs`. Against PrusaSlicer 2.7.2 on cases it was not tuned on: filament within 5.2 %, supports within 13.8 %. **Time is up to 36 % off at the worst** |
| Lichen and Kiln styles | MET | Built on four invented boards in all four case types |
| Every package has an icon and a line in Settings, one tap to add | MET | `test_catalogue.mjs`, `npm run test:catalogue-ui` at computer and phone size |
| Tried in a real print | **NOT MET** | No printer here. Clips, arms, tongues and cable ties are worked out, not tested by hand |
| Prices, speeds and materials checked by the owner | **NOT MET** | The defaults are typical values and can be changed in the settings |

## Rounds

1. Names, one-line descriptions, icons and consent words; packages listed with file names and no order.
2. Print cost drew its overhang smeared across flat faces. A field may now carry one value per triangle.
3. On small cases Workshop, and any cell style, left no cells or a few stray ones. The pattern now uses fewer, larger cells. A wall that had room is unchanged.
4. A minimum that is missed said "over" the limit. It now says "under".
5. Strength named the wrong side, and Joints, Modes and Shock answered with a list of metric names. `main` has since mended both in its own words, and those words are kept. In Modes, a cap that hardly moves was drawn in the color of the place that moves most, because each body had its own color scale. Bodies of one shape now share a scale.
6. Asking for a style or a mount before there is a case answered with a sentence that began in lower case. The Workshop description promised a coarse pattern, which can be read as large holes. The demo script said 6 solids where the example board has 10 (already so on `main`, and it failed `test_demo_script.mjs`).
7. Joined with `main` of 1 Jan 2027. Print cost takes its print orientation from the one shared file. A question about time, filament or price runs Print cost once a case is built; before that it still says that the slicer knows. The quick heat estimate counted the hole that a cable or a wire fills as a vent, which made a case with Strain relief read up to 0.2 °C cooler. It is no longer counted. Joints could say "holds with little to spare" above a high risk: the sentence now speaks of the high risk.

## Commands

From `forge/`: `npm test`, `npm run test:catalogue-ui`, `npm run test:reports-ui`, `node test_ui_modal.mjs`.

## Seen, not changed

- `test_ui_ux.mjs` fails on `main` in the same way: at iPad size the "box" chip is 39 px wide and the test wants 44.
- The Airflow limit of 0.5 L/s through the vents cannot be reached by a very small case.
- Cells of a cell style may run into a port opening.
