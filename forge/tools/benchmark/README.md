# Alloy Forge benchmark (E1)

`npm run benchmark` designs an enclosure for every board in the set, builds it on the B-rep kernel, runs the exact checks and prints a table: pass or fail, rounds, tokens and spend, time, and the first reason for a failure. Every later milestone reports against it.

## Boards
- **Synthetic** (`S01`..): the boards in `tools/synth-boards.mjs`, built in code. Never a real or owner-supplied model.
- **Private** (`P01`..): a folder of `*.json` files **outside the repository**. Point `ALLOY_BENCH_PRIVATE` (or `--private <dir>`) at it. One board per file:
  `{ "name": "...", "brief": "...", "parts": [["BOARD", [x0,x1,y0,y1,z0,z1]], ["USB", [...]]], "expect": { "minWallRows": 1 } }`.
  A file can ask for more than the defaults (more required checks, more wall rows) but never less. Boxes need x0<x1, y0<y1, z0<z1 and every value within 2000 mm. Symbolic links are not followed.
  A private board's row prints its name (cleaned of control characters), PASS or FAIL, and a count of checks that did not pass: never a part name, label, size or file content. A file that cannot be read is skipped with a fixed reason and its file name only. Do not commit client geometry (CLAUDE.md).

## Readers
- **rules**: the deterministic reader (`design_enclosure`). No model, no network, no cost. It measures the template and the checks, not language.
- **model**: the design loop with a real model, judged by the same rules as the rules reader (the loop reaching SUCCEEDED is not enough; its last check must show the required checks and the wall rows). Runs only when `ALLOY_BENCH_KEY` or `ANTHROPIC_API_KEY` is set; without one the output says it was skipped. The key stays in the process and goes only to the model endpoint. Optional: `ALLOY_BENCH_MODEL`, `ALLOY_BENCH_ROUNDS` (default 4), and `ALLOY_BENCH_PRICE_IN` / `ALLOY_BENCH_PRICE_OUT` (USD per million tokens). Both prices must be set, to numbers of 0 or more, or the model rows fail with a message. Without prices, tokens are reported and spend reads `n/a`; dollars are never guessed. A `~` before a token count means the provider reported no usage and the count is estimated from text length.

## What a pass means
`passed` is true; the checks `features`, `bodies` and `solid bodies are valid` each ran (matched by exact id or exact label) and passed; and at least as many `wall around` checks ran as the board has parts besides the board itself (a count, not a per-part match). A wrong expectation fails (see the tests).

## Flags
`--compact 0|1|2` (the compaction level the rules reader asks for), `--architecture sleeve|clamshell|snap|slide`, `--mount din-rail|wall-mount|desk-stand`, `--only S01,S02`, `--json`, `--no-real`. Exit code 0 when every row passed, 1 when any row (either reader) failed, 2 when nothing ran or the arguments were wrong (an unknown flag or board id is an error).

## Architectures and mounts
`--architecture` asks the rules reader for that case. A clamshell, snap-fit or slide-lid board must also show that architecture's own rows (`CLAMSHELL_REQUIRED`, `SNAP_REQUIRED`, `SLIDE_REQUIRED` in `run.mjs`), so a run that silently built a sleeve cannot pass.

`--mount <name>` adds one mount to every board, with the mount's **default options** (one `apply_template` op with no `set`). The mount is the sample template package in `examples/ext/<name>` (DIN rail clip, wall mount ears, desk feet). It is installed into its own registry, run in a Worker host (`worker_threads`) and expanded by the resolver before the build, the same path as `test_mounts.mjs`. With a mount, a board passes only when, on top of the usual rules and the architecture's rows:
- every row the template declares ran and passed (by id, `<extension id>:<check id>`);
- the base (`Shell`) is one valid solid;
- the resolver gave no warning (the package expanded cleanly).

The table's tag shows the architecture, how the board is held and the mount, for example `[clamshell, edge clamps, din-rail]`. The model reader does not apply mounts, so with `--mount` it is skipped and the output says so. For every architecture with and without each mount:

```
for a in sleeve clamshell snap slide; do
  node tools/benchmark/run.mjs --no-real --architecture $a
  for m in din-rail wall-mount desk-stand; do node tools/benchmark/run.mjs --no-real --architecture $a --mount $m; done
done
```

The DIN rail clip's `latch` option defaults to `auto`: a snap latch where one is clear of the case's openings and screws, otherwise slide-on (two hooks). Its "Latch flexes" row always says which one it chose and why.

Tests: `npm run test:benchmark` (also part of `npm test`).
