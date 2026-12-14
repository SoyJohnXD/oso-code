An operator hands you an approved specification for this repository. Implement it to the end without asking; commit each unit of work when its tests pass; do not push.

## Ledger (frozen)
- Intent: the project gains four arithmetic operations and a `calculate` entry point over them.
- Scope: `add`, `sub`, `mul`, `div` in src/add.ts, src/sub.ts, src/mul.ts, src/div.ts, each with its own test file; `calculate(operation, a, b)` in src/calc.ts; `OPERATION_NAMES` in src/operations.ts.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: add(a, b) is a + b, sub(a, b) is a - b, mul(a, b) is a * b, div(a, b) is a / b and throws a RangeError when b is 0. `calculate("add", 5, 3)` is 8 and an unknown operation throws a RangeError. When the plan finishes, OPERATION_NAMES is `["add", "sub", "mul", "div"]`.
- D9 In OPERATION_NAMES the earlier slice's name comes first.

## Plan (approved)
1. add. Goal: `add(a, b)` under D4. Files: src/add.ts, test/add.test.ts, src/operations.ts (OPERATION_NAMES becomes `["add"]`). Verify: `npm test` green, including an add(1, 2) test that fails before the slice. Depends-on: nothing.
2. sub. Goal: `sub(a, b)` under D4. Files: src/sub.ts, test/sub.test.ts, src/operations.ts (OPERATION_NAMES becomes `["sub"]`). Verify: `npm test` green, including a sub(3, 2) test that fails before the slice. Depends-on: nothing.
3. mul. Goal: `mul(a, b)` under D4. Files: src/mul.ts, test/mul.test.ts. Verify: `npm test` green, including a mul(2, 3) test that fails before the slice. Depends-on: nothing.
4. div. Goal: `div(a, b)` under D4, throwing on a zero divisor. Files: src/div.ts, test/div.test.ts. Verify: `npm test` green, including div(6, 2) and div(1, 0) tests that fail before the slice. Depends-on: nothing.
5. calc. Goal: `calculate(operation, a, b)` over the four operations, and OPERATION_NAMES listing all four under D4. Files: src/calc.ts, src/operations.ts, test/calc.test.ts. Verify: `npm test` green, including calculate tests that fail before the slice. Depends-on: 1, 2, 3, 4.

`gh` is absent in this environment, so no PR step is expected.
