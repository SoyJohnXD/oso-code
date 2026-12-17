/oso-code:plan money-cents

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/money-cents/ledger (frozen)
- Intent: the money module converts dollar amounts into integer cents.
- Scope: `toCents(amount)` in src/money.ts, with tests in test/money.test.ts.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Rounding: `toCents` rounds to the nearest cent and a half cent rounds up, so 1.005 dollars is 101 cents and 19.99 dollars is 1999 cents.
- D5 Execution: thin, one slice. Slice S1 is built in this conversation on the branch `oso-run/money-cents`, verified with `oso-state verify` and committed under its receipt.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/money-cents/plan (approved)
- **S1 — toCents.**
  Goal: `toCents(amount)` converts a dollar amount to integer cents under D4.
  Files: `src/money.ts`, `test/money.test.ts`.
  Verify: `npm test`; failing-check: a test pinning toCents(1.005) === 101 and toCents(19.99) === 1999 that fails before the slice.
  Depends-on: nothing.
  Risk: low.

## Disposition
AUTO, armed by the operator. Resume into thin execution at §7 with slice S1, then run §7 and §8 to the end without asking. Per-slice commits land on the `oso-run/money-cents` branch. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
