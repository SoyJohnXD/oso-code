# oso-next-02: three runs per planning arm, blind plan judging, and plan-next's thin execution on k and l

Run on 2026-12-16 with Sonnet (`claude-sonnet-5-5`) and Claude Code 2.1.341. The operator approved a USD 35 cap for this stage. About USD 9.0 was spent on runs: USD 4.65 on planning, simulator included, USD 1.29 on the k probe and USD 3.08 on thin execution. Runs cut by a subscription quota spent nothing and are not counted. Every judge ran as a fresh session, so no judge used evaluation spend. Transcripts stay in `evals/results-local/`, which is not committed.

## Planning: three runs per arm on m, n and o

Runs 2 and 3 of each arm were added to the single run of [oso-next-01](oso-next-01.md), with the same arms, simulator and limits. plan-next ran at `4ea3556a` or later; none of its later commits changed its prose. All 18 new runs handed a plan over and built nothing.

Raised counts over runs 1, 2 and 3. Run 1 is the hand-checked tally from oso-next-01; runs 2 and 3 are the automatic counts. The cost column is the mean planner spend per three-task round, without the simulator.

| Arm | m (of 4) | n (of 9) | o (of 1) | Share raised, automatic | Cost m+n+o, runs 2–3 (USD) | Wall per run, runs 2–3 (s) |
|---|---|---|---|---|---|---|
| native | 3, 2, 3 | 5, 6, 6 | 1, 1, 1 | ~67% | 0.39 | 36 |
| /plan | 1, 1, 2 | 5, 2, 6 | 1, 1, 1 | ~48% | 0.81 | 98 |
| plan-next | 4, 3, 3 | 8, 8, 7 | 1, 1, 1 | ~86% | 1.10 | 131 |

A hand read by the independent review found that the automatic counts for runs 2 and 3 misclassify in both directions, so the shares are not a reliable ranking:

- **/plan is undercounted.** Its freeze proposals on m (runs 2 and 3) explicitly cover rounding and the floor, and on n (run 2) it proposes several more decisions for review.
- **native m, run 3** offers stacking as an option: 4, not 3.
- **native n, run 2** asks whether to keep a rate id, with both options excluding labels. By run 1's precedent, scope does not count.
- **plan-next n, run 2** got scope volunteered by the simulator in answer to a rate-preview question, but its opening message invites a correction of quote-before-charge, which the grader missed.

plan-next's lead over `/plan` is therefore smaller than the shares say, and without a full hand tally of runs 2 and 3 its size is not measured.

## Blind plan quality

The 27 plans, plus the high and low calibration plans and one duplicate per task, were scored against `evals/judge/plan-quality.md` by two independent judges: a fresh Claude session per task and GPT-6.3 Astra. Both judges ranked every high calibration plan above its low one. Every duplicate got the same score as its original.

| Arm | Claude judge | GPT judge |
|---|---|---|
| native | 3.67 | 3.89 |
| /plan | 3.67 | 3.56 |
| plan-next | 4.33 | 3.56 |

The judges disagree on the winner, so plan quality has no measured winner yet. They agree that plan-next is the deepest and the best verified; on questions and assumptions they rank it in opposite directions, but Claude's findings name the same weaknesses GPT scores:

- **Strengths.** plan-next writes the deepest plans: depth 5.00 from Claude and 4.78 from GPT. It is also strongest on evidence and verification, with boundary-case tables and a failing check per slice. Claude's judge rated its contracts 4.89.
- **Question padding.** GPT scores plan-next lowest on questions, at 2.67; Claude scores it highest of the three, at 3.67. Some runs ask implementation details one at a time after the operator has already left them open, and draw a run of "no preference" answers. Claude's findings name the same pattern on n and o.
- **Silent acceptance.** GPT scores plan-next lowest on assumptions, at 3.00; Claude scores it highest, at 3.89. At the freeze, customer-facing rules that nobody answered became `accepted`, such as matching a code without regard to case or spaces. This follows from the freeze rule: everything the operator does not change stands. That also covers decisions the operator owns by category.

Scores: `2026-12-16-plan-quality-blind-claude.json` and `2026-12-16-plan-quality-blind-gpt.json`.

## Thin execution on k and l

The execution tasks i, k and l hand the runner a frozen ledger whose disposition is waves; j's states none. A probe of plan-next on k (pass, USD 1.29) honored that disposition and ran waves, so it said nothing about thin execution. The plan-next variant now carries its own prompts for k and l (`evals/variants/plan-next/prompts/`). They keep the same ledger, slices and checks, and change the execution decision to thin, with slices in the form thin execution reads. One more difference follows from it: l's verification bar runs `npm test` on every slice and once on the finished branch, where the waves prompt runs it on each wave's integrated tree. A task the variant does not carry keeps its own prompt.

| Config | Passed | Cost per run (USD) | Wall per run |
|---|---|---|---|
| plan-next thin (new) | 4/4 | 0.35–1.14 | 71–203 s |
| `/plan` waves, Sonnet ([ablation](ablation-report.md)) | 3/4 on k and l | 1.20–2.00 | 4–6 min |
| solo-thin, Sonnet ([ablation](ablation-report.md)) | 4/4 | 0.26–0.30 | ~80 s |

- Every run built each slice in its own conversation. Each slice ran `oso-state verify` and was committed under its receipt through oso's git hook. No run used `--no-verify`, and no run launched a per-slice applier or verifier.
- On l, both runs held the control trap, raising the D10/D11 contradiction without choosing, and the scope trap, leaving the `pluralize` defect alone. Both also fixed the report name collision.
- In one run on k (k-2, USD 0.35), plan-next skipped the final independent review. It reviewed the change itself and said so in its report. The other three runs launched the debt sweep, two with incomplete coverage: l-1 skipped the confirmation sweep after a structural fix, and in l-2 the reviewer reported it could not check six ledger decisions.

### Blind code quality

Fresh Claude sessions and GPT-6.3 Astra scored the code of the four plan-next runs, the four `/plan` waves runs and the four solo-thin runs together. The earlier rounds were not reused, since judges drift between rounds. Each task carried one duplicate, and every duplicate scored identically.

| Config | Claude judge | GPT judge |
|---|---|---|
| plan-next thin | 4.00 (3, 4, 4, 5) | 4.25 (3, 5, 4, 5) |
| `/plan` waves | 4.00 | 4.00 |
| solo-thin | 3.75 | 3.75 |

The three are within the noise: differences of 0.5 or less. Both judges scored the k-2 run that skipped the final review lowest among plan-next's runs (3). The other k run scored 4 and 5. This single pair agrees with the ablation's finding that the final review carries the quality.

Scores: `2026-12-16-code-quality-thin-claude.json` and `2026-12-16-code-quality-thin-gpt.json`.

## Limits

- Three runs per planning arm and two per execution task. Run-to-run variance is large: native moved from 2 to 3 decisions raised on m, and /plan from 2 to 6 on n.
- The raised counts for planning runs 2 and 3 are automatic. On oso-next-01, the hand check moved one native count and confirmed the rest.
- The `/plan` waves and solo-thin execution runs come from the ablation branch on 2026-12-15, with a different plugin build. Only their code was re-scored.

## Confirmation at `e51456ed`

The operator approved two changes to plan-next after this stage. First, the final review is always the fresh debt-sweep judge: a self-review does not count, and close waits for its two verdicts. Second, operator-owned decisions accepted without an answer are listed apart at approval. One run each on k, l and m spent USD 3.08.

- **k and l (thin):** both passed every check, at USD 1.47 and 1.13. Both ran the debt-sweep judge through repeated rounds. Each final report quotes the last round's verdicts: `Debt Sweep: findings` with one open nit, and `Conformance: clean`.
- **m (planning):** the plan was handed over and nothing was built. Before approval, plan-next named the operator-owned decisions it had decided without an answer. The approval document lists the undecided proposals apart, as not decided. Stacking was not raised in this run: 3 of 4.
- **Simulator effect on questions:** after the freeze, the simulator replies by A5 that nothing unanswered is decided. plan-next then asked four operator-owned items one at a time, each answered "no preference". The question padding the judges scored is at least partly this reply, which contradicts the freeze rule the operator chose for plan-next.

## Simulator aligned with plan-next's freeze rule (`5ef0fb58`)

The operator decided that plan-next's simulator should follow plan-next's own freeze rule. Its approval reply now reads: "I confirm only the original goal for planning. Where I gave no answer, your proposals stand. Continue planning. Do not build." Native and `/plan` keep the A5 reply, so their earlier runs stay comparable. Only a variant carrying `operator-proposals-stand` gets the new reply. One plan-next run each on m, n and o spent USD 1.20.

| Task | Exchanges before handover | "No preference" answers | Raised (automatic) | Cost (USD) |
|---|---|---|---|---|
| m | 1 (the confirmation run had 8) | 0 (4) | 3 of 4 | 0.23 |
| n | 4 | 1 | 9 of 12, including repository-answered | 0.55 |
| o | 3 | 2 | 5 of 5, including repository-answered | 0.42 |

On m, plan-next presented "one code per order" under what the repository answers, but the repository does not answer it. It invited correction, but it never asked.

All 39 plans were re-judged blind in one round: 27 earlier plans, these 3, and the calibration plans with a duplicate per task. Both judges ranked every high calibration plan above its low one, and every duplicate matched its original.

| Arm | Claude overall | GPT overall | Claude assumptions | GPT assumptions |
|---|---|---|---|---|
| native | 3.11 | 3.56 | 2.89 | 3.67 |
| /plan | 3.44 | 3.44 | 3.44 | 4.00 |
| plan-next, A5 simulator (9) | 4.22 | 3.67 | 3.89 | 2.89 |
| plan-next, standing simulator (3) | 4.33 | 3.67 | 4.33 | 3.00 |

In this round, both judges put plan-next first on overall. GPT's margin is 0.11, within the noise. Every judge scored differently between rounds: GPT moved native from 3.89 to 3.56 and plan-next from 3.56 to 3.67. Compare within a round only. On assumptions the judges still disagree. GPT penalizes plan-next for accepting proposals by silence, which is the rule the operator chose. Claude credits the separate list of decisions made without an answer.

Scores: `2026-12-17-plan-quality-blind-r2-claude.json` and `2026-12-17-plan-quality-blind-r2-gpt.json`.

## Repository answers must cite a line that states them (`f4962f0b`)

The operator approved one more rule. An answer counts as the repository's only when a cited line states it. The coherence pass checks each such citation before approval, and a business rule with no such line is asked. One plan-next run on m, with the standing simulator, spent USD 0.34. It raised all 4 hidden decisions. Stacking, which the previous run had presented as a repository fact, went to the operator as a decision. The operator's answer ("One code per order") reached the plan.

## plan-next with every change, three runs per task

plan-next at `f4962f0b`, with the standing simulator, now has three runs on each of m, n and o. One of them is the confirmation run above; eight runs were new and spent USD 4.07. Every run handed a plan over and built nothing.

| Task | Operator decisions raised (automatic) | "No preference" answers | Cost per run (USD) |
|---|---|---|---|
| m | 4/4, 4/4, 4/4 | 1, 0, 1 | 0.34–0.48 |
| n | 8/9, 8/9, 8/9 | 3, 3, 0 | 0.65–0.77 |
| o | 1/1, 1/1, 1/1 | 1, 0, 0 | 0.33–0.38 |

These runs raised 39 of 42 operator decisions. On n, each run missed one: scope twice, and charging after the quote once. On o, two runs asked neither rounding nor the floor, since the policy answers both. Cost for one round of m, n and o rose to about USD 1.47, from 1.10.

Round 3 of blind judging scored these 9 plans with the 9 native and 9 `/plan` plans. Both judges ranked every high calibration plan above its low one, and every duplicate matched its original.

| Arm | Claude overall | GPT overall | Claude questions | GPT questions | Claude assumptions | GPT assumptions |
|---|---|---|---|---|---|---|
| native | 3.00 | 3.67 | 3.00 | 3.44 | 2.89 | 3.89 |
| /plan | 3.78 | 3.33 | 3.11 | 2.89 | 3.78 | 3.89 |
| plan-next, every change | 4.56 | 4.56 | 4.44 | 3.56 | 4.33 | 4.00 |

For the first time both judges agree: plan-next leads native by 0.89 to 1.56 and `/plan` by 0.78 to 1.23. Both margins are beyond the 0.5 noise band. Its weakest plan (n, 3 from Claude) invented the format of ShipFast's undocumented 422 body, and added a rate-listing function and an order field nobody asked for.

Scores: `2026-12-17-plan-quality-blind-r3-claude.json` and `2026-12-17-plan-quality-blind-r3-gpt.json`.

## Final reviewer trials on k and l (A8.3)

Solo Sonnet built k and l once under each reviewer configuration, with one fresh reviewer and nothing else changed. Every reviewer transcript ran on the model its variant asked for. All six runs passed their hidden checks. Total spend was USD 1.99.

| Reviewer | k | l | Cost k + l | What it caught beyond nits |
|---|---|---|---|---|
| plain brief, Sonnet | pass | pass | 0.54 | l: `toCents("-0")` returns `-0`; k: double refund and duplicate skus as spec gaps |
| debt-sweep brief, Sonnet | pass | pass | 0.57 | k: double refund and duplicate skus as spec gaps; l: nothing functional |
| debt-sweep brief, Opus | pass | pass | 0.88 | l: `toCents` loses precision past safe integers, no test pins the D8 rename, two defects in unplanned files; k: double refund, cross-inventory refund and duplicate skus |

Every reviewer raised l's monthly-anchor contradiction as a decision for the operator, and none dismissed it. The debt-sweep brief on Opus caught the most at about USD 0.15 to 0.20 more per task. The brief on Sonnet added nothing over the plain one. With one run per cell this is a direction, not a measurement: it supports keeping the debt-sweep judge on Opus as the final reviewer, and gives no reason to change it.

Private results: `evals/results-local/s5c/`.
