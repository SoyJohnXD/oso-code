# Closing — the security offer and the debt-sweep cap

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

## Debt-sweep cap

PLAN §8 loops the debt-sweep judge → fix until a severity band is met, never an empty findings list: no `blocker` and no `structural` finding open on the debt axis, and `Conformance: clean`.

- An open `nit` is the loop's named residual, relayed to the operator verbatim under the residual exception in `_shared/reporting.md`. PLAN records it in the ledger.
- A hard cap of three judge → fix rounds: past the third the loop is repairing its own repairs.
- At the cap with a `blocker` or `structural` finding still open, the operator picks, never you: accept the residual, grant a stated number of further rounds, or send the remainder back to §7 as its own slice.
- Under a ROADMAP or AUTO the policy accepts only a `nit` residual at the cap; an open `blocker`, `structural` or conformance finding sets the change aside, or parks the run, as `_shared/unattended.md` states.
