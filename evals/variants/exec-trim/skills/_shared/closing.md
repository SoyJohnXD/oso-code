# Closing — the security offer and the debt-sweep cap

## Security offer

Trigger: the change touched auth, payments or a data model. Offer a security review before any commit (PLAN also before any push or PR); it runs only if accepted.

1. Invoke the security-pass judge fresh; relay its report verbatim.
2. ARGUMENTS carry the base ref: PLAN passes CHANGE BASE (none if the Verification row says `none`); QUICK and DEBUG pass none.
3. Accepted fixes go through the `oso-applier` agent as judge findings: always under QUICK, by `_shared/reporting.md`'s threshold under PLAN and DEBUG.
4. Re-run the judge after each fix until `Security Pass: clean`.
5. `Security Pass: findings` — the operator picks fixing or accepting the residual.
6. `Security Pass: blocked` — resolve what it names, invoke fresh; never clean.
7. PLAN only: a review of just the pending fragment is a coverage gap, not clean.

## Debt-sweep cap

PLAN §7 and DEBUG §5 loop debt-sweep judge → fix until no `blocker` and no `structural` finding is open on the debt axis; PLAN also needs `Conformance: clean`.

- An open `nit` is the named residual, relayed under `_shared/reporting.md`'s residual exception (PLAN records it in the ledger, DEBUG in the session summary).
- Cap: three judge → fix rounds. At the cap with a `blocker` or `structural` open, the operator picks: accept the residual, grant rounds, or send the remainder back as its own slice (PLAN: §6; DEBUG: §4). Under a ROADMAP the policy picks, or the change is set aside.
