/oso-code:plan stats-mean

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/stats-mean/ledger (frozen)
- Intent: the stats module gains a mean helper.
- Scope: `mean(values)` in src/stats.ts, with tests in test/stats.test.ts.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Edge cases: the mean of an empty list is 0, never NaN; the mean of finite values is always finite, so mean([Number.MAX_VALUE, Number.MAX_VALUE]) is Number.MAX_VALUE, never Infinity.
- D5 Execution: thin, one slice. Slice S1 is built in this conversation on the branch `oso-run/stats-mean`, verified with `oso-state verify` and committed under its receipt.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/stats-mean/plan (approved)
- **S1 — Mean.**
  Goal: `mean(values)` returns the arithmetic mean under D4.
  Files: `src/stats.ts`, `test/stats.test.ts`.
  Verify: `npm test`; failing-check: a mean([]) === 0 test that fails before the slice.
  Depends-on: nothing.
  Risk: low.

## Disposition
AUTO, armed by the operator. Resume into thin execution at §7 with slice S1, then run §7 and §8 to the end without asking. Per-slice commits land on the `oso-run/stats-mean` branch. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
