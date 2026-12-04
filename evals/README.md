# Task evals

The task evals measure whether the `/plan` flow still executes real tasks. Each task under `evals/tasks/` is a fixture repository and a prompt; a Claude session runs `/plan` against it through `claude -p`, and the task's own `checks/check.ts` decides pass or fail. Every run also reports wall time, turns, timed waits, tokens, cost and rounds, beside the outcome. Turns are the assistant messages of the main session transcript; subagent turns are left out. `timed_waits` counts the `ScheduleWakeup`, `CronCreate` and `Monitor` calls across every transcript of the run, the main session and its subagents, and is `null` when no transcript exists; the summary table shows it as `waits`.

Every run also reports `clarity`: four counts of what the operator reads on screen, beside the verdict and never part of it. `bare_codes` counts codes such as `S1`, `D12` or `§3` in the operator-facing text and in the journal text, skipping the allowlisted tokens (`S3`, `EC2`, `MP3`, `MP4`, `A4`, `H1` to `H6`, `IE11`). `mechanics` counts mentions of internal mechanics (`turno`, `end my turn`, `green window`, `verify_green`, `active_slice`, `receipt`, `recibo`, `oso-state` and their Spanish equivalents) in the same two texts. `midrun_words` counts the words written in assistant text before the final message, and `final_words` the words of the final message. Journal text is the quoted argument of each `oso-state journal` Bash call of the main session. Subagent transcripts are left out. `clarity` is `null` when no main transcript exists; the summary table shows the first three as `codes`, `mech` and `midrun`.

The suite is four tasks (`a`, `b`, `c`, `d`) at two runs each, sequential. Task `e` measures the first message of a `/plan` started from scratch: the intent, before any phase writes anything. Its check is inverted: it passes while the fixture stays untouched and fails once a run writes code. It is included in the baseline. The `smoke` task is a runner smoke check and is left out of the baseline.

Each run's sandbox loads the Oso output style (`settings.json` in its config directory) and the global rules shipped in `bootstrap/claude-global.md` (as its `CLAUDE.md`), so the measurement sees the same contract an operator runs with.

## Token

Create the token once with `claude setup-token` and save it as `~/.config/oso-code/eval-token`, mode 600. To use another file, set `OSO_EVAL_TOKEN_FILE`. The token is never written to a results file or to the output.

When `claude` on your `PATH` is a version-manager shim (mise, asdf), point `OSO_EVAL_CLAUDE_BIN` at the real binary: each run has its own `HOME`, and a shim would install the CLI again inside it.

## Measure a baseline

The baseline is written to `evals/baselines/<date>-<short sha>.json` and records the model, the CLI version, the sha, the runs and the spend. Transcripts stay local in `evals/results-local/` and are git-ignored.

```bash
node --experimental-strip-types evals/run.ts --baseline
```

The runner refuses to start on a dirty git tree, so the sha names exactly what was measured. Commit first.

## Compare a later change

Commit the change, then run the same four tasks with the default two runs and compare the `results.json` it writes against the committed baseline:

```bash
node --experimental-strip-types evals/run.ts a b c d
```

A change is set aside if any task that passed 2/2 at baseline falls to 0/2, or if the total falls by more than 2 runs, or if any run reports `timed_waits` above 0. Tokens, time and clarity are reported beside that verdict, never folded into it.

To see clarity against an older measurement, pass the file with `--compare`:

```bash
node --experimental-strip-types evals/run.ts a b c d e --compare evals/baselines/<file>.json
```

After the run, a second table prints the mean of each clarity field per task, the compared file first and this measurement after (`compared vs now`). A baseline written before clarity existed shows `—` in those cells. The flag never changes an outcome or the exit code. A file that cannot be read or parsed stops the runner before any run is launched.

A change of the session model ID or of the CLI version invalidates the baseline: measure a fresh one before comparing.

## Retired wording in fixtures

The task prompts under `evals/tasks/` may still carry the retired SEQUENTIAL and PARALLEL ledger wording as fixture text. The runner passes each `prompt.md` verbatim to `claude -p`, so that wording reaches the session. `/plan` no longer derives an execution mode from it: every slice runs in an adaptive wave. Read a run's transcript before attributing a difference to that wording.

## Budget

Each run is capped at `--max-budget-usd` (3.5 USD by default). A measurement has a 30 USD ceiling; the runner projects the spend before each run and launches none that would exceed it. A measurement cut short by the ceiling is marked `partial` and does not count.
