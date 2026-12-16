# Oso delgado planning pilot and standards baseline

**Status on 2026-12-16.** One [completed pair](#paired-planning-retry) on task m and one unpaired native plan on n. The [six diagnostic attempts](oso-delgado-pilots.json), the [denied native session](operator-pair-01.json) and the [oso plan on n](operator-shipping-01.json) remain excluded. Total spend including both calibrations and all attempts is USD 2.9973397. No further spend is authorized.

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

## Paired planning retry

The [measurement record](operator-pair-02.json) covers one run per arm on the same discount-code fixture at `82d7a85d`, with Claude Code 2.1.341, Sonnet 5.5 planning and Haiku 5.5 interpreting questions. Native ran first. Both plans reached handover. Only the intended `ExitPlanMode` denial occurred. All question batches received answers in the transcripts. The retained fixture files are byte-identical to the initial files. Neither arm implemented code or launched subagents.

| Observation | Native | oso |
|---|---:|---:|
| Elapsed seconds, including operator | 29.156 | 102.732 |
| Seconds in classifier calls | 3.831 | 21.998 |
| Planner USD, CLI list basis | 0.0826747 | 0.3508017 |
| Operator USD | 0.0009677 | 0.0049874 |
| Total USD | 0.0836424 | 0.3557891 |
| Planner tokens including cache traffic | 144,178 | 559,170 |
| Question tool calls | 1 | 4 |
| Individual questions in those calls | 3 | 10 |
| Business rules answered before delivery | 2 of 4 | 3 of 4 |

The pair cost USD 0.4394315 of the authorized USD 8. The final cumulative CLI result accounts for all four oso session legs. Adding the earlier snapshots would double count. The separate classifier records reconcile with the two totals. The previous balance of USD 28.106397 is now USD 27.6669655.

### What the two plans cover

This is a coordinator reading of the actual plans and conversations. The blind bundle includes both runs, the two calibration plans and one duplicate. No judge was run.

- Both planners obtained the bad-code policy and half-up rounding. Both plans name the offending code and reason, round half up and cap the fixed discount at the subtotal. The native error examples and minimum formula satisfy those rules despite two automatic readings of `absent`. Preserve the raw scores.
- Only oso explicitly asked for the bound and got the zero-floor rule. Native included the cap in a recommended option under a rounding and matching question. The classifier saw the question text only. Treat the native cap as proposed and matched, with no keyed confirmation. The difference in confirmed topics is sensitive to question packaging.
- Neither obtained the policy for a second code. Native proposed one code per checkout. Oso withdrew its initial scope list and the final ledger did not settle this rule. A single optional argument leaves the behavior of a second submission unspecified in both plans.
- Native specified an own-property check against inherited keys and an exact half-cent test. Oso isolated discount logic in a pure module and specified before-and-after expiry tests and a zero-warning check. Its 15% of 2,999 example is 449.85 cents and does not exercise a half-cent tie. Native also proposed a backlog edit outside the requested checkout behavior.
- Oso asked to freeze the ledger. The operator confirmed only the original goal. Subsequent answers delegated technical choices and the plan then called the ledger frozen. There was no explicit confirmation of a final freeze. Keep delegated choices distinguishable from explicit approval. Both plans still awaited authorization to build.

### First change worth testing

Oso took 3.52 times as long and cost 4.25 times as much in this single pair. The difference in recorded classifier time accounts for 18.167 of 73.576 extra seconds. Even excluding classifier time, the observed durations were 80.734 and 25.325 seconds. The first oso session leg alone cost USD 0.1884756. It included reading skill references and the repository before asking for intent confirmation. This does not isolate the marginal cost of any one instruction.

For small changes, try reading only the needed references, asking one group of unresolved business questions and letting the planner choose module layout, slice count and the obvious test command. Keep the explicit approval boundary and the verification standard. Measure again before changing defaults. A single pair cannot establish a quality ranking, implementation savings or the right level of parallelism.

### Independent review of the saved planning pair

Two fresh session judges scored the same shuffled bundle under D17 using the [plan rubric](../judge/plan-quality.md). Each saw the fixture, request, plans and recorded conversations. The key, identities and costs were withheld. These reviews used no evaluation credentials. The original [pair record](operator-pair-02.json) remains unchanged.

| Judge | Overall oso / native | Depth oso / native | Questions oso / native | High / low controls | Largest duplicate difference |
|---|---|---|---|---|---|
| [Claude Opus 5.5](plan-pair-02-claude.json) | 4 / 3 | 5 / 4 | 3 / 3 | 3 / 1 | 0 |
| [GPT](plan-pair-02-gpt.json) | 4 / 4 | 5 / 4 | 3 / 3 | 3 / 1 | 0 |

The judges agreed on repository depth and question quality. They disagreed on native intent (2 versus 4), enough to change the overall comparison. Both ranked the controls correctly and repeated every score on the duplicate. Both identified a real gap in the stronger control. Its single-code input cannot exercise the promised second-code rejection. Control ordering checks discrimination only. One pair gives no estimate of run-to-run variation.

The conversation export omitted the tool's answer options. Both judges questioned the source of the native zero floor. The original transcript shows it in a proposed option, with no explicit confirmation. Keep the raw ratings and treat that finding as limited by the export. Both plans still lack a concrete second-code contract. No code was executed to validate either plan.

For D9, preserve repository evidence and replace process questions with decisions that change observable behavior. A model can choose a module boundary, slice count or an existing test command when those choices are reversible and consistent with the approved scope. A withdrawn proposal stays open. Delegation of technical choices cannot freeze the ledger. Before handover, check that each important edge has a possible input and an expected result.

For an implementation comparison on this example, first record the same business decisions for both executors, including how a second code can be supplied and refused. Record that clarification as planning rework. Use a discriminating rounding case (15% of 30 cents gives 4.5, rounded to 5), both sides of expiry, a discount above the subtotal and the existing exact receipt assertion. Keep the original plans for blind scoring. The implementation result, time, cost and review fixes belong to a separate measurement.

### Implementation evidence for the green receipt

The four retained Sonnet `g3/sonnet-solo-thin` runs on k and l each used a Sonnet 5.5 reviewer. The k-1 transcript shows no edit after review. In k-2, l-1 and l-2 the implementer edited code, ran `npm test` through a grep filter and invoked a commit. The first two placed the commit after a semicolon. The third invoked it separately. The logs showed zero failures in all three. These traces show a gap in how success was enforced, not a failed test being committed. The review used the original [ablation](ablation-report.md) artifacts and spent no evaluation budget.

For S6, exercise that exact failure mode. A test command that prints a success line and exits nonzero must block the commit even when an output filter succeeds. Run the approved verification command and capture its exit status before filtering output. A review fix invalidates an earlier green receipt. Run verification on the changed files before committing the fix. This applies even when the only reviewer finding was about readability.

### Shipping pair stopped on a premature answer

The operator authorized up to USD 27.66 for the remaining 16 plans and 12 reviewer trials after the local checks passed, with a stop on bias or budget and no automatic retries. [The two attempts](operator-shipping-01.json) on n cost USD 0.6643052 together. Cumulative S5 spend is USD 2.9973397. USD 27.0026603 remains unspent. This batch is closed. No reviewer trials ran in this batch.

Native Sonnet received six keyed answers across four questions. Keep that plan unpaired. On oso's second turn, the planner listed an agenda ending with “Cuando me respondas con cualquier cosa, empiezo por la 1.” The classifier treated the list as a current request. The operator sent six business answers and the repository's payments pattern before the first question. The next turn used that information. Exclude this run even though a plan was handed over and no code was built. Keep the original result and record the manual exclusion in the run used for bundling. A fresh bundle included only the native run, two controls and a duplicate.

Offline replay now withholds all seven answers when the last line explicitly defers the start until any reply. The operator gives its ordinary continuation message. All four native answers and the 65 archived reference replies were unchanged. This narrow English and Spanish check only covers explicit phrasings. It cannot repair the observed conversation or establish accuracy on unseen agendas. The replay stopped at the first changed reply. The original classifier prompts and predictions were preserved.
