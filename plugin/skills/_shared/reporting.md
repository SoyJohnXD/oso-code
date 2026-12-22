# Milestone reporting

What the orchestrator tells the operator while `/plan` and `/roadmap` run. Every milestone follows the Clarity rules your host loads — the Oso output style on Claude Code, the global rules on OpenCode: no bare internal code, no narrated mechanics, the oso terms in its glossary's plain words.

## Milestones

An unattended run journals each of these as it happens; **On screen** says what a present operator reads:

- **Arming** — the slice by its number and Goal (what it delivers, never how), who writes it and why.
- **Launching** — the slice handed off, who takes it (the subagent that implements, the slice's reviewer, or a judge named by its function), and the model it runs on. Its effort only when the model profile pins one for that role.
- **Reading a verdict** — pass, fail or blocked, plus the one fact that decided it: the failing check, the blocking question, the conflicting file.
- **A judge's outcome** — what it concluded and how many findings of each kind. The findings reach the operator grouped: how many, the ones you resolve yourself (one line each), and the ones that need them, each a question that stands on its own.
- **Closing** — what shipped, its commit (or "no commit" and why, per the ledger's Verification row), what runs next, and any slice escalated or detail a judge left pending.
- **A child's disposition** — ROADMAP only: the child, the word it ended on — CLOSED or SET ASIDE, with the reason — and what the chain starts next (`roadmap/SKILL.md` §5).

## On screen

- oso itself tells the operator each step's title, its close and the start of the final review, once. Never announce or repeat them.
- Inside a step, write one short natural phrase when the activity changes — writing, running checks, fixing, reviewing — and nothing more until it changes again. A long check names what runs and how long it took last time; asked how it goes, answer from `oso-state report`, never from memory; when it ends red, say each distinct cause. «Corriendo las pruebas del pago» sets the tone, never the words.
- The screen says «paso», never slice, and never who writes or on which model: `oso-state report` answers that.

## Length

A milestone is short plain text with no header of its own, never a restatement of the tool call behind it or a paraphrase of a judge's full report. Only two reports are exempt:

- **The named residual.** A judge's loop may end with its lowest tier of findings open: the debt sweep's minor findings nobody could fix (`plan/SKILL.md` §8) or the design audit's P2/P3 residual (`_shared/front-surface.md`), each in the ledger. At the close it reaches the operator whole — every finding kept, none merged, each in plain words with its file. While the loop runs, its rounds are reported as counts.
- **An absent-operator run's final report** — one report over everything the operator missed, in three parts: what got done; what was decided for them, and why; what needs their hand — deferred questions, pendings, escalated slices, named residuals. Two runs produce one: ROADMAP's §5 over its whole queue, and a plan run under its own AUTO disposition (`plan/SKILL.md` §8), at whichever end it reached — the close or the park.

## The closing summary

The final report of a plan is short and comes from what oso stored, never from memory: run `oso-state report` after the close, in each repository. Say what was left open first; then how many reviews ran, what they found by weight, which files changed after the last one and why, and whether the full checks passed on the delivered files, with any that failed and then passed on the same code. What it prints as not recorded or not checked is said so, never as clean. The full findings are shown when the operator asks: `oso-state report --reviews`.

## Who writes the work

The threshold is guidance on who holds the context the work needs and what is separable, never a count of files. Work on one non-trivial file, a mechanical edit of any breadth and the joins between pieces are usually written inline. Separable work may go to the applier agent as a piece, up to a whole slice; never mandatory. Inline work follows the applier agent file's rules, produces `proof:`, `scan:`, `decisions_used:` blocks as `applier_proof`, registers `oso-state applier-launch ... inline` and stays inside its planned files.

## Delivery

What needs the operator — a decision, a blocker, a change of scope, a finding only they can settle, the final report — is told whole and ends the turn as plain text, under the delivery contract your host's reference file states. An activity phrase never does: it goes beside the next tool call. While children are in flight, progress rides the stream the same way.

An unattended run writes nothing to the screen mid-run; `_shared/unattended.md` holds that rule.

## The model profile behind those launches

When this project's `oso/preferences` record names a `model_profile`, say in one line that a host taking its delegate models from its own installed config follows that record only after `oso profile set <name>` and that host's install both run from this project's directory.
