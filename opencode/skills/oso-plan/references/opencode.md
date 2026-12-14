# Plan mode — OpenCode

## The delivery contract

Operator-facing content the operator must answer or approve — a question, the plan document, a blocker, the park, the final report — ENDS the turn as plain text, with any tool call in a LATER turn. Milestone reports are the exception, under `../_shared/references/opencode.md`'s **Milestones ride the stream, and the record that carries them**.

## Question rounds

The tool is `question`, and it is available inside this flow only when the operator is watching the TUI: headless sessions deny `question` by default. Its schema accepts several questions in one call — the operator navigates between them before submitting all answers — so a decision round holds 3 per round, the way the neutral body spells. A fourth question starts the next round; it never rides an invalid call and never gets dropped. In an unattended run the permission rule for `question` is part of the kill switch while the approval is pending. The tool is yours alone: every agent under `opencode/agents/` is `mode: subagent` and denies `question` outright, so a forked judge or applier can never ask back — it returns `blocked` and the question becomes yours to put.

## The mock

The mock is a temporary HTML file outside the repository.

## The approval gate

Phases 1–5 run on `build`, the primary agent `/oso-plan` routes to and the one every other mode on this host runs on. A read-only planning agent is not open to this flow: the command's frontmatter names one agent and this flow hands its conversation to no other, so the agent that plans phases 1–5 is the agent §6 runs on — and §6 must write state, cut worktrees and commit. What keeps phases 1–5 read-only is the FLOW's own rule, that nothing before §6 writes code, with the `edits` gate on `execute.before` behind it — the same floor `../oso-roadmap/references/opencode.md` states for a child's planning phases. The gate is the `oso_plan_approve` tool this host's plugin registers, and it binds to the host's PERMISSION GRANT rather than to a turn or a text. The installed config declares `permission.oso_plan_approve: ask`; the tool asks the host for that permission from inside its own execution, so the host raises its authorization prompt and blocks the call until the operator answers.

A refusal arrives as a rejection thrown into the tool call, so the tool reports an error and NOTHING is recorded. The request carries an EMPTY `always` list, which is what makes every approval prompt: an operator answering "always" persists no rule, so no earlier grant ever carries over to a later plan.

Deliver the complete §5 document as turn-ending plain text, then call `oso_plan_approve` in a LATER turn carrying those exact bytes; the operator's answer to the host's prompt is the whole of the approval, and the digest it is bound to is the digest of the bytes you passed. Until that grant lands, do not save Engram plan state, arm a slice or call an implementation tool.

This is the ONE authorization prompt the HARNESS raises of its own accord during a run: every agent's permission block is otherwise tight enough that the host asks the operator nothing, and `oso_plan_approve` is the named exception. OpenCode keeps one of its own beside it, and an unqualified "no prompts" would overclaim past the measurement: the base ruleset carries `doom_loop: "ask"`, no agent block overrides it, and it fires when the last N parts repeat one tool with identical input. That prompt is the host's, and nothing in this flow can suppress either. `oso_plan_cancel` is the only other `ask` the installed config carries; it prompts only in the turn the operator has already asked to abandon the plan in. Under plain AUTO that gate is crossed with the operator present, before the unattended marker arms; under a roadmap a child never crosses it at all, and `../oso-roadmap/references/opencode.md` states what stands in its place — the one approval that mode's §3 took, and the plain-text delivery §5's document rides instead of the `plan` argument above. Where this change is running as a child of that chain, read it there before phase 1 and present no gate the roadmap already passed.

## The operational plan, its amendments and the way out

`capture-plan` never runs here — the plugin writes the two artifacts itself — so `oso_plan_approve` publishes the plan's runtime state in the same execution the grant returns in, and publishes it only as APPROVED. Beside `mode=plan` it writes the six keys `amend-plan` reads back: `plan_approval=approved`, `plan_approval_digest`, `plan_approval_session`, `plan_snapshot_file` (the immutable `approved-<approval digest>.md`), `plan_current_file` (`current.md`) and `plan_revision=0`, all under `~/.local/state/oso-code/plans/<repository digest>/`. The owner in `plan_approval_session` is `OSO_AGENT`, the identity every other state call on this host spells. A PENDING approval is deliberately never armed because this host's approval is atomic: there is no interval between presentation and grant for a pending state to describe, and the grant itself publishes the approval.

The immutable `approved-<approval digest>.md` answers what the operator approved; never edit or replace it. `current.md` answers what remains to execute and may change only through a recorded operational amendment. Engram remains the cross-session semantic index, so every accepted amendment updates BOTH `current.md` and the existing `oso/{change}/plan` observation; neither store silently outranks the other. An amendment is issued through the state command exactly as §5's and §6's own state writes are — same spelling, same owner, same read-back — and never as a hand edit of `current.md`, which records no event and moves no revision.

An explicit operator request may add a hot slice without a new approval only when every condition holds: it stays inside the frozen intent and scope; preserves every ledger decision; introduces no new contract, migration, auth/security/rollback surface, dependency policy, base ref or placement decision; carries Goal, Files, Verify and Depends-on; and does not rewrite an active or completed slice. The operator's request is the amendment authorization. Append the slice after the current wave — never inject work into a wave already in flight — then pipe the complete slice block to `"${OSO_STATE_BIN:-oso-state}" --session "${OSO_AGENT}" amend-plan <slice-id>`, read `oso-state show` back, and `mem_update` the plan topic with the same pending slice and position. The state command appends a dated in-scope amendment to `current.md`, increments `plan_revision`, records the event and returns `verify_green=false`; it never edits the immutable snapshot.

If any condition fails, the request is material. Recommend saving it as a new `roadmap` row in Engram — this host runs that queue, and `../oso-roadmap/references/opencode.md` is the mode that carries it — and finish the active change unchanged. If the operator requires it for the active outcome, re-approve the changed plan through the two steps of the material-change rule below instead; approval has no meaning if architecture or scope can expand later through an ordinary execution prompt.

**A harness-discovered correction to a not-started slice may also amend `current.md` through one operator confirmation, never a full re-approval, when every condition holds:** the target slice has NOT STARTED — never armed as `active_slice` and carrying no `[x]` in the Engram plan; a slice already active or completed takes the material-change route above instead, unchanged. The correction CITES the evidence that disproves the slice's premise — the file and line of the installed artifact its premise contradicts; an uncited correction is the harness rewriting an approved slice on its own assertion, so it is never eligible here. Present the citation and the corrected fact to the operator, who CONFIRMS in one line — not a re-read of the plan; that confirmation, never the harness's own finding, is what authorizes the amendment, exactly as the operator's own request authorizes a hot slice above. On confirmation, pipe the citation, what changes, and the corrected slice fields to `"${OSO_STATE_BIN:-oso-state}" --session "${OSO_AGENT}" amend-plan <slice-id>`, read `oso-state show` back, and `mem_update` the plan topic and the ledger with the same correction — the identical mechanics the hot-slice paragraph above already relies on, so the amendment and its event RECORD the same way. Any single condition missing routes to the material-change rule instead, never this lane.

A material change to the document invalidates prior approval under §5, and re-approval takes two steps. While a plan is held — approved, or pending after a refused prompt — call `oso_plan_approve` with the complete changed document. That first call raises no prompt and changes no plan state: it stores the document as an immutable presented snapshot and returns the delta the harness computed from the held snapshot on disk, never from text you supply. The delta marks each section and slice changed, added, removed, unchanged or format-only, and lists the operational amendments the new document does not carry; nothing carries over on its own. Relay that delta to the operator VERBATIM as turn-ending plain text, then call `oso_plan_approve` with the identical plan bytes in a later turn, opened by a later user message, in practice the operator's next one. A repeat call before that message is refused, even from a later step of the same turn. The later call raises the one authorization prompt, bound to the digest of the full new document, and the operator's answer to it is the whole of the re-approval; a refused prompt changes nothing. On the grant the new document supersedes the held plan: a new immutable approved snapshot, the previous one kept as history, `current.md` replaced and `plan_revision` incremented. Then update the Engram `oso/{change}/plan` topic with the new document. With a slice or wave active the first call is refused, so close or abandon that slice first; it never disarms work in flight. When the harness cannot compute the delta, the first call returns a notice naming the cause in its place: tell the operator the delta was unavailable and why, and that confirming approves the whole new document, then call again in a later turn. Only a held plan the harness cannot read goes straight to the prompt whole, with that notice. Re-sending the document that is already the approved plan raises no prompt and changes nothing. The operator reads your relay, never the harness output itself, so relay it whole and unedited. Nothing inside this lane can stand in for it: `amend-plan` moves `plan_revision` and `verify_green` and touches no approval key, and the `approve-plan` verb can never fire on this host at all — it requires the PENDING state nothing here ever arms — so the promotion happens only inside `oso_plan_approve`, behind that prompt. Never treat an earlier grant as authority for changed scope or frozen decisions.

Feedback BEFORE the grant is not an amendment here and never reaches `amend-plan`: pre-approval feedback is ordinary conversation inside this mode. Once a document has reached the tool, a refused prompt included, the corrected plan takes the same two steps, its delta computed against the plan in force, which before a first grant is the pending plan whose prompt was refused. A revision made only in chat, before any document reached the tool, is presented whole and approved in one call, as a first presentation is.

To ABANDON the plan instead, the operator asks for `oso_plan_cancel`. It raises the same kind of authorization prompt the approval does, refuses before prompting when this repository holds no approved plan of its own, and on the grant writes `mode=plan active_slice=none verify_green=false` beside `plan_approval=cancelled` — closing the edit and commit gates and leaving nothing for the amendment lane to amend. It runs no `oso-state clear` and touches no other key, so an unattended run's `auto` marker, its `auto_change` and the approved document itself all survive the abandonment. Never approve merely to gain a tool call, and never call the cancel tool to unstick a denied one.

## Shared-file paths

Wherever the neutral body names a file as `_shared/<file>.md`, it is spelled `../_shared/<file>.md` here, resolved against the directory holding the `SKILL.md` you were routed through — the resolution rule OpenCode states for every relative path a skill writes (the `skill` tool returns content with "Relative paths in this skill are relative to this base directory"). Expand it to an absolute path before putting it in a payload another context reads.

## The state command

`OSO_STATE_BIN` and `OSO_AGENT` reach every shell command on this host through the installed plugin's `shell.create.before` hook, whose env mutation reaches the spawned command. So `oso-state` is spelled `"${OSO_STATE_BIN:-oso-state}"` here.

The installed plugin publishes `OSO_AGENT`, a repository-derived identity computed from the shell's cwd, not a host session id. Spell every state call as `"${OSO_STATE_BIN:-oso-state}" --session "${OSO_AGENT}" <verb> …`. In a folder holding several repositories, run every `oso-state` call from the session's own directory, never with a workdir inside one of the repositories: state and `OSO_AGENT` key on the directory the call runs in.

## The runtime gates, and the two layers of the commit rail

The installed plugin's `execute.before` tool hook is the gate rail: a throw inside it blocks the tool and surfaces the reason to the model. The commit gate and the edits-without-slice gate ride `execute.before`; the unknown-tool gate passes any tool but a release-shaped name, a write into the installed harness tree, and, while a plan awaits its slice, an unknown tool — before a slice is armed the harness's known tools pass. Until the installer has materialized the plugin and the operator has confirmed the config, report the gates as installed but not enforcing and never describe them as active.

## What the unattended marker arms on this host

Three rails read the `auto` marker the AUTO disposition writes, and they are what "unattended" costs and buys here:

- **The continuation rail** — the installed plugin's own code on the `experimental.idle` session hook (`opencode/plugin/oso/continuation-rail.ts`). The rail POSTS a turn rather than refusing a stop — `session.prompt` back into the same session, which lands as a real user turn. The rail HOLDS while a child session is running, and two bounds hold it: a TURN bound of 3 posted turns with no commit, flow transition or child completion after them, and a child bound past which the hold releases — a child silent for 60 minutes or in flight for 3 hours is reported by its session id in the stream and the journal, and released. One driver per session covers every idle, because a second idle finds the first still posting and is dropped. A session the host announced with a `parentID` is a wave child and is never continued — the state file's owner is repository-scoped on this host and cannot tell a child from the run's own session.
- **The re-anchor rail** — the plugin's in-process gate on the `compaction` session hook. A compaction takes the window and not the position: the gate points the fresh context at where the position lives — the `oso/index` row's `NEXT:` line, the journal's Arming milestone, `oso-state show`, `git log <WAVE START>..HEAD`, `oso-state report`'s pending launches and `git diff <SLICE START>` — and its text rides that compaction request's system prompt.
- **The production boundary** — the plugin's in-process gate on `execute.before`, armed while the marker is running: a production deploy, and a push off the run's own `oso-run/*` branch, are denied to a run nobody is watching. A denial is one tool call refused and nothing more; the run continues past it. Taking the run back (`auto=done`) is what disarms it. State gone under a live-AUTO marker denies production deploys and commits until re-armed; edits stay free.

The marker is the flow's to write, never a rail's: `"${OSO_STATE_BIN:-oso-state}" --session "${OSO_AGENT}" set auto=running auto_change=<change-slug>`, then `auto=parked` and `auto=done`, exactly where `../_shared/unattended.md` puts each flip. No rail writes any of the three, and nothing here arms a run past an approval — under plain AUTO phases 1–5 run with the operator and the grant above is crossed before the marker exists.

**The terminal steps are the neutral body's own** (§7 step 8) and this host changes only what carries them: the FINISH is `git -C <main checkout> push -u origin oso-run/<change>` followed by the PR through `gh pr create` in a `shell` call, and the run branch is the only one the production boundary lets that push name. The PARK and the FINAL REPORT are deliveries under the delivery contract at the top of this file; the continuation rail carries the run across the turn ends that remain.

## The worktree root

A worktree member's `<worktree root>` is the host's worktree space under `$HOME/.local/share/opencode/worktree/<projectID>/` — the space the host keeps worktrees in. Cutting the trees with `../_shared/waves.md`'s `git worktree add` is YOURS, run against that space before any child is launched. The installed plugin creates no worktree, and `oso_wave` runs no git: it pins each child session to a worktree that already exists by carrying `directory`, and refuses a path that is not a git worktree of this project.

A verification batch is one `oso_wave` verifier child carrying `packets` — one per slice, up to 3 — in place of a worktree and `applier_proof`; each packet is `slice`, `goal`, `files`, `worktree`, `slice_start`, `criteria`, `decision_block` and `applier_proof`, all required strings, and the tool renders them in that packet's own section in packet order; the verifier runs that slice's checks in its worktree. A wave wider than the 4-child call limit verifies across calls. Register the child's `TOKEN` with `oso-state launch-token` before the call.

## Naming and invoking the harness's own skills

Installed plugin skills carry NO namespace on this host: every skill auto-registers as a slash command under its own `name`, and the installed `opencode.json` carries `permission.skill` deny rules for the three operator-only modes, hiding them from the model while the slash command stays. Operator-invoked modes use that command spelling; an orchestrator opens and reads auxiliary `SKILL.md` files in the installed tree.

| The body says | Here it is | Reached by |
| --- | --- | --- |
| the QUICK mode | `/oso-quick` | the operator invokes `/oso-quick` — a mode is never model-invoked |
| the DEBUG mode | `/oso-debug` | the operator invokes `/oso-debug` — a mode is never model-invoked |

Forked judges and operational agents are the exception to inline reading: launch them by their `opencode/agents/` contracts, passing SKILL PATH and ARGUMENTS in the payload, under the wait rule below.

## Making a launch wait

The child's own final message is the `subagent` tool's result, and that returned message is the whole of the handoff. **Nothing may act on a report it has not read**, and here reading it is what the call returns: a launch that errors, times out or returns an empty verdict BLOCKS the flow and never falls through to the next step, and a second launch over the same tree is two writers in one slice rather than a way to collect a verdict the first one already gave.

No wait marker is armed here, because this host has no later turn to bridge. A child still running when the turn ends is the rail's to hold and, past its bound, to release. An `oso_wave` child is the exception to the returned message: its report arrives later as a message in this session, under `../_shared/references/opencode.md`'s **Native agent files, no card**, and a fix continuation reaches it through `session`.

## The explorer

For §2 step 1, launch the mapping through the `subagent` tool with the `oso-explorer` agent, whose model comes from the profile's explorer role at install (default tier).

§6 step 3's diagnosis agent is launched the same way, one launch, through the `subagent` tool with the `oso-explorer` agent.

## Front-surface binding

When `../_shared/front-surface.md`'s trigger fires, READ `../_shared/references/opencode.md`'s **Front-surface binding** section NOW. This mode supplies only the PLAN wiring.

## Reporting binding

READ `../_shared/references/opencode.md`'s **Native agent files, no card** and **Milestones ride the stream, and the record that carries them** sections NOW.
