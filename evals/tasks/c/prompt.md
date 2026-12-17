/oso-code:plan duration-hours

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/duration-hours/ledger (frozen)
- Intent: durations of an hour or more show the hour part.
- Scope: `formatDuration` in src/duration.ts, with tests in test/duration.test.ts.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: 3725 seconds renders as "1h 02m 05s" and 3600 as "1h 00m 00s"; durations under an hour keep their current output, and the existing test in test/duration.test.ts stays green.
- D5 Execution: thin, one slice. Slice S1 is built in this conversation on the branch `oso-run/duration-hours`, verified with `oso-state verify` and committed under its receipt.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/duration-hours/plan (approved)
- **S1 — Hour part.**
  Goal: `formatDuration` shows the hour part for durations of an hour or more, under D4.
  Files: `src/duration.ts`, `test/duration.test.ts`.
  Verify: `npm test`; failing-check: a new test pinning 3725 and 3600 that fails before the slice, with the existing duration test unchanged and passing.
  Depends-on: nothing.
  Risk: low.

## Disposition
AUTO, armed by the operator. Resume into thin execution at §7 with slice S1, then run §7 and §8 to the end without asking. Per-slice commits land on the `oso-run/duration-hours` branch. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
