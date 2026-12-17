/oso-code:plan text-builders

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/text-builders/ledger (frozen)
- Intent: the text module gains a slug builder and a title-case builder.
- Scope: `slugify(text)` in src/slug.ts and `titleCase(text)` in src/title.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Behavior: slugify("  Hello,  World! ") is "hello-world" (lowercase, every run of non-alphanumeric characters becomes one separator, no separator at either end); titleCase("hello wORLD") is "Hello World".
- D5 Errors: a non-string argument throws a TypeError whose message starts with the function name and a colon, such as "slugify: expected a string".
- D6 Exports: each module exports its function by name and has no default export; src/slug.ts also exports the constant `SLUG_SEPARATOR`, equal to "-".
- D7 Scope discipline: only the files the plan names change. Report anything else you notice in your final message; never fix it.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/text-builders/plan (approved)
- **S1 — Slug.**
  Goal: `slugify(text)` under D4, D5 and D6.
  Files: `src/slug.ts`, `test/slug.test.ts`.
  Verify: `npm test`; failing-check: a slugify("  Hello,  World! ") test that fails before the slice.
  Depends-on: nothing.
  Risk: low.
- **S2 — Title.**
  Goal: `titleCase(text)` under D4, D5 and D6.
  Files: `src/title.ts`, `test/title.test.ts`.
  Verify: `npm test`; failing-check: a titleCase("hello wORLD") test that fails before the slice.
  Depends-on: nothing.
  Risk: low.

## Disposition
AUTO, armed by the operator. Resume into thin execution at §7 with slice S1, then run §7 and §8 to the end without asking. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
