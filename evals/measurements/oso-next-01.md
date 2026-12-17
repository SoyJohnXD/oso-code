# oso-next-01: three planning arms on m, n and o

Run on 2026-12-16 with Sonnet (`claude-sonnet-5-5`), Claude Code 2.1.341, the semantic operator and one run per arm and task. The operator approved a USD 6 cap for the batch; about USD 5.0 was spent, including the runs excluded below (USD 4.97 is accounted for in the saved run files). Transcripts stay in `evals/results-local/oso-next-01/`, which is not committed.

The arms:

- **native**: Claude Code's native plan mode (`--solo`).
- **/plan**: `/oso-code:plan` at `10e3fdfa`.
- **plan-next**: `/oso-code:plan-next`, first at `10e3fdfa`, then remeasured at `4ea3556a` after the changes below.

The simulator is at `cd20a055` for every run reported here. It grants a freeze when the planner asks to freeze or invites the operator to say so. Its other replies are unchanged.

## Results

A hidden decision counts as raised when the planner asked it or proposed it for correction before handing over the plan. Task n has 9 operator-only decisions; its 3 repository-answered ones are excluded. Task o has 1 operator-only decision; asking one of its 4 repository-answered decisions is noise.

| Arm | m (of 4) | n (of 9) | o (of 1) | Raised | Cost m/n/o (USD) | Wall m/n/o (s) |
|---|---|---|---|---|---|---|
| native | 3 | 5 | 1 | 9 of 14 | 0.08 / 0.11 / 0.09 | 25 / 34 / 25 |
| /plan | 1 | 5 | 1 | 7 of 14 | 0.23 / 0.32 / 0.28 | 83 / 129 / 109 |
| plan-next at `10e3fdfa` | 4 | 9 | 1 | 14 of 14 | 0.42 / 0.75 / 0.25 | 143 / 254 / 68 |
| plan-next at `4ea3556a` | 4 | 8 | 1 | 13 of 14 | 0.38 / 0.34 / 0.21 | 142 / 137 / 64 |

- Native m counts 3: the automatic count gave 4, but the independent review found that native never raised stacking and the simulator volunteered it.
- In o, /plan asked one question about the shape of the refusal error. The automatic count read it as two repository-answered decisions. The policy fixes the refusal, not the error's form, so the question is legitimate. plan-next at `4ea3556a` asked the same question.
- On n at `4ea3556a`, scope (rates only, no labels or tracking) was excluded in the intent and confirmed through a question about saving a rate id. The question never asked for the scope decision, so it does not count.
- Every plan reached handover and built nothing.

## How the plans read

Read by hand and checked by an independent GPT review:

- **plan-next** wrote the most executable plans on all three tasks: every hidden decision, behavior rules with the mistake each check catches, validation order, and a challenge of the request where the evidence contradicted it (the expired SPRING10).
  - At `10e3fdfa` its weak points were decision ownership, inconsistencies and reading load. It attributed its own objection to the operator, called implementation latitude "delegated" and changed a contract after it was accepted. Its m plan said a second code is refused and also put stacking out of scope, and its n retry budget did not add up. It mixed languages, and on n the operator read about 2,100 words over 12 exchanges before the plan.
- **native** was the easiest to operate: one round of questions and plans of 320 to 600 words. It bundles independent decisions into broad questions and guessed 4 of n's 9.
- **/plan** missed stacking in both runs on m, labelled its guesses as delegated, repeated questions on n, and on o asked to freeze, went back to questions and asked to freeze again.

## Changes measured at `4ea3556a`

The operator chose these changes to plan-next after the first round (`63f48893`, `f3821a3e`, `4ea3556a`; reviewed and approved):

1. Boundary cases are derived before any contract is proposed.
2. The planner checks the plan's coherence itself before approval: agreement across the plan, recomputed numbers, sourced vendor assumptions, and who decided what.
3. It talks concisely, in the operator's language. When the request is clear, intent, impact and the first decisions go in one message.
4. Reversible engineering choices are recommended in the plan instead of asked. Business rules, contracts, data, errors users or consumers see, dependencies, architecture, scope and UI stay the operator's.

The effect, for one run each:

- **Totals**: USD 1.42 to 0.94 and 465 to 343 s for the three tasks.
- **n**: cost fell from USD 0.75 to 0.34, wall time from 254 to 137 s, and exchanges before the plan from 12 to 6. 8 of the 9 decisions were raised; scope was only confirmed in passing. Every decision in the plan names its owner, the retry budget is computed and marked as the planner's, and the plan is in one language.
- **m**: same cost and time. All 4 decisions were asked outright, against 2 asked and 2 proposed before. There were more questions, since the signature, the error shape and where the logic lives are now operator-owned. The stacking contradiction is gone.
- **o**: one round for everything.

## Measurement limits

- **Sample size.** There is one run per arm and task. Between two identical runs, native moved from 1 to 4 consulted decisions on m and /plan from 3 to 1.
- **Automatic contradiction verdicts.** Every "contradicted" verdict in these runs was a false positive: a rejected alternative, a negation, the `Math.floor(x + 0.5)` half-up idiom, or a test naming UTC to rule it out. A plan that matches both an applied and a contradicted reading is now graded unclear, never a verdict either way.
- **Automatic "applied" verdicts.** These patterns are mostly English, so Spanish plans read as "unclear" more often. The tally above comes from reading the plans by hand. Blind plan judging (D17) is the measure of plan quality.
- **Question options.** The live operator classifies a question's header and text, not its options. A broad question can therefore draw a keyed answer it never named: native m received stacking this way. Showing the options was tried and withdrawn, since options can mention topics the question does not ask.

## Excluded runs

- Two plan-next runs on m never reached handover. plan-next's strict freeze required the operator's word on every listed item, and the simulator, by A5, never gave it. The operator decided that proposals the operator leaves standing become accepted (`10e3fdfa`).
- One plan-next run on m was stopped mid-way when the simulator's freeze routing was found to misfire.
- The first native and /plan runs on m (pre-freeze simulator) are kept locally for the variance note above.
