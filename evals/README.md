# Task evals

The task evals measure whether the `/plan` flow still executes real tasks. Each task under `evals/tasks/` is a fixture repository and a prompt; a Claude session runs `/plan` against it through `claude -p`, and the task's own `checks/check.ts` decides pass or fail. Every run also reports wall time, turns, timed waits, tokens, cost and rounds, beside the outcome. Turns are the assistant messages of the main session transcript; subagent turns are left out. `timed_waits` counts the `ScheduleWakeup`, `CronCreate` and `Monitor` calls across every transcript of the run, the main session and its subagents, and is `null` when no transcript exists; the summary table shows it as `waits`.

The suite is four tasks (`a`, `b`, `c`, `d`) at two runs each, sequential. The `smoke` task is a runner smoke check and is left out of the baseline.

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

A change is set aside if any task that passed 2/2 at baseline falls to 0/2, or if the total falls by more than 2 runs, or if any run reports `timed_waits` above 0. Tokens and time are reported beside that verdict, never folded into it.

A change of the session model ID or of the CLI version invalidates the baseline: measure a fresh one before comparing.

## Retired wording in fixtures

The task prompts under `evals/tasks/` may still carry the retired SEQUENTIAL and PARALLEL ledger wording as fixture text. The runner passes each `prompt.md` verbatim to `claude -p`, so that wording reaches the session. `/plan` no longer derives an execution mode from it: every slice runs in an adaptive wave. Read a run's transcript before attributing a difference to that wording.

## Budget

Each run is capped at `--max-budget-usd` (3.5 USD by default). A measurement has a 30 USD ceiling; the runner projects the spend before each run and launches none that would exceed it. A measurement cut short by the ceiling is marked `partial` and does not count.
