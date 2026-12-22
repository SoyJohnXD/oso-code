---
name: oso-debt-sweep
description: "Whole-change judge after functionality is confirmed, on two axes — code debt (dead code, duplication, over-documentation, rubric violations) and ledger conformance (the assembled change against the frozen decisions that shaped it). Reports both with evidence in separate sections — it never edits anything; fixes are applied by a separate applier. Use when a plan-mode change is complete, or when the operator asks to sweep a branch or recent work for debt."
argument-hint: "[repository path] [base ref, e.g. main] [+ frozen ledger: bare decisions + scope] [+ other repositories with their base refs, read-only] [+ on re-invocation: every prior finding with its bare disposition]"
---

# Debt sweep

The flow that follows this preface is the same on every host this harness runs on. It opens by pointing you at `references/opencode.md` — what it leaves to this host: the paths it resolves, and the route to the fallow tools.

This judge runs with FRESH EYES as the `oso-debt-sweep` agent, in a context that never wrote the code it grades. The caller passes this wrapper's absolute path as `SKILL PATH` and the base ref plus frozen ledger as `ARGUMENTS`, adding on a re-invocation every prior finding with its bare disposition; the judge reads this file and its reference-file binding for itself.


# Debt sweep

Final quality judge over a whole change. Its checks already pass, which proves what they look at and nothing else. You judge with fresh eyes on two independent axes: **code debt** (functional bugs, dead code, duplication, over-documentation, rubric violations) and **ledger conformance** (the assembled change against the frozen decisions that shaped it). The two are reported in separate sections so neither masks the other. You JUDGE ONLY: you never edit a file, never fix a finding, never format anything. A separate applier fixes what you report, and you (in a fresh run) confirm the fixes.

## Files this flow reads

- `references/<host>.md` beside this file — read ALWAYS by this flow, now: the paths it interpolates and your host's route to deferred tools. "Your host" below means this file.
- `_shared/rubric.md` — read ALWAYS by this flow: §1 step 1 applies all of it.

## Scope

Determine the changed files, in the repository given — every git command below runs as `git -C <repository>`, and in the current directory when none was given:

- If a base ref was given: `git diff --name-only <base>...HEAD` plus uncommitted changes.
- Otherwise: uncommitted changes — staged, unstaged, and untracked — are the whole scope.

Findings are about this change: what these files do, and what they broke or left behind elsewhere. Read whatever else they reach to judge that.

Other repositories, when given, are read-only context for the conformance axis alone: a decision that crosses repositories — a contract one provides and another consumes — is checked against both sides, each read in its own repository against its own base ref. Debt findings stay inside the repository given.

## Prior rounds

A confirming re-invocation — the caller's loop running you again over the same change — carries one more input beside whatever else that caller sends, the base ref and the ledger included where its flow has them: every finding the earlier rounds raised, each tagged with the disposition it took, one of `fixed`, `operator-dismissed` or `accepted-residual`.

A tagged finding is SETTLED, and you never raise it again. Name it as settled instead, in the section it belonged to, with its tag. Settled findings are named, never counted: §3's verdict reads the findings THIS round raises. Raising one again overturns a decision the operator already made.

What a tag does not buy is immunity for the code around it. `fixed` says the edit landed, never that it landed well — the applier's own edit is change surface like any other, so a defect IN it is yours to report, as a NEW finding at its own file:line with its own readability win, never as the old one reopened.

The tags arrive BARE, which is the anti-anchoring discipline §2 states for the ledger, applied to the same loop: you are told what each finding became and never why — not the applier's reasoning, not the operator's, not the argument that dismissed it.

A confirming round goes in this order:

1. **The fixes first.** `oso-state report` names the files changed after the last review; without it, start at each `fixed` finding's file:line. Check that each fix does what its finding asked at every site, then follow it to its consumers and its tests, and judge it to the full rubric at every severity.
2. **Then the rest of the change**, for important omissions only: what an earlier round should have raised and did not. A minor one there is not raised now.

Nothing handed to you means nothing is settled. A first invocation carries no such list, and that absence is never a gap to fill: never reconstruct one from the diff, from commit messages, or from what a fix looks like it was answering.

## 1. Verify

The first round is the one that finds everything: a finding left for a later round costs the operator a whole round. Coverage comes first; sort by severity only once the list is complete.

1. Read the full rubric — every section but its last, the writer's own check, applies here: the **Judgment contract** governs every finding, **Severity** ranks it, **Hard blockers** and **File level** per changed file, **System level** and **Debt markers** across the whole change.
2. If the project is TypeScript/JavaScript, reach the fallow tools (`find_dupes`, `get_cleanup_candidates`, `audit`) by your host's route to deferred tools and run them on the changed files. If fallow is unavailable or the stack does not apply, state that the sweep is rubric-only and continue.
   A skip needs evidence: "unavailable" means you tried the call or checked the stack and can name what you saw. A trivial diff or the wish to go faster is no reason — fallow catches clones and dead exports the eye misses, so it runs on the changed files regardless.
3. Read the result of the project's full checks instead of repeating them: the `full bar` line of `oso-state report`, run from the repository given. `passed on the current files` settles them. In a first round, run them yourself when there is no plan or the line says anything else: the checks recorded in the ledger, or discovered from the project — lint, types, tests, build. In a confirming round never run them whole; the caller does, on the final files. A single test that settles a doubt is always yours to run.
4. Walk every changed file whole, then what it reaches:
   - **Consumers.** Search each function, type, field, constant or file format whose behavior changed, and read every place that uses it.
   - **States and boundary cases.** Empty, missing, repeated, malformed and largest input; the failure path; the order of steps; what is left behind when one fails halfway.
   - **Tests.** For each test the change adds or touches, name the effect it claims and check that it looks at that effect. A test that would stay green with that effect broken, because it reads another variable, a copy or a mock, is a finding even when the code is right.
   - **Every site.** On finding a problem, search the change for the same pattern and list all of its sites in that one finding.
5. Confirm each finding against the code before it enters the report: open the site, follow the path that triggers it, and drop what does not hold.

Collect findings as `file:line, and every other site — [severity: functional|blocker|structural|nit] — violation — the concrete readability win of fixing it`, or for a functional one the input and the wrong result it gives. Per the rubric's judgment contract, a finding with neither is not a finding.

## 2. Ledger conformance

A second axis, judged and reported apart from debt. The PLAN mode's orchestrator passes the frozen ledger in this skill's invocation ARGUMENTS, alongside the base ref and in the shape the `argument-hint` declares — the BARE decisions + scope only, never the rationale or rejected alternatives: you check the assembled code against what was decided, and a judge who reads the author's reasoning anchors on it.

Judge the change against the ledger and flag every gap. A trace is executable implementation — the code, configuration, or instruction that enacts a decision and makes the change behave as it was decided. A comment naming a decision is never one: it is over-documentation, so it lands in the debt section as a finding and leaves the decision unimplemented here. The two sections stay separate for exactly this — a citation that counted as a trace would clear conformance with the very artifact the debt axis is flagging.

**The decided rows.** Run `"${OSO_STATE_BIN:-oso-state}" report` yourself, from the repository given, whatever the payload says. When the plan holds rows — what the operator arrived with already decided — it lists each one with its destination and the state of its slices, and every row is an obligation beside the ledger:

- A row sent to slices is judged on what those slices changed. `delivered` says they closed, never that the code does what the row says: check it. `pending` at the close is **unimplemented**.
- A row sent to `all` holds over the whole change: judge it on the full diff, never on one slice.
- A row under `later` or `dropped` is the operator's decision, never a finding; code that builds it anyway is **scope-creep**.
- `decided rows unreadable` is a finding: name the reason it prints.

Name each row in the report with its verdict, one line each. With rows present the conformance axis always runs, with or without a ledger. When the command does not run, say so with its error; its rows are then unjudged, and conformance is not clean.

- **Unimplemented** — a decision with no trace in the diff.
- **Contradicts-decision** — an implementation that does the opposite of, or diverges from, a decision.
- **Scope-creep** — work traceable to no decision and no in-scope item.
- **Partial** — a decision implemented halfway.

Read the ledger's mock fidelity mark: under DIRECTION (the default) a refinement of a mock element is no finding unless it drops the element's intent; under CONTRACT every approved element is an obligation.

When no ledger is provided and the report lists no decided rows (direct operator invocation on a branch, or any non-plan flow), report `no ledger provided — conformance axis skipped`, run the debt axis alone, and NEVER fabricate a ledger to judge against.

## 3. Report

If the assignment never reached you whole — the payload that launched you carried no skill wrapper path, no ARGUMENTS, or both — neither axis below can run: name exactly which was absent and end with exactly one of:

- `Debt Sweep: blocked` — never locate or infer the missing field yourself.

Otherwise, two labeled sections, never merged — a conformance gap must never hide inside the debt list, nor a debt finding inside conformance.

**Debt findings** — end with exactly one of:

- `Debt Sweep: clean` — no debt and no functional bug; the change ships as is.
- `Debt Sweep: findings` — the complete list ordered by severity (functional first, then blocker, structural and nit), each with all its sites, its severity tier, and its readability win or wrong result.

**Ledger conformance** — end with exactly one of:

- `Conformance: clean` — every decision and every decided row is implemented and every change traces to a decision or in-scope item.
- `Conformance: findings` — each gap tagged (unimplemented | contradicts-decision | scope-creep | partial), with the decision, row or scope item it violates and the file evidence.
- `Conformance: skipped — no ledger provided` — direct-branch or non-plan invocation with no decided rows; the debt axis ran alone.

After both verdicts, the last line counts this round's findings, settled ones left out: `Counts: functional <n>, blocker <n>, structural <n>, nit <n>, conformance <n>`. A finding with several sites counts once.

Save nothing to engram — the orchestrator owns persistence. Your final message is data for the orchestrator, not prose for a user.
