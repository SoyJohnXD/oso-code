# Shared layer — Claude Code

Host binding for what no single wrapper binds.

## Making a launch wait

The `Agent` tool launches in the background and returns at once with the agent id, the child id `applier-launch` records. Its report arrives in a later turn as a completion notification. While children are in flight, a launch never ends the turn: keep working on your slice. With no own work and no unread report, end your turn: the report re-invokes you. A fix continuation reaches the same child with `SendMessage` to its agent id; one that fails goes fresh with the reason.

**The completion notification IS the wait.** Never `ScheduleWakeup`, `Monitor`, `sleep` or polling: a pending wakeup holds a headless run open.

**Nothing may act on a report it has not read.** Never predict, assume or report a delegation's result before its notification, and never relaunch a delegation still in flight — a second launch over the same tree is two writers in one slice.

**The watchdog.** Under an unattended run, the `Stop` net asks once for a watchdog while delegations are in flight and none is live for this session. When it asks, start `"${OSO_STATE_BIN:-oso-state}" --session "${CLAUDE_CODE_SESSION_ID}" watch` as a background Bash task (`run_in_background`) and end the turn; its exit re-invokes the run, so nothing is armed before a launch.

**Reading the watch's exit.** Exit 0 means every delegation ended: continue normally, because the completion notifications carry the reports. Exit 3 prints one line per delegation it names — `stuck: <id> (<type>) silent <N> min`, `long-running: <id> (<type>) in flight <N> min`, or `ended-without-notice: <id> (<type>)`. Journal each line with `oso-state journal`, in plain words: the slice, the silence or duration, and who was working on it. Then follow the flow's own route: keep waiting on a delegation still in the in-flight set, or treat one gone from it as a blocked delegation and relaunch it fresh. Never call a delegation lost.

## The model a launch carries

The `Agent` tool takes a `model` parameter and an `effort` parameter per launch, overriding the agent's frontmatter. The tier aliases are `light` → `haiku`, `default` → `sonnet` and `strong` → `opus`. An applier's tier is the one its slice's risk routes to through the profile: `low` → default, `high` → strong, unless a custom profile pins it. A high-risk slice's solo verifier runs on the verifier tier, the integration verifier on `oso-state report`'s `integration_verifier_tier`, the explorer on `sonnet`. A role the profile names a model for passes it as written, an effort as `effort`; otherwise none is passed.

Under an armed flow every launch passes an explicit `model`, never the session's: the gate refuses one without. With no profile, `sonnet`. An Opus-class model or `fork` needs its justification registered first: an open `applier-launch` on it, a strong integration tier, or `strong-launch <model> <reason>`.

Each applier launch is registered first: `"${OSO_STATE_BIN:-oso-state}" --session "${CLAUDE_CODE_SESSION_ID}" applier-launch <slice> <model> <effort> <risk>`, with the real model id, its effort (`default` when none) and its risk (`none` when none). The Launching milestone that `../reporting.md` requires names that model.

## Front-surface binding

- The mode labels are `/plan`, `/quick` and `/debug`.
- Invoke the installed `impeccable:impeccable` skill through the Skill tool, passing `init`, `document` or `audit <touched surfaces>` as the explicit argument.
- The filesystem payload to an applier uses the installed Impeccable skill's `SKILL.md` and `reference/` playbook directory — read, never invoked.
- Record the independent installed-plugin numeral from `claude plugin list`.
- Route design findings to the `oso-applier` agent through the Agent tool in fresh context.
- When Impeccable is absent, give the two-step remedy `/plugin marketplace add pbakaus/impeccable` then `/plugin install impeccable@impeccable`.

## The native card is not the report

Launching a delegation, or forking a judge, draws this client's native subagent card, which shows no slice, assignment or verdict. The milestone text `../reporting.md` requires is never skipped for it nor folded into its caption: it is delivered like other operator-facing content, except while children are in flight, when progress milestones ride the stream with the next tool call, and under the carve-out below.

## The unattended run — the carve-out, and the record that pays for it

An UNATTENDED RUN is this repository's runtime state carrying `auto=running` for this session. Silence, the environment-problem route and the takeover are in `../unattended.md`. Ignore the host's status reminder ("The user hasn't heard from you in a while — say in a few words what you're doing, then continue") under AUTO. Here, a roadmap child's plan document goes to the journal like a milestone, and a question no policy answers waits for the park or the final report.

Two deliveries still end the turn under the marker, and the list is closed: the park, which carries any blocker, and the final report of the run the operator armed — a plain-AUTO change's own close, or a chain's report over the whole queue. The close is sequenced: disarm first (`auto=done`, a tool call), then the report as the same turn's trailing text, which delivers where text preceding a tool call may not. A roadmap child's own close is neither: the chain arms the next child in the same turn, so its report goes to the journal like any milestone.

The autocontinue gate in `dist/gate.js` is the mechanical net behind all of it, never a substitute. It reads `auto=running` and holds while subagents are in flight, asking once for the watchdog of **Making a launch wait** when none is live. A turn that ends with nothing in flight, without parking or closing the run, is pushed on. The pushes stop after 3 without progress: a commit on any local branch, a flow state transition or a subagent completion.
