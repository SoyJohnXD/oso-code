# Shared layer — OpenCode

Host binding for the shared concerns that bind no single wrapper: `../front-surface.md`'s wiring and `../reporting.md`'s delivery.

## Front-surface binding

- The mode labels are the installed `oso-plan`, `oso-quick` and `oso-debug` skills.
- The stable Impeccable skill is `~/.agents/skills/impeccable/SKILL.md`, materialized inside its user-wide root as a real, symlink-free copy by the installer and never used through its source plugin-cache path. When a shell or payload needs the expanded spelling, use the absolute `$HOME/.agents/skills/impeccable/SKILL.md`.
- Invoke the mounted skill through this host's `skill` tool with name `impeccable` and the argument in the tool's own field: `init`, `document` and `audit <touched surfaces>` are the three routes. The words are explicit arguments to the one skill, never standalone skill names or slash commands.
- For a harness-owned invocation, read the mounted `SKILL.md` completely, pass the exact ARGUMENT `init`, `document` or `audit <touched surfaces>`, then load and follow the skill's mounted reference. Do not approximate an argument from memory or treat reading only `reference/` as loading the skill.
- The filesystem payload to an applier uses that absolute `SKILL.md` plus its `reference/` directory, also expanded below `$HOME/.agents/skills/impeccable/`. The applier reads those files; it does not invoke the skill and is never handed the source cache path.
- Record the independent installed-skill numeral from the `version:` field in the mounted `SKILL.md`. Never inspect the source cache merely to obtain the mounted version.
- Route design findings to the `oso-applier` agent in fresh context through the `subagent` tool, and read the message it returns before acting on it.
- When Impeccable is absent, ask the operator to rerun `node bootstrap/oso.js install --host opencode`. That install does not mount Impeccable itself; never use a discovered cache path as a temporary mount.

## Native agent files, no card

Spawning a role runs one of this host's own native agent files — the eight subagent contracts under `opencode/agents/`, each `mode: subagent` and `hidden: true` — through the `subagent` tool, and the verdict is carried by the milestone text and the returned message. The contract at `../reporting.md` is therefore this host's whole visibility layer, not a complement to a native affordance, and it is delivered exactly as every other operator-facing content on this host.

The model a launch runs on is written into those same agent files at install: `oso install --host opencode`, run from the same project directory `oso profile set` was run in, renders the profile's tier for each role into the `agent.<role>.model` key the installer owns, so the model clause the neutral body carries is already resolved when a role is spawned, the spawn passes no model of its own, and the Launching milestone names the model that installed key holds.

An applier launch targets the variant agent of its slice's tier: `oso-applier-light`, `oso-applier` or `oso-applier-strong`, each pinned at install to its tier's model, with the effort riding that model's `#variant`. A wave's applier child names its slice, and `oso_wave` opens the variant its recorded risk routes to through the profile. A high-risk slice's own verifier runs on the verifier tier; the integration verifier runs on the `integration_verifier_tier` that `oso-state report` names, strong only when the wave has a high-risk member. A piece is a child of `oso_wave` registered with `applier-launch <slice> <model> <effort> <risk> piece --files <file> ...`. The explorer is `oso-explorer`, on the profile's explorer tier. No gate checks a launch's model on this host. Each applier launch is registered before it runs with `"${OSO_STATE_BIN:-oso-state}" --session "${OSO_AGENT}" applier-launch <slice> <model> <effort> <risk>`.

`oso_wave` does not block: it returns each child's session id at once — the child id `applier-launch` records — and each child's report arrives later as a message in the calling session. While children are in flight, keep working on your own slice and wait only with no own work and no unread report; read every report before anything moves, then record it with `applier-done`. A call carries at most 4 children, and the main checkout is accepted for a single applier child and for any verifier child or batch packet. A fix continuation is a new `oso_wave` call whose child names that session id in `session`, which continues the same child; one that fails goes fresh with the reason.

## Milestones ride the stream, and the record that carries them

On this host a milestone never ends the turn, in any run: in an attended run the text is written and the next tool call follows in the same turn. While children are in flight, each progress milestone is also appended with `oso-state journal`. A Launching milestone that ended the turn would stall the launch behind an operator "go" nobody owes it.

What still ends the turn, as plain text with no tool call after it: a question or decision for the operator, a blocker that needs them, the plan document before `oso_plan_approve`, the park and the final report. Under the unattended marker below, only the park and the final report do.

An UNATTENDED RUN is this repository's runtime state carrying `auto=running` for this session: the marker the AUTO disposition arms (`plan/SKILL.md`'s ground rules) and the ROADMAP chain arms per child (`roadmap/SKILL.md` §4). Under it the continuation rail posts the next turn itself: the installed plugin answers the `experimental.idle` session hook with a real user turn back into the same session.

Under that marker the silence rule, the environment-problem route (`oso-state env-report --park`) and the takeover route are in `../unattended.md`. This host adds: the continuation rail carries the same clock line and logs a text-bearing turn as an `auto-text-turn` event, and a session that opens while a live AUTO's state stands is detected at `session.created`, where it takes the run over with `oso-state resume` or ends it with `oso-state close`. The journal is what the operator reads on their return, what the final report is assembled from and what a compaction cannot take. The rail measures progress elsewhere: a posted turn counts against the turn bound unless a commit, a flow transition or a child completion followed it, so the journal is the trail and never the clock.

The park and the final report of the run the operator armed — a plain-AUTO change's own close (`plan/SKILL.md` §7), or a chain's own report over the whole queue it ran (`roadmap/SKILL.md` §5) — are the run handing itself back, and each is sequenced with the disarm (`auto=done`) as the tool call before the report's text. A roadmap child's own close is neither of the two, however final it reads inside that child: its report goes to the journal, the chain arms the next child in the same turn, and the rail carries that turn end like every milestone before it.
