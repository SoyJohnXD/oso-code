# oso-code rubric

The shared quality bar for `debt-sweep` and every author it judges, derived from clean-code-standards (gentleman-programming, Apache-2.0). It applies to touched code only, never to untouched files.

## Judgment contract — read first, it overrides every rule below

The rubric serves readability; readability never serves the rubric.

- Every finding states the concrete readability win of its fix. A finding justified only by "the rule says so" is dropped.
- If applying a rule makes the code harder to read, do not apply it, and record why in the report.
- Before flagging, read the surrounding code and confirm the "violation" is not already the clearest available shape.
- More than 3–4 positional parameters, a function past roughly 40 lines, or nesting past 3 levels are soft triggers, not gates: each needs a written justification in the report, and the justification may win.
- The idioms below are named in TS/JS terms; apply the host language's equivalent (sum types, enums-with-data, its standard doc-comment form) and never flag code for lacking a construct the language does not have. Where public-API doc comments are the language convention (Python docstrings, Rust doc comments), the over-documentation rule targets redundant inline comments, not those docs.
- Four rules stand outside this contract — the three Hard blockers and the inline-comment debt class under Debt markers — and they outrank the conventions of the repo under judgment too. A codebase whose existing pattern violates one does not soften it: the pattern is evidence about that repo, never a standing exception, and the conflict is a question for the operator, never a decision an author, judge or orchestrator takes downstream. The operator's answer binds once recorded as an `Operator ruling`, except for a hardcoded secret, credential, token or private key. The doc-form carve-out above is no case of a convention winning: the debt class grants it, so it holds wherever that class does and nowhere a repo's own habit puts it.

## Severity — what leaving it costs, never which section names it

Important, and it opens another review round:

- `functional` — the change gives a wrong result, loses data or breaks a consumer for an input it can receive; or a test would stay green with the effect it claims broken.
- `blocker` — a Hard blocker.
- `structural` — debt that will make a later change go wrong: one rule written in several places that can drift apart, logic in the wrong layer, a module with two reasons to change, an illegal state the types allow.

Minor, fixed at every site and never a round of its own:

- `nit` — it costs only the reader of that line: a name, a literal, an unused import or export, an inline comment.

Name the consequence before the tier; with no concrete one it is `nit`. A preference is no finding at all: where this rubric says "prefer", "avoid" or gives a soft trigger, code that already reads clearly stands.

## Hard blockers — any one fails the gate; the judgment contract cannot override these

- A hardcoded secret, credential, token, or private key.
- An error swallowed silently or replaced by a generic catch-all that loses the cause.
- A new abstraction (wrapper, factory, registry, config object) with fewer than two real callers or implementations, unless a frozen ledger decision explicitly names that abstraction. A writer wiring up its own single caller does not clear this.

## File level — check every touched file

- Names carry domain intent and read without opening the body; no vague generics (`data`, `item`, `handler`, `utils`) and no type-echo noise words.
- Files read top-down: the high-level function first as a table of contents, steps below in call order, one abstraction level per function.
- A function does one thing at one abstraction level; a module has one reason to change — if its purpose can't be named without "and", it is two things.
- Guard clauses over nested decisions; control flow stays flat.
- No magic values: a behavior-changing literal is named once, at the narrowest scope that covers all its uses. Over-extraction is a violation too:
  - Only behavior-changing literals earn a name, never one-use or self-evident values.
  - A constant lives next to its use; a pile of constants hoisted to the top of the file "for order" is the violation, not the fix.
  - Compose constants from existing ones (`` `${API_BASE}/users` ``) instead of repeating a value fragment.
  - Before creating a constant, search for one with the same value and meaning and reuse or compose from it.
  - Contrast: `const ZERO = 0; const ONE = 1; return items.slice(ZERO, ONE)` gives self-evident values ceremonial names — `items.slice(0, 1)` reads plainly. `if (retries > 3) abort()` repeated in five call sites earns `const MAX_RETRIES = 3` next to its first use.
- Prefer the language's modern idioms when they read better: optional chaining, nullish coalescing, spread/rest, destructuring, and array methods over manual loops and if-ladders. Guard clauses flatten control flow; they are no mandate to expand a clear expression into a chain of ifs.
- No long positional parameter lists: use a parameter object, and model data clumps as named types.
- Illegal states are unrepresentable: mutually exclusive variants are discriminated unions, not boolean flags or optional fields.
- A little duplication beats a speculative abstraction: extract only a proven, stable shared seam; no wrappers, factories, or config objects without a current caller.
- Errors are specific and visible — never swallowed, never generic, never an ambiguous sentinel that collides with valid values.
- Business rules stay pure (data in, decision out, no IO); IO lives at the edges and the dependency points inward.

## System level — check the change as a whole

- No cross-file duplication introduced by the change: the same rule, helper, or mapping written twice in different files.
- Dependency direction holds: domain code never imports infrastructure, UI, or framework glue.
- Primitives are reused: existing helpers, error types, shared types and constants instead of recreated ones — no two constants with the same value and meaning across the change.
- No god-module growth: no file quietly absorbed responsibilities that belong elsewhere.
- One style per concern: the change follows the codebase's existing pattern for a concern instead of introducing a competing one.
- Logic lives in its layer: validation, normalization, and calculation helpers belong to the domain layer, not scattered through UI or component folders.

## Debt markers — none may remain

- Dead code: unused imports or exports, unreachable branches, commented-out blocks.
- Leftover debug output, temporary flags, or stray TODOs without an owner.
- Over-documentation. The inline comment is a debt class, and the judgment contract cannot override it. Zero is the default and the ceiling: naming and structure carry the meaning, no density threshold makes an inline comment acceptable, and no external constraint earns one. Only the language's standard public-API doc form and a verified builder-inserted annotation in a registered generated output stand outside it:
  - The comment scanner reports hits in outputs registered by the one shared builder output list separately, as candidates. Exact regeneration evidence must show a candidate is a builder-inserted annotation before it can stand. Source-authored comments remain debt when copied into a registered output, and unregistered or manually edited outputs receive no exemption.
  - JSDoc is the exception, not a habit: only on code whose behavior or contract names and types cannot make obvious (non-trivial algorithms, surprising edge semantics like float rounding, external or legal constraints). When earned, use the standard shape: a one-line description, then `@param`/`@returns` only where they add meaning beyond the types (units, ranges, invariants).
  - A why-shaped sentence over self-evident code is still a what-comment, and if a one-line function needs a comment, fix the name instead. `// increment the counter by one` above `counter += 1` restates the code; `// we increment here so the total stays in sync` is why-shaped but the sync is already obvious — both go, and the statement speaks for itself.
  - A decision, ticket, or process citation is debt regardless: `// D22: retries cap at 3` above `const MAX_RETRIES = 3` is external to the code and unshowable by it. Provenance belongs in the change's ledger, the PR body, or the commit message.
  - If most exports in a file carry JSDoc, that is over-documentation in itself.

## Before handing over — the writer's own check, on a slice or a fix

A fix is new code, and most late findings are born in one. Whoever wrote it checks it before anyone else reads it:

1. **The project's own commands first**: its scripts for lint, types and tests, before any tool of oso's.
2. **Sibling sites.** Search for the same pattern and settle every site inside your boundary; name the ones outside it.
3. **Consumers.** Search each thing whose behavior changed and read every place that uses it.
4. **The real effect.** The test looks at the effect itself, not a variable near it, and you saw it fail without the change.
5. **Your diff, reread against this rubric**: it adds no debt and loses nothing the code did before.
6. **The detectors, last and once per batch**: `oso-state scan comments <ref>` and, on TypeScript or JavaScript, `oso-state scan abstractions <ref>` and Fallow over the changed files, by the project's own script when it has one. One that cannot run is named, never counted as clean.
