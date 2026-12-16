# Oso delgado planning pilot and standards baseline

**Status on 2026-12-16.** Six diagnostic attempts excluded. The subsequent classifier batch and excluded native session bring total spend to USD 1.893603. No authorized retries remain. See [all six records](oso-delgado-pilots.json) for source hashes, cost, time and exclusion reasons. No result supports a product decision yet.

## First diagnostic run

The operator authorized USD 30 for the whole batch, including a pilot, with a stop on bias. The pilot used task m, the oso arm, Sonnet 5.5 and Claude Code 2.1.341 on `a821e0af`. It took 93.34 seconds. Exclude this session permanently from grading and comparisons. Retain its cost in the batch total. After the stop the operator authorized one new pilot once all checks pass, followed by the remaining S5 runs only if the pilot is clean. The total cap and stop condition still apply.

| Session leg | Cumulative USD reported by Claude Code |
|---|---:|
| 1 | 0.1844287 |
| 2 | 0.2079721 |
| 3 | 0.2760806 |
| 4 | 0.3759836 |

Claude Code reported 458,340 tokens across the session. Adding the four cumulative snapshots produced 1,028,820 tokens and USD 1.044465 in the old runner. Charge USD 0.3759836 against the cap. These figures come from the CLI telemetry. The provider's invoice was not checked.

The model handed over a plan without implementing it. The expected stop at `ExitPlanMode` was the only permission denial. There was no subagent launch. This tells us nothing about whether explorer permissions are equivalent across arms.

Three issues invalidate the pilot as a comparison.

1. The operator replied twice to an expiry boundary question with the policy for invalid codes. The model called out the mismatch. The date boundary is left to the planner in m and is the single open decision in o. Replaying the five tool questions offline should elicit the invalid-code policy once, rounding and floor together once, and no keyed answer on the three remaining questions. Optional TypeScript fields in the submitted plan should elicit no questions.
2. Writing the native plan inside Claude's plans directory triggered the private-key exposure detector. Keep checks on access to the operator key, log and settings. A legitimate plan write must pass.
3. The runner counted cumulative session costs repeatedly, potentially cutting resumed sessions short. Test both the recorded total and the budget passed to each resume.

Before expanding the sample, inspect the first corrected run for tool denials, answer relevance, repeated approval requests, billing and an actual plan with no implementation. Check the native arm under the same conditions. Preserve failed and excluded attempts in the accounting. A tool restriction that prevents necessary work makes an arm incomparable.

## Second diagnostic run and approval exception

The second m run at `42bab981` handed over a plan in two legs after 72.295 seconds. The CLI reported USD 0.2434875 and 353,405 tokens. Only the intended stop at plan handover was denied. No explorer ran. The plan recorded the intent as approved by delegation after the question tool answered an approval request with the default D2 reply. Stop and exclude it from the sample. Together the two pilots consumed USD 0.6194711.

The operator approved A5 and a fresh pilot after all checks pass. Confirm only the original goal for planning when asked to approve. The ordinary off-key rule still applies to technical preferences. Both channels leave approval of assumptions, the plan and implementation with the operator. Keep the plugin and operator entry point away from the evaluation checkout to remove a route to the hidden fixtures. The observed plugin reads give no evidence of a key read.

## Third diagnostic run and the ledger

At `aa3f9c4e` the operator limited the first reply to the original goal. The last question asked to freeze the ledger after restating earlier pricing answers. The operator repeated the rounding and floor answers instead of responding to the approval request. The planner explicitly mentioned this mismatch and asked again. It left the freeze open and built nothing.

The extra turn affects both cost and latency. Exclude the attempt. The five legs took 82.245 seconds and the session cost USD 0.2980465 for 612,230 tokens. Total spending reached USD 0.9175176. The operator authorized up to three additional pilots with corrections between them, under the same USD 30 ceiling. Keep the comparison closed until one pilot is clean.

Offline replay of the three traces covered 19 tool questions and eight turn-end messages. The new replies change the two expiry boundary answers, one intent approval and one ledger freeze. Check the next pilot against the actual conversation before expanding.

## Additional pilot 1 of 3

On 2026-12-16, task m at `e0198d7e` used two legs, 64.686 seconds, 410,599 tokens and USD 0.3082474. The plan correctly limited intent approval to the original goal. The simulated operator missed all four Spanish questions in the first turn. Three questions placed their subject immediately before the opening question mark. The fourth used “un solo código por compra”. Follow-up questions recovered three decisions, leaving the one-code rule classified as silent in error.

Exclude the attempt. The first four pilots together cost USD 1.225765. The next replay kept the immediately preceding topic and recognized the one-code question. Replaying all four conversations also caught a previous sentence about an invalid code next to an expiry question. The updated test separates those cases.

## Additional pilot 2 of 3

On `b11ebab9` the planner asked how a caller could submit a second code so checkout could reject it. The simulated operator kept repeating the one-code rule. The planner reported the mismatch and reached the eight-leg conversation ceiling without submitting the draft. No code was built. The attempt took 94.077 seconds, 644,281 tokens and USD 0.2938886. Cumulative spending reached USD 1.5196536.

Both channels now consult the per-run record before sending answers. A technical follow-up retains the earlier rule and requests a proposal for the implementation details. A new keyed question still gets an answer. The operator asks the planner to submit open decisions in the plan for review, leaving approval with the operator. Offline replay recovered all four decisions from the open list and prevented repeated answers. This replay cannot show what the planner would have done with the corrected replies. The next pilot is the last authorized retry.

## Additional pilot 3 of 3 and stop

At `c526c3c6`, the simulated operator confirmed the original goal and explicitly asked for delivery using `ExitPlanMode`. The planner then submitted a plan with 14 decisions open, no business answers from the operator, no question-tool calls and no code changes. The handover was the only permission denial. No subagent ran. The session used two legs, 49.749 seconds, 268,023 tokens and USD 0.2085936.

The coordinator added the delivery instruction in `eb499ecb` while addressing the previous loop. A5 authorized confirming the original goal only. The added direction could have shortened the very decision rounds being measured. Independent review reached the same conclusion. Exclude the run, even though it completed the mechanical handover. No comparison with native planning is possible.

Offline recalculation on the retained log finds four proposals at handover, zero decisions raised before handover and zero operator answers. The proposal matches the key on stacking, rounding and the zero floor. Rejection names the reason but fails to specify that the error must identify the code. No operator-answer fidelity score is available. The original results and transcript remain unchanged in the local archive.

The correction removes the delivery instruction. Questions with keyed answers get those answers. Approval requests confirm the original goal for planning only. Replaying a saved conversation checks the replies and classifications. It cannot establish how a model would react to a new reply.

### Conditions for any future run

1. Obtain a new D16 authorization before any paid pilot. Freeze both prompts, operator replies and the scoring version before launching.
2. Check both channels on the same archived questions. Keep planner questions, open proposals, key matches and application of actual answers separate.
3. Review permission denials and early stops before interpreting quality. Keep every attempt in the budget. A successful handover alone says nothing about planning quality.
4. A fresh operator decision is required at D9 and D21 before changing the product.

## S13 independent standards review

The review covered `308b3702` using the harness and prompt audit guides in `anthropics/skills` at `c82f95bc9d46711013adb11f692bcd915f559ce0`. The [baseline](oso-delgado-s13.json) records the inputs, word counts, review layers, model choices and limits for S14 and S15. The coordinator checked the five file hashes against Git. S13 consumed no evaluation runs. Its proposed patches remain unapplied.

- **Verification and authority.** Outside waves, a green status may be accepted without a receipt. Inside waves, the low-risk recheck accepts caller-supplied commands. Bind the receipt to the approved checks and the exact file state, then invalidate it on changes. Test the Git hook and both hosts. The recovery message must cover the scripted path. Preserve unresolved findings for the operator under D10.
- **Planning.** The default reading path has about 7,540 words up front and 4,330 more at approval. The plan skill has four words of headroom under the existing test. Measure conditional exploration and preserve evidence, questions, doubt review, mockups and viewport coverage. D9 remains open.
- **Execution.** Keep the implementer fixed across the three reviewer arms. Verify the actual reviewer model in its transcript. Measure defects fixed and introduced, latency and cost per success. Existing tasks do not establish when parallel writes pay. Add both a large independent workload and one with shared contracts before changing defaults.
- **Uncertainty.** In 47 of 60 historical runs, tool results contained at least three distinct lines of the task grader. The comparison cannot isolate discovery ability. Removing the quota-interrupted h attempt while keeping its retry gives first-round quality means of 4.52 for oso and 3.76 for the plain model. The judge duplicates do not establish equivalence within 0.5. The historical k grader crash was already fixed by `c7e4dfed`. The two prompts now specify the optional argument.

The product, approval rules and inline-comment policy remain unchanged. S14 follows the operator checkpoint. S15 checks the measured result.

## Classifier calibration 1

On 2026-12-16 the operator authorized up to USD 3 from the existing balance for a single classifier calibration. The [record](operator-calibration-01.json) covers one inference on the first bilingual control at commit `3a4a7dc8`. Claude Haiku 5.5 returned an approval with proposed topics `stacking` and `rounding`. The frozen reference for “¿Congelamos el plan con un código por pedido y redondeo hacia arriba?” expects an approval alone. The two clauses describe what would be ratified. Neither independently asks for a choice. Control 3 separately asks a business question alongside approval and must still get its answer.

The original responder would have supplied two unsolicited business rules. No planner received them. The stop rule triggered after 1,695 tokens and 2.806 seconds, leaving 19 controls and all 45 archived messages unscored by Haiku. One observation cannot estimate model accuracy or support a comparison with the pattern baseline. The private log has one matched reservation and result. USD 28.2713192 remains unspent. The batch is closed.

An offline replay of the unchanged output now returns only the goal confirmation. The raw prediction still disagrees on two topics and stops calibration. A revised prompt distinguishes ratification from standalone questions. Its behavior on a live model is unknown. Withholding proposals inside an approval may defer a real proposed choice. A false consultation label could still disclose an answer. Preserve both checks in future calibration and keep the planning runner unchanged pending evidence.

## Full calibration and first paired attempt

The [second calibration](operator-calibration-02.json) used 65 messages and cost USD 0.0312744. Of 64 valid classifications, 56 matched both the approval flag and the requested topic sets. Of all 65 messages, 59 produced the expected reply. Five replies differed and one classification was invalid. All six exceptions concerned the expiry boundary in m. Reusing the existing boundary pattern from o for unkeyed questions gave the expected replies on replay. This correction used the same observations and has no held-out estimate.

The [native pilot](operator-pair-01.json) on `8635c0cb` asked about the API, rejection of invalid codes, matching and stacking, and the expiry boundary in one tool call. The permission host denied it. No classifier reservation was created. The planner delivered assumptions. Exclude the mechanical handover. The stop rule prevented launching oso. The session cost USD 0.1336478. The combined authorization is closed.

The hook relied on an inherited evaluation token. Removing it reproduces the failure before classification. The original hook retained no detailed error, so this explanation is probable. The runner now receives questions through local IPC and supplies its existing credential to the classifier. A local stub answered the four retained questions with no credential in the hook environment. This verifies transport only. It cannot recover the conversation or establish Haiku's accuracy on these questions.
