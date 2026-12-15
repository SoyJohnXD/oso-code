# Fix rounds — after a verifier `fail`

The slice is PLAN's wave member or DEBUG's `fix`; the record, PLAN's ledger or DEBUG's diagnosis. A red slice keeps its tree; journal the red.

**The rounds.** Loop apply → verify for at most two fix rounds, read from `oso-state report`'s `active slice` row; each wave slice counts its own.

1. Round 1 continues the same applier on its tier with the verifier's findings verbatim, each with `file:line` and evidence, never your summary. Register it `oso-state applier-launch <slice> <model> <effort> <risk> continued <child>`. A slice you wrote, you fix. A continuation that fails to start goes fresh with the reason; `continue_fixes: off` makes round 1 fresh.
2. Round 2 relaunches a fresh `oso-applier` one tier up (light → default → strong, or the next distinct model). A light launch that cannot start relaunches on default, uncounted, journaled.

A refuted claim among the `claims:` lines is a finding and rides the same fix. A slice turning high mid-fix becomes yours when it sits in the main checkout, and goes to a fresh high-tier applier in its worktree otherwise.

**Re-verify.** When every finding carries `recheck:`, run `oso-state recheck`; only its `recheck-pass` counts. Otherwise launch a fresh delta verifier on the fixer's tier or above, with `previous_findings`. In a wave: `oso-state recheck <slice>` and `green_slice=<slice>`.

**Markers.** `oso-state mark <diagnosed|escalated|empty-result>`; in a wave always pass the slice (`oso-state mark diagnosed <slice>`), else it lands on `wave-<n>`; DEBUG passes none.

**Two rounds still red.** Unasked, launch a fresh read-only diagnosis agent (host explorer, strong tier, `strong-launch` reason recorded first) that reproduces the failing check and names cause and a changed strategy. Journal it, run `oso-state mark diagnosed`, fix under it.

**Escalation.** At most two more fix rounds follow; `oso-state applier-launch` refuses a fifth fix launch for a slice unless it is escalated. Still red, the operator picks: grant more rounds (counted from the row's rounds at the grant, journaled then), take the remainder out as its own slice (its rounds count from zero), or accept the residual (only `nit`, never `blocker` or `structural`). Run `oso-state mark escalated` while the slice is armed; journal it. Under AUTO an escalation parks the run, and granting extra rounds is the operator's alone.

**An integration-gate fix** enters as a new slice with its own budget, per the red-gate route in `_shared/waves.md`.

**An empty, cut or malformed result** is no verdict: run `oso-state mark empty-result` (counts one round) and relaunch the same role with the reason verbatim.

**`blocked`.** An applier's goes to the operator as a question round; record the answers, then complete the slice per `_shared/reporting.md`. Two consecutive `blocked` reports on the same slice escalate it, and under AUTO that parks the run. A verifier's `blocked`: resolve what it names, relaunch it.

**Findings you may not overrule.** The rubric's four no-exception rules settle a failed slice. Never overrule, filter, soften or reinterpret that finding, nor steer a judge away from it: fix it, or escalate with options. If the operator rules to keep it, record their words verbatim as a dated `Operator ruling` amendment via `mem_update`, naming `file:line` and rule, then relaunch a fresh verifier. This binds verdict authority, not information flow: the bare dispositions a close hands its judges stand outside it.
