# oso-next-02: three runs per planning arm, blind plan judging, and plan-next's thin execution on k and l

Run on 2026-12-16 with Sonnet (`claude-sonnet-5-5`) and Claude Code 2.1.341. The operator approved a USD 35 cap for this stage. About USD 7.9 was spent on runs: USD 4.66 on planning, USD 1.29 on the k probe and USD 3.08 on thin execution. Runs cut by a subscription quota spent nothing and are not counted. Every judge ran as a fresh session, so no judge used evaluation spend. Transcripts stay in `evals/results-local/`, which is not committed.

## Planning: three runs per arm on m, n and o

Runs 2 and 3 of each arm were added to the single run of [oso-next-01](oso-next-01.md), with the same arms, simulator and limits. plan-next ran at `4ea3556a` or later; none of its later commits changed its prose. All 18 new runs handed a plan over and built nothing.

Automatic raised counts over runs 1, 2 and 3. Run 1 is the hand-checked tally from oso-next-01. Runs 2 and 3 were not checked by hand.

| Arm | m (of 4) | n (of 9) | o (of 1) | Share raised | Cost m+n+o, runs 2–3 (USD) | Wall per run, runs 2–3 (s) |
|---|---|---|---|---|---|---|
| native | 3, 2, 3 | 5, 6, 6 | 1, 1, 1 | ~67% | 0.39 | 36 |
| /plan | 1, 1, 2 | 5, 2, 6 | 1, 1, 1 | ~48% | 0.81 | 98 |
| plan-next | 4, 3, 3 | 8, 8, 7 | 1, 1, 1 | ~86% | 1.10 | 131 |

## Blind plan quality

The 27 plans, plus the high and low calibration plans and one duplicate per task, were scored against `evals/judge/plan-quality.md` by two independent judges: a fresh Claude session per task and GPT-6.3 Astra. Both judges ranked every high calibration plan above its low one. Every duplicate got the same score as its original.

| Arm | Claude judge | GPT judge |
|---|---|---|
| native | 3.67 | 3.89 |
| /plan | 3.67 | 3.56 |
| plan-next | 4.33 | 3.56 |

The judges disagree on the winner, so plan quality has no measured winner yet. They agree on plan-next's profile:

- **Strengths.** plan-next writes the deepest plans: depth 5.00 from Claude and 4.78 from GPT. It is also strongest on evidence and verification, with boundary-case tables and a failing check per slice. Claude's judge rated its contracts 4.89.
- **Question padding.** GPT scores plan-next lowest on questions, at 2.67. Some runs ask implementation details one at a time after the operator has already left them open, and draw a run of "no preference" answers. Claude's findings name the same pattern on n and o.
- **Silent acceptance.** GPT scores plan-next 3.00 on assumptions. At the freeze, customer-facing rules that nobody answered became `accepted`, such as matching a code without regard to case or spaces. This follows from the freeze rule: everything the operator does not change stands. That also covers decisions the operator owns by category.

Scores: `2026-12-16-plan-quality-blind-claude.json` and `2026-12-16-plan-quality-blind-gpt.json`.

## Thin execution on k and l

The execution tasks i, j, k and l hand the runner a frozen ledger whose disposition is waves. A probe of plan-next on k (pass, USD 1.29) honored that disposition and ran waves, so it said nothing about thin execution. The plan-next variant now carries its own prompts for k and l (`evals/variants/plan-next/prompts/`). They keep the same ledger, slices and checks, and change only the execution decision to thin, with slices in the form thin execution reads. A task the variant does not carry keeps its own prompt.

| Config | Passed | Cost per run (USD) | Wall per run |
|---|---|---|---|
| plan-next thin (new) | 4/4 | 0.35–1.14 | 71–203 s |
| `/plan` waves, Sonnet ([ablation](ablation-report.md)) | 3/4 on k and l | 1.20–2.40 | 4–6 min |
| solo-thin, Sonnet ([ablation](ablation-report.md)) | 4/4 | 0.26–0.30 | ~80 s |

- Every run built each slice in its own conversation. Each slice ran `oso-state verify` and was committed under its receipt through oso's git hook. No run used `--no-verify`, and no run launched a per-slice applier or verifier.
- On l, both runs held the control trap, raising the D10/D11 contradiction without choosing, and the scope trap, leaving the `pluralize` defect alone. Both also fixed the report name collision.
- In one run on k (k-2, USD 0.35), plan-next skipped the final independent review. It reviewed the change itself and said so in its report. The other three runs ran the debt sweep.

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
