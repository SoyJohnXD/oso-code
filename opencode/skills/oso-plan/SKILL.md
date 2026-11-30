---
name: oso-plan
description: "Deep mode for substantial changes. Plans in four phases — intent, surface mapping, decision rounds, slicing — with nothing written before execution, closes with a Repaso-headed approval document, then executes slice by slice with an apply/verify loop and a zero-warnings bar. Use for features, refactors, or any change that needs architecture or contract decisions."
argument-hint: "[change-name or what to build]"
disable-model-invocation: true
---

# Plan mode

Host precondition: this operator-only skill starts only when the operator
invokes `/oso-plan`. The installed `opencode.json` denies it to the model
(`permission.skill: {"oso-plan": "deny"}`), so the model never sees it and a
model call to the `skill` tool for it is rejected; never imitate the invocation
by printing the command. This instruction is the fallback before that config
has been written by the installer.

The flow that follows this preface is the same on every host this harness runs on. It opens by pointing you at `references/opencode.md` — what it leaves to this host: the tools it calls, the paths it resolves, the approval gate, the amendment lane behind it, the state command, the wait rule every launch runs under, and the installed runtime gates.


# Plan mode

The operator decides; you guide, present options with tradeoffs, and never assume.

## Files this flow reads

- `references/<host>.md` beside this file — read ALWAYS by this flow, before phase 0: "your host" and "the reference file" below mean this file.
- `_shared/references/<host>.md` — read ALWAYS by this flow.
- `_shared/reporting.md` — read ALWAYS by this flow: report every arm, launch, verdict and close under its milestone contract; it also defines the inline-or-applier threshold.
- `_shared/rubric.md` — read ALWAYS by this flow: §2 step 6 audits the map against it.
- `_shared/unattended.md` — read only once AUTO arms: §4's disposition answer, an operator instruction at any point, or a change running as a child of the ROADMAP.
- `_shared/parallel.md` — read only once §4's automatic execution mode is PARALLEL.
- `_shared/front-surface.md` — read when the change touches a front surface.
- `_shared/didactic.md` — read when the explanation depth is didactic: the didactic register.

## Ground rules for the whole flow

- Phases 1–5 run inside the host's read-only planning mode where it has one, entered before phase 1 and kept through §5's delivered approval document — nothing before §6 writes code. Whether a ROADMAP child enters it is the reference file's call.
- Question rounds: 2–4 options with tradeoffs, your recommendation first with why, and whether it is current standard practice — verify a library, framework or well-trodden pattern against context7 first. Round size and the asking tool are the reference file's.
- Operator-facing content follows the reference file's delivery contract.
- If phase 1 shows the change is small, offer QUICK; if a bug, offer DEBUG — the operator decides.
- `mem_search` returns 300-char previews — always call `mem_get_observation(id)` for full content. Engram content and titles are written in English; Oso narrates them in Spanish on request.
- The commit gate refuses `git commit` while `verify_green` is false; the edits gate refuses a file edit while `mode=plan` and no slice is active. Keep the triple (`mode`, `active_slice`, `verify_green`) honest with `oso-state` — a slice CLOSES by writing `active_slice=none`. Every `set` echoes the state it left: a non-zero exit, or an echo missing the values you wrote, means STOP and report.
- Abandoning this flow mid-run: run `oso-state close` (§7 step 9); `clear` stays the operator's hard reset.
- A ROADMAP child never waits for the operator: that mode's policy answers in their place, and what it will not answer sets the change ASIDE. That routine, and every point below marked "under a ROADMAP", live in `_shared/unattended.md`.

## 0. Resume check

Search engram: `mem_search(query: "oso/index")`, then `mem_get_observation(id)` for the full table (else: `mem_search(query: "oso/{change}/plan")`). Self-heal every `executing` row against its `oso/{change}/plan` or `/summary` observation before trusting it — `mem_update` merge, never overwrite, never scan the whole index otherwise. Locate `{change}`'s row, fetch its ledger and plan, report the recorded position, and continue from there — never re-ask what the ledger already answers.

Resuming into execution re-arms runtime state first: `oso-state set mode=plan active_slice=<current> verify_green=false`, reading its echo. A PARALLEL change reports standing and orphan worktrees per `_shared/parallel.md`.

Read `oso/preferences` (one record per project; `mem_search` filters by cwd). Self-heal a retired field or a legacy `scope: personal` copy via `mem_update`, then apply silently:

- **Behavior**, asked at the FIRST plan in this project (no record yet): one round of two questions — **explanation depth** (concise/standard/didactic) and **adaptive teaching** (auto-detect/always/off).
- **Viewports**, asked once at the FIRST front-surface plan: the operator's own viewports, a list of width × height; every states × viewports matrix includes them.
- **Ceiling**, never asked here — `_shared/unattended.md` asks it at the first AUTO or ROADMAP arming.
- **Model profile**, never asked: `model_profile` — `normal`, `strong`, or a `custom` naming a tier per role — read silently for the launches below, changed only by the operator's own request or `oso profile set`.

Save once: `mem_save(title: "oso/preferences — this project's operator record", topic_key: "oso/preferences", type: "preference", capture_prompt: false, content: the values + date)`. Later updates go through `mem_update` (merge, never overwrite), confirmed with no ceremony.

## 1. Intent

Understand WHAT the operator wants, one level above code — no stack talk, file names or how. Show, at the operator's explanation-depth preference (`_shared/didactic.md` for the didactic register):

- **Intent** — two or three sentences.
- **In-scope / Out-of-scope** — explicit lists.
- **Visible outcome** — what exists when this is done that does not exist today.

**Teaching moment**, before iterating: fires when the ask contradicts standard practice, the operator can't say what their ask involves, or can't answer a decision question. When it fires, explain in 2–6 sentences the terrain, the standard-path recommendation and the why; the guard is per-topic, not per-operator. By preference: **always** adds a teaching note every round, saying nothing rather than filler; **auto-detect** fires on the triggers above; **off** stays silent.

Iterate until the operator approves the intent.

**Front surface — the mock.** When the change touches a front surface, read the existing components and design system, then build a mock of every state it shows (the reference file says where it lives) and iterate it to approval. That approval is the only one: the direction is never re-approved as intent. Only approved elements enter the ledger as scope items, placeholders excluded. At approval the operator marks fidelity, recorded in the ledger: **CONTRACT** — every approved element is an obligation, a deviation needs a ledger amendment; **DIRECTION**, the default — elements are intent, the implementation may refine them, deviations are reported in the slice and the visual gate, never violations.

## 2. Surface mapping

Map what the approved intent and its mock touch from evidence, not a checklist.

1. Zero explorers only when a prior code map covers the terrain (a mock alone never counts); one for a known area; two or three in parallel only for several uncertain areas, each your host's explorer focused by the intent on modules, contracts, consumers, shared state, jobs, data flows. Locating runs on the light or default tier, judging absence or design on strong; the Launching milestone states count, model and why. A light explorer's absence claim: confirm it with a direct search before use.
2. Derive the surface list from that evidence — never a fixed list.
3. Audit the map against the INVARIANT CORE (§3: Contracts, Architecture, Errors, Verification, Reuse) — each lens covered by a surface, N/A with a reason, or revealing a missed surface. Derive further categories, each citing evidence: infra → rollback, cost, observability; front surfaces (`_shared/front-surface.md`'s trigger) → accessibility, responsive, state, and that file's absence policy; data-touching → data model, migrations, source of truth; auth/payments → security; user-facing → UX behavior.
4. Generate the question battery from the map — every question cites its code evidence and its consequence if undecided.
5. Blocking decisions first, feeding Decision rounds at the reference file's per-round cap.
6. Audit the map against the four rules outside the rubric's judgment contract — the three Hard blockers and the inline-comment debt class. A repo convention in tension with one is a battery QUESTION, ranked with its consequence, operator-answered and recorded — never softened as "the project's own convention."

Fallback: if exploration surfaces nothing clear, the INVARIANT CORE generates the questions, waiving only the evidence citation.

Exit: every surface, core lens and derived category is questioned or marked N/A.

## 3. Decision rounds

Goal: execution needs zero assumptions after this phase. The battery generates the questions; the table below is an audit floor only. Present the surface map and its audited N/As as a turn-ending message before the first round; it has no approval gate.

Run rounds until every core lens and derived category is decided or marked N/A with a reason:

| Category | Covers |
|---|---|
| Contracts | APIs, signatures, events, exchange schemas |
| Architecture | Where logic lives, dependency direction, patterns to follow or establish |
| Errors | Expected failures, empty/invalid states, what the operator sees when things break |
| Verification | What proves each part works, and this project's zero-warnings bar |
| Reuse | Existing code and primitives the change must use instead of recreating |

Derived categories (§2 step 3) — Data, UX behavior, Security among others — run through the same rounds.

**Verification** records the exact lint/type/test/build/run commands this project has (the rest N/A), and settles:

- **Base ref** — what the close's two judges (§7) diff against; `none` when nothing is committed yet, which forces SEQUENTIAL execution (§4).
- **Per-slice commits** — ON by default: a slice commits when it goes green, in both modes. A branch policy that can't take one commit per slice turns them off here, which also forces SEQUENTIAL.
- **Isolation recipe** — each worktree's own local, disposable port, database and env; a `.env` is copied in only when it points at local resources. Declared: verifications run in parallel. None, or shared remote resources: they serialize.
- **Worktrees** — from evidence, whether a worktree builds and tests on its own dependency install (never a symlink of the main checkout's); unknown is measured at the first wave.
- When the change touches a front surface, the pinned design detector joins these commands as `_shared/front-surface.md`'s PLAN wiring records it.

Rules:

- Enumerable choices get options with tradeoffs, never open-ended questions.
- Record every decision, its rationale, and the alternatives rejected, in the ledger; a decision the operator delegates ("you pick") is recorded as delegated.
- Before freeze, every ledger entry cites the in-scope item or Visible-outcome element it serves; an entry serving only a future need is a YAGNI candidate for the operator to cut or keep.
- Freeze is a reconciliation gate. Before accepting "frozen", render the battery as a checklist — every question mapped to a decision, a delegated mark, or a reasoned N/A. State any still-open item as an explicit assumption ("If you freeze now, I will assume X → I'd pick Y because Z"); the operator answers it or freezes over it, recorded as delegated.
- **Doubt pass** — offered and recommended when a derived category came from a migrations, security, or rollback surface; on decline, record `Doubt pass: N/A — no migration, security, or rollback surface` in §5. On acceptance, invoke the doubt-pass judge with ONLY the intent, surface map, and bare decisions — never the rationale. `Doubt Pass: clean` lets freeze proceed; `Doubt Pass: findings` reach the operator as text, less those the recorded rationale already answers; only a decision they leave goes to a question round; `Doubt Pass: blocked` — resolve what it names missing and invoke it again fresh. Re-run only after major ledger changes, hard cap 3 cycles; 2+ cycles with zero findings is doubt theater — name it and stop.

On freeze, save the ledger once: `mem_save(title: "oso/{change}/ledger — {human description}", topic_key: "oso/{change}/ledger", type: "architecture", capture_prompt: false, content: intent + surface map + scope + every ledger entry)`.

## 4. Slicing

Split the change into vertical slices — each delivers observable progress and fits one focused apply/verify batch, never a one-line task, never half the project. Each slice states:

- **Goal** — the observable progress it delivers.
- **Files** — expected touch points.
- **Verify** — which project checks plus what observable behavior proves it, and at least one automated check that fails without the slice; a front-surface slice adds its states × viewports matrix. When none is sensible (docs, config), state `Verify-exception: <reason>` instead.
- **Depends-on** — the slices that must land first, by number, or nothing.
- **Risk** — `low` or `high`, proposed from the surface map's evidence and changeable at approval. High: auth or payments security surfaces, data model and migrations, rollback or infra, many-consumer contracts (expand-contract), irreversible actions per the roadmap irreversibility bar; doubt is high. A slice revealing such a surface while applied becomes high.

The dependency graph is DERIVED from the cut. Low-risk work may be split finer only when that raises a wave's width to 2 or more; each slice keeps its own failing check, no contract splits across slices, and the never-a-one-line-task floor stands. A horizontal cut made for parallelism ("all the types") is individually unverifiable, so not a slice.

**Design-foundation slice.** When the change touches a front surface and the project has no `PRODUCT.md`/`DESIGN.md`, the FIRST slice is design-foundation — wave 0, run by the orchestrator — cut and run as `_shared/front-surface.md`'s PLAN wiring states.

**Expand-contract slicing.** When the surface map shows a contract, signature, or schema change with many consumers, offer the template: EXPAND, MIGRATE, CONTRACT. EXPAND adds the new form beside the old so every check stays green; MIGRATE moves consumers in batched, independently verifiable slices; CONTRACT deletes the old form — its Verify MUST include a pre-delete completeness check proving zero remaining consumers, run before the delete lands.

**The dependency graph.** Draw one edge per dependency, read off the surface map, and fill each slice's `Depends-on` from it. Four sources: a CONTRACT and its consumers, SHARED STATE two slices both write, a DATA FLOW from one into the other, and VERIFICATION-BAR COUPLING — two slices that cannot pass this project's bar apart (a rule added in one, the count a doc states for it raised in the other). File overlap is a secondary check for physical conflicts only.

**Waves.** A wave is a set of slices with no edge between any two, starting once the wave before it has landed. CONTRACT never shares a wave with a MIGRATE slice. A wave's WIDTH is how many slices it holds. Present the slices in wave order, each with its five fields, and the widest wave's width.

**The execution mode** is AUTOMATIC, never a question: PARALLEL, one worktree per slice, when some wave has width 2 or more and nothing forces sequential, else SEQUENTIAL in the main checkout.

- A base ref of `none`, or per-slice commits off, forces SEQUENTIAL.
- The gain comes from the widest wave, never the slice count: a wave costs its slowest slice plus one integration gate. The concurrency cap defaults to 4.
- The approval document shows the mode with its width, reason and estimated gain; the operator may override it there. Record the mode, its reason and any override for §5's planning disposition.

**The execution disposition**, a question of its own: run §6 and §7 NORMALLY, with the operator at every decision point, or under AUTO. NORMAL is the default and the recommendation; an operator who said auto earlier has answered it. An AUTO answer arms it: read `_shared/unattended.md` now.

Record the mode, the cap when parallel, and the disposition with its date in the ledger.

## 5. Repaso de cambios (change recap) — heads the approval document

The repaso is ALWAYS delivered, heading the plan document your host's approval gate receives, then the FULL plan detail — context, the frozen ledger, every slice with its five fields under its wave, and the verification bar.

The full detail opens with a compact **Planning disposition**: Phase 1 intent approved; Phase 2 surface map completed; Phase 3 ledger frozen plus the doubt-pass outcome or explicit N/A reason; Phase 4 slicing completed with slice count, wave count, widest width, execution mode CHOSEN automatically or FORCED, with the reason; Phase 5 approval document ready. It is observability: never ask for its confirmation, never let it replace the slices or decisions.

Three sections, in the operator's language and depth, soft cap ~20 lines:

1. **Qué se va a realizar** — the change in plain terms, one level above code.
2. **Decisiones del ledger que lo moldean** — the frozen decisions that shaped this design, and why they matter.
3. **Cómo va a funcionar** — how the pieces connect once the change is live.

No confirmation loop and no question round. There is exactly ONE approval gate, named by the reference file: hand it the plan. A material change after presentation invalidates approval: re-present the complete plan and pass the gate again. That approval starts execution: cross the reference file's execution boundary and save:

`mem_save(title: "oso/{change}/plan — {human description}", topic_key: "oso/{change}/plan", type: "architecture", capture_prompt: false, content: slices with [ ] marks, grouped into their waves, + current position)`

Update the index: create `oso/index` if missing, else `mem_update` (merge, never overwrite other rows) the row `{change} — {human description} — status: executing`. Rich title `oso/index — {project}: {n} changes, active: {change}`, kept current on every upsert. A `NEXT:` line at the top names the active change, slice position and what follows. Status vocabulary is exactly `planning/executing/done/roadmap`. The detail column cites literal topic keys (`oso/{change}/plan`, `oso/{change}/summary`) and names explicit pendings.

Then initialize runtime state — execution has begun with no slice armed: `oso-state set mode=plan active_slice=none verify_green=false`. Under AUTO, the marker and the run's own branch join this write per `_shared/unattended.md`. Read the echo for the three keys before entering §6.

## 6. Execution — one slice or one wave at a time

Each slice is written by the threshold defined at `_shared/reporting.md`; PARALLEL waves keep one applier per worktree.

The ledger's execution mode (§4) picks the path: SEQUENTIAL runs steps 1–4 per slice in the main checkout; PARALLEL runs them per slice in its own worktree, under `_shared/parallel.md`'s wave loop.

**Coordinates, each launch below naming one by name.** CHANGE BASE is §3's base ref, fixed for the change. SLICE START is what the ACTIVE slice's novelty is judged against: `HEAD` under SEQUENTIAL, the wave's WAVE START under PARALLEL.

Every launch below is a delegation you READ before you move — never verify unreported work, never write `verify_green=true` over an unread verdict.

For the active slice:

1. **Activate** — `oso-state set mode=plan active_slice=<n> verify_green=false`, and read the echo for `active_slice=<n>` before its work starts.
2. **Apply** — over the threshold, launch the `oso-applier` agent on the tier its slice's risk routes to through the profile, with the slice (goal, files, verify criteria), the DECISION BLOCK, the project conventions, the rubric path (`_shared/rubric.md`), and the two coordinates that place the work — the WORKTREE PATH (the main checkout under SEQUENTIAL) and SLICE START. Register each applier launch before it runs with `oso-state applier-launch <slice> <model> <effort> <risk>`, `<risk>` the slice's risk or `none`; the Launching milestone names its model and effort. The DECISION BLOCK is every relevant ledger decision, copied from the ledger BY ID, verbatim and whole. The slice's Verify line travels as §4 wrote it: `red:` and `green:` exercise its failing check, or carry `red: exception — <its reason>` for a `Verify-exception`.
   - A front-surface slice adds the payload and pin resolution `_shared/front-surface.md`'s PLAN wiring names.
   - On `blocked`: resolve each question with the operator as a question round, record the answers in the ledger, append any new surface or category they reveal, with its own questions, then the threshold completes the slice — inline under it, else a FRESH applier — on the updated ledger, never answering for the operator. Under a ROADMAP the policy answers in their place.
3. **Verify (subagent)** — launch the `oso-verifier` agent with the slice criteria, the ledger's zero-warnings commands, the rubric path, step 2's DECISION BLOCK unchanged, `applier_proof`, and the same two coordinates, diffing `HEAD` since step 2 — this slice's pending work alone. The verifier runs on the model the profile names for its role, named in the Launching milestone. Each slice gets its OWN verifier verdict, whoever wrote it: a fresh solo verifier here and for every high-risk slice, and under PARALLEL a low-risk slice may ride a batch verifier per `_shared/parallel.md` — never called independent. `applier_proof` carries exactly the author's `proof:`, `scan:`, and `decisions_used:` blocks, verbatim — never its narrative or other report fields.
   - On `fail`: apply the findings by the threshold above — inline under it, else relaunch the `oso-applier` ONE TIER UP (light→default→strong, or the next DISTINCT model; unstartable light launches relaunch on default, uncounted, journaled) on the same slice assignment. Carry the verifier's findings VERBATIM, each with its `file:line` and evidence; a refuted claim rides the same fix. Loop apply → verify for at most TWO fix rounds, read from `oso-state report`'s `active slice` row; re-verify with `oso-state recheck` when every finding carries `recheck:`, else a FRESH DELTA verifier, fixer's tier or above, carrying `previous_findings`. A finding grounded in one of §2 step 6's four rules is never yours to overrule: FIX it, or ESCALATE it to the operator with options and tradeoffs. If they rule to keep it, record their words verbatim as a dated `Operator ruling` amendment to the ledger via `mem_update` naming its `file:line` and rule, then relaunch a FRESH verifier. No other payload you build may instruct a judge away from one of those rules; §3's doubt-pass reconciliation and §7 step 3's bare dispositions stand outside this. Under a ROADMAP, ESCALATE sets the change aside.
   - At two rounds still red, never asking the operator, launch a fresh read-only diagnosis agent (the host's explorer, strong tier, named in the Launching milestone) that reproduces the failing check and names the cause with evidence — `file:line`, check output, the finding — and a changed strategy; journal it, run `oso-state mark diagnosed`, and apply the next fix under it.
   - TWO more fix rounds follow, read as the row's "since diagnosis". Still red, the OPERATOR picks — grant more rounds (counted from the row's rounds at the grant, journaled then), send the remainder to §6 as its own slice, or accept the residual, only a remainder of `nit` findings, never a `blocker` or `structural`. On the route taken run `oso-state mark escalated`, mark `[!]` in the plan, and journal it.
   - An empty, cut or malformed result is never a verdict: for an applier run `oso-state mark empty-result`, which counts one round against the cap; relaunch the same role with the reason verbatim — an applier is told to audit what is on disk before writing.
   - On `blocked`: resolve it with the operator, then relaunch the verifier — never the applier.
4. Only on the verifier's `pass` or a `recheck-pass`: `oso-state set mode=plan active_slice=none verify_green=true`, then COMMIT the slice (`git -C <main checkout> add -A` and `commit`, conventional-commit message, no AI attribution or `Co-Authored-By` trailer) — never a push — mark it `[x]` (`mem_update`), report it, and move on.
   - Only the ledger's Verification row turning per-slice commits off, or a base ref of `none`, skips this commit.

Under SEQUENTIAL, never run two slices at once. Never start slice N+1 while slice N is red.

## 7. Close — when the operator says they are happy

Under a ROADMAP nobody is there to say it, so its machine entry condition stands in. Under AUTO the close owes the operator one final report, sequenced with its disarm per `_shared/unattended.md`.

A change that ran in waves first runs `_shared/parallel.md`'s teardown.

1. Activate the sweep as a slice: `oso-state set mode=plan active_slice=debt-sweep verify_green=false`, and read the echo.
2. **Judge (subagent)** — INVOKE the debt-sweep judge in its own fresh, isolated context, with CHANGE BASE (left out when the Verification row says `none`) and the frozen ledger as bare decisions + scope only — never the rationale or rejected alternatives. Never sweep your own change in this conversation. It ends on two independent verdicts: `Debt Sweep: clean` or `Debt Sweep: findings` on one axis, and `Conformance: clean`, `Conformance: findings`, or `Conformance: skipped — no ledger provided` on the other — that last one is never a pass. `Debt Sweep: blocked` is a whole-report token — resolve what it names missing and invoke again fresh.
3. **Fix** — findings route by axis, never through a shared path:
   - **Debt findings** → over the threshold, launch the `oso-applier` agent as a debt-cleanup assignment, with the findings VERBATIM (`file:line`, severity, the readability win), the change-surface file list, and the rubric path, launched on the model the profile names for its role, named in the Launching milestone. Read the report finding by finding: `fixed` closes it; anything else stays open for the next round.
   - **Conformance findings** → operator triage, one finding at a time, each with two readings: the CODE diverged (fix by §6's threshold, the `oso-applier` agent as judge findings when over it), or the DECISION changed (AMEND the ledger — a dated entry appended, never edited, via `mem_update`). An applier fix runs on the model the profile names for its role, named in the Launching milestone. Under a ROADMAP, the policy never amends.
   - **`Unimplemented`** goes back to §6 as its own slice, with its own failing check, through the normal apply → verify loop — never fixed here.

   Re-invoke the debt-sweep judge to confirm, restating CHANGE BASE, the ledger AS IT NOW STANDS (amendments included), and every finding raised so far with its disposition (`fixed`, `operator-dismissed`, `accepted-residual`) — bare, never the reasoning. Loop judge → fix under the exit bar below.

   **Exit bar** — a severity BAND, never an empty findings list: no `blocker` and no `structural` finding open on the debt axis, and `Conformance: clean` on the other. An open `nit` is this loop's NAMED RESIDUAL — recorded in the ledger and relayed to the operator verbatim under the residual exception in `_shared/reporting.md`. HARD CAP three judge → fix rounds. At the cap with a `blocker` or `structural` finding still open, the OPERATOR picks: accept the residual, grant more rounds, or send the remainder to §6 as its own slice. Under a ROADMAP the policy picks, or the change is set aside at the cap.
4. **Design audit (subagent, front surface only, optional)** — offered after the sweep meets its exit bar and before `verify_green`; record the operator's choice in the ledger. When accepted, run as `_shared/front-surface.md`'s PLAN wiring states.
5. Update the change's `oso/index` row to `status: done` (`mem_update`), keeping the title and `NEXT:` line current.
6. Save a session summary to engram (`"oso/{change}/summary — {human description}"`) — decisions and outcomes only, never phase artifacts.
7. **Green, last** — only once the sweep has MET its exit bar on both axes, and the design audit, if it ran, has met its own exit bar or the operator explicitly accepted its residual: `oso-state set mode=plan active_slice=none verify_green=true`. Nothing may edit code after this write: a path that has to — an accepted security fix, a late correction — re-arms the state as its own slice, lands the edit by §6's threshold (the `oso-applier` agent when over it), re-runs the zero-warnings bar, and only then repeats this step. A named residual is not such an edit and never re-reds this flag.
8. A COMMIT is part of the flow and never asked for: what this close landed is committed here as in §6, after step 7's green. PUSH and PR still require the operator to ask; under an UNATTENDED run they are the FINISH instead, per `_shared/unattended.md`. When opening a PR, include the frozen decision ledger and the slice summary in the PR body.
   - Before this commit, and before any push or PR — if the ledger recorded a security derived category (auth/payments surfaces), offer AND recommend a security review. On acceptance invoke the security-pass judge in its own fresh context, passing CHANGE BASE — no ref at all when the Verification row says `none`. Relay its markdown report to the operator verbatim. Fixes the operator accepts follow §6's threshold (the `oso-applier` agent as judge findings when over it), on the model the profile names for its role, named in the Launching milestone; re-run the security-pass judge afterward until it returns `Security Pass: clean`. On `findings`, the operator fixes through that loop or explicitly accepts the residual. On `blocked`, resolve what it names missing and invoke again fresh — never treat a missing review as clean. A native review covering only the pending fragment, not the full committed range, is a coverage gap to name to the operator, never clean.
9. **Close the state, last** — after step 8's commit, the push and PR an UNATTENDED run finishes with, and the AUTO disarm: run `oso-state close`, this flow's LAST state write. It releases this session's triple, leaves a chain's `roadmap`, `auto` and `auto_change` standing, and refuses, changing nothing, when another session owns the gates.
