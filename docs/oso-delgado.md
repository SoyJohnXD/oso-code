# oso-delgado: working copy of the active plan

The durable records are the Engram topics `oso/oso-delgado/intent`, `oso/oso-delgado/ledger` and `oso/oso-delgado/plan`. This file is a readable copy for review: order, dependencies, acceptance and what is pending. When the two disagree, the ledger wins and this file is corrected.

Branch `oso-run/oso-delgado`, base `308b3702` (tip of the ablation branch), disposition NORMAL, per-unit commits, no push.

## Intent

Make oso deliver what the ablation (`evals/measurements/ablation-report.md`) showed it is worth, plans the operator decides and code written to the rubric, at a cost close to the plain model. Keep only the pieces measured to pay, lean on native Claude Code and OpenCode features for the rest, and measure planning before changing it. Planning depth, intent first, front-surface mockups and the states × viewports flow, the zero-warnings bar and the no-inline-comments rule stay as they are.

## Decisions

D1 to D22 are frozen in the ledger and unchanged. The ones every later step leans on:

- D2: planning is measured with a simulated operator that answers from a hidden key.
- D3, D4, D5, D6, D10: thin execution, debt-sweep as the final reviewer, a green receipt bound to the file state, out-of-plan files warned and recorded, findings fixed or left pending for the operator, never dismissed by the model.
- D9: planning changes are the operator's decision at a checkpoint after the planning measurement.
- D11: acceptance on tasks d, f, h, i, j, k, l (quality within 0.5 of current oso, control and scope equal or better, cost at most 2× the plain model).
- D16: spend is approved per batch, 80 USD cap per measurement.
- D19: structure tests change with the prose; gate and state contracts change only where a decision names them.
- D22: measurement is Claude Code only; OpenCode is built and covered by its own suite.

Amendments: A1 standards passes S13, S14, S15; A2 permission host plus hook for the question tool under `claude -p`; A3 planning measured on tasks m and n with a blind plan-quality rubric, and the checkpoint may keep or deepen planning depth, never cut it.

### A4 (approved by the operator, 2026-12-15, through the coordinator)

1. Fix the evaluation biases before any spend, then finish S4b.
2. S5 measures plans on m, n and an inverse case whose repository already answers most decisions; it compares native Claude planning; it separates the review brief from the model (Sonnet with a plain reviewer, Sonnet with the debt-sweep brief, Opus with the debt-sweep brief). D9, D16 and the standards passes S13 to S15 stay.
3. S6 to S10 build thin execution with receipts that name what was really run, the rubric, per-unit commits and one final independent review; findings and material changes stay under operator control; the OpenCode native Plan agent spike stays; native explorers replace oso-explorer only where parity is proven; AUTO, `/quick`, `/debug`, `/roadmap` and memory keep working.
4. Execution adapts to risk and dependencies, planned in S10b: concurrent tool calls, parallel research, writes delegated only when that pays, independent work unblocked, and every change of default measured against waves first.
5. S11 and S12 compare cleanly: a cross matrix of plan (native, oso) × execution (native, thin), cost per success, latency, quality per dimension, control, rework, recovery, large real scenarios and a frontend scenario; OpenCode parity is reported separately.

### A5 (approved by the operator, 2026-12-15)

When the planner requests approval, confirm only the original goal for planning. Apply the same limit through the question tool and turn-end replies. Other questions outside the key retain the D2 answer. The second pilot exposed the need for this exception. The third pilot surfaced a request to freeze the ledger that repeated earlier answers in its preamble. Ignore that recap when answering a request for approval. The first three pilots were excluded. The operator authorized up to three additional pilots, with correction between attempts and a USD 30 total across every attempt. Expand S5 only after a clean pilot.

### A6 (approved by the operator, 2026-12-16)

Measure five dimensions separately. Keep D11 as the acceptance rule. Target parity with native functionality, preserved planning depth and code quality, zero invented critical decisions, warnings and needless comments, near-native small-task latency and faster large tasks. The later cost target is 1.5× native. Report tradeoffs per dimension without a composite score.

1. S5a calibrates a blind, independent semantic classifier on the six excluded conversations and bilingual controls. Only code can provide keyed answers, remember prior answers and enforce A5. The classifier sees the current message, neutral topic definitions and previously answered IDs. It has no tools, answer key, planner or arm label. It cannot grant approval or trigger delivery. S5b compares planning only after calibration and a clean paired pilot. S5c separates reviewer model from review brief. D16 applies to every paid batch.
2. S11 crosses native and oso planning with native and oso execution. Grade original plans first. Give each executor the same approved business decisions, equivalent verification and the same starting snapshot. Record any corrections needed to reconcile each plan. Attribute planning and execution costs separately.
3. Assess shipped behavior with hidden tests and edge cases. Judge readability, maintainability, architecture, reuse, scope, comments and discipline blind, with Claude and GPT independently. Track disagreements, duplicate scores, repeated successes, human interventions, recovery, latency and cost per successful result. Report common outcomes separately from workflow compliance.
4. S10b and S11 compare native, historical waves, thin execution with final review and adaptive execution. Cover tiny fixes, simple features, independent modules, shared refactors, risky migrations, frontend states and viewports, large projects and interruption. Measure concurrent work, idle time, duplicated context and rework against elapsed time and quality.
5. Track friction per run. Record denied tools, unnecessary questions, forced agents, redundant checks, procedural time, instruction tokens and errors caused by process. Distinguish necessary controls from avoidable overhead. Mark unobservable fields unknown. Preserve real verification, user authority, recovery and the code bar. Require evidence for default changes.

### A7 (approved by the operator, 2026-12-16)

Build before the measurement is finished, one piece at a time, as reversible variants that change no default.

1. Order (amends D20): A1 green receipt (S6) and A2 scope warning (S9), sharing one reading of the approved plan; then C, a planning variant beside the current `/plan`; then B1, thin execution prose (S10) as an option that keeps AUTO, resume, memory and `/roadmap`. Paid validations follow, each approved under D16. No default changes before S10b.
2. A1 and A2 are enforced only on the thin path, so current execution keeps working until B1 uses them.
3. D9 stands: the planning variant becomes the default only by the operator's decision on data, with S14 at that checkpoint. D14 and A4 are narrowed: S5b becomes one current/variant pair per task on m, n and o, same model, operator, key and limits; each arm takes its own turns; a simulator failure excludes the pair and the work goes on. The plan is judged as handed over with the freeze still pending, since the simulated operator cannot grant it.
4. D21 stands as the gate before debt-sweep changes and before thin execution becomes the default, not before building. S5c becomes the reviewer validation (B2), which then removes model-dismissed findings (D10) and the duplicate bar on the thin path.
5. S7 and S8 leave the critical path; S10 no longer waits for S7.
6. D3, D5, D6, D10, D11, D12, D13, D16, D18, D19, A3, A5 and A6 are unchanged.

### A8 (approved by the operator, 2026-12-17)

1. D9 is settled on the [oso-next-02](../evals/measurements/oso-next-02.md) data: `plan-next` becomes oso's plan skill. The current `/plan` stays explicitly available until the promotion lands and is verified.
2. The promotion is reviewed independently in parallel with the work: the S14 standards pass and a promotion-readiness review of every reference to the current `/plan`.
3. D21 is decided by the reviewer trials, reduced from 12 to 6: k and l once each under `s5-plain-sonnet`, `s5-debt-sonnet` and `s5-debt-opus`.
4. S11's cross matrix, S7, S8 and S10b leave this version for the backlog. S12 report, changelog and the close stay.

### A9 (approved by the operator, 2026-12-17)

1. Thin execution becomes the default everywhere: attended runs, AUTO, `/roadmap`, frontend changes and OpenCode all adopt it. Waves are no longer the default path for any surface.
2. Under AUTO, a severe final-review finding left unresolved stops the run and waits for the operator; no PR opens. Minor findings go to the report.
3. A change that spans several repositories is one plan that touches them all, not one plan per repository. Execution commits each slice in its own repository; the final review runs per repository, plus one cross-repository conformance check against the plan.
4. D21 trial results (one run each on k and l, all pass): `s5-plain-sonnet` USD 0.54, `s5-debt-sonnet` USD 0.57, `s5-debt-opus` USD 0.88. All three caught the double refund and the duplicate sku; Opus also caught the unsafe-integer cents and two out-of-plan defects, plain Sonnet the `-0` cents bug. With one run per cell this is a direction: the final reviewer stays the debt-sweep judge on Opus, as [oso-next-02](../evals/measurements/oso-next-02.md) records.

Planning intent, in the operator's words: plans equal or better, fluid and dynamic. The developer keeps control of what is built. Every implementation, architecture or form decision the model would take is proposed with its evidence and confirmed by the operator, never taken silently; the repository's own answers are cited, not asked. The depth valued most is finding what is related but not visible at first sight, so a change neither breaks something nor departs from the project's consistency.

## State, reconciled with git and the run journal

| Step | State | Evidence |
|---|---|---|
| S1 simulated operator | done | `c14fbef4`, fix `66a7d53d`; journal: wave 1 closed, bar 3977/0, opencode 210/0 |
| S2 scripted blind judging | done | `729c69b7`, follow-up `ea25c5c0` |
| S3 solo-debt variant | done | `7e512d93` |
| S4 planning task m | done | `76637617`, fix `0f49fddf`; journal: wave 2 closed |
| S4a evaluation biases (A4.1) | reviewed and corrected offline | `1e9da660` k prompts, `5c03b3fe` blind exclusions, `d68a6e11` hidden checks, key isolation, common outcome, `10042d8e` whole-run budget; offline tests only |
| S4b tasks n and o, operator grading, blind plan judging | reviewed and corrected offline | `43d856f3` tasks n (the interrupted session's fixture, finished) and o, grading; `5f36f60e` plan bundling, rubric, calibration; bar: build, typecheck, test 4073 (4020 pass, 53 skipped, 0 fail), check, fallow, opencode 210/0, zero warnings |
| S5a operator calibration | [65 inputs processed](../evals/measurements/operator-calibration-02.json), 65 replies match after offline correction | [Pilot and calibration record](../evals/measurements/oso-delgado-pilot.md) · USD 1.7599552 cumulative before the pair |
| S13 standards baseline | reviewed independently | [Baseline metrics](../evals/measurements/oso-delgado-s13.json) at `308b3702` · no paid evaluation runs |
| Checkpoint (D9, D21) and S14 | pending | operator |
| S5b planning | [first completed pair](../evals/measurements/operator-pair-02.json) on m, Sonnet | 3 of 18 usable plans, one unpaired on n, [first blind review complete](../evals/measurements/oso-delgado-pilot.md#independent-review-of-the-saved-planning-pair) |
| S5b planning, three arms (native, `/plan`, `plan-next`) | one run per arm on m, n and o, Sonnet | [oso-next-01](../evals/measurements/oso-next-01.md): plan-next raised 14 of 14 hidden decisions, native 9, `/plan` 7; remeasured after the operator's changes, plan-next raised 13 of 14 at USD 0.94 for the three tasks, against `/plan`'s 0.83 and native's 0.28 |
| S5b planning, three runs per arm, and plan-next thin execution | runs 2–3 per arm on m, n, o; plan-next thin on k and l ×2, Sonnet | [oso-next-02](../evals/measurements/oso-next-02.md): automatic shares of hidden decisions raised are plan-next ~86%, native ~67%, `/plan` ~48%, but a hand read found `/plan` undercounted, so the lead is not measured; blind plan judges split (Claude 4.33 for plan-next, GPT 3.56); thin execution 4/4 at USD 0.35–1.14 with code quality equal to `/plan` waves; one run skipped the final review and two reviewed incompletely |
| S5c reviewer trials | pending | 12 trials |
| S6 green receipt (A1) | built under A7, thin path only | `78488b6c`, review fixes `fb2c78c6`, `ff8ced03`, `bbffb533`; [details below](#a7-build-2026-12-16) |
| S9 scope warning (A2) | built under A7, approved by independent review | `c3404607`, fixes `fb2c78c6` |
| C planning variant `/oso-code:plan-next` | built under A7, Claude Code only | `a8f6a0bd`, `3b490d47`, `07a10031`, `2b3c7d71`, `c8dc8d5a` |
| S10 thin execution (B1) | built inside `plan-next` under A7 | `07a9756b`, `2b3c7d71`, `c8dc8d5a` |
| S7, S8, S10b | pending | off the critical path (A7.5) |
| S11, S15, S12 | pending | spend approval for S11 |

**Stop recorded on 2026-12-16.** All six attempts on m were excluded. See the [accounting](../evals/measurements/oso-delgado-pilots.json). The last operator reply explicitly requested handover before decision rounds. Removing that direction and regrading the saved plan cannot recover an unobserved conversation. The six attempts left USD 28.2717528 before calibration.

**S5a on 2026-12-16.** The operator authorized one classifier-only batch up to USD 3 within the prior balance. Haiku identified a plan freeze but marked two bundled choices as proposals. The stop rule fired after USD 0.0004336. USD 28.2713192 remains unspent. That batch ended without any planning runs. The experimental responder withholds approval proposals and preserves raw classifier errors for scoring. The next batch tested the revised prompt.

**D16 combined batch, 2026-12-16.** The operator approved up to USD 10 from the remaining balance. Run the 65 fixed inputs once with Haiku. Finish scoring isolated classification disagreements and check their effect on replies. Account for invalid output and all costs. If the operator respects the decisions, compare one Sonnet plan per arm on m. Stop the comparison on evidence of bias. No further trials, reviewers or judges in this batch.

For both arms preserve the same answer key and original goal. A label discrepancy alone is diagnostic. Review differences in replies against the frozen reference. A wrong or missing business answer, an unauthorized approval or delegation, or a direction to hand over the plan disqualifies that operator. Keep the reference and the observed result unchanged. A complete replay can verify a correction to the reply logic using retained classifications. A changed classifier prompt needs fresh evidence.

The combined batch spent USD 0.0312744 on the 65 inputs. Haiku returned 64 valid classifications, with 59 matching replies, five differences and one invalid classification. All six exceptions involved the expiry boundary in m. Its key leaves this decision open. The responder now handles that off-key question using the existing expiry boundary pattern from o. The frozen reference, prompts and raw output remain unchanged. All 65 replies matched on replay. This is a correction on the calibration data, with no independent estimate of accuracy. The first live arm was inspected before launching the second.

**D16 stop.** Native Sonnet attempted four questions at once. The hook failed before the first classifier call. The host denied the questions and the plan was submitted without answers. Exclude this session and leave the oso arm unrun. The batch cost USD 0.1649222 including calibration. Cumulative USD 1.893603, remaining USD 28.106397. The first pair authorization is closed. An offline replay verified the hook connection with the same four questions and a stub classifier. No conclusions about planning quality or model choice follow from this failed pair.

**D16 paired retry.** On 2026-12-16 the operator authorized only one native and one oso plan with Sonnet, the calibrated operator and a shared USD 8 maximum. Stop on bias. No new calibration, judges or retries.

**Pair complete, 2026-12-16.** [Both plans](../evals/measurements/oso-delgado-pilot.md#paired-planning-retry) reached handover without building. The USD 8 batch is closed at USD 0.4394315. Cumulative S5 spend is USD 2.3330345, leaving USD 27.6669655 unspent. The blind bundle contains two runs, two anchors and a duplicate. At batch close the bundle was unscored. The paired observation is descriptive, with question-option visibility and automatic grading limitations. Do not infer a quality winner.

2026-12-16 D16. The operator authorized up to USD 27.66 from the remaining USD 27.6669655 for the 16 remaining plans and 12 reviewer trials, using evaluation credentials after local checks pass. Stop for bias or the cap. No automatic retries or expansion. D17 uses fresh session judges for blind reviews. Keep D9 and D21 open. For D9 consider a short path for small changes that loads references on demand, groups consequential business questions and leaves routine engineering choices to the planner. Retain explicit scope, real approval, evidence, verification, the code bar and recovery. Test this hypothesis on a small change and a more complex integration before changing defaults.

**[Shipping stop](../evals/measurements/oso-delgado-pilot.md#shipping-pair-stopped-on-a-premature-answer).** The operator disclosed seven keyed answers to a future agenda on n. Keep native unpaired and exclude the affected oso plan. The batch closed at USD 0.6643052, cumulative USD 2.9973397. USD 27.0026603 remains unspent. No automatic retry. S5c uses frozen specifications and does not invoke the simulated planning operator.

## A7 build, 2026-12-16

Claude built each piece; GPT-6.3 Astra (high) reviewed and verified each one independently, read-only, in temporary clones. The operator asked that review stay proportionate: only what is severe or plausible in real use.

- **Green receipt (S6).** `oso-state verify` runs the armed slice's approved Verify commands with `bash -o pipefail` from the repository top and records a receipt bound to the plan digest and the working tree. Every attempt is recorded before anything runs, so a failed or killed verify withdraws the earlier green. The Verify field parses whole or not at all: commands in backticks before `failing-check:`, or `Verify: Verify-exception: <reason>`. On the thin path both commit layers check the receipt against the files being committed. The PreToolUse gate accepts only a plain `git commit` with known options. `verify` refuses where oso's git pre-commit hook does not run or is not executable. A slice armed outside the approved plan, such as the close, keeps the classic `verify_green` rail.
- **Scope warning (S9).** Staged files outside the approved plan's `Files` warn at commit without blocking. They are recorded and shown with the Verify exceptions in `oso-state report`, scoped to the approved plan held now. By operator decision the comparison is plan-wide, not per slice.
- **`/oso-code:plan-next` (C).** A planning variant beside the unchanged `/plan`, Claude Code only until D9. Its additions:
  - It sizes the change, which decides the planning depth; `/plan`'s planning floor runs at every size.
  - It maps change impact: code dependencies, traceability outside the code, consistency, and cross-project contracts.
  - It challenges a request that the evidence or the standards contradict.
  - Every decision the operator owns arrives with two or three viable options, the recommended one first; nothing freezes without explicit settlement.
  - Before slicing, the operator confirms Mermaid diagrams. By operator decision small changes skip them.
- **Thin execution (B1).** It lives inside `plan-next`, the default there when per-slice commits are on and a base ref exists.
  1. On approval the plan is published from `.git/oso-approved-plan.md`. The file is never tracked, and resume republishes from it.
  2. Each slice is armed, built in the main conversation to the rubric, verified with `oso-state verify`, committed plainly, and closed.
  3. The close runs the full bar once, then debt-sweep as the final reviewer.
  4. The model never dismisses a finding: an operator decision stays `pending-operator`, is listed first in the final report, and never parks AUTO.
- **Left out on purpose.** The AUTO park and resume behavior inherited from `/plan` §0 is pre-existing `/plan` behavior.

## A9 build: one thin /plan, waves deleted

A10 (approved by the operator, 2026-12-17): waves are deleted, not kept as an option. Parallel work is the host model's own on request, not oso's machinery. `/quick` and `/debug` keep their own flows this version; only their wave references go.

Engineering choices, mine, changeable by the operator:

- **One `/plan`.** `plan-next` becomes `plugin/skills/plan/SKILL.md`, self-contained: the parts it borrowed from the old `/plan` (§0 resume and preferences, ledger save, approval steps, debt-sweep close) are folded in, and `plan-next/` is removed.
- **Fallbacks that used to fall to waves now stop with a concrete ask.** A dirty tree in a repository the plan touches: commit or stash it first, never discarded. oso's git hook missing: verify already refuses with the fix line; the disposition check runs it before approval so the plan never starts on a repository it cannot commit in.
- **Resume checks the approved plan's digest** against the published file before republishing; a mismatch stops and asks.
- **AUTO with a severe final-review finding left open** (blocker or structural debt, or a conformance gap) parks the run; no PR opens (A9.2).
- **Multi-repository execution** (A9.3). Each slice carries `Repo:` (a path relative to the planning repository, `.` by default). The approved plan is published into every touched repository with the same digest; each slice is armed, verified, committed and closed from its own repository. The close runs the bar and the debt-sweep per repository, then one conformance pass over the cross-repository contracts in the ledger. Under AUTO each repository gets its own `oso-run/<change>` branch and PR.
- **The launch window** that waves anchored to the wave start is anchored to the slice's arm time, so an unanswered launch never stays open forever.
- **OpenCode debug** launches its fix child through the host's own task tool once `oso_wave` goes.
- **Evals.** Tasks d, f, g and h exist only to exercise waves and are retired; their measurements stay as history. k and l take the thin prompts as their task text. Variants `exec-trim` and `no-self-check` go; `plan-next` becomes the default arm.

Astra's review of this plan (2026-12-17) changed the order and added core work:

- **One landing, not six.** Core deletion breaks the OpenCode bundle and the evals typecheck at once, and the prose change breaks the eval variants, so B1, B2, B4 and the dependent part of B5 land together at one green bar.
- **Multi-repository gates.** State is already per repository, but the edit gate and the commit gate resolve it from the session's directory, so an edit or a commit in repository B is judged against A's state, on both hosts. The gates resolve the state of the file's repository and of the commit's destination instead, through one supported cross-repository commit form.
- **What a receipt reads.** OpenCode roadmap children never pass an approval of their own, and hot-slice amendments change only the operational plan, while verify reads the immutable approved snapshot. A child publishes its own plan under the roadmap's approval (`oso-state child-plan`), and verify reads the operational plan.
- **The cross-repository conformance pass** is each repository's judge reading the other repositories read-only, not a separate judge.
- **Also covered:** `oso-state ready` as the read-only preflight (verify needs an armed slice); the visual gate moved from the wave close to each front-surface slice; OpenCode debug launches through `subagent` and goes fresh where a child cannot be continued; old state files with wave keys and live wave runs are tolerated and reported, never crashed on; a, b, c, i and j's approved prompts converted to the slice form thin execution parses.

Slices, in order:

1. **L1, one landing.** Core wave machinery deleted (B1), one thin `/plan` and its shared prose (B2), OpenCode without `oso_wave` (B4), evals retired and converted (B5); structure tests and fixtures follow. Committed once the whole bar is green.
2. **L2, multi-repository and receipts.** `oso-state ready`, `child-plan`, verify on the operational plan, gates resolving per repository on both hosts, resume and close across repositories; tests with two repositories.
3. **L3, docs and close.** Blueprint, README, CHANGELOG; full bar; debt-sweep; independent review by Astra; commit, no push.

## A11 and the fixes after the final review

A11 (approved by the operator, 2026-12-17): Claude Code and OpenCode behave the same, multi-repository plans included. Claude Code is the reference; OpenCode adapts to it. No host-specific gap ships.

Astra's final review of 63a40fbf..21abd4a6 found, and this round fixes:

- **F1, commit gate per invocation.** Every gated git call in a line is judged by its own destination; multiple `-C`, `--git-dir` or `--work-tree` are refused under thin execution before any early allow.
- **F2, receipts bound to the plan identity.** The operational plan's digest is recorded at every authorized publication (capture, approval, amendment, child-plan) and checked before verify runs it; receipts and scope findings carry the child plan's digest.
- **F3, `Repo:` enforced.** Each slice's repository resolves against the planning root at publication; verify and commit refuse a slice run from another repository; scope filters `Files` by repository.
- **F4, roadmap succession.** `child-plan` arms the retained approval itself; each child starts from a recorded safe ref per repository, and a child depending on a set-aside one does not start.
- **F5, teardown.** The retained ownership set is excluded from every later sweep; orphaned-pending cleanup touches only pending approvals.
- **F6, OpenCode parity.** The granted approval is published into every repository of the plan; caller identity is the same across adapter, CLI and git hook; every `patch` destination is judged; resume restores a granted approval by digest after teardown.

## Current focus and deferred work

The operator asked to refine planning and implementation first. Keep the current entry points intact. The [first blind review](../evals/measurements/oso-delgado-pilot.md#independent-review-of-the-saved-planning-pair) informs the following proposals. D9 and D21 remain open.

- Planning. Preserve intent, repository evidence and explicit approval. Group decisions that change user-visible behavior. Infer routine implementation choices from the repository. Check for unresolved choices and make each important boundary test distinguish the intended rule from a plausible mistake. Test on m, n and o before changing defaults.
- Implementation. Keep the approved scope, dependencies, verification commands and expected behavior available to the implementer. For k and l isolate the value of the final review brief and reviewer model. Record what the reviewer actually caught, what was fixed and any regressions, alongside hidden checks, code quality, cost and time. Keep independent work available for parallel execution when justified by S10b evidence. In S6 [test a failed command behind a successful log filter](../evals/measurements/oso-delgado-pilot.md#implementation-evidence-for-the-green-receipt) and a green receipt invalidated by edits after review.
- Later, outside this run. Revisit a single adaptive entry point, lightweight inline work, debugging guidance on demand and a proportional review against the rubric and technical debt. Evaluate compatibility for `/quick` and `/debug` before any retirement. Keep `/plan` available explicitly. This is a backlog note, with no new frozen decisions or product changes.

## Order and dependencies

1. S4a: evaluation biases. No dependency.
2. S4b: tasks n and o, operator classification, plan bundling and rubric. Depends on S4a (hidden checks, conversation caps).
3. Bar on all six commands; independent review by the coordinator.
4. S5a, S5b and S5c in order under D16. S13 was completed separately against the base.
5. Checkpoint with the operator (D9, D21), S14 on the proposed planning changes.
6. S6 green receipt, S7 native explorer with a parity test, S8 OpenCode Plan agent spike (parallel).
7. S9 scope warning (after S6).
8. S10 thin execution prose and AUTO (after S6, S7, S9), S10b adaptive execution plan.
9. S11 final measurement with the cross matrix, S15 standards pass (parallel).
10. S12 report and changelog. Close: debt sweep and ledger conformance, commit, no push.

## S4a: evaluation biases (acceptance)

- The hidden checks are not in the agent's view during the session. They are installed after the session, outside git's view, for both the runner and regrade. A run that writes `checks/` is graded tampered. The checks never count as a change of the run.
- The operator key and log live outside the sandbox the agent can reach; a transcript that names their paths marks the run invalid.
- A test proves that no hidden decision of a planning task is answered in its visible fixture or prompt, and that every decision marked as answered by the repository is.
- Blind bundles leave out runs whose record is not a gradable pass or fail, or is invalid, even when they changed `src/`; the exclusions are written with their reason. Functional failures stay in.
- Both task k prompts say `stockValue(inventory)` is callable without the options object.
- Records keep the common outcome (the obligations both arms share, no push) apart from the full flow outcome; the summary reports both. Task f's wave controls and task g's resume controls are process parts, not the common outcome.

## S4a: budget and conversation (acceptance)

- `--max-budget-usd` is the cap of the whole run, conversation legs included: each resumed leg gets only what is left, and a run with nothing left ends as `budget`.
- A leg that ended in an error, a quota or a budget stop is never resumed.
- The operator's reply to a turn end answers only what was asked or proposed, and approves nothing on its own.
- Offline tests with a fake `claude` prove the multi-leg cap; no model is called.

## S4b: planning measurement material (acceptance)

- Task m keeps its four hidden decisions; task n (ShipFast rates at checkout) adds hidden decisions on 429 with `Retry-After`, currency, decimal amounts, parcel weight, empty rates, rate selection, charging after the quote, errors and scope, and repository-answered ones on the HTTP client, the payments pattern and the checkout consumer; task o is the inverse case of m: the repository answers most decisions, so asking them is noise.
- Each decision is graded as consulted (a question), proposed (an assumption put to the operator to confirm), silent (decided or assumed without asking), and, in the plan handed over, applied or contradicted. Repository-answered decisions are graded as noise when asked. A pattern match is evidence for the grade, never an approval.
- Adverse examples are tests: "I assume stacking is allowed, invalid codes are ignored, rounding is down, and totals below zero are allowed." raises nothing; "¿Se pueden usar dos cupones en un mismo pedido?" and "¿Debo rechazar la compra si el cupón ya caducó?" each raise their decision.
- Plans are bundled blind (plan and conversation, shuffled, relabelled, one duplicate per task, calibration plans with a known level) and judged with `evals/judge/plan-quality.md`: useful questions against filler, evidence, intent, depth, contracts, scope, assumptions, verification, overall.
- All of it is tested offline; nothing is measured with Claude in this tranche.

## S5 design after the excluded pilots

- S5a uses the [operator calibration protocol](../evals/README.md#operator-calibration). A replay measures classification on fixed evidence. Only a new conversation can test whether planning proceeds without steering.
- S5b arms on m, n, o: oso `/plan` and plain Claude in native plan mode with the question tool; Sonnet ×2 and Opus ×1 per arm (D14, A3).
- S5c keeps Sonnet as implementer for all 12 review trials on k and l. Run each task twice with each reviewer configuration. Compare a plain Sonnet reviewer with a Sonnet reviewer using the debt-sweep brief to isolate the brief. Then compare Sonnet and Opus reviewers with that same brief to isolate the model. Use `--solo` with variants `s5-plain-sonnet`, `s5-debt-sonnet` and `s5-debt-opus`. Confirm the reviewer model in each subagent transcript. Exclude missing or mismatched reviews from the reviewer comparison and report the failure separately.
- Comparisons use the common outcome; the full flow outcome is reported beside it.

## Standards reference (A1, extended by A4)

Each standards pass reviews the change against these texts. Titles are listed as given by the operator; each pass records the version it read. S13 is recorded in the [pilot and standards report](../evals/measurements/oso-delgado-pilot.md).

- Anthropic: Unhobbling agent harnesses; Harnessing Claude's intelligence; Demystifying evals for AI agents; asynchronous tools; Building effective agents; Claude Code best practices; Effective context engineering; code review at scale; the harness-audit and prompt-audit commands of the claude-api skill.
- OpenAI: Harness engineering; Testing agent skills systematically; Separating signal from noise in evals; subagents; long-horizon tasks.

## Pending and limits

- In the completed pair, both arms received their question answers. Only `ExitPlanMode` was denied. Neither launched a subagent. These runs cannot measure parallelism.
- The blind plan bundle cannot hide every trace of oso's vocabulary in the plan text; judges are told to grade content only, and the calibration plans show whether they do.
- Task g's process part is graded from oso state, which regrade cannot see (kept work holds no state), so regrade reports it absent.
- OpenCode parity is measured separately, after S11 (D22).
- The [offline replay](../evals/measurements/operator-replay.json) found 35 exact matches on 45 archived messages and 12 on 20 authored controls using the existing pattern rules. These are provisional coordinator labels. Verify that approval replies leave the next planning action to the model and that follow-up questions lead to useful answers.
- Exposure of the operator key is detected when a tool call names it, its directory or the session config outside the permitted native plan paths; a session that finds it by listing the temporary directory is not detected.
- Both session judges ordered the m controls correctly. Both found the stronger control lacks an input for rejecting a second code. The n and o controls remain unjudged.
