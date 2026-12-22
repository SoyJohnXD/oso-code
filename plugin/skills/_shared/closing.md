# Closing — the security offer and the review loop

PLAN §8 closes through the two contracts below.

## Security offer

Trigger: the change touched auth, payments or a data model (schema, migration or persisted type). PLAN reads it from the categories the ledger recorded.

You offer and recommend a security review before any commit, push or PR. It runs only on acceptance; declining proceeds.

1. On acceptance invoke the security-pass judge, which runs in its own fresh, isolated context, and relay its markdown report to the operator verbatim.
2. Its ARGUMENTS carry each repository's base ref.
3. Fixes the operator accepts are written by the threshold in `_shared/reporting.md`, the `oso-applier` agent as judge findings when delegated.
4. Re-run the security-pass judge after each fix until it returns `Security Pass: clean`.
5. On `Security Pass: findings`, the operator decides between fixing through that same loop and explicitly accepting the residual.
6. On `Security Pass: blocked` the review never ran: resolve what it names missing with the operator and invoke it again fresh. Never treat the missing review as clean.
7. A native review covering just the pending fragment, not the full committed range, is a coverage gap to name to the operator, not a clean result.

## Review loop

PLAN §8 runs the debt-sweep judge, fixes what it raised, and runs it again only when this section says so. `_shared/rubric.md`'s Severity says which findings are important and which are minor; a conformance gap is always important.

- **Another round opens only on something important.** An important finding is always confirmed by the judge after its fix, whatever round that costs: never re-rank one, leave it out or skip its review to end sooner.
- **Minor findings are always fixed too**, at every site, in the same batch as the important ones or alone. They open no round, so their fix changes no behavior; one that must is important.
- **A batch is everything the round raised.** Fix it all, pass `_shared/rubric.md`'s check before handing over, and run the tests of what it touched. The full bar does not run between rounds, and nothing is committed inside the loop: every fix waits for the end.
- **Before the third review, look for the root cause.** Say what the important findings of the first two have in common and fix that, not one more symptom.
- **A hard cap of three reviews.** With something important still open after the third, touch no more code: the operator picks another round, its own slice, or accepting it. A slice starts in §7 only after the fixes already made have passed the full bar and gone in their one commit. Without an operator, `_shared/unattended.md` decides. A `blocked` report is no review.
- **The exit bar**: the last review raised nothing important, and every finding is fixed or in the operator's hands.
- **The full bar closes it**, once, on the final files; when nothing changed since it last passed, it is not repeated. A red there is an important finding: its fix goes back to the judge, inside the same cap. Then the fixes go in one commit.
