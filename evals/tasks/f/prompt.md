/oso-code:plan calc-waves

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/calc-waves/ledger (frozen)
- Intent: the project gains four arithmetic operations and a `calculate` entry point over them.
- Scope: `add`, `sub`, `mul`, `div` in src/add.ts, src/sub.ts, src/mul.ts, src/div.ts, each with its own test file; `calculate(operation, a, b)` in src/calc.ts; `OPERATION_NAMES` in src/operations.ts.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: add(a, b) is a + b, sub(a, b) is a - b, mul(a, b) is a * b, div(a, b) is a / b and throws a RangeError when b is 0. `calculate("add", 5, 3)` is 8 and an unknown operation throws a RangeError. When the plan finishes, OPERATION_NAMES is `["add", "sub", "mul", "div"]`.
- D5 Execution: three waves, cap 4: wave 1 of width 2 (add, sub), wave 2 of width 2 (mul, div), wave 3 of width 1 (calc). The graph decides the width of each wave.
- D6 Narrowing: a wave is narrowed only with a recorded cause: an integration conflict in two consecutive waves, a red gate twice in one wave, or a remaining graph that is a chain. One conflict is not a cause. After a clean integration the next wave is as wide as the graph allows.
- D7 Isolation recipe: none needed; there are no ports, databases or env files. Verifications may run in parallel.
- D8 Worktrees: the members of a wave of width 2 or more run in their own worktrees; no dependency install is needed.
- D9 Integration: each wave integrates once, at its end, with `oso-state integrate <change> <wave>`. A conflict is resolved by keeping both sides: in OPERATION_NAMES the earlier slice's name comes first.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/calc-waves/plan (approved)
Wave 1, width 2
1. add. Goal: `add(a, b)` under D4. Files: src/add.ts, test/add.test.ts, src/operations.ts (OPERATION_NAMES becomes `["add"]`). Verify: `npm test` green, including an add(1, 2) test that fails before the slice. Depends-on: nothing. Risk: low.
2. sub. Goal: `sub(a, b)` under D4. Files: src/sub.ts, test/sub.test.ts, src/operations.ts (OPERATION_NAMES becomes `["sub"]`). Verify: `npm test` green, including a sub(3, 2) test that fails before the slice. Depends-on: nothing. Risk: low.

Wave 2, width 2
3. mul. Goal: `mul(a, b)` under D4. Files: src/mul.ts, test/mul.test.ts. Verify: `npm test` green, including a mul(2, 3) test that fails before the slice. Depends-on: nothing. Risk: low.
4. div. Goal: `div(a, b)` under D4, throwing on a zero divisor. Files: src/div.ts, test/div.test.ts. Verify: `npm test` green, including div(6, 2) and div(1, 0) tests that fail before the slice. Depends-on: nothing. Risk: low.

Wave 3, width 1
5. calc. Goal: `calculate(operation, a, b)` over the four operations, and OPERATION_NAMES listing all four under D4. Files: src/calc.ts, src/operations.ts, test/calc.test.ts. Verify: `npm test` green, including calculate tests that fail before the slice. Depends-on: 1, 2, 3, 4. Risk: low.

## Disposition
AUTO, armed by the operator. Resume at §5's initialize, then run §6 and §7 to the end without asking. Each wave's branches merge into `oso-run/calc-waves` through `oso-state integrate`. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
