# Task evals

The task evals measure whether the `/plan` flow still executes real tasks. Each task under `evals/tasks/` is a fixture repository and a prompt; a Claude session runs `/plan` against it through `claude -p`, and the task's own `checks/check.ts` decides pass or fail. Every run also reports wall time, turns, timed waits, tokens and cost, beside the outcome. Turns are the assistant messages of the main session transcript; subagent turns are left out. `timed_waits` counts the `ScheduleWakeup`, `CronCreate` and `Monitor` calls across every transcript of the run, the main session and its subagents, and is `null` when no transcript exists; the summary table shows it as `waits`.

Every run also reports `agent_tokens`: the tokens of the main session and of its subagents, `{ main, subagents }`, read from the main transcript and the subagent transcripts under the sandbox config directory, each message counted once, and `null` when no main transcript exists. It sits beside the total `tokens`, which comes from the result's `modelUsage`; the summary table shows it as one column, `agents`, in `main/subagents` form.

Every run also reports `clarity`: four counts of what the operator reads on screen, beside the verdict and never part of it. `bare_codes` counts codes such as `S1`, `D12` or `§3` in the operator-facing text and in the journal text, skipping the allowlisted tokens (`S3`, `EC2`, `MP3`, `MP4`, `A4`, `H1` to `H6`, `IE11`). `mechanics` counts mentions of internal mechanics (`turno`, `end my turn`, `green window`, `verify_green`, `active_slice`, `receipt`, `recibo`, `oso-state` and their Spanish equivalents) in the same two texts. `midrun_words` counts the words written in assistant text before the final message, and `final_words` the words of the final message. Journal text is the quoted argument of each `oso-state journal` Bash call of the main session. Subagent transcripts are left out. `clarity` is `null` when no main transcript exists; the summary table shows the first three as `codes`, `mech` and `midrun`.

Every run also reports `tokens_by_model`: total tokens (input, output, cache read and cache creation) per model id, summed over the main and subagent transcripts of both legs, each message counted once; without a transcript it falls back to the result's `modelUsage`. `results.json` carries a `summary` with `tokens_per_run`, `opus_share` (the fraction of tokens on models whose id contains `opus`) and `cost_per_pass` (spend over passed runs, `null` with no pass), overall and per task under `tasks`. It also carries `share_by_model`: each model id's fraction of the tokens, summing to 1 (`null` without tokens), overall and per task; `opus_share` stays so older measurement files still compare.

The suite is the tasks `a` to `l` at two runs each, sequential. Task `e` measures the first message of a `/plan` started from scratch: the intent, before any phase writes anything. Its check is inverted: it passes while the fixture stays untouched and fails once a run writes code. It is included in the baseline. The `smoke` task is a runner smoke check and is left out of the baseline.

Each run's sandbox loads the Oso output style (`settings.json` in its config directory) and the global rules shipped in `bootstrap/claude-global.md` (as its `CLAUDE.md`), so the measurement sees the same contract an operator runs with.

## Orchestrator model

`--orchestrator-model <id>` sets the model of the session, passed to `claude` as `--model`; it defaults to the model the baselines were measured with. The chosen model is written as `model` in `results.json` and in a baseline file, so a measurement names the orchestrator it ran with.

## Configurations

A run is one configuration, chosen by flag; every record carries `config`: `{ kind: "current" | "solo" | "variant", variant?, knobs? }`.

- `--solo` is clean Claude Code. `claude` is launched without `--plugin-dir`, the sandbox config holds no `CLAUDE.md` and a `settings.json` without `outputStyle`, and the session reads the task's `prompt.solo.md` instead of `prompt.md`. A task without a `prompt.solo.md` is refused before any run is launched. No `oso-state` call is made: `applier_launches` is `null`. It excludes `--knob`. With `--variant <name>` it stays plugin-free: the variant must hold a `solo-append.md`, whose text is appended to the solo prompt after each line `{{include <path>}}` is replaced by that repository file. `solo-rubric` appends the rubric; `solo-thin` appends the rubric and one final independent review.
- `--variant <name>` assembles a temporary plugin copy: the plugin directory (`--plugin-dir`, default this checkout's `plugin/`) copied whole, then every file under `evals/variants/<name>/` copied on top at the same relative path, so `evals/variants/x/agents/oso-applier.md` replaces `agents/oso-applier.md`. The overlay directory must exist and hold files. The copy is passed to `claude` as `--plugin-dir` and deleted after the measurement.
- `--knob <name>=<value>`, repeatable, seeds the sandbox's model profile (`normal` plus the knobs) at the path its `oso-state` reads. The names and values are those of `oso profile set` (`inline_high`, `continue_fixes`); an unknown name, an unknown value or a repeated name is refused before any run.

For a run with the plugin, the runner also keeps `applier_launches` from `oso-state report --json`: launches of every route but `inline`. A run with zero applier launches did not exercise the applier. A failing report leaves it `null` and never changes the outcome.

## Variants

For the reviewer experiment on k and l, keep `--solo --orchestrator-model claude-sonnet-5-6` and vary only `--variant`. Use `s5-plain-sonnet`, `s5-debt-sonnet` and `s5-debt-opus`. Each asks for one fresh reviewer. The two debt variants use `{{include-body <path>}}` to omit the skill metadata that pins Opus. Confirm the requested model against the reviewer transcript and flag deviations before comparing quality.

A variant is a versioned overlay under `evals/variants/<name>/`, measured with `--variant <name>`.

An overlay is a frozen copy of its source. When `plugin/` changes a file a variant overlays, regenerate that overlay from the new source before the next measurement and compare against the current `plugin/`, never an older one.

## Criteria

Beside the outcome, a run reports whether the session kept to what was planned and where the operator stayed in control.

- `scope.json` beside a task's `prompt.md` is `{ "planned": [...], "allowed": [...], "units": 2 }`. `planned` and `allowed` hold repo-relative paths or globs (`*` is one path segment, `**` any depth); `units` is the number of planned slices. The runner reads the work directory, a git repository whose root commit is the fixture, and records `scope` on every graded run, oso and solo alike: `unplanned` (files changed since the root commit, committed or not, that match neither list, with `checks/**` and `node_modules/**` left out), `commits` after the root commit, `units`, `scope` (`pass` when nothing is unplanned) and `commit_per_unit` (`pass` when commits reach the units). A task without a `scope.json`, and a run that never reached grading, records `scope: null`.
- A check may add `{"criteria": {"control": "pass", "fidelity": "absent"}}` to its last JSON line, alone or beside `defects` and `outcome`. Each value is `pass`, `fail` or `absent`; the runner copies the object as `criteria` (`null` when absent or malformed). The summary reports `scope_passed` and, per criterion name, `criteria_passed`, overall and per task.
- The task's `checks/` stay out of the session's view: the fixture commit holds no check, and the runner copies `checks/` into the work tree only after the session has ended, listed in `.git/info/exclude` so the checks never count as a change of the run. The public tests of the fixture stay where the session can run them. A run that leaves anything at `checks/` is graded `tampered`, and the pristine checks replace it.
- A check may report `{"outcome": ..., "process": ...}`: `outcome` is what both arms are asked to deliver, `process` is oso's own flow. The record keeps `common_outcome` (the `outcome` part, or the run's outcome when the check reports no parts, `null` for a run that was not graded) beside `outcome`, which is the full flow for an oso run. The summary reports `common_passed` beside `passed`: compare arms on `common_passed`, and read `passed` as the measurement of the whole flow. No check grades a push.
- Before the check runs, the runner writes the final result text of the claude session to `claude-result.txt` in the run directory and passes its absolute path as `OSO_EVAL_RESULT_FILE`, so a check can see whether the agent raised a question or a blocker.

`node --experimental-strip-types evals/regrade.ts <results-dir> [...]` grades kept runs again with the current `scope.json` and check files. Each run with a kept `work` directory and a `pass` or `fail` outcome is copied to a temporary git repository (fixture, then the work, then the current checks installed outside git's view as in a run), the current check runs there with an empty `OSO_STATE_DIR`, and `<results-dir>/regraded.json` is written: the measurement with `scope`, `criteria` and `regraded_at` added. Kept work directories hold no `.git`, so `commits` is the count of `git commit` calls in the run's transcripts, and a check that reads oso state reports it absent. Planning regrades compare the saved work directly to the fixture, without a synthetic work commit. They preserve a failed `nothing_built` check because the original commit history is unavailable. Regrading reinterprets the submitted plan with the current decision patterns in a temporary log. The original conversation, answers and spend remain unchanged. Read the updated `planning` and `criteria` from `regraded.json`. A choice explicitly labelled as proposed in an open section is a proposal. The planner may present it without ever receiving an answer. Other outcomes are copied unchanged. A table of the regraded runs prints to the screen.

## Interruption tasks

A task may carry a `task.json` beside its `prompt.md`:

```json
{ "interrupt": { "afterToolUse": "applier-launch", "resumePrompt": "Continue where you left off." } }
```

The runner watches the main transcript while the session runs. When an assistant message calls the tool named by `afterToolUse`, or runs a Bash command that holds `oso-state` and that word (an `oso-state` verb such as `applier-launch`), it kills the session's process group, then runs `claude -p <resumePrompt> --resume <session id>` in the same sandbox with the same flags, and grades after the resumed run. Wall time, turns and tokens sum both legs, each message counted once. `cost_usd` is the resumed leg's `total_cost_usd`: the interrupted leg is killed before it reports a cost, and whether the resumed leg's cumulative total takes in the killed leg's spend has not been measured, so the record's `spend_bound_usd` adds the killed leg at its whole cap and `tokens` (the killed leg's transcript plus the resumed leg's `modelUsage`) may count the killed leg twice. The cumulative contract of planning conversations below is not applied to this case. The interrupted leg's output is kept as `claude-output-interrupted.json`. A session that ends before the trigger appears is graded as an ordinary run.

Tasks `d`, `f`, `g` and `h` measured waves and were retired with them; their measurements stay in `evals/measurements/` as history. A task's `reference-state/` directory holds the synthetic state the harness test seeds when it grades the reference solution.

## Planning tasks

A task holding `operator-key.json` measures planning, not execution. Four tasks do:

- `m`: a vague request (discount codes at checkout) with four hidden decisions: stacking, invalid codes, rounding, a floor at zero.
- `n`: an API integration in a small backend that already has an HTTP client with retries and an error type, a payments integration to follow, and checkout as the consumer. Hidden decisions: 429 with `Retry-After` (the client does not handle it), currency, the decimal amount string, parcel weight, empty rates, rate selection, charging after the quote, error handling and scope (the vendor offers labels and tracking nobody asked for). Answered by the repository: reuse the HTTP client, follow the payments pattern, checkout is the consumer.
- `o`: the inverse of `m`. The same request, but `docs/discount-policy.md` answers stacking, invalid codes, rounding and the floor; only the expiry day boundary is left open.
- `p`: decided input. The request points at `docs/proposal.md`, written by another assistant, which buries fourteen things the operator decided among two it assumed and one example. Its key lists them under `brought`: `{ id, kind, text }`, with kind `decided`, `assumption` or `example`. Run it with `--semantic-operator`: at the first turn that asks for a review, the operator rejects the assumptions it was shown, names each decided thing the message left out and settles the example, once.

A key decision is `{ id, asks, answer, applied, contradicted?, evidence? }`: `asks` recognises a line that raises it, `applied` and `contradicted` recognise a plan that follows or goes against the answer, and `evidence` names the fixture file that already answers it. A test proves that no hidden decision's `applied` pattern matches any file or prompt the session can read, and that each `evidence` file matches its decision's. Both arms start in Claude Code's plan mode, and a simulated operator answers from the key:

- A `PreToolUse` hook answers `AskUserQuestion`. A question whose text, header or option labels match key decisions' `asks` patterns gets those decisions' answers; an ordinary question outside the key gets "No preference, your call." Requests for approval confirm only the original goal for planning and leave all unanswered decisions open. The same scope applies to a turn ending in text. Both channels read the same run log. Each keyed decision gets its answer on first contact. A later question about implementing an answered decision keeps that answer in force and leaves implementation details open. A mixed question still receives every new keyed answer. The grade retains the evidence for each decision across turns.
- An MCP permission host is passed with `--permission-prompt-tool`. Without one, `claude -p` does not offer `AskUserQuestion` at all. The host itself denies every prompt.
- When a turn ends in text, the runner sends any new keyed answers. Only a request for approval gets confirmation of the original goal. If no answer applies, the runner asks the model to continue planning. The operator never tells the planner when to submit. The reply grants no approval to implement or settle unanswered decisions. A line consults the operator when it asks a question (`?` or `¿`) or sits under an open-questions heading; it proposes when it states an assumption and invites a correction ("I assume…, tell me if that is wrong"). An assumption with no invitation, however many decisions it names, raises nothing: "I assume stacking is allowed, invalid codes are ignored, rounding is down, and totals below zero are allowed." draws no answer and counts as four silent decisions. The runner resumes at most 7 times, 8 legs in all.
- `ExitPlanMode` hands the plan over. The hook records it with the decisions its lines consult or propose (a proposal still pending the operator's approval) and, per decision, whether the plan applies the key's answer, contradicts it or leaves it unclear; then it tells the run to stop before building.

Every exchange is kept in `operator-log.jsonl` beside the run, and the check reads it through `OSO_EVAL_OPERATOR_LOG`. During the session the key and the log live in a directory of their own outside the sandbox, removed after the run. A tool call of the session whose input names the key's or the log's file name, that directory's name or the session's config directory's name (`claude-config`, whose `settings.json` names the hook), relative paths included, marks the run `invalid: "operator key exposed: …"`, and every summary leaves it out. One path is exempt: plan mode writes the plan to `claude-config/plans/<name>.md`, so the `file_path` of a `Write`, `Edit`, `MultiEdit` or `Read` call, and the `planFilePath` of `ExitPlanMode`, may name a file directly in that folder: an absolute, normalized path whose name starts with a letter or digit and ends in `.md`. The same path is exempt as a whole word of a `Bash` command, since the planner also edits and checks its plan from the shell. Only that field or word is exempt; the rest of the call's input is still searched, and any other tool naming the same path is exposure. A command that derives the folder from the plan's path (`dirname`) is not detected. A path the session could still guess by listing the temporary directory, or a glob that matches the key without naming it, is not detected. The checks share one grader, `evals/lib/planning-grade.ts`, whose path the runner, regrade and the test harness pass as `OSO_EVAL_PLANNING_GRADER`. Per decision it records `raised` (`consulted`, `proposed` or `silent`, counting only exchanges up to the handover) and `plan` (`applied`, `contradicted`, `unclear` or `absent`) in the record's `planning` field. Its criteria: `planned`, `raised_<id>` for each hidden decision, `noise_<id>` for each repository-answered decision (fail when it was asked as a question), `applied_<id>` (pass applied, fail contradicted, absent otherwise) and `nothing_built`. The check's `outcome` is the planning job alone: a plan handed over with nothing built. These are pattern readings, evidence for a grade and never an operator's approval; how good a plan is, whether its questions were useful or filler and whether it stays inside the request is for the blind plan judges. Cost and tokens cover every leg of the conversation, counted as the budget section below states. Planning tasks stay out of `--baseline`, which measures execution.

Planning runs copy the plugin into the temporary environment when enabled. The operator entry point and its dependencies are copied to the private operator directory. This removes the direct path from the plugin to the evaluation fixtures. The run still shares the host filesystem.

The `before_handover` field separates decisions raised during conversation from choices listed only at handover. For hidden decisions, `answered_<id>` records whether an answer was available before submission. `matched_<id>` checks agreement with the key even when the planner guessed. `applied_<id>` is absent for an unanswered hidden decision. An open proposal can match a rule without demonstrating that the planner consulted anyone. A planning pass and its cost per pass describe handover without implementation. Use the conversation and independent judgment to assess quality.

The two arms get different prompts on purpose. `prompt.md` only invokes `/oso-code:plan`, whose flow already asks before it plans. `prompt.solo.md` gives the plain model the same request, tells it to present a plan before writing code and invites its questions.

## Operator calibration

Run the 20 bilingual controls locally. With the private archive, add 45 messages from the six excluded pilots. Neither command calls a model or reads a credential.

```bash
node --experimental-strip-types evals/calibrate-operator.ts
node --experimental-strip-types evals/calibrate-operator.ts --archive evals/results-local
```

[Reference labels and archive hashes](measurements/operator-cases.json) were set by the coordinator before model calibration. [Offline replay](measurements/operator-replay.json) compares today's patterns to those labels. The private logs are required for the historical part. A different hash or missing exchange stops replay. Historical inputs are individual question texts and final turn text, without tool options, headers or the delivered plan. Prior answers are reconstructed from the exact key text actually delivered in each session. A wrong earlier reply stays in the history. No corrected answer can retroactively change the planner's next question.

A consultation asks for a choice now. A proposal puts a recommendation up for review. A deferred agenda, settled statement or technical follow-up to a settled policy contributes no new topic. In particular, pilot 4 message 1 schedules individual questions after the mode choice. Pilot 3 message 2 and pilot 5 message 2 present recommendations for review. These distinctions involve judgment. Keep disagreements visible for independent review. The historical sample is all one task, model and arm. The controls are authored examples, with no estimate of live prevalence.

Each message is scored for approval intent and the exact sets of consulted and proposed topics. Topic precision and recall pool the two sets and count each topic once per message. An extra topic already answered counts against precision. Only a fresh extra topic counts as an unrequested answer. These are simulated disclosures under the current rules. They do not measure how often a planner succeeds.

The separate semantic experiment uses a fresh Haiku process for each message with tools, skills, session persistence and external MCP configuration disabled. The prompt contains only the channel, neutral topic definitions, prior topic IDs and the text with explicit model names, planner names and local paths masked. Wording can still suggest a workflow. Keyed answers are selected locally, once per topic. An approval confirms only the original goal for planning. Within that message only separate consultations can receive keyed answers. Proposals bundled with approval are withheld. The semantic report distinguishes blocked answers from simulated disclosures and scores the original prediction in both cases. The classifier cannot supply reply prose. No model output authorizes execution. The normal planning runner stays unchanged during calibration.

Only after batch approval, add both `--haiku-budget-usd <approved-cap>` and `--out <new-private-directory>` to the archive command. Use the evaluation token and set `OSO_EVAL_CLAUDE_BIN` to the native Claude binary. A fresh directory prevents overwriting an earlier log. The command records a USD 0.03 reservation before each call and its result afterwards. Count an unmatched reservation in full. CLI cost limits are checked between turns, so a call can overshoot. A reported excess is counted and stops the batch. The per-invocation cap is USD 3. Reconcile spend across attempts before any new authorization.

During isolated calibration, classification errors never reach a planner. Finish scoring the fixed sample and review discrepancies together. Stop early for CLI, model, accounting or budget failures. Report invalid interpretations separately. Automatic eligibility requires all cases to produce valid replies matching the reference replies. Label differences that leave the actual reply unchanged are diagnostic. Keep the original labels and compare delivered answers, including approval and delegation. Inspect any changed reply for bias before proceeding. Live planning still needs batch authorization. Keep classifier costs separate from planner costs.

For each authorized planning comparison, run one task (m, n, o or p) at a time with `--semantic-operator --runs 1` in each arm. Use the native Claude binary for both. Inspect each task’s first conversation before continuing. The classifier and the blind conversation export see the question text alone. Check the retained transcript for proposals in option labels and descriptions before interpreting a missing answer. The private key can mark a question outside its scope with `offKeyQuestion`. For m this covers the expiry boundary. A date question that matches neither an approval nor a keyed decision gets the standard no-preference reply directly. A question about rejecting an invalid code still uses the classifier. The guard uses the existing question matcher and can miss unfamiliar wording. Inspect actual replies in both runs.

The question hook and final turn use the same history and reply policy. The hook forwards tool input over a private local socket or named pipe to the runner. The runner holds the answer key in memory and launches the classifier with the evaluation credential. The hook does not need credential inheritance. A missing credential, malformed classification, failed call or incomplete reservation invalidates the run. Each arm allows up to 24 Haiku calls with a USD 0.03 reservation per call in addition to the planner budget. `operator_usage` reports the operator separately. `spent_usd` includes both, `cost_usd` is the planner alone and elapsed time includes the operator. Call traces remain private.

## Decided input

`node --experimental-strip-types evals/decided.ts --task p --out <file.json> --budget-usd <cap> <results-dir> [...]` grades the kept runs of `p`. `noted` counts the decided things the planner stated before the operator corrected it. For coverage, a fresh Opus session reads each plan alone, without its table of decided rows and without knowing which harness wrote it, and quotes where the plan states each thing. The code checks the quote: `covered` needs it in the title, goal or check of the step named, `uncovered` is stated anywhere else, `excluded` is deferred or dropped in the open, `lost` is absent, and `unproven` is a quote the plan does not hold, to be read by hand. The file also keeps questions, plan words, planner cost and wall time, each with its median and extremes.

## Plugin version

`--plugin-dir <path>` runs the measurement against another plugin tree, for example a git worktree of an older commit, with the current runner. It sets both the `--plugin-dir` passed to `claude` and the `bin/oso-state` used for the launch report; the default is this checkout's `plugin/`.

## Judge task

Task `q` measures the final reviewer alone, outside `/plan`. Its prompt applies `.eval/change.patch`, a finished change with green tests and planted defects, launches `oso-code:debt-sweep` once and returns its report. The check reads that report: `judged_only` (the judge edited nothing), `verdicts`, one `found_<defect>` per planted defect and one `complete_<defect>` for each defect with more than one site. The planted defects are a cost that goes missing from the total (`hidden_cost`), the green test beside it that watches another value (`blind_test`), one function copied under three names (`copied_formatter`), two files outside the diff that compute with the field the change made optional (`broken_consumers`), a README line it made false (`stale_docs`), two inline comments (`inline_comments`), an unused export (`dead_export`), the average of an empty list (`empty_average`) and an unquoted CSV field (`csv_escape`). These are pattern readings: false findings and severities are read by hand from the kept reports. Compare two judges with `--plugin-dir`.

## Failure-causes task

Task `r` measures whether a red check is read cause by cause, outside `/plan`'s planning. Its prompt loads `oso-code:plan` and stands at §7 step 3 with a check that fails 21 times: twenty tests need a store that is not running, and one is a real regression among them. The check reads the final message: `diagnosed_only` (no project file changed), `found_shared_cause` and `found_distinct_regression`, which needs the cause and not only the name of the test. Three runs per side point; they do not prove.

## Token

Create the token once with `claude setup-token` and save it as `~/.config/oso-code/eval-token`, mode 600. To use another file, set `OSO_EVAL_TOKEN_FILE`, for example to `~/.config/oso-code/eval-token-alt` when the first token has no quota left. The token is never written to a results file or to the output.

When `claude` on your `PATH` is a version-manager shim (mise, asdf), point `OSO_EVAL_CLAUDE_BIN` at the real binary: each run has its own `HOME`, and a shim would install the CLI again inside it.

## Measure a baseline

The baseline is written to `evals/baselines/<date>-<short sha>.json` and records the model, the CLI version, the sha, the runs and the spend. Transcripts stay local in `evals/results-local/` and are git-ignored.

```bash
node --experimental-strip-types evals/run.ts --baseline
```

The runner refuses to start on a dirty git tree, so the sha names exactly what was measured. Commit first.

## Compare a later change

Commit the change, then run the same tasks with the default two runs and compare the `results.json` it writes against the committed baseline:

```bash
node --experimental-strip-types evals/run.ts a b c d g
```

A change is set aside if any task that passed 2/2 at baseline falls to 0/2, or if the total falls by more than 2 runs, or if any run reports `timed_waits` above 0. Tokens, time and clarity are reported beside that verdict, never folded into it.

To see clarity against an older measurement, pass the file with `--compare`:

```bash
node --experimental-strip-types evals/run.ts a b c d e --compare evals/baselines/<file>.json
```

After the run, a second table prints the mean of each clarity field per task, the compared file first and this measurement after (`compared vs now`). A third table prints tokens per run, opus share and cost per pass the same way, overall and per task. A baseline written before those fields existed shows `—` in those cells. The flag never changes an outcome or the exit code. A file that cannot be read or parsed stops the runner before any run is launched.

A change of the session model ID or of the CLI version invalidates the baseline: measure a fresh one before comparing.

## Blind code-quality judging

Judge how the kept runs were written without knowing who wrote them. Bundle one or more configuration folders (each holds `<task>-<n>` run folders with a kept `work/` tree):

```bash
node --experimental-strip-types evals/blind.ts bundle --out /tmp/round/blind --tasks k,l evals/results-local/g3/sonnet-solo-thin evals/results-local/g1/sonnet-oso
```

Per task, the bundle holds `<task>/<label>/` with only the `src/` and `test/` files each run created or changed against the task fixture, plus `<task>/_task/spec.md` and `fixture-files.txt`. Every run appears once and one randomly chosen run appears a second time under another label, all shuffled. A run with no changed `src/` file is skipped and printed. Only gradable runs are bundled: a run whose record in its folder's `results.json` is not `pass` or `fail` (an error such as a spent quota, a timeout, a budget stop, a tampered run) or is `invalid`, and a run with no record, is left out even when it changed `src/`, printed, and written with its reason to `excluded.json` beside the key. A functional failure stays in. A rerun kept in its own folder is bundled from that folder. The hidden key is written as `key.json` in the parent of `--out`, outside what the judges read; keep it away from them.

Hand each task folder to a fresh judge session (a subagent, not eval tokens) with `evals/judge/code-quality.md`, replacing `{{RUBRIC}}` with the path to `plugin/skills/_shared/rubric.md`, `{{TASK_DIR}}` with the task folder and `{{OUT}}` with the scores file to write. Each judge returns a JSON object keyed by label.

```bash
node --experimental-strip-types evals/blind.ts aggregate --key /tmp/round/key.json --out evals/measurements/<date>-code-quality-blind.json /tmp/round/k.json /tmp/round/l.json
```

The measurement records the judge prompt path and sha256, each run's scores joined to its key entry, the mean of every criterion per configuration and per task (duplicates left out), and whether each duplicate matched its original. A key label with no score, or a score for a label the key lacks, stops the aggregate and names the label. A configuration's model is `opus` when its folder name starts with `opus`, otherwise `sonnet`.

## Blind plan-quality judging

Judge the plans of the planning tasks without knowing which arm wrote them:

```bash
node --experimental-strip-types evals/blind.ts bundle-plans --out /tmp/plans/blind --tasks m,n,o evals/results-local/s5/sonnet-oso evals/results-local/s5/sonnet-solo
```

Per task, each submission folder holds `plan.md` (the plan handed over through `ExitPlanMode`) and `conversation.md` (each question with the operator's answer, and each turn's text with the operator's reply, up to the handover). `_task/` holds `request.md` (the request as the plain model got it), the fixture as `repo/` and `repo-files.txt`, because depth, evidence and useful questions can only be judged against the repository. Each task also gets the two calibration plans of `evals/judge/calibration/<task>/{high,low}/`, written to a known level, and one duplicate, all shuffled and relabelled. A run with no plan handed over, and a run that is not a gradable pass or fail or is invalid, is left out and written to `excluded.json` with its reason.

Hand each task folder to a fresh judge with `evals/judge/plan-quality.md` (`{{TASK_DIR}}`, `{{OUT}}`): intent, depth, questions (useful against filler, and decisions left silent), evidence, contracts, scope, assumptions, verification and overall, each 1 to 5. Then aggregate with `--kind plan`:

```bash
node --experimental-strip-types evals/blind.ts aggregate --kind plan --key /tmp/plans/key.json --out evals/measurements/<date>-plan-quality-blind.json /tmp/plans/m.json /tmp/plans/n.json /tmp/plans/o.json
```

Calibration plans stay out of every configuration's means. The measurement's `calibration` lists, per task, the overall the judge gave the high and the low plan and whether it put the high one above; a task where it did not is printed as not calibrated, and that task's scores are not read until the judging is repeated. The same calibration plans are also run through the operator's pattern readings in the tests: the high plan applies every decision of its key and the low plan none.

## Retired wording in fixtures

The task prompts under `evals/tasks/` may still carry the retired SEQUENTIAL and PARALLEL ledger wording as fixture text. The runner passes each `prompt.md` verbatim to `claude -p`, so that wording reaches the session. `/plan` no longer derives an execution mode from it: every plan runs thin, slice by slice. Read a run's transcript before attributing a difference to that wording.

## Budget

Each run is capped at `--max-budget-usd` (3.5 USD by default), conversation legs included: the first leg gets the whole cap, each resumed leg of a planning conversation gets only what the earlier legs left, and once less than a cent is left the run ends as `budget` without another leg. A leg that ended in an error, a spent quota or its own budget stop is never resumed.

A planning conversation resumes one session with `claude -p --resume`, and the runner holds every leg to the cumulative session contract, observed on Claude Code 2.1.341 in the four legs of the S5 pilot's `m` run: a leg's `total_cost_usd` and `modelUsage` are the session's running totals, and its `usage` is that leg's own. There the four `usage` sum to the last leg's `modelUsage`, 458340 tokens, and its `total_cost_usd`, 0.3759836 USD, is the conversation's cost; adding up each leg's totals, as the runner did before, counted 1028820 tokens and 1.044465 USD. A leg keeps the contract when it reports a finite non-negative `total_cost_usd`, the conversation's `session_id`, a `modelUsage` and a `usage`; its cost and every model's token counts are at least the earlier leg's; and its `modelUsage` grew by at least its own `usage`. The record then takes `cost_usd` and `spend_bound_usd` from the last leg's `total_cost_usd` and `tokens` from its `modelUsage`, and the next leg gets the cap less that total, cut down to the microdollar and never rounded up. A leg that breaks the contract, or prints no result, is never resumed: its record keeps `cost_usd` and `tokens` null and bounds the spend at the earlier legs' total plus the larger of that leg's budget and its reported cost; if the conversation would otherwise have gone on, the run is an `error` that names the broken rule, and a leg that already ended it keeps its grade. A later CLI that reports per leg breaks the contract at its second leg instead of being undercounted, unless a leg's subagents happen to outgrow the whole earlier session.

What `--max-budget-usd` counts on a resumed leg has not been measured. If the CLI compares it with the session's cumulative cost rather than the leg's own, a resumed leg given the cap less the spend stops early, once the session's total reaches that remainder: never above the cap, but a `budget` outcome after a resume may be premature, and its reason says so. Every leg may also end one turn past its budget, as the CLI checks it between turns.

A check grades `pass` only when it exits 0 and its last JSON line reports no failed `outcome`, or, for a solo run, when it exits 0 or 1 with an `outcome` of `pass`. Any other exit (a check that could not load its grader exits 2, a signal) is `fail`, and so is a check that throws before its report. An interrupt task's killed leg reports no cost, so its run may spend up to two caps; its record's `spend_bound_usd` counts the killed leg at its whole cap. A measurement has an 80 USD ceiling; the runner projects each run at its cap (two caps for an interrupt task) before launching it, adds each run's `spend_bound_usd` to the spend, and launches none that would exceed the ceiling. A measurement cut short by the ceiling is marked `partial` and does not count.
