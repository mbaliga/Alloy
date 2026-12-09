# Alloy Forge benchmark (E1)

`npm run benchmark` designs an enclosure for every board in the set, builds it on the B-rep kernel, runs the exact checks and prints a table: pass or fail, rounds, tokens and spend, time, and the first reason for a failure. Every later milestone reports against it.

## Boards
- **Synthetic** (`S01`..): the boards in `tools/synth-boards.mjs`, built in code. Never a real or owner-supplied model.
- **Private** (`P01`..): a folder of `*.json` files **outside the repository**. Point `ALLOY_BENCH_PRIVATE` (or `--private <dir>`) at it. One board per file:
  `{ "name": "...", "brief": "...", "parts": [["BOARD", [x0,x1,y0,y1,z0,z1]], ["USB", [...]]], "expect": { "minWallRows": 1 } }`.
  Only the name and the numbers are printed; a file that cannot be read is skipped with a reason. Do not commit client geometry (CLAUDE.md).

## Readers
- **rules**: the deterministic reader (`design_enclosure`). No model, no network, no cost. It measures the template and the checks, not language.
- **model**: the design loop with a real model. Runs only when `ALLOY_BENCH_KEY` or `ANTHROPIC_API_KEY` is set; without one the output says it was skipped. The key stays in the process and goes only to the model endpoint. Optional: `ALLOY_BENCH_MODEL`, `ALLOY_BENCH_ROUNDS` (default 4), and `ALLOY_BENCH_PRICE_IN` / `ALLOY_BENCH_PRICE_OUT` (USD per million tokens). Without prices, tokens are reported and spend reads `n/a`; dollars are never guessed.

## What a pass means
`passed` is true and the checks `features`, `bodies` and `solid bodies are valid` ran and passed, and at least one wall check per part ran. A wrong expectation fails (see the tests).

## Flags
`--compact 0|1|2` (the compaction level the rules reader asks for), `--only S01,S02`, `--json`, `--no-real`. Exit code 1 if the rules reader fails any board.

Tests: `npm run test:benchmark` (also part of `npm test`).
