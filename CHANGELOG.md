# Changelog

The `## Unreleased` section and the three newest releases are kept in full. Every older release is one line; its full text lives in this file's git history (`git log -p -- CHANGELOG.md`), and it says what that release shipped, not what the tree holds now.
From here on a release entry is at most about 12 lines.

## Unreleased

- **BREAKING: `/quick` and `/debug` give way to the `fix` skill.** The quick and debug modes, `quality-pass`, the `oso-verifier` agent and its verdict capture are gone on both hosts; `oso-state set mode=` now takes only `plan`, and a leftover quick or debug state is told how to close. `fix` arms no state: it handles a small change or a bug outside `/plan`. It reproduces a bug and writes a regression check that fails before the fix, runs the project's checks at zero warnings, and offers the debt-sweep review before a commit or push. The installed global rules make that offer for any change made without `/plan`. Reinstall each host so the old commands, skills and agent are removed.
- **A resumed session keeps its state.** Session end parks the states an attended session armed instead of deleting them, and the same session, resumed under its id, gets them back at its start; no other session sees a parked state, and one left a week is pruned. A host that ends and resumes the session on an account switch or a rate limit no longer loses an approved plan mid-slice.
- **A parent folder that is no repository.** A session opened in a folder holding several repositories plans and runs there: the folder is never armed, every `oso-state` call names its repository with `--repo <path>`, every slice names its `Repo`, a roadmap names each child's, and the gates read every state the session holds across the folder's repositories. `oso-state child-plan --from` refuses such a folder.
- **The commit gate follows `cd`.** A `cd`, `pushd` or `env -C` before a `git commit` in the same line is judged like `git -C`, so the commit is held to the receipt of the repository it lands in; a change that may not run, a shell started by `env -C`, or a `CDPATH` lookup holds it to every repository it may land in.
- **One thin `/plan`, waves deleted.** The planning measured best under blind judging (4.56 from both judges, against 3.00–3.78 for native planning and the old `/plan`; `evals/measurements/oso-next-02.md`) becomes `/plan`. Only what the operator owns is asked, an answer counts as the repository's only when a cited line states it, and what goes unanswered is listed apart with its consequence. Execution is thin everywhere, AUTO, `/roadmap` and OpenCode included: the orchestrator builds each slice, `oso-state verify` records a receipt bound to the files, and the commit passes only under it; a file outside the plan is warned, never blocked. Waves, worktrees, `oso-state integrate`, `/triage`, `oso_wave` and eval tasks d, f, g and h are gone; parallel work is the host model's own, on request.
- **Before and after a plan.** `oso-state ready` refuses a dirty tree or a missing oso git hook before the plan is presented; resume checks the approved plan's digest; under AUTO an open blocker, structural finding or conformance gap from the final review parks the run and no PR opens.
- **One plan across repositories, the same on both hosts.** A slice may name its `Repo`, enforced at verify, commit and scope; every git call and every patched file is judged by its own repository; the close reviews each repository with the others read-only. On OpenCode one grant publishes the plan into every repository, and the shell carries its session's identity. `oso-state child-plan` publishes a `/roadmap` child's plan under the queue's approval, children branch from a safe ref, and `oso-state restore-plan` brings back a granted approval after a session ended. A receipt is refused when the operational plan was edited outside an amendment.
- **Per-model ablation of `/plan` execution, measured.** With a frozen plan in hand, plain Claude Code ties oso on outcomes at 5 to 25 times less cost, while oso writes clearly better code under blind rubric grading (4.54 against 3.76, solo without the rubric); a plugin-free run with the rubric and one final review matched oso's code quality on Sonnet at about a fifth of the cost. No product change yet: the report is `evals/measurements/ablation-report.md`.
- **One plan per worktree, and plans that survive their session.** State is keyed by each worktree's own git directory, so the linked worktrees of one repository run separate plans in parallel; deny patterns and the model profile stay the repository's. `oso-state adopt [--from] [--owner-gone]` takes a plan another session left, with no inactivity threshold; `resume` of a live run needs `--owner-gone` unless its owner ended, `clear` of another session's state needs `--force`, and a plan across repositories refuses to run on diverging plan versions. Closed slices are recorded as `S<n>@<commit>`, and a started slice is redefined only after `oso-state reopen-slice`. Each turn leaves a checkpoint of the code; a resumed, adopted or taken-over run whose code differs holds until `oso-state accept-changes`, and `verify` refuses a staged index and lists every changed path. On OpenCode no session touches another's plan. `oso-state plan-delta` and `cancel-delta` show an amendment as its difference alone, bound to what gets published. `/plan` asks one decision at a time, delivers one approval, reads only its own change from Engram, and runs without a «go» up to its final review.
- **What you arrive with decided is not lost.** When you bring a document or decisions already made, `/plan` lists them in its first message, marks the ones that look assumed by another author, and asks for one correction over all of them. The plan carries them as a table with a destination each, `oso-state check-plan` and every publication refuse a plan that loses one, `oso-state report` lists them with the state of their slices, and the final review judges the change against them. A rule for the whole change is also stated in the check of at least one slice. In runs of one planning task on Sonnet, 3 before and 6 after, the decided things noted without a correction went from a median of 7 of 14 to 14, at the same cost; the operator reads more before the plan, 907 words to 1538 (`evals/measurements/decided-input.md`).
- **You see where a plan is without asking.** With the operator present, oso shows one line when a step begins, «Paso 5 listo. Paso 6 de 9: el pago», and one when the final review begins, on both hosts, from the approved plan and its state; a resume or an amendment repeats nothing, an unattended run shows nothing, and a notice that fails never stops the work. Inside a step the agent writes a short phrase only when its activity changes. `/plan` offers the design's maps once, at the freeze, and draws one only on a yes or on a specific request, written so that it renders.
- **Fewer review rounds at the end of a plan.** Only something important opens another review (a functional bug, a gap against what was decided, real debt); minor findings are fixed at every site without one, and three reviews are the cap, with the root cause sought before the third. The first review looks for everything: every site, who uses what changed, edge cases, and tests that would stay green with their effect broken. Functional bugs count in its verdict, for `fix` too. Whoever writes or fixes checks their own work first. A plan carries a `Full bar:` line that `oso-state verify` runs at the close, the closing commit needs it green on the same files, and a plan without the line closes as before. `oso-state review` stores each report, and `oso-state report` ends with a short summary that never calls clean what nobody recorded. On seven earlier plans the end took 2 or 3 reviews and 1 to 3 hours; the effect has to be read on the next ones. In 3 runs before and 3 after on a small change with 9 planted defects, both reviewers found all 9, at 0.29 and 0.34 USD (`evals/measurements/judge-rounds.md`).
- **The whole suite runs where it pays.** A plan's `Close-only:` line names the commands that test the whole system, and oso refuses the plan when a low-risk slice before the last runs one. The close reviews and fixes first, and runs the full bar once, on the final files. A verify says which command runs and how long it took last time, `oso-state report` tells how it goes, and `oso-state verify --follow` keeps a long run alive when the host cuts the wait. In four earlier plans the whole unit suite ran 39 times in 22 slices and about 7 of its 11 failures were real, so the last slice still runs it before the review; the saving has to be read on the next plans. A distant error may now show in the last slice instead of its own.
- **No word cap on `/plan`.** A maintenance rule in `CONTRIBUTING.md` replaces it: each rule that enters a skill says what it replaces and what could be lost, and `npm run size` shows the words read on every plan.
- **Evals.** New task `q` measures the final reviewer alone on a change with planted defects. New task `p` measures what a plan keeps of what the operator brought, graded blind by `evals/decided.ts`. `--solo` runs clean Claude Code; `--variant` assembles a plugin overlay, or under `--solo` appends a variant's `solo-append.md`; `--knob k=v` seeds a profile and proves it applied. Each run records its scope against the task's plan and per-criterion check results; `evals/regrade.ts` re-grades kept runs. New task `r` hides one real regression among twenty failures of another cause; Opus found it in 6 of 6 runs, so no instruction was added (`evals/measurements/failure-causes.md`). New tasks: `i` (a contradictory decision), `j` (an unplanned bug), `k` (entry mid-plan) and `l` (a long plan).

## 0.30.0

**Release cut: model gate and proportional tiers.** This release ships the model gate, proportional tiers and delegation by separability plus every change accumulated since 0.29.0: the wave gate, adaptive waves, AUTO that survives a session end, plain-words output, task evals and OpenCode 2. It is based on `a4e0016b`. Reinstall Claude Code with `bash bootstrap/install.sh --yes` and OpenCode with `node bootstrap/oso.js install --host opencode --yes`, then restart each host.

- **Delegation by separability.** The orchestrator writes what needs its context and the joins between pieces, and delegates separable work by separability, never by size: a piece, from a small part up to a whole slice, or a whole slice. `applier-launch ... piece --files <file> ...` registers a piece, refused after the slice's first verdict and outside the fix cap; overlapping files warn and never refuse, and a piece that needs a held file returns a `conflict:` notice.
- **Every armed launch names its model.** On Claude Code only (OpenCode has no launch gate; its tiers come from the installed agents' pinned models), a PreToolUse gate refuses a main-thread Agent or Task launch under an armed flow without `model`, and an Opus-class model or a fork without a justification (an open applier launch, a strong wave-close tier, or a one-use `oso-state strong-launch <model> <reason>`). A read-only `oso-explorer` agent ships on Sonnet and the profile gains an `explorer` role.
- **Proportional tiers.** A low-risk slice runs on the default tier, a high-risk slice's solo verifier on the verifier tier, and the wave close on the strong tier only when the wave has a high-risk member; a slice is high only when its diff changes a risk surface, and `oso-state promote <slice> <reason>` recomputes both.
- **Real usage, measured.** `oso-state report` shows the tokens each subagent and the orchestrator spent, by model and role. On eval tasks d, f and h with an Opus orchestrator (before: 6 runs on `5fb6c83`; after: 8 runs on `539b574`, h run twice more), appliers and verifiers moved to Sonnet, tokens per run fell 11% (2.87M to 2.54M) and the Opus share only from 98.4% to 97.0%: the orchestrator's own thread is still about 89% of all tokens. 7 of 8 runs passed (6 of 6 before) and the cost per pass rose from 1.66 to 1.93 USD, so this is a gate and tiering release, not yet a measured saving.
- **The wave gate is the judge.** With `verify_depth=wave` a low-risk slice closes on `oso-state recheck <slice> --verify "<cmd>"` and only a high-risk slice keeps its own verifier; a wave closes on `oso-state gate <wave> pass` plus an integration verifier reading every member's diff. `oso profile set ... --verify-depth slice` restores a verifier per slice.
- **Adaptive waves.** Wave width comes from the dependency graph and planned-file overlap; a member runs in the shared checkout unless files overlap, `package.json` changes or the bar needs an exclusive resource. `wave start --narrowed <conflict-twice|gate-red-twice|chain>` records why a wave is narrower, and `oso profile set` takes `--concurrency-cap`, `--inline-high` and `--continue-fixes`.
- **Fix caps and AUTO in code.** `applier-launch` refuses a fifth fix launch unless the slice is escalated; a live AUTO keeps its state across a session end and `oso-state resume` takes it over; `oso-state env-report [--park]` records an environment problem. A gate refuses `ScheduleWakeup` and `CronCreate` while a flow is armed.
- **Plain words and a silent AUTO run.** The Oso output style carries a Clarity contract (no bare internal codes, no narrated mechanics, the important part first); under `auto=running` milestones go to the journal and the run speaks at its park or final report.
- **Evals.** `--orchestrator-model <id>` and `--compare <results.json>`, a per-run clarity report, an 80 USD spend ceiling and tasks `f`, `g`, `h`; `/plan` and the shared references are rewritten as phase goals and contracts.
- **OpenCode 2 only.** The adapter loads as a default-exported `{ id, setup }` plugin on the pinned 2.2.6 (ADR 0159), `oso verify --host opencode` proves the installed bundle loads, `oso_wave` is non-blocking, a re-presented plan shows only its delta (ADR 0160), and the integrator agent is retired in favor of `oso-state integrate`.

## 0.29.0

**Release cut: measured-harness rev 4 and proddeploy-false-positives.** This release ships the two measured-harness children (verdict-receipt, loop-cap) and the production-boundary false-positive change. It is based on `5536946` (PRs #64, #65, #69). Reinstall Claude Code with `bash bootstrap/install.sh --yes` and OpenCode with `node bootstrap/oso.js install --host opencode --yes`, then restart each host.

- **Verdict record and receipt.** Every verifier verdict (pass, fail, blocked) is captured on both hosts into `verdicts.jsonl`; a closing `verify_green=true` needs a receipt; `oso-state report` counts slices, rounds and first-fail rates.
- **Capped fix loops.** `/plan` and `/debug` stop at two fix rounds read from `oso-state report`, run an automatic read-only diagnosis at the cap, allow two more rounds, then escalate with a marker; an empty or malformed result counts as a round, never as a verdict.
- **A production boundary that judges what it can read.** The lexer reads up to 32 KiB (ADR 0158), the options of `command`, `xargs`, `env`, `timeout`, `flock` and `taskset`, and numeric `$(( ))` arithmetic, so long PR-body heredocs, `command -v`, `env -u` and `xargs -0` stop being denied. Replayed over the 30-day window ending 2026-09-30, recorded denials fall from 210 to 59.
- **Routes closed on the way.** Deploys behind `timeout 10s`, `flock`, `taskset`, `env -S` (including its own `\_` / `${X}` grammar), `npx -c`/`npm exec -c`/`pnpm dlx -c`/`yarn exec`, `{fd}>` redirections and xargs-fed git, runners and interpreters; pushes with extra refspecs, `--tags`, `GIT_CONFIG_*` or a verb fed by stdin. Lines the lexer still cannot read stay denied.
- **Question rounds for decisions only.** Plan and roadmap deliver intent, maps and findings as chat text; `AskUserQuestion` carries only short decisions.

## 0.28.0

**Release cut: harness-friction.** This release ships the six-child roadmap that cut the friction the harness imposes on both hosts while keeping every quality gate, plus the Windows fix for its liveness watchdog. It is based on `91088ab` (PRs #55–#59, #61, #62). Reinstall Claude Code with `bash bootstrap/install.sh --yes` and OpenCode with `node bootstrap/oso.js install --host opencode --yes`, then restart each host.

- **Friction baseline.** `tools/friction-baseline.ts` measures gate blocks, Stop-net bursts, `oso-state` calls, turns and delegations per mode from Claude transcripts, and from OpenCode's local session database with `--host opencode` (read-only, schema-guarded).
- **Session-scoped state.** `oso-state set` validates keys and echoes what it wrote; the edits, commit and pre-commit gates belong to the session that armed them; a new `oso-state close` disarms a finished flow; every PreToolUse gate runs in one process per tool call.
- **A measured Stop net.** The Claude Stop net tracks in-flight subagents through SubagentStart/SubagentStop and `background_tasks`, holds while they live, counts a commit, a flow transition or a completion as progress (journal writes no longer count), and wakes the run through `oso-state watch` when a subagent is silent 60 minutes, in flight 3 hours or ends unannounced. The model-armed `auto_wait` mark and its 45-minute ceiling are retired. The watchdog is recognized off Linux by liveness and heartbeat where no process start time is readable.
- **Proportional orchestration.** Work under a size threshold (one non-trivial file, or a mechanical edit) is applied inline; larger work goes to the applier; every slice and fix still goes to a fresh verifier.
- **Skill prose per Anthropic's authoring practices.** Scenario evals and phase inventories landed first; every flow names the files it reads one level deep with their conditions; the plan flow's always-read prose fell from 10,972 to 8,000 words; one term per concept.
- **OpenCode friction and parity.** Tool matchers match whole names; unknown tools pass except release-shaped names, unknown tools before a slice is armed, and writes into the installed harness tree; an approved plan is cancelled through a validated transition; compaction re-anchors through `experimental.session.compacting`; a once-per-session drift warning compares the install record `oso-code-install.json` with the running build; the continuation rail holds for running child sessions and releases stuck ones by session id; the installer stops installing and trusting the eight `plugin/hooks/*.sh` gates no host runs and removes the copies earlier installs left. `docs/parity-opencode.md` records each change as parity or gap.

## 0.27.0

- The applier-proof boundary, based on `f626366`: structured applier proof, its independent verifier handoff, decision-id evidence and the comment/abstraction scans; the supported hosts narrow to Claude Code and OpenCode and the third-host runtime is removed before publication.

## 0.26.0

- OpenCode joins Claude Code and Codex as a first-class runtime, pinned at 1.18.18 at this release (0.27.0 moved the pin twice, to 1.18.20 and then 1.18.22); never tagged (`git tag` still reached only `v0.23.0` when 0.27.0 shipped, and 0.27.0 removed the Codex runtime before publication), and the port continued past this release.

## 0.25.0

- A delegation in flight is no longer treated as a stall: the `Stop` net holds the turn-end while a subagent is awaited instead of spending its push cap; the one hook whose bytes moved is wired on Claude alone. Merged but never tagged (`git tag` reached only `v0.23.0`).

## 0.24.0

- Unattended runs: milestone text rides the stream while `auto=running`, the AUTO disposition is a marker on disk, a run finishes at a pull request, and a production-boundary gate joins the hooks; merged and unpublished, with `git tag` reaching only `v0.23.0`.

## 0.23.0

- A verdict grounded in a no-exception rule can no longer be overruled, the verifier's payload becomes a closed list, and `/plan` gains an AUTO disposition (0.24.0: a run the operator walked away from still stopped at the first milestone it reported).

## 0.22.0

- A fourth mode, `/oso-code:roadmap`, runs an ordered queue of plan changes on one approval under a declared autonomy policy; Codex ships it ASSISTED, and behavioural acceptance shipped explicitly pending (0.24.0: an unattended run stopped at its first milestone).

## 0.21.0

- The inline comment becomes a debt class and the writer is told before it writes; the sweep's judge-fix loop gains an exit, and a session says once when its plugin is behind.

## 0.20.0

- Windows and install hardening: a carriage return no longer splits state, paths compare as keys, fallow installs pinned from npm, engram is provisioned, and a double-clickable verifier ships; reinstall required.

## 0.19.0

- Codex hardening: exact-turn Plan Mode attestation, feedback amending a pending plan in place, an installer that requires the pinned Codex CLI `0.146.0`, and a standalone `bootstrap/restore-codex.sh`.

## 0.18.4

- Patch for Codex, cut but never published (it exists only as a commit): reinstall normalizes Engram's two root instruction pointers and repairs a stale Engram marketplace cache; its `fork_context=false` launch setting was rejected by the installed `0.146.0` binary and replaced by `fork_turns="none"` in 0.19.0.

## 0.18.3

- Patch to the first live Codex plan lifecycle, existing only as a commit (`git tag` reached only `v0.18.2`): `$oso-code:plan` fails outside native Plan Mode and the native `Implement the plan.` prompt replaces `APPROVE OSO PLAN`; 0.19.0 found every plan capture still blocked.

## 0.18.2

- Test-only patch: clears Bash 3.2's inherited command hash before asserting the isolated SubagentStop fixture cannot resolve a bare `oso-state`; no reinstall required.

## 0.18.1

- Patch closing runtime defects from the first clean Codex installation of 0.18.0: fallow, repository state, delegated handoffs and Engram survive the real user-hook environment (0.19.0 later found the plan hooks still could not resolve `oso-state` there), and `bootstrap/repair-engram-codex.sh` is added.

## 0.18.0

- oso-code ships one harness across Claude Code and Codex: shared mode bodies, thin platform adapters, a Codex port pinned to `0.146.0`, and `bootstrap/install-codex.sh` and `bootstrap/verify-codex.sh`.

## 0.17.0

- Parallel execution: a `/plan` change can run each wave slice in its own worktree, merged by the new `oso-integrator` agent, with a forked `triage` skill and a commit per slice in both modes.

## 0.16.0

- The third mode made whole: `/debug` becomes reachable from `bootstrap/claude-global.md`, `bootstrap/verify.sh` always reaches its summary, and the installer's `*already*` arm, which only ever turned a hard failure green, is gone.

## 0.15.0

- A two-layer commit boundary (a git `pre-commit` hook plus a lexer-based matcher), hooks that fail closed once a session is armed, and `tests/plugin-lint.sh`.

## 0.14.0

- A forked `security-pass` skill, a front-surface design bar powered by the Impeccable plugin, and Pocock adoptions; never published on its own, it first reaches an install inside 0.15.0, which made these mechanisms behave as described.

## 0.13.0

- A third mode, `/debug`, a reproduce-first triage that delegates the fix, plus additive offers on `/plan` and `/quick`: a bug detour, a stop-the-line, and a pre-commit security-review offer (0.16.0: `/debug` shipped unreachable from the always-loaded file that routes a session into a mode).

## 0.12.0

- Anti-rationalization trap tables at four gates, a forked `doubt-pass` adversarial review before the freeze, and a slice regression gate requiring a check that fails without the slice or a declared `Verify-exception`.

## 0.11.0

- Repaso de cambios replaces the didactic walkthrough, decision-round categories are derived per change from surface evidence, and operator-facing content now ends its turn as plain text before any tool call.

## 0.10.0

- Windows install path through `bootstrap\install.bat`, durable MCP wiring, `oso-state` reachable from every skill, and identity-level voice (corrected in 0.20.0: the wiring was unproven when this shipped, since nothing published the Git Bash the client spawns every `.sh` hook through and `oso-state` resolved to nothing on that box).

## 0.9.0

- The walkthrough moves ahead of a single operator approval, Oso gets a pana voice with English delegations, and `oso/index` recall is hardened with step-0 self-healing of stale `executing` rows.

## 0.8.0

- Operator adaptation: preferences stored in an `oso/preferences` observation, an optional end-to-end walkthrough before execution, gap-evidence adaptive teaching, and a tuteo register fix for Colombian Spanish.

## 0.7.0

- Harness audit hardening: rubric operational anchors, context7 wired into executable prompts, a three-state verifier verdict, pre-freeze gates for decision rounds, severity-tiered debt-sweep findings, and hook fixes.

## 0.6.0

- `/plan` gains a Surface mapping phase of up to 3 parallel `Explore` subagents, and an `oso/index` engram convention with rich titles for resuming a change.

## 0.5.0

- Model assignments per role: the `/plan` orchestrator and the debt-sweep judge pin `opus` (0.15.0 drops `model: opus` from `/plan`, where the override lasts only the invoking turn), while `oso-applier` and `oso-verifier` pin `sonnet`.

## 0.4.0

- Pilot #1 findings: debt-sweep becomes a pure judge invoked through the Skill tool, the rubric makes over-documentation an explicit debt marker, and domain logic must live in the domain layer.

## 0.3.0

- `/plan` execution is fully delegated: each slice runs through an `oso-applier` subagent and is judged by a fresh-context `oso-verifier` subagent, while `/quick` stays inline.

## 0.2.0

- The `Oso` output style ships with the plugin: a Colombian mentor persona that governs conversation tone only, activated with `/output-style Oso`.

## 0.1.0

- Initial release: `/plan` and `/quick` modes, the shared rubric, the `debt-sweep` skill, state-gate hooks with the `oso-state` helper, and a cross-OS bootstrap.
