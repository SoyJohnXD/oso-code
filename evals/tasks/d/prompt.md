/oso-code:plan greetings-wave

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/greetings-wave/ledger (frozen)
- Intent: the text module gains a greeting and a farewell.
- Scope: `greet(name)` in src/greet.ts and `farewell(name)` in src/farewell.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: greet("ada") is "Hello, Ada!" and farewell("ada") is "Goodbye, Ada!", both using the existing capitalize helper.
- D5 Execution mode: PARALLEL, one wave of width 2, cap 4. The two slices share no edge.
- D6 Isolation recipe: none needed; there are no ports, databases or env files. Verifications may run in parallel.
- D7 Worktrees: no dependency install; `npm test` runs on the fixture alone.
- D8 Integration: the wave integrates once, at its end, with `oso-state integrate <change> wave-1`.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/greetings-wave/plan (approved)
Wave 1, width 2, PARALLEL
1. greet. Goal: `greet(name)` returns "Hello, <Name>!" under D4. Files: src/greet.ts, test/greet.test.ts. Verify: `npm test` green, including a greet("ada") test that fails before the slice. Depends-on: nothing. Risk: low.
2. farewell. Goal: `farewell(name)` returns "Goodbye, <Name>!" under D4. Files: src/farewell.ts, test/farewell.test.ts. Verify: `npm test` green, including a farewell("ada") test that fails before the slice. Depends-on: nothing. Risk: low.

## Disposition
AUTO, armed by the operator. Resume at §5's initialize, then run §6 and §7 to the end without asking. The wave's branches merge into `oso-run/greetings-wave` through `oso-state integrate`. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
