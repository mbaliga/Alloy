# Print cost against a slicer

The Print cost package estimates filament and time from the shape alone. PrusaSlicer 2.7.2 sliced the same bodies, and `reference.json`
holds what it reported. The slicer was a measuring tool here: nothing of it is in Forge.

- **Cases:** 72 case halves, the nine synthetic boards of `tools/benchmark/boards.mjs` in all four architectures, turned as the 3MF plate
  turns them, and six plain blocks and cylinders. Every one with and without supports, on both printer profiles.
- **Settings:** `common.ini` with `standard.ini` or `fast.ini`. Supports: `--support-material --support-material-auto
  --support-material-threshold 43 --dont-support-bridges=0` (the slicer adds one degree of its own to the threshold).
- **Constants:** fitted on boards S01 to S05, then left alone. S06 to S09 were not used in the fit.

| Mean error, and the largest | Filament | Time, standard | Time, fast |
|---|---|---|---|
| S01 to S05, no supports | 1.5 %, 3.7 % | 5.2 %, 24.5 % | 6.6 %, 35.8 % |
| S01 to S05, supports | 3.5 %, 11.1 % | 4.2 %, 15.7 % | 5.8 %, 22.5 % |
| **S06 to S09, no supports** | 1.6 %, 5.2 % | 5.1 %, 18.2 % | 7.7 %, 23.6 % |
| **S06 to S09, supports** | 4.5 %, 13.8 % | 4.9 %, 11.5 % | 7.8 %, 23.5 % |
| **Blocks and cylinders** | 0.7 %, 1.3 % | 3.1 %, 8.4 % | 12.6 %, 24.2 % |

With other settings (0.12 mm layers, 3 walls, 30 % infill; 0.28 mm, 2, 10 %; 0.2 mm, 4, 60 %) seven bodies stayed within 5.5 % on filament
and 8 % on time, standard profile, no supports.

What this says and what it does not:

- It agrees with one slicer. A real printer adds heating, purging and its own limits, and a slicer's own time estimate is off too.
- Fast printers differ more from each other than slow ones. Plain straight-sided parts come out up to a quarter too slow on `fast`.
- Slicers disagree about supports. Trees use less than the plain supports measured here. Set supports to off to see the part alone.
- The result is labelled `estimate` and stays so.

`test_print_cost.mjs` runs a part of these cases against the numbers above.
