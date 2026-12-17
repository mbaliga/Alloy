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
