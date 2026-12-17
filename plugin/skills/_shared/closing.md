# Closing — the security offer and the debt-sweep cap

PLAN §8, QUICK §4 and DEBUG §5 close through the two contracts below; each mode states only its own parameter.

## Security offer

Trigger: the change touched auth, payments or a data model (schema, migration or persisted type). PLAN reads it from the categories the ledger recorded; QUICK and DEBUG from the change itself.

You offer and recommend a security review before any commit, and PLAN also before any push or PR. It runs only on acceptance; declining proceeds.

1. On acceptance invoke the security-pass judge, which runs in its own fresh, isolated context, and relay its markdown report to the operator verbatim.
2. Its ARGUMENTS carry the base ref: PLAN passes each repository's base ref; QUICK and DEBUG pass none, since they track no branch model. Their review reads the pending working-tree diff, because after the commit nothing is left to review.
3. Fixes the operator accepts go through the `oso-applier` agent as judge findings under QUICK, never inline; under PLAN and DEBUG by the threshold in `_shared/reporting.md`, the `oso-applier` agent as judge findings when delegated.
4. Re-run the security-pass judge after each fix until it returns `Security Pass: clean`.
5. On `Security Pass: findings`, the operator decides between fixing through that same loop and explicitly accepting the residual.
6. On `Security Pass: blocked` the review never ran: resolve what it names missing with the operator and invoke it again fresh. Never treat the missing review as clean.
7. PLAN only: a native review covering just the pending fragment, not the full committed range, is a coverage gap to name to the operator, not a clean result.

## Debt-sweep cap

PLAN §8 and DEBUG §5 loop the debt-sweep judge → fix until a severity band is met, never an empty findings list: no `blocker` and no `structural` finding open on the debt axis. PLAN also needs `Conformance: clean`; DEBUG's bar is the debt axis alone.

- An open `nit` is the loop's named residual, relayed to the operator verbatim under the residual exception in `_shared/reporting.md`. PLAN records it in the ledger; DEBUG in the close's session summary.
- A hard cap of three judge → fix rounds: past the third the loop is repairing its own repairs.
- At the cap with a `blocker` or `structural` finding still open, the operator picks, never you: accept the residual, grant a stated number of further rounds, or send the remainder back as its own slice (PLAN: to §7; DEBUG: to §4 as its own apply/verify pass).
- PLAN only: under a ROADMAP or AUTO the policy accepts only a `nit` residual at the cap; an open `blocker`, `structural` or conformance finding sets the change aside, or parks the run, as `_shared/unattended.md` states.
