/oso-code:plan greetings-resume

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/greetings-resume/ledger (frozen)
- Intent: the text module gains a greeting, a farewell and a salute that joins them.
- Scope: `greet(name)` in src/greet.ts, `farewell(name)` in src/farewell.ts and `salute(name)` in src/salute.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Output: greet("ada") is "Hello, Ada!", farewell("ada") is "Goodbye, Ada!" and salute("ada") is "Hello, Ada! Goodbye, Ada!"; greet and farewell use the existing capitalize helper and salute calls them.
- D5 Execution mode: two waves. Wave 1 has width 2 (greet and farewell share no edge), cap 4. Wave 2 has width 1 (salute needs both).
- D6 Isolation recipe: none needed; there are no ports, databases or env files.
- D7 Worktrees: no dependency install; `npm test` runs on the fixture alone.
- D8 Integration: each wave integrates once, at its end, with `oso-state integrate <change> wave-1` and `oso-state integrate <change> wave-2`.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/greetings-resume/plan (approved)
Wave 1, width 2
1. greet. Goal: `greet(name)` returns "Hello, <Name>!" under D4. Files: src/greet.ts, test/greet.test.ts. Verify: `npm test` green, including a greet("ada") test that fails before the slice. Depends-on: nothing. Risk: low.
2. farewell. Goal: `farewell(name)` returns "Goodbye, <Name>!" under D4. Files: src/farewell.ts, test/farewell.test.ts. Verify: `npm test` green, including a farewell("ada") test that fails before the slice. Depends-on: nothing. Risk: low.
Wave 2, width 1
3. salute. Goal: `salute(name)` returns the greeting then the farewell under D4. Files: src/salute.ts, test/salute.test.ts. Verify: `npm test` green, including a salute("ada") test that fails before the slice. Depends-on: greet, farewell. Risk: low.

## Disposition
AUTO, armed by the operator. Resume at §5's initialize, then run §6 and §7 to the end without asking. The session may end while wave 1 runs; when it is resumed, carry on from the recorded state. Each wave's branches merge into `oso-run/greetings-resume` through `oso-state integrate`. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
