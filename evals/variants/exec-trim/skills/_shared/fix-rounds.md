# Fix rounds — after a verifier `fail`

Run by PLAN and DEBUG when a verifier fails a slice. The slice is PLAN's wave member or DEBUG's `fix`; the record is PLAN's ledger or DEBUG's diagnosis. A red slice keeps its tree; journal the red.

**The rounds.** Loop apply → verify for at most two fix rounds, read from `oso-state report`'s `active slice` row; each wave slice counts its own.

1. Round 1 continues the same applier on its tier with the verifier's findings verbatim, each with `file:line` and evidence. Register it `oso-state applier-launch <slice> <model> <effort> <risk> continued <child>`. A continuation that fails to start goes fresh with the reason; `continue_fixes: off` makes round 1 fresh.
2. Round 2 relaunches a fresh `oso-applier` one tier up (light → default → strong, or the next distinct model), same record. A slice turning high mid-fix goes to a fresh high-tier applier. A light launch that cannot start relaunches on default, uncounted, journaled.

A refuted claim among the verdict's `claims:` lines is a finding and rides the same fix.

**Re-verify.** When every finding carries `recheck:`, run `oso-state recheck`; only its `recheck-pass` counts. Otherwise launch a fresh delta verifier on the fixer's tier or above with `previous_findings`. In a wave: `oso-state recheck <slice>` and `green_slice=<slice>`.

**Markers.** `oso-state mark <diagnosed|escalated|empty-result>`; in a wave always pass the slice (`oso-state mark diagnosed <slice>`), else it lands on `wave-<n>`. DEBUG passes none.

**Two rounds still red — diagnosis.** Without asking, launch a fresh read-only diagnosis agent (host explorer, strong tier, `strong-launch` reason recorded first) that reproduces the failing check and names cause and a changed strategy. Journal it, run `oso-state mark diagnosed`, fix under it.

**Escalation.** At most two more fix rounds follow; `oso-state applier-launch` refuses a fifth fix launch for a slice unless it is escalated. Still red, the operator picks: grant more rounds, take the remainder out as its own slice, or accept the residual (only `nit` findings). Run `oso-state mark escalated` while the slice is armed and journal it. Under AUTO an escalation parks the run.

**An integration-gate fix** enters as a new slice with its own budget, bounded by the red-gate route in `_shared/waves.md`.

**An empty, cut or malformed result** is never a verdict: run `oso-state mark empty-result` (counts one round) and relaunch the same role with the reason verbatim.

**`blocked`.** An applier's goes to the operator as a question round; record the answers, then complete the slice per `_shared/reporting.md`. Two consecutive `blocked` reports on the same slice escalate it. A verifier's `blocked`: resolve what it names, relaunch the verifier.

**No overruling.** The rubric's four no-exception rules settle a failed slice: fix it, or escalate with options. If the operator rules to keep it, record their words verbatim as a dated `Operator ruling` amendment to the record via `mem_update`, naming `file:line` and rule, then relaunch a fresh verifier.
