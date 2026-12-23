# First numbers (E1)

Run on the CC-2 branch, B-rep kernel in Node, synthetic boards only. Reader: rules. The real-model run was NOT done: no model key was set in this environment.

## Default size (`npm run benchmark`)
```
READER: rules (no model, $0)
id   board                                                    result rounds tokens   spend     ms     reason
S01  pi zero like (65 x 30, header to 10 mm)                  PASS   1      0        $0.0000   5314
S02  small sensor board (40 x 24, low parts)                  PASS   1      0        $0.0000   3973
S03  large board (100 x 60) with a tall capacitor             PASS   1      0        $0.0000   4195
S04  connectors hanging over the edges                        PASS   1      0        $0.0000   3751
S05  tall header in the middle (50 x 20)                      PASS   1      0        $0.0000   4103
S06  square board, a part in each corner (45 x 45)            PASS   1      0        $0.0000   3769
S07  connectors on the rear edge (60 x 28)                    PASS   1      0        $0.0000   4390
S08  board with its origin at a corner (off the centre line)  PASS   1      0        $0.0000   3537
S09  thin board, no tall parts (30 x 18)                      PASS   1      0        $0.0000   3332
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000
```

## Tightest (`npm run benchmark -- --compact 2`)
```
READER: rules (no model, $0)
id   board                                                    result rounds tokens   spend     ms     reason
S01  pi zero like (65 x 30, header to 10 mm)                  PASS   1      0        $0.0000   2565
S02  small sensor board (40 x 24, low parts)                  PASS   1      0        $0.0000   1518
S03  large board (100 x 60) with a tall capacitor             PASS   1      0        $0.0000   2181
S04  connectors hanging over the edges                        PASS   1      0        $0.0000   2732
S05  tall header in the middle (50 x 20)                      PASS   1      0        $0.0000   1601
S06  square board, a part in each corner (45 x 45)            PASS   1      0        $0.0000   1569
S07  connectors on the rear edge (60 x 28)                    PASS   1      0        $0.0000   2500
S08  board with its origin at a corner (off the centre line)  PASS   1      0        $0.0000   1343
S09  thin board, no tall parts (30 x 18)                      PASS   1      0        $0.0000   1048
rules: 9/9 pass (100%), 1 rounds on average, 0 tokens, spend $0.0000
```

Read these numbers for what they are: the rules reader is one deterministic op, so 9/9 says the template and the checks hold on these boards (including the new validity checks), not that a model can read a brief. The real-model column stays empty until a key is set.

## First real-model run (2026-12-10, on `claude/cr-1-reconcile`, after the round 13 to 20 snapshot was merged)

Model `claude-sonnet-5-5` (the app's default for the Anthropic provider), up to 4 rounds per board, the design loop as shipped. Token counts are exact (reported by the endpoint, not estimated). Spend is not priced: `ALLOY_BENCH_PRICE_IN` and `ALLOY_BENCH_PRICE_OUT` were not set. One run, so no variance is known.

```
rules: 6/9 pass (66.67%), 1 rounds on average, 0 tokens, $0
model: 6/9 pass (66.67%), 1.33 rounds on average, 276794 tokens
```

| Board | Model result | Rounds | Tokens | Reason |
| --- | --- | --- | --- | --- |
| S01 pi zero like | FAIL | 4 | 103578 | STOPPED_BUDGET: hit the step cap (24) |
| S02 small sensor board | PASS | 1 | 21883 | |
| S03 large board, tall capacitor | PASS | 1 | 21805 | |
| S04 connectors over the edges | FAIL | 1 | 22060 | only 0 wall checks ran, expected at least 4 |
| S05 tall header | PASS | 1 | 21547 | |
| S06 square board | PASS | 1 | 21644 | |
| S07 connectors on the rear edge | FAIL | 1 | 21347 | only 3 wall checks ran, expected at least 4 |
| S08 origin at a corner | PASS | 1 | 21536 | |
| S09 thin board | PASS | 1 | 21394 | |

What it says:
- The rules reader is 6/9 here, not the 9/9 above, because the snapshot's rule skips the wall row for a Sticks-out part with an opening (S01, S04, S07 fall below `minWallRows`). That is an owner decision listed in `docs/status/CR-1.md`; nothing was re-baselined.
- The model passes the same six boards the rules reader passes and fails the same three. S07 is the same wall-row count as the rules reader. S01 spent four rounds and hit the step cap without a passing design. S04 reports no wall rows at all, so the model's design did not go through the wall checks the board expects; I have not read that transcript to say why.
- The first attempt of this run failed every board with "model: Field required": the benchmark sent no model name. The benchmark and the CLI now default to the provider's model from `src/ai.js` (test: `test_cli.mjs`).
- These numbers are not yet in the roadmap: roadmap edits belong to T2 or a close-out.
