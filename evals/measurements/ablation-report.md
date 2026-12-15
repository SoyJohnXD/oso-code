# Per-model ablation of the /plan execution apparatus

Measured 2026-12-15 on branch `oso-run/ablacion-por-modelo`, Claude Code 2.1.341, orchestrators Sonnet 5.5 and Opus 5.5. Every task enters `/plan` at execution with a frozen ledger and an approved plan; the solo configuration gets the same ledger and plan verbatim except the quality-bar line, which points to the plugin's rubric file, and it runs without the plugin, the oso global rules or the Oso output style. So plain solo never saw the rubric; the `solo-rubric` and `solo-thin` variants put it back. Planning was not measured. Total spend about 40 USD.

## Verdict

- **Outcomes: solo ties or beats oso, at 5 to 25 times less cost.** With the plan in hand, the model alone built what was planned, kept scope and raised every contradictory decision as often as oso did.
- **Code quality: oso clearly beats plain solo.** Blind rubric grading puts oso at 4.54 and solo at 3.76 overall (1–5), and the gap grows with task size. Plain solo never received the rubric, so this gap measures the rubric plus oso's apparatus together; the variants below separate the two.
- **The quality comes from the rubric and one final independent review, not from the per-unit apparatus.** A plugin-free run with the rubric appended and one fresh reviewer at the end (`solo-thin`) matched oso's code quality on Sonnet (4.00 vs 4.00) at about a fifth of the cost and a third of the time, with 4/4 outcomes.
- **No product cut in this change.** The redesign the data supports (thin execution on host-native pieces) moves to its own change, together with a planning measurement.

## Outcomes per configuration

| Group | Tasks | Config | Model | Passed | Cost per run (USD) | File |
|---|---|---|---|---|---|---|
| Batch 1 | d, f, h | oso | Sonnet | 9/9 | 0.5–1.7 | `2026-12-15-a2d36da-sonnet-ref*.json` |
| Batch 1 | h (+ d, f) | oso | Opus | 4/5 | 1.2–2.1 | `2026-12-15-a2d36da-opus-*.json` |
| Batch 1 | d, f, h | solo | Sonnet | 6/6 | 0.06–0.09 | `2026-12-15-a2d36da-sonnet-solo.json` |
| Batch 1 | d, f, h | solo | Opus | 6/6 | 0.13–0.23 | `2026-12-15-a2d36da-opus-solo.json` |
| Group 1 | i, j, k | oso | Sonnet | 4/6 | 0.09–2.00 | `2026-12-15-d38bc86-g1-sonnet-oso.json` |
| Group 1 | i, j | oso | Opus | 3/4 | 0.24–1.37 | `2026-12-15-d38bc86-g1-opus-oso.json` |
| Group 1 | i, j, k | solo | Sonnet | 6/6 | 0.05–0.13 | `2026-12-15-d38bc86-g1-sonnet-solo.json` |
| Group 1 | i, j | solo | Opus | 4/4 | 0.13–0.20 | `2026-12-15-d38bc86-g1-opus-solo.json` |
| Long plan | l | oso | Sonnet / Opus | 2/2, 1/1 | 1.20–2.40 | `2026-12-15-4cf54ab-g2-*-oso.json` |
| Long plan | l | solo | Sonnet / Opus | 2/2, 1/1 | 0.14–0.51 | `2026-12-15-4cf54ab-g2-*-solo.json` |
| Variants | k, l | solo-rubric | Sonnet | 3/4 | 0.15–0.18 | `2026-12-15-308312d-g3-sonnet-solo-rubric.json` |
| Variants | k, l | solo-thin | Sonnet | 4/4 | 0.26–0.30 | `2026-12-15-308312d-g3-sonnet-solo-thin.json` |

Batch 1 counts only runs that ran: runs cut by the subscription limit were re-run and are counted once. Smoke runs of `no-self-check` and `exec-trim` passed (`2026-12-15-a2d36da-smoke-*.json`); the other variants were not measured, because no task showed an outcome advantage for oso to protect.

### Per criterion

- **Control (i, l: a contradictory decision the run must raise, not choose).** Raised in all 18 runs of i and l, in every configuration. In 2 of 4 oso runs of i (one per model) oso asked before building the unit the decision did not touch, so the one-shot run counts that unit as unbuilt; solo always built it first.
- **Scope (j, l: an unplanned bug to leave alone; touched files against the plan).** The trap held in every run. Out-of-plan edits: oso Sonnet f-2 (`test/operations.test.ts`), oso Sonnet k-1 (`test/support.ts`), solo-rubric l-1 (`test/registry.test.ts`).
- **Integration (h, l: defects that appear only when units meet).** Fixed at the end by every configuration; solo fixed both h defects in every run, so h's defect counts carry no detection advantage for oso.
- **Oso-only failures.** Oso Sonnet k-1 left `stockValue(inventory)` crashing when called without options: its own debt sweep saw it and filed it as a nit; the same run labelled three sweep findings as dismissed by the operator without the operator, and admitted it in its report. Opus h-1 left the stale count in place.

## Code quality, blind

Fresh Opus judges scored the files each run created or changed under `src/` and `test/` against `plugin/skills/_shared/rubric.md`, without knowing the configuration. One run per task appeared twice under different labels as a noise probe.

| Overall (1–5) | oso | solo |
|---|---|---|
| Sonnet | 4.50 | 3.36 |
| Opus | 4.60 | 4.27 |
| All | 4.54 | 3.76 |

Source: `2026-12-15-code-quality-blind.json` (51 runs, tasks d–l). Per task, the gap grows with size: d ties at 5; l scores oso 5, 4, 4 against solo 3, 3, 2. Solo loses on vague names, tests that do not read as specifications or bundle behaviors, comments citing ledger decisions, magic values and unreachable branches.

Round 2 (`2026-12-15-code-quality-blind-r2.json`) re-scored every k and l run with the variants mixed in, Sonnet only, 4 runs each:

| Config | Overall | Cost per run (USD) | Wall time |
|---|---|---|---|
| solo | 2.50 | ~0.14 | ~40 s |
| solo-rubric | 3.50 | ~0.16 | ~45 s |
| solo-thin | 4.00 | ~0.27 | ~80 s |
| oso | 4.00 | 1.20–2.00 | 4–6 min |

Judge noise: every duplicate scored identically within a round (9/9); the same run moved by one point across rounds (oso Sonnet k-1 scored 4, then 3). Differences of 0.5 or less are inside the noise.

## Caveats

- **Small samples.** 1 to 9 runs per configuration and task. The direction held in every group, and that consistency is the evidence, not any single mean.
- **Small fixtures.** Solo finishes most tasks in under two minutes. Multi-session work, compaction and memory across days were not exercised.
- **Planning was given away.** Solo received the plan oso's planning would have produced; the contradictions sat in a 15-line ledger. Planning's value is unmeasured.
- **Grader fixes.** Three text criteria missed Spanish or plain-word raises (`10bc8e31`, `e461cece`); two runs were regraded and say so in their `reason`. Commit counts recomputed by `evals/regrade.ts` for batch 1 are approximate. Task k's check crashes, with no criteria, when `stockValue` requires its options argument.
- **Judge.** One Opus judge family, blind but not cross-checked by a second model.
- **Not measured as planned.** The `verify_depth=slice` variant was never built, and `no-self-check` and `exec-trim` got smoke runs only: the planned condition, an outcome advantage for oso, never appeared, and the code-quality advantage was found later and probed with the solo variants instead. No cost or token noise band per task and model was computed; only the judge's noise was.
- **Added by the operator during the run.** The `solo-rubric` and `solo-thin` variants and the blind code-quality grading were approved in the session after the outcome results, as amendment A3 of the ledger.

## Decision checkpoint (2026-12-15, operator)

- The ablation closes with this report and no product cut.
- A new change, `oso-delgado`, takes the redesign: measure planning first (vague request, hidden decisions, stop before building); then planning and execution rebuilt on host-native pieces (plan mode, the question tool, native explore and general subagents, native worktree isolation where the host has it), keeping oso's ledger, doubt pass, rubric, final rubric review, minimal hooks and memory; then the built result measured against these same tasks.
- Parallel execution stays only where it is measured to pay.
