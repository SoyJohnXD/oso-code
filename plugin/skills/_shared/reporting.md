# Milestone reporting

Shared contract for what the orchestrator tells the operator while `/plan`, `/quick`, `/debug` and `/roadmap` run. Every milestone obeys the Clarity rules your host loads — the Oso output style on Claude Code, the global rules on OpenCode: no bare internal code, no narrated mechanics, the oso terms in its glossary's plain words.

## Milestones

Six moments, each reported AS IT HAPPENS — never batched, never deferred to a later summary:

- **Arming** — the slice by its number and Goal in one line (what it delivers, never how), or the wave and its slices; each names who writes it — you, or the subagent that implements, and why.
- **Launching** — the slice handed off, who takes it (the subagent that implements, the slice's reviewer, or a judge named by its function), and the model it runs on. Its effort only when the model profile pins one for that role; its tree only when that is a worktree. A batch reviewer names its slices.
- **Reading a verdict** — pass, fail or blocked, plus the ONE fact that decided it in plain words: the failing check, the blocking question, the conflicting file. A batch reports one verdict per slice.
- **A judge's outcome** — what it concluded and how many findings, per kind. The findings themselves reach the operator grouped: how many, the ones you resolve yourself (one line each), and the ones that need them, each a question that stands on its own.
- **Closing** — what shipped, its commit (or "no commit" and why, per the ledger's Verification row), what runs next, and any slice escalated or detail a judge left pending.
- **A child's disposition** — the ROADMAP mode's alone: the child, the word it ended on — CLOSED or SET ASIDE, with the reason — and what the chain starts next (`roadmap/SKILL.md` §5).

## Length bound

At most 2 lines per milestone, plain text, no header of its own, never a restatement of the tool call behind it or a paraphrase of a judge's full report.

## Two exceptions to the bound above, and the list is closed

**The named residual.** A judge's loop may end with its lowest tier of findings still open: the debt sweep's `nit` residual (`plan/SKILL.md` §7, `debug/SKILL.md` §5) and the design audit's P2/P3 residual (`_shared/front-surface.md`), each landing in that mode's own record. It reaches the operator WHOLE at the close — every finding kept and none merged, each said in plain words with the file it sits in — and that list alone is exempt from the bound. The loop's rounds are still reported as counts while it runs.

**An absent-operator run's final report** — one report over everything the operator missed, in three parts: what got done; what was decided for them, and why; what needs their hand — deferred questions, pendings, escalated slices, named residuals. TWO runs produce one: the ROADMAP mode's §5, over its whole queue, and a plan run under its own AUTO disposition (`plan/SKILL.md` §7), at whichever end it reached — the close or the park.

## The threshold for work the flow writes

The threshold is guidance on who holds the context a slice needs and what parallelism the wave allows, never a count of files. Work touching one non-trivial file, or a mechanical edit of any breadth, is usually written INLINE, since you already hold that context; delegate to the applier agent when a slice needs context you would have to load or crosses a contract between layers. The concurrency cap and parallel waves stand. Inline work follows the applier agent file's rules, produces `proof:`, `scan:`, `decisions_used:` blocks as `applier_proof`, registers `oso-state applier-launch ... inline` and stays inside its planned files.

## Delivery

An attended milestone follows the delivery contract the reference file states: it ends the turn as plain text. While children are in flight, progress milestones ride the stream with the next tool call instead. A host's reference file MAY carve out every run where text before a same-turn tool call stays on screen.

An UNATTENDED RUN — the state carrying `auto=running` — writes NOTHING to the screen mid-run: each milestone goes only to the run's journal, appended full-text with `oso-state journal`, in the same plain words, and the final report is assembled from it. Only a blocker, carried by the park, and the final report reach the operator, each ending the turn. Ending a turn is delivery, never something to tell the operator. What a host's UI surfaces beside a launch is bound under `_shared/references/claude.md` and `_shared/references/opencode.md`.

## The model profile behind those launches

When this project's `oso/preferences` record names a `model_profile`, say in one line that a host taking its delegate models from its own installed config follows that record only after `oso profile set <name>` and that host's install both run from this project's directory.
