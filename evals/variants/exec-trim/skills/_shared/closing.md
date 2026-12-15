# Closing — the security offer and the debt-sweep cap

## Security offer

Trigger: the change touched auth, payments or a data model (PLAN: the ledger's categories). Recommend a security review before any commit (PLAN also before any push or PR); it runs only if accepted.

1. Invoke the security-pass judge fresh, relay its report verbatim.
2. ARGUMENTS carry the base ref: PLAN passes CHANGE BASE (none if the Verification row says `none`); QUICK and DEBUG pass none, so their review reads the pending diff, because after the commit nothing is left to review.
3. Accepted fixes go to the `oso-applier` agent as judge findings, never inline under QUICK; under PLAN and DEBUG by `_shared/reporting.md`'s threshold.
4. Re-run it after each fix until `Security Pass: clean`.
5. `Security Pass: findings`: operator: fix or accept.
6. `Security Pass: blocked`: resolve what it names, invoke fresh; never clean.
7. PLAN only: a review of just the pending fragment is a coverage gap.

## Debt-sweep cap

PLAN §7 and DEBUG §5 loop judge → fix until no `blocker` and no `structural` finding is open on the debt axis, never an empty list; PLAN also needs `Conformance: clean`.

- An open `nit` is the named residual, relayed under `_shared/reporting.md`'s residual exception (recorded in PLAN's ledger, DEBUG's session summary).
- Cap: three judge → fix rounds. At the cap with a `blocker` or `structural` open, the operator picks, never you: accept the residual, grant a stated number of rounds, or send the remainder back as its own slice (PLAN §6, DEBUG §4). Under a ROADMAP the policy picks or the change is set aside.
