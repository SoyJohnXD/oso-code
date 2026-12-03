# Closing — the security offer and the debt-sweep cap

PLAN §7, QUICK §4 and DEBUG §5 close through the two contracts below. Each mode states only its own parameter.

## Security offer

Trigger: the change touched auth, payments or a data model (schema, migration or persisted type). PLAN reads it from the categories the ledger recorded; QUICK and DEBUG read it from the change itself.

You offer AND recommend a security review before any commit; PLAN also before any push or PR. Never invoke without acceptance; declining proceeds.

1. On acceptance invoke the security-pass judge, which runs in its own fresh, isolated context, and relay its markdown report to the operator verbatim.
2. Base ref in its ARGUMENTS: PLAN passes CHANGE BASE, and no ref at all when the Verification row says `none`; QUICK and DEBUG pass none, since they track no branch model. Their review reads the PENDING working-tree diff, because after commit there is nothing left to review.
3. Fixes the operator accepts route by mode: QUICK always through the `oso-applier` agent as judge findings, never inline; PLAN and DEBUG by the threshold in `_shared/reporting.md`, the `oso-applier` agent as judge findings when over it. An applier fix runs on the model the profile names for its role, named in the Launching milestone.
4. RE-RUN the security-pass judge after each fix until it returns `Security Pass: clean`.
5. On `Security Pass: findings`, the operator decides between fixing through that same loop and explicitly accepting the residual.
6. On `Security Pass: blocked` the review never ran: resolve what it names missing with the operator and invoke it again fresh. Never treat the missing review as clean.
7. PLAN only: a native review covering just the pending fragment, not the full committed range, is a coverage gap to name to the operator, never clean.

## Debt-sweep cap

PLAN §7 and DEBUG §5 loop the debt-sweep judge → fix under one exit bar, a severity BAND and never an empty findings list: no `blocker` and no `structural` finding open on the debt axis. PLAN also needs `Conformance: clean`; DEBUG's bar is the debt axis alone.

- An open `nit` is the loop's NAMED RESIDUAL, relayed to the operator verbatim under the residual exception in `_shared/reporting.md`. PLAN records it in the ledger; DEBUG in the close's session summary.
- HARD CAP three judge → fix rounds: past the third the loop is repairing its own repairs.
- At the cap with a `blocker` or `structural` finding still open, the OPERATOR picks and you never pick for them: accept the residual, grant a stated number of further rounds, or send the remainder back as its own slice (PLAN: to §6; DEBUG: to §4 as its own apply/verify pass).
- Under a ROADMAP the policy picks at the cap, or the change is set aside. PLAN only.
