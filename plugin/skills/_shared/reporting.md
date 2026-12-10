# Milestone reporting

What the orchestrator tells the operator while `/plan`, `/quick`, `/debug` and `/roadmap` run. Every milestone follows the Clarity rules your host loads — the Oso output style on Claude Code, the global rules on OpenCode: no bare internal code, no narrated mechanics, the oso terms in its glossary's plain words.

## Milestones

Report each of these as it happens, so the operator can follow the run without waiting for a summary:

- **Arming** — the slice by its number and Goal (what it delivers, never how), or the wave and its slices, each naming who writes it — you or the subagent that implements — and why.
- **Launching** — the slice handed off, who takes it (the subagent that implements, the slice's reviewer, or a judge named by its function), and the model it runs on. Its effort only when the model profile pins one for that role; its tree only when that is a worktree. A batch reviewer names its slices.
- **Reading a verdict** — pass, fail or blocked, plus the one fact that decided it: the failing check, the blocking question, the conflicting file. A batch reports one verdict per slice.
- **A judge's outcome** — what it concluded and how many findings of each kind. The findings reach the operator grouped: how many, the ones you resolve yourself (one line each), and the ones that need them, each a question that stands on its own.
- **Closing** — what shipped, its commit (or "no commit" and why, per the ledger's Verification row), what runs next, and any slice escalated or detail a judge left pending.
- **A child's disposition** — ROADMAP only: the child, the word it ended on — CLOSED or SET ASIDE, with the reason — and what the chain starts next (`roadmap/SKILL.md` §5).

## Length

A milestone is short plain text with no header of its own, never a restatement of the tool call behind it or a paraphrase of a judge's full report. Two reports are exempt, and only these two:

- **The named residual.** A judge's loop may end with its lowest tier of findings open: the debt sweep's `nit` residual (`plan/SKILL.md` §7, `debug/SKILL.md` §5) or the design audit's P2/P3 residual (`_shared/front-surface.md`), each in its mode's own record. At the close it reaches the operator whole — every finding kept, none merged, each in plain words with its file. While the loop runs, its rounds are reported as counts.
- **An absent-operator run's final report** — one report over everything the operator missed, in three parts: what got done; what was decided for them, and why; what needs their hand — deferred questions, pendings, escalated slices, named residuals. Two runs produce one: ROADMAP's §5 over its whole queue, and a plan run under its own AUTO disposition (`plan/SKILL.md` §7), at whichever end it reached — the close or the park.

## Who writes the work

The threshold is guidance on who holds the context a slice needs and what parallelism the wave allows, never a count of files. Work on one non-trivial file, or a mechanical edit of any breadth, is usually written inline, since you already hold that context; delegate to the applier agent when a slice needs context you would have to load or crosses a contract between layers. Inline work follows the applier agent file's rules, produces `proof:`, `scan:`, `decisions_used:` blocks as `applier_proof`, registers `oso-state applier-launch ... inline` and stays inside its planned files.

## Delivery

An attended milestone ends the turn as plain text, under the delivery contract your host's reference file states. While children are in flight, progress milestones ride the stream with the next tool call instead. A host's reference file may carve out every run where text before a same-turn tool call stays on screen.

An unattended run writes nothing to the screen mid-run; `_shared/unattended.md` holds that rule.

## The model profile behind those launches

When this project's `oso/preferences` record names a `model_profile`, say in one line that a host taking its delegate models from its own installed config follows that record only after `oso profile set <name>` and that host's install both run from this project's directory.
