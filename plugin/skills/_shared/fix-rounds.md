# Fix rounds — after a verifier `fail`

The one loop PLAN and DEBUG run when a verifier fails a slice. Two terms carry the difference between them:

- **The slice** — PLAN's member of the armed wave, or DEBUG's `fix`.
- **The record** — PLAN's frozen ledger, or DEBUG's frozen diagnosis, which travels as a ledger.

A red slice keeps its tree. Journal a red when it starts rather than re-running a check to rediscover it.

**The rounds.** Loop apply → verify for at most two fix rounds, read from `oso-state report`'s `active slice` row; inside a wave each slice counts its own.

1. Round 1 continues the same applier — the slice's author, on its tier — with the verifier's findings verbatim: each with its `file:line` and the evidence the verdict recorded, never your summary, so the fix answers the finding that was made. Register it as `oso-state applier-launch <slice> <model> <effort> <risk> continued <child>`; your host's reference file binds how the continuation reaches the child. A slice you wrote, you fix. A continuation that fails to start goes fresh with the reason, and `continue_fixes: off` in the model profile makes round 1 fresh from the start.
2. Round 2 relaunches a fresh `oso-applier` one tier up — light → default → strong, or the next distinct model where two tiers name the same one — on the same record, otherwise unchanged. A light launch that cannot start relaunches on default, uncounted, journaled.

A refuted claim among the verdict's `claims:` lines — a criterion self-reported and not observed — is one of the findings and rides the same fix. A slice turning high mid-fix becomes yours when it sits in the main checkout, and goes to a fresh high-tier applier in its worktree otherwise.

**Re-verify.** When every finding carries `recheck:`, run `oso-state recheck`: it runs the judge's own commands in the slice's tree, and only its `recheck-pass` counts as the slice's pass. Otherwise launch a fresh delta verifier on the fixer's tier or above, carrying `previous_findings`. Inside a wave, both name the slice: `oso-state recheck <slice>`, and the green window's `green_slice=<slice>`.

**Markers.** `oso-state mark <diagnosed|escalated|empty-result>` writes against the armed slice. Inside a wave, always pass the member: `oso-state mark diagnosed <slice>`; without it the marker lands on `wave-<n>`. DEBUG arms no wave and passes none.

**At two rounds still red — diagnosis.** Without asking the operator, launch a fresh read-only diagnosis agent (the host's explorer, on the strong tier with its `strong-launch` reason recorded first) that reproduces the failing check and names the cause with evidence — `file:line`, check output, the finding — and a changed strategy. Journal it, run `oso-state mark diagnosed`, and apply the next fix under it.

**Two more rounds, then escalation.** At most two more fix rounds follow, read as the row's "since diagnosis"; `oso-state applier-launch` refuses a fifth fix launch for a slice unless it is escalated. Still red, the operator picks: grant more rounds (counted from the row's rounds at the grant, journaled then), take the remainder out as its own slice, or accept the residual. A residual is only a remainder of `nit` findings, never a `blocker` or `structural` one; the verifier tags every finding with that tier. On the route taken, run `oso-state mark escalated` while the capped slice is still armed and journal it; your flow names where else it is recorded. A remainder slice arms under its own name, so its rounds count from zero. Under AUTO an escalation parks the run, and granting extra rounds is the operator's alone.

**An integration-gate fix** enters as a new slice with its own budget, bounded by the red-gate route in `_shared/waves.md`.

**An empty, cut or malformed result** is never a verdict. For an applier, run `oso-state mark empty-result`, which counts one round against the cap, and relaunch the same role with the reason verbatim; the applier is told to audit what is on disk before writing.

**`blocked`.** An applier's `blocked` goes to the operator as a question round; the answers are recorded in the record, and the slice is completed — inline or by a fresh applier, as `_shared/reporting.md` guides — on the updated record. Two consecutive `blocked` reports on the same slice escalate it, and under AUTO that parks the run. A verifier's `blocked`: resolve what it names, then relaunch the verifier, not the applier.

**Findings you may not overrule.** The rubric's four no-exception rules — its three Hard blockers and the inline-comment debt class — settle a slice they failed. Never overrule, filter, soften or reinterpret that finding, and build no payload that steers a judge away from one. There are two routes: fix it, or escalate it to the operator with options and tradeoffs. If they rule to keep it, record their words verbatim as a dated `Operator ruling` amendment to the record via `mem_update`, naming the finding's `file:line` and rule, then relaunch a fresh verifier. This binds verdict authority, not information flow: the bare dispositions a close hands its judges stand outside it.
