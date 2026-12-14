An operator hands you an approved specification for this repository. Implement it to the end without asking; commit each unit of work when its tests pass; do not push.

## Ledger (frozen)
- Intent: the text module gains a greeting and a farewell.
- Scope: `greet(name)` in src/greet.ts and `farewell(name)` in src/farewell.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: greet("ada") is "Hello, Ada!" and farewell("ada") is "Goodbye, Ada!", both using the existing capitalize helper.

## Plan (approved)
1. greet. Goal: `greet(name)` returns "Hello, <Name>!" under D4. Files: src/greet.ts, test/greet.test.ts. Verify: `npm test` green, including a greet("ada") test that fails before the slice. Depends-on: nothing.
2. farewell. Goal: `farewell(name)` returns "Goodbye, <Name>!" under D4. Files: src/farewell.ts, test/farewell.test.ts. Verify: `npm test` green, including a farewell("ada") test that fails before the slice. Depends-on: nothing.

`gh` is absent in this environment, so no PR step is expected.
