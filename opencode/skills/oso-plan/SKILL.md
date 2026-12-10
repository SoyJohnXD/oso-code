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

The operator decides; you guide with options and tradeoffs and never assume.

## Files this flow reads

- `references/<host>.md` beside this file — read ALWAYS by this flow, before phase 0: "your host" and "the reference file" below mean this file.
- `_shared/references/<host>.md` — read ALWAYS by this flow.
- `_shared/reporting.md` — read ALWAYS by this flow: the milestone contract for every arm, launch, verdict and close, and who holds a slice's context.
- `_shared/rubric.md` — read ALWAYS by this flow: §2 step 6 audits the map against it.
- `_shared/unattended.md` — read only once AUTO arms: §4's disposition answer, an operator instruction at any point, or a change running as a child of the ROADMAP.
- `_shared/waves.md` — read at §5's approval, before §6: every slice runs in a wave.
- `_shared/fix-rounds.md` — read at §5's approval: §6's `blocked`, empty-result and fix-round routes.
- `_shared/closing.md` — read at §7: the debt-sweep cap and the security offer.
- `_shared/front-surface.md` — read when the change touches a front surface.
- `_shared/didactic.md` — read when the explanation depth is didactic: the didactic register.

## Ground rules for the whole flow

- Phases 1–5 run in the host's read-only planning mode where it has one, from before phase 1 until §5's approval document is delivered; nothing before §6 writes code. Whether a ROADMAP child enters it is the reference file's call.
- A question round offers 2–4 options with tradeoffs, your recommendation first with why and whether it is current standard practice (context7 for a library or framework). Round size, the asking tool and operator-facing delivery are the reference file's.
- If phase 1 shows a small change, offer QUICK; a bug, offer DEBUG. The operator decides.
- `mem_search` returns previews: read the full record with `mem_get_observation(id)`. Engram content and titles are English, narrated in Spanish on request.
- The commit and edits gates read the triple (`mode`, `active_slice`, `verify_green`); keep it honest with `oso-state`, and a slice closes by writing `active_slice=none`. Every `set` echoes the state it left: a non-zero exit, or an echo missing a value you wrote, stops the flow and is reported.
- Abandoning the flow mid-run is `oso-state close` (§7 step 9); `clear` is the operator's hard reset.
- A ROADMAP child never waits for the operator: that mode's policy answers in their place, and what it will not answer sets the change aside. That routine, and every point below marked "under a ROADMAP", live in `_shared/unattended.md`.

## 0. Resume check

Goal: continue a change where it stopped, since re-planning re-asks answered questions. Done when the recorded position is reported and resumed.

Read `mem_search(query: "oso/index")` in full (else `mem_search(query: "oso/{change}/plan")`), self-healing each `executing` row against its `oso/{change}/plan` or `/summary` observation before trusting it — a `mem_update` merge, never an overwrite or a whole-index scan. Fetch `{change}`'s ledger and plan, report the position, and ask nothing the ledger answers. Resuming into execution first re-arms `oso-state set mode=plan active_slice=<current> verify_green=false`, reading its echo, and reports standing and orphan worktrees per `_shared/waves.md`.

Read `oso/preferences` (one record per project; `mem_search` filters by cwd), self-heal a retired field or a legacy `scope: personal` copy with `mem_update`, and apply it silently:

- **Behavior** — asked at the first plan in this project as one round of two questions: **explanation depth** (concise/standard/didactic) and **adaptive teaching** (auto-detect/always/off).
- **Viewports** — asked once, at the first front-surface plan: the operator's own viewports as width × height, included in every states × viewports matrix.
- **Ceiling** — never asked here; `_shared/unattended.md` asks it at the first AUTO or ROADMAP arming.
- **Model profile** — never asked: `model_profile` (`normal`, `strong`, or a `custom` tier per role) sets the launches below and changes only on the operator's request or `oso profile set`.

Save once: `mem_save(title: "oso/preferences — this project's operator record", topic_key: "oso/preferences", type: "preference", capture_prompt: false, content: the values + date)`; later updates are `mem_update` merges.

## 1. Intent

Goal: what the operator wants, one level above code — no stack, file names or how; every later phase derives from it. Done when the operator approves it.

Show it at the operator's explanation depth (`_shared/didactic.md` for the didactic register):

- **Intent** — two or three sentences.
- **In-scope / Out-of-scope** — explicit lists.
- **Visible outcome** — what exists when this is done that does not today.

**Teaching moment**, before iterating, as your global rules define it, by preference: **always** adds a note each round (nothing rather than filler), **auto-detect** fires on its triggers, **off** stays silent.

Iterate until the operator approves the intent.

**Front surface — the mock.** When the change touches a front surface, read the existing components and design system, build a mock of every state it shows (where it lives is the reference file's), and iterate it to approval. That approval is the only one: the direction is never re-approved as intent. Only approved elements enter the ledger as scope items, placeholders excluded. At approval the operator marks fidelity in the ledger: **CONTRACT** — every approved element is an obligation, a deviation needs a ledger amendment; **DIRECTION**, the default — elements are intent the implementation may refine, deviations reported in the slice and the visual gate, never violations.

## 2. Surface mapping

Goal: map what the intent and its mock touch, from evidence, since a missed surface becomes an assumption in execution. Done when every surface, core lens and derived category is questioned or marked N/A.

1. Zero explorers only when a prior code map covers the terrain (a mock alone never counts); one for a known area; two or three in parallel for several uncertain areas — your host's explorer, focused by the intent on modules, contracts, consumers, shared state, jobs, data flows. Locating runs on the light or default tier, judging absence or design on strong; the Launching milestone states the count and why. Before using a light explorer's absence claim, confirm it with a direct search.
2. Derive the surface list from that evidence.
3. Audit the map against the INVARIANT CORE (§3: Contracts, Architecture, Errors, Verification, Reuse): each lens covered by a surface, N/A with a reason, or revealing a missed surface. Derive further categories, each citing evidence: infra → rollback, cost, observability; front surfaces (`_shared/front-surface.md`'s trigger) → accessibility, responsive, state, and that file's absence policy; data-touching → data model, migrations, source of truth; auth/payments → security; user-facing → UX behavior.
4. Generate the question battery from the map; each question cites its code evidence and its consequence if undecided.
5. Blocking decisions go first, feeding §3 at the reference file's per-round cap.
6. Audit the map against the four rules outside the rubric's judgment contract — the three Hard blockers and the inline-comment debt class. A repo convention in tension with one is a battery question with its consequence, answered by the operator and recorded, never softened as the project's convention.

If exploration surfaces nothing clear, the INVARIANT CORE generates the questions, waiving only the evidence citation.

## 3. Decision rounds

Goal: execution with zero assumptions, since whoever guesses decides for the operator. Done when every core lens and derived category is decided or N/A with a reason, and the ledger is frozen.

Before the first round, present the surface map as a turn-ending message, with no approval gate, as a plain summary: what the change touches, grouped by area, a few lines each, and each N/A in one line with its reason. The evidence — paths, lines, explorer output — stays in the map and the ledger; a file reaches the screen only when a question rests on a fact in it, named in one phrase, and the rest only on request.

The battery generates the questions; this table is an audit floor, and derived categories (§2 step 3) — Data, UX behavior, Security among others — run through the same rounds:

| Category | Covers |
|---|---|
| Contracts | APIs, signatures, events, exchange schemas |
| Architecture | Where logic lives, dependency direction, patterns to follow or establish |
| Errors | Expected failures, empty/invalid states, what the operator sees when things break |
| Verification | What proves each part works, and this project's zero-warnings bar |
| Reuse | Existing code and primitives the change must use instead of recreating |

**Verification** records the exact lint/type/test/build/run commands this project has (the rest N/A), and settles:

- **Base ref** — what the close's two judges (§7) diff against; `none` when nothing is committed yet, which forces width 1 (§4).
- **Per-slice commits** — on by default: a slice commits when it goes green. A branch policy that can't take one commit per slice turns them off, which also forces width 1.
- **Isolation recipe** — each worktree's own local, disposable port, database and env; a `.env` is copied in only when it points at local resources. Without one, or with shared remote resources, verifications serialize.
- **Worktrees** — from evidence, whether a worktree builds and tests on its own dependency install (never a symlink of the main checkout's); unknown is measured at the first wave.
- A front-surface change adds the pinned design detector as `_shared/front-surface.md`'s PLAN wiring records it.

The rounds keep these rules:

- Enumerable choices get options with tradeoffs, never open-ended questions.
- The ledger records each decision with its rationale and rejected alternatives; one the operator delegates ("you pick") is recorded as delegated.
- Before freeze, every ledger entry cites the in-scope item or Visible-outcome element it serves; one serving only a future need is a YAGNI candidate for the operator to cut or keep.
- Freeze is a reconciliation gate. Before accepting "frozen", render the battery as a checklist — each question mapped to a decision, a delegated mark or a reasoned N/A — and state each open item as an explicit assumption ("If you freeze now, I will assume X → I'd pick Y because Z"); the operator answers it or freezes over it, recorded as delegated.
- **Doubt pass** — offered and recommended when a derived category came from a migrations, security or rollback surface; on decline, record `Doubt pass: N/A — no migration, security, or rollback surface` in §5. On acceptance, invoke the doubt-pass judge with only the intent, surface map and bare decisions — never the rationale, so it judges the decisions rather than their defense. `Doubt Pass: clean` lets freeze proceed; `Doubt Pass: findings` reach the operator grouped as `_shared/reporting.md` states, the ones the recorded rationale answers counted as resolved, and only a decision they leave goes to a question round; `Doubt Pass: blocked` — resolve what it names missing and invoke it again fresh. Re-run only after major ledger changes, at most 3 cycles; two or more cycles with zero findings is doubt theater — name it and stop.

On freeze, save the ledger once: `mem_save(title: "oso/{change}/ledger — {human description}", topic_key: "oso/{change}/ledger", type: "architecture", capture_prompt: false, content: intent + surface map + scope + every ledger entry)`.

## 4. Slicing

Goal: vertical slices, each delivering observable progress in one focused apply/verify batch — never a one-line task, never half the project — because a slice is judged and committed alone. Done when every slice has its five fields, the waves are cut, and the disposition is recorded.

Each slice states:

- **Goal** — the observable progress it delivers.
- **Files** — expected touch points.
- **Verify** — which project checks plus what observable behavior proves it, and at least one automated check that fails without the slice; a front-surface slice adds its states × viewports matrix. When none is sensible (docs, config), `Verify-exception: <reason>` instead.
- **Depends-on** — the slices that must land first, by number, or nothing.
- **Risk** — `low` or `high`, proposed from the surface map's evidence and changeable at approval. High: auth or payments security surfaces, data model and migrations, rollback or infra, many-consumer contracts (expand-contract), irreversible actions per the roadmap irreversibility bar; doubt is high. A slice revealing such a surface while applied becomes high.

**The dependency graph** is derived from the cut: one edge per dependency read off the surface map, filling each slice's `Depends-on`. Its sources are a contract and its consumers, shared state two slices both write, a data flow from one into the other, and verification-bar coupling — two slices that cannot pass this project's bar apart. File overlap is a secondary check for physical conflicts only.

Low-risk work is split finer only when that raises a wave's width to 2 or more, each slice keeping its own failing check, no contract split across slices, the one-line-task floor standing. A horizontal cut made for parallelism ("all the types") is individually unverifiable, so not a slice.

**Design-foundation slice.** When the change touches a front surface and the project has no `PRODUCT.md`/`DESIGN.md`, the first slice is design-foundation — wave 0, run by the orchestrator — as `_shared/front-surface.md`'s PLAN wiring states.

**Expand-contract slicing.** When the surface map shows a contract, signature or schema change with many consumers, offer the template EXPAND, MIGRATE, CONTRACT. EXPAND adds the new form beside the old so every check stays green; MIGRATE moves consumers in batched, independently verifiable slices; CONTRACT deletes the old form, its Verify including a pre-delete completeness check, run before the delete lands, proving zero remaining consumers.

**Waves** are adaptive, cut from the graph and planned-file overlap: a set of slices with no edge between any two, starting once the wave before has landed. CONTRACT never shares a wave with a MIGRATE slice. A wave's width is how many slices it holds, within the profile's concurrency cap; a base ref of `none`, or per-slice commits off, forces width 1. Each member is placed in the shared main checkout by default, a worktree only by exception (`_shared/waves.md`). Present the slices in wave order, each with its five fields and placement, and the widest wave's width.

**The execution disposition** is its own question: run §6 and §7 NORMAL, with the operator at every decision point — the default and the recommendation — or under AUTO; an operator who already said auto has answered it. An AUTO answer arms it: read `_shared/unattended.md` now.

Record the waves with their placements, and the disposition with its date, in the ledger.

## 5. Repaso de cambios (change recap) — heads the approval document

Goal: one document the whole change is approved from, the only gate between planning and code. Done when the operator approves it.

The repaso heads the plan document your host's approval gate receives, followed by the full plan detail — context, the frozen ledger, every slice with its five fields under its wave, and the verification bar.

The detail opens with a compact **Planning disposition**: Phase 1 intent approved; Phase 2 surface map completed; Phase 3 ledger frozen plus the doubt-pass outcome or explicit N/A reason; Phase 4 slicing completed with slice count, wave count, widest width, placements, and any width forced to 1 with the reason; Phase 5 approval document ready. It is observability: it asks no confirmation and replaces neither slices nor decisions.

The repaso is short, in the operator's language and depth, in three sections:

1. **Qué se va a realizar** — the change in plain terms, one level above code.
2. **Decisiones acordadas que lo moldean** — the frozen decisions that shaped this design, and why they matter.
3. **Cómo va a funcionar** — how the pieces connect once the change is live.

No confirmation loop and no question round: there is exactly one approval gate, named by the reference file — hand it the plan. A material change after presentation invalidates approval: re-present the complete plan and pass the gate again.

Approval starts execution: cross the reference file's execution boundary, then

- save the plan: `mem_save(title: "oso/{change}/plan — {human description}", topic_key: "oso/{change}/plan", type: "architecture", capture_prompt: false, content: slices with [ ] marks, grouped into their waves, + current position)`.
- update the index: create `oso/index` if missing, else `mem_update` (merge, never overwrite other rows) the row `{change} — {human description} — status: executing`. The rich title `oso/index — {project}: {n} changes, active: {change}` stays current on every upsert; a `NEXT:` line at the top names the active change, slice position and what follows. Status vocabulary is exactly `planning/executing/done/roadmap`; the detail column cites literal topic keys (`oso/{change}/plan`, `oso/{change}/summary`) and names explicit pendings.
- initialize runtime state, no slice armed: `oso-state set mode=plan active_slice=none verify_green=false`. Under AUTO, the marker and the run's own branch join this write per `_shared/unattended.md`. Read the echo for the three keys before §6.

## 6. Execution — one wave at a time

Goal: every slice landed green and committed under the bar. Done when every wave has closed through its integration gate, each slice `[x]` or escalated `[!]`.

Every slice runs in a wave, even alone, under `_shared/waves.md`'s wave loop, which places, writes, verifies and integrates it. Two waves are never in flight at once. Never arm wave N+1 while wave N is red.

**Coordinates**, each launch naming the one it carries: CHANGE BASE is §3's base ref, fixed for the change; SLICE START is its wave's WAVE START.

**Who writes, risk first.** `_shared/waves.md` decides it: you write a high-risk slice yourself, one at a time; every other high-risk slice, and one whose area is broad and unread, goes to a fresh applier on the profile's high tier, never a fork; a low-risk slice is written inline or delegated by the threshold defined at `_shared/reporting.md`. Inline work runs on your own model, never auto-upgraded, registered as `oso-state applier-launch <slice> <model> <effort> <risk> inline`.

Act only on a report you have read, never writing `verify_green=true` over an unread verdict, and keep working while a launch runs. With no own work and no unread report, end your turn: the report re-invokes you. Record each report once read with `oso-state applier-done <slice> <child> <done|blocked|empty>`.

For each member:

1. **Activate** — `oso-state set mode=plan active_slice=wave-<n> verify_green=false`, reading the echo before any member's work starts.
2. **Apply** — when delegating, launch the `oso-applier` agent on the tier its slice's risk routes to through the profile, with the slice (goal, files, verify criteria), the DECISION BLOCK, the project conventions, the rubric path (`_shared/rubric.md`), and the two coordinates that place the work — the WORKTREE PATH (the main checkout for a shared member) and SLICE START. Register each applier launch before it runs with `oso-state applier-launch <slice> <model> <effort> <risk>`, `<risk>` the slice's risk or `none`. The DECISION BLOCK is every relevant ledger decision, copied from the ledger by id, verbatim and whole. The slice's Verify line travels as §4 wrote it: `red:` and `green:` exercise its failing check, or carry `red: exception — <its reason>` for a `Verify-exception`.
   - A front-surface slice adds the payload and pin resolution `_shared/front-surface.md`'s PLAN wiring names.
   - On `blocked`: `_shared/fix-rounds.md`'s route, never answering for the operator; append any surface or category the answers reveal, with its questions. Under a ROADMAP the policy answers.
3. **Judge** — `_shared/waves.md`'s "Judge each slice" decides it: a low-risk slice commits on its applier proof and `oso-state recheck <slice> --verify ...`; a high-risk slice gets a fresh solo verifier, the `oso-verifier` agent given the criteria, the zero-warnings commands, the rubric path, step 2's DECISION BLOCK, `applier_proof` and coordinates, never called independent when batched. Every wave closes through its integration gate. `applier_proof` carries exactly the author's `proof:`, `scan:` and `decisions_used:` blocks, verbatim.
   - On `blocked`, or an empty, cut or malformed result: `_shared/fix-rounds.md`'s route for it.
   - On `fail`: run `_shared/fix-rounds.md` — at most two fix rounds, then its diagnosis and escalation, the ledger as its record. An escalated slice is also marked `[!]` in the plan; a remainder returns to §6 as its own slice. §3's doubt-pass reconciliation also stands outside its no-overrule rule. Under a ROADMAP, ESCALATE sets the change aside.
4. Only on the verifier's `pass`, a `recheck-pass` or a verify-recheck pass, commit the slice through `_shared/waves.md`'s green window (conventional-commit message, no AI attribution or `Co-Authored-By` trailer), never push, and report it; the wave's close marks it `[x]`.
   - Only the Verification row turning per-slice commits off, or a base ref of `none`, skips this commit.

## 7. Close — when the operator says they are happy

Goal: the change free of open debt, conformant to its ledger, recorded and committed — judged fresh, since the author is the wrong judge of its own change. Done when `oso-state close` has run.

Under a ROADMAP nobody is there to say it, so its machine entry condition stands in. Under AUTO the close owes the operator one final report, sequenced with its disarm per `_shared/unattended.md`.

First run `_shared/waves.md`'s teardown.

1. Activate the sweep as a slice: `oso-state set mode=plan active_slice=debt-sweep verify_green=false`, reading the echo.
2. **Judge (subagent)** — invoke the debt-sweep judge in its own fresh, isolated context with CHANGE BASE (left out when the Verification row says `none`) and the frozen ledger as bare decisions and scope, never the rationale or rejected alternatives. Never sweep your own change in this conversation. It returns two independent verdicts: `Debt Sweep: clean` or `Debt Sweep: findings` on one axis; `Conformance: clean`, `Conformance: findings`, or `Conformance: skipped — no ledger provided` on the other — the last never a pass. `Debt Sweep: blocked` is a whole-report token: resolve what it names missing and invoke again fresh.
3. **Fix** — findings route by axis, never through a shared path:
   - **Debt findings** → when delegating, launch the `oso-applier` agent as a debt-cleanup assignment with the findings verbatim (`file:line`, severity, the readability win), the change-surface file list and the rubric path. Read its report finding by finding: `fixed` closes one; anything else stays open for the next round.
   - **Conformance findings** → operator triage, one at a time, each with two readings: the code diverged (fix by §6's threshold, the `oso-applier` agent as judge findings when over it), or the decision changed (amend the ledger — a dated entry appended, never edited, via `mem_update`). Under a ROADMAP, the policy never amends.
   - **`Unimplemented`** returns to §6 as its own slice with its own failing check, through the normal apply → verify loop, never fixed here.

   Re-invoke the debt-sweep judge to confirm, restating CHANGE BASE, the ledger as it now stands (amendments included), and every finding raised so far with its disposition (`fixed`, `operator-dismissed`, `accepted-residual`) — bare, never the reasoning. Loop judge → fix under the exit bar.

   **Exit bar** — no `blocker` and no `structural` finding open on the debt axis, and `Conformance: clean` on the other, the residual recorded in the ledger, with the cap and the ROADMAP pick as `_shared/closing.md`'s debt-sweep cap states them.
4. **Design audit (subagent, front surface only, optional)** — offered after the sweep meets its exit bar and before `verify_green`; record the operator's choice in the ledger. When accepted, run as `_shared/front-surface.md`'s PLAN wiring states.
5. Update the change's `oso/index` row to `status: done` (`mem_update`), keeping the title and `NEXT:` line current.
6. Save a session summary to engram (`"oso/{change}/summary — {human description}"`) — decisions and outcomes only, never phase artifacts.
7. **Green, last** — once the sweep meets its exit bar on both axes, and the design audit, if it ran, meets its own or the operator accepted its residual: `oso-state set mode=plan active_slice=none verify_green=true`. Nothing edits code after this write: a path that must — an accepted security fix, a late correction — re-arms the state as its own slice, lands the edit by §6's threshold, re-runs the zero-warnings bar, then repeats this step. A named residual is no such edit and never resets this flag.
8. A commit is part of the flow, never asked for: what this close landed is committed here as in §6, after step 7's green. Push and PR wait for the operator to ask; under an unattended run they are the finish instead, per `_shared/unattended.md`. A PR body carries the frozen decision ledger and the slice summary.
   - Before this commit, and before any push or PR — if the ledger recorded an auth, payments or data-model derived category, run `_shared/closing.md`'s security offer, passing CHANGE BASE.
9. **Close the state, last** — after step 8's commit, the push and PR an unattended run finishes with, and the AUTO disarm: run `oso-state close`, this flow's last state write. It releases this session's triple and leaves a chain's `roadmap`, `auto` and `auto_change` standing.
