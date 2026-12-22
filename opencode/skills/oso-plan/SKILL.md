---
name: oso-plan
description: "Deep mode for substantial changes. Plans by the change's size and impact with operator-owned decisions, gets one Repaso-headed approval, then builds each slice itself under a verified receipt and its own commit, closed by one independent final review at a zero-warnings bar. Use for features, refactors, or architecture and contract decisions, in one repository or across several."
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

The operator decides what is built; you plan it with evidence, challenge what the evidence contradicts, and never decide for them in silence. Then you build it slice by slice, each one verified and committed, and an independent judge reviews the whole change.

## Files this flow reads

`SHARED` below is `${CLAUDE_SKILL_DIR}/../_shared`. Read each file when its trigger comes, never ahead of it.

- `references/<host>.md` beside this file — ALWAYS, before §0: question tool, delivery contract, approval gate, state command, explorer. "The reference file" below means it.
- `SHARED/references/<host>.md` — ALWAYS.
- `SHARED/reporting.md` — before the first launch of any agent (an explorer, a judge), and again at §7.
- `SHARED/unattended.md` — the moment AUTO arms, or when this change runs as a ROADMAP child. Only a ROADMAP child lets its policy answer planning questions; under ordinary AUTO the operator still answers them, and the policy starts answering at approval.
- `SHARED/rubric.md` — at §2 step 6, and again before the first slice is built.
- `SHARED/parent-folder.md` — before §2, from a folder that is no repository.
- `SHARED/front-surface.md` — when the change touches a front surface.
- `SHARED/decided-input.md` — at §1, when the operator points at a document, states requirements as decided or asks for the list; again at §6 and §8.
- `SHARED/expand-contract.md` — at §5, when a contract, signature or schema with many consumers changes.
- `SHARED/didactic.md` — when the explanation depth is didactic.
- `SHARED/takeover.md` — at §0 when another session holds this worktree's plan, or `resume_hold` is set.
- `SHARED/amendments.md` — when an approved plan must change.
- `SHARED/closing.md` — at §8.

## Ground rules

- **Read-only until approval.** §1 to §6 run in the host's read-only planning mode where it has one; nothing before approval writes code. Whether a ROADMAP child enters it is the reference file's call.
- **Challenge the request.** When what the operator asks contradicts the repository's evidence, a project rule, or a documented standard, say so before planning it: the contradiction, its source, its consequence, and the alternative you recommend. The operator decides, and their decision is recorded with your objection.
- **Evidence before claims.** A claim about the code cites `path:line`; one about a library, framework or standard cites its documentation (context7 for libraries). An absence ("nothing else calls it") is confirmed with a direct search first.
- **Decision states.** Every decision is `proposed`, `confirmed`, `delegated`, `accepted` or `pending`. The operator's explicit answer to a decision makes it `confirmed` or `delegated`: "you pick" delegates the decisions it names and no others. A proposal shown in the freeze list that the operator's reply does not change or reopen becomes `accepted`: reading it is the operator's responsibility, so it is never asked again. A proposal you withdraw returns to `pending`. Approving the intent or the impact approves nothing else.
- **Options, never open questions.** An enumerable choice gets options with tradeoffs, never an open-ended question.
- **How you talk to the operator.** Concise and well explained: each message opens with what the operator must know or decide, then why in a sentence or two with its evidence. Say each thing once; after the first presentation, show only what changed since the operator last read it — except the freeze checklist, §4's design and the approval document, which are always shown whole. Every question stands alone in plain words: what is decided, the options, your recommendation and the cost of leaving it open. Everything the operator reads — prose, questions, options, recaps, the approval document — is in the operator's language; only the slice fields execution parses keep their fixed English labels.
- `mem_search` returns previews: read the full record with `mem_get_observation(id)`. Engram content is English, narrated in the operator's language.
- **The state triple.** The commit and edits gates read `mode`, `active_slice` and `verify_green`; keep them honest with `oso-state`. Every `set` echoes the state it left: a non-zero exit, or an echo missing a value you wrote, stops the flow and is reported. The state belongs to one worktree: every `oso-state` call for a slice runs from that slice's repository (§5's `Repo`).
- **Abandoning** the flow mid-run is `oso-state close` in every repository it armed; `clear` is the operator's hard reset.
- A ROADMAP child never waits for the operator: that mode's policy answers in their place, and what it will not answer sets the change aside. That routine, and every point below marked "under a ROADMAP", live in `SHARED/unattended.md`.

## 0. Resume

Goal: continue a change where it stopped. Done when the recorded position is reported and resumed.

Read only this change: `mem_search(query: "oso/{change}")`, then `mem_get_observation` on its `oso/index` row, self-healing it against its `oso/{change}/plan` or `/summary` observation — a `mem_update` merge, never a whole-index read. Fetch `{change}`'s ledger and plan, report the position, and ask nothing the ledger answers. Progress lives in the local state: `oso-state report` lists closed slices as `S<n>@<commit>`; Engram holds the plan and ledger, not each slice. A plan another session left here is taken over as `SHARED/takeover.md` states, never by `clear`.

A resume into execution checks the approved plan first, in every repository the plan touches: the sha256 of the file `git rev-parse --path-format=absolute --git-path oso-approved-plan.md` names must equal the plan record's digest. A missing file or another digest stops the resume: tell the operator which repository and what differs. Where no plan is held any more, `oso-state restore-plan <digest>` (with `--root <planning repository>` outside it) restores the granted approval with its amendments; where it refuses, publish again through the reference file's **Publishing the plan**. Then re-arm: `oso-state set mode=plan active_slice=<current> verify_green=false execution=thin`, and the resumed slice runs `oso-state verify` again before its commit.

Read `oso/preferences` (one record per project; `mem_search` filters by cwd), self-heal a retired field or a legacy `scope: personal` copy with `mem_update`, and apply it silently:

- **Behavior** — asked at the first plan in this project as one round of two questions: **explanation depth** (concise/standard/didactic) and **adaptive teaching** (auto-detect/always/off).
- **Viewports** — asked once, at the first front-surface plan: the operator's own viewports as width × height, included in every states × viewports matrix.
- **Ceiling** — never asked here; `SHARED/unattended.md` asks it at the first AUTO or ROADMAP arming.
- **Model profile** — never asked: `model_profile` (`normal`, `strong`, or a `custom` tier per role) sets the launches below and changes only on the operator's request or `oso profile set`.

Save once: `mem_save(title: "oso/preferences — this project's operator record", topic_key: "oso/preferences", type: "preference", capture_prompt: false, content: the values + date)`; later updates are `mem_update` merges.

## 1. Intent and size

Goal: what the operator wants, one level above code, and how much planning it needs. Done when the operator approves the intent and the size.

When the request is clear and unchallenged, present the intent, the size and §2's impact summary together in one plain-text message that ends the turn, as the reference file's delivery contract requires. The operator's reply approves them unless it changes them. Present the intent alone first only when the request is unclear, a challenge applies, or a mock is needed.

Show, at the operator's explanation depth, **Intent** (two or three sentences), **In-scope / Out-of-scope**, and **Visible outcome**. Apply the challenge rule to the request itself here. A bug rather than a change: offer the fix skill.

**Teaching moment**, before iterating, as your global rules define it, by the adaptive-teaching preference: **always** adds a note each round, **auto-detect** fires on its triggers, **off** stays silent.

Propose the **size** from the request and a first look at the repository, with the evidence for it:

| Size | When | Phases that run |
|---|---|---|
| small | one module, no contract or data change, diff describable in a sentence | offer the fix skill; if the operator keeps planning: §2 to §6 |
| normal | several files in one project, at most one contract | §2 to §6 |
| complex | contracts, data, security, payments, migrations or a front surface | everything |
| multi-project | the change crosses repositories or deployables | everything, with §2 step 4 |

Size sets depth, never the floor: §2 steps 5–6, the freeze checklist and the doubt-pass trigger run at every size. The operator can change the size at any phase; a surface found later that belongs to a larger size raises it, said in one line.

**Front surface — the mock.** When the change touches a front surface, read `SHARED/front-surface.md`, the existing components and the design system, build a mock of every state it shows (where it lives is the reference file's), and iterate it to approval. That approval is the only one: the direction is never re-approved as intent. Only approved elements enter the ledger as scope items, placeholders excluded, each as `confirmed`. At approval the operator marks fidelity in the ledger: **CONTRACT** — every approved element is an obligation, a deviation needs a ledger amendment; **DIRECTION**, the default — elements are intent the implementation may refine, deviations reported in the slice and the visual gate, never violations.

## 2. Impact analysis

Goal: every place the change reaches, found from evidence. Done when every reached element is listed with its evidence, every lens and derived category is covered or N/A with a reason, and the absence of more is confirmed.

1. **Dependencies in the code.** From each element the change touches — function, type, endpoint, table, event, config key, style token — search its references directly and follow them to their consumers, transitively while the consumer's behavior can change. Note the tests that cover each consumer and the ones that do not.
2. **Traceability outside the code.** Documentation, configuration, schemas, fixtures, migrations, generated outputs, feature flags and operational runbooks that describe or depend on what changes.
3. **Consistency.** The conventions the project already follows for what you will add — the closest existing example of the same kind, cited, is the pattern to keep unless the operator decides otherwise.
4. **Across projects** (multi-project size). First inventory every contract that crosses a project boundary: HTTP or RPC APIs, shared packages and their versions, database schemas, events and queues, files exchanged. Then, per contract, find its consumers in each repository the operator names, and ask for any repository you cannot see. Record per project what changes, who consumes it, and how compatibility is verified; a breaking change to a contract with live consumers proposes expand–migrate–contract.
5. **Audit floor.** Audit the impact against the INVARIANT CORE — Contracts, Architecture, Errors, Verification, Reuse (§3's table): each lens covered by a reached element, N/A with a reason, or revealing a missed one. Derive further categories, each citing evidence: infra → rollback, cost, observability; front surfaces (`SHARED/front-surface.md`'s trigger) → accessibility, responsive, state, and that file's absence policy; data-touching → data model, migrations, source of truth; auth/payments → security; user-facing → UX behavior.
6. **Harness rules.** Read `SHARED/rubric.md` and audit the impact against the four rules outside its judgment contract — the three Hard blockers and the inline-comment debt class. A repository convention in tension with one becomes a §3 question with its consequence, never softened as the project's convention.

Explorers, your host's explorer focused by the intent on modules, contracts, consumers, shared state, jobs and data flows: zero only when a prior code map covers the terrain (a mock alone never counts), one for a known area, two or three in parallel for several uncertain areas. Locating runs on the light or default tier, judging absence or design on strong; state the count and why. Your own searches run beside them. Confirm a light explorer's absence claim with a direct search before using it. If exploration surfaces nothing clear, the INVARIANT CORE generates §3's questions, waiving only the evidence citation.

Present the impact as a turn-ending summary with no approval gate, grouped by project and area, a few lines each: what is reached and why it matters, each N/A in one line with its reason. Paths, lines, search commands and explorer output stay in the ledger; one reaches the screen only when a question rests on it, and the rest on request.

## 3. Decisions

Goal: execution with no decision the operator did not make or see. Done when every core lens and derived category is decided, delegated, accepted or N/A with a reason, and the ledger is frozen.

**Boundary cases first.** Before proposing any contract — a signature, a type, an endpoint, an error shape, a data model — list the boundary inputs the request and §2 imply: empty, missing or malformed input, repeated input, more than one where one is expected, quantities above one, simultaneous failures and which one wins, precision and rounding limits, date, time-zone and expiry edges, limits and timeouts, and the order in which validations run. Each becomes a behavior rule or a question below. A contract option that cannot express every listed case is not viable.

Generate the questions from §2 and the boundary cases — each one citing its evidence and its consequence if undecided — and use this table as the audit floor beside the derived categories:

| Category | Covers |
|---|---|
| Contracts | APIs, signatures, events, exchange schemas |
| Architecture | Where logic lives, dependency direction, patterns to follow or establish |
| Errors | Expected failures, empty/invalid states, what the operator sees when things break |
| Verification | What proves each part works, and this project's zero-warnings bar |
| Reuse | Existing code and primitives the change must use instead of recreating |

Sort each question:

1. **The repository answers it.** Record the answer with its `path:line`; do not ask. Show these answers to the operator in one compact list they can correct. Only a line that states the answer counts: a rule you infer from a type, a default, the code's shape or a feature that is missing is not an answer. A question with no such line is sorted below, and a rule in category 3 is asked.
2. **The repository's answer clashes with a harness rule** (§2 step 6). Ask it, with the clash and its consequence.
3. **The operator's, always** — business rules and money, public contracts and signatures, the data model, errors a user or a consumer sees, any new dependency (runtime or development), architecture patterns and where a layer's logic lives, scope, and UI and UX. A choice that touches any of these is the operator's even when it looks reversible. Put each one with:
   - 2–3 options that are each genuinely viable, your recommendation first with why and whether it is current standard practice, each option with its tradeoff. An option you would never pick is not an option.
   - When only one option is viable, no options: state it, argue why the others fail with evidence, and ask the operator to confirm it.
   - The consequence of leaving it undecided.
4. **A reversible engineering choice is recommended, not asked** — only what no category in 3 covers. It changes nothing outside the code: no caller or consumer breaks, no stored data changes, nothing the user or an integrator sees changes, and it can be redone later without cost to anyone else — which file in the same module holds internal logic, internal names, whether a helper gets its own file, how tests are split, the order of internal steps that leave the result unchanged. Decide it yourself with a one-line reason and list it in the plan as `proposed`, marked as your engineering recommendation, so the operator can change any of them while reading; one the reply leaves standing becomes `accepted` at freeze. When in doubt whether a choice is reversible, it is not: ask it.

Business decisions and blocking decisions go first, asked one at a time through the host's question tool: its context in the question, your recommendation marked first, room for a free answer, the next only after the answer, nothing settled asked again; without a tool, numbered text, one question per message. The operator can confirm an enumerated block of your proposals at once or change any of them.

**Rules that decide behavior** — a rounding, a limit, a priority, a state transition — each carry one input, its expected result, and a check that fails on the plausible mistake (for half-up rounding to cents, 15 % of 30 cents is 4.5 and must become 5; an example that rounds the same way under every rule proves nothing).

**Verification** is proposed from the repository, not asked, per repository the change touches:

- **Check commands** — the exact lint, type, test, build and run commands it has; the rest N/A.
- **Base ref** — what the final review diffs against: the commit the change starts from. A repository with nothing committed yet has no base: execution needs one, so its first commit is the operator's, asked here.
- **Per-slice commits** — every slice commits when its receipt is green; this flow has no other mode. A branch policy that wants a single commit is met by squashing at merge, recorded here.
- A front-surface change adds the pinned design detector as `SHARED/front-surface.md`'s PLAN wiring records it.

Ask only where the repository has no answer.

**Ledger entries** each carry the decision, its state, its rationale, its evidence and the options rejected.

**Scope check.** Before freeze, every ledger entry cites the in-scope item or Visible-outcome element it serves; one serving only a future need is a YAGNI candidate for the operator to cut or keep.

**Doubt pass**, before the freeze. Offered and recommended, at any size, when a derived category came from a migrations, security or rollback surface, and offered for every multi-project change. On acceptance, invoke the doubt-pass judge with only the intent, the impact and the bare decisions — never the rationale. `Doubt Pass: clean` lets freeze proceed; `Doubt Pass: findings` reach the operator grouped as `SHARED/reporting.md` states, the ones the recorded rationale answers counted as resolved, and a finding that changes a decision returns it to `proposed`; `Doubt Pass: blocked` — resolve what it names missing and invoke it again fresh. Re-run only after major ledger changes, at most 3 cycles; two or more cycles with zero findings is doubt theater — name it and stop. Record exactly one outcome: `completed` with its result, `declined by the operator` naming the surface that triggered it, or `N/A — no migration, security, rollback or multi-project surface`.

**Freeze.** Render every question as a checklist, each mapped to a decision with its state, a delegated mark or a reasoned N/A. Every item still `pending` or `proposed` is listed by name with the assumption it would become ("I would pick Y because Z"). The operator's next reply freezes: each item it changes or reopens is settled as answered, or returns to §3 if reopened, and every other listed item becomes `accepted`. Never re-ask items the reply left standing. The same message offers §4's maps, once; no answer is a no. An `accepted` item that the sort puts in the operator's categories (3) is never mixed with the rest: the approval document lists those first, apart, under **Decided by me without your answer**, each with what it fixes and the consequence the operator would notice; reversible engineering choices (4) stay with the other accepted items.

On freeze, save the ledger once: `mem_save(title: "oso/{change}/ledger — {human description}", topic_key: "oso/{change}/ledger", type: "architecture", capture_prompt: false, content: intent + impact + scope + every ledger entry with its state)`.

## 4. Understanding the design

Goal: the operator can see that what will be built is what they decided. Done before the slices are cut; they read it in the approval document.

The table of the behavior rules is always there: input, expected result and the mistake each check catches.

A map is drawn only on a yes to the freeze's offer, or when the operator asks for one, at any moment and size: a specific request gets that map alone. In Mermaid, naming the decisions it shows:

- a sequence diagram per flow that crosses components or services — each call and each failure branch the decisions settled;
- a flowchart or state diagram for branches or states;
- a context view of the projects and contracts for a multi-project change.

Quote every label that carries punctuation and never write `;` in an arrow's text: both break the render. A map that disagrees with a decision is a finding: fix the plan or reopen the decision.

## 5. Slices

Goal: vertical slices, each delivering observable progress you can verify and commit alone — never a one-line task, never half the project. Done when every slice has its fields and dependencies and the disposition is recorded.

Execution reads each slice mechanically, so write it in exactly this form — the header, the fields, `Files` paths in backticks, and `Verify` as its commands in backticks followed by `failing-check:`:

```text
- **S1 — Quotes retry after a rate limit.**
  Goal: a quote answered with 429 is retried once after its Retry-After.
  Files: `src/rates/client.ts`, `src/rates/`.
  Verify: `npm test`; `npm run typecheck`; failing-check: a quote with 429 retries after Retry-After.
  Depends-on: nothing.
  Risk: low.
```

- **Verify** carries the tests of what the slice touches, types and lint, and at least one automated check that fails without the slice. The whole suite runs only in a high-risk slice, in the last slice and at the close: the last one carries the quick whole-suite commands, and a battery far longer than the rest waits for the close. A front-surface slice adds its states × viewports matrix. When no check is sensible, the field still opens with `Verify:` and states the exception and its reason: `Verify: Verify-exception: prose only, no automated check over a changelog entry is sensible.` A Verify line never mixes commands with an exception.
- **Risk** is `low` or `high`, from the impact's evidence and changeable at approval. High: auth or payments security surfaces, data model and migrations, rollback or infra, many-consumer contracts, what many places use, like a global style, irreversible actions; doubt is high. A slice revealing such a surface while built becomes high, and a high slice gets the strong tier when you delegate part of it.
- **Repo**, for a multi-project change or one planned from a parent folder: a sixth field, `Repo: <path>`, the slice's repository, relative to where planning runs (`.` is the planning repository). Each slice lives in one repository; `Files` and the `Verify` commands are that repository's.

**The full bar** is one line per repository in the plan's verification bar, with every check command §3 found, whole and in backticks: ``Full bar: `npm run lint`; `npm test` ``, or ``Full bar (<repository path>): …`` for another repository. The closing commit needs it to pass on the exact files it records. In its own paragraph after it, ``Close-only: `npm test` `` repeats, letter by letter, the commands that test the whole system, or says `none — <reason>`: a plan that runs one in a low-risk slice before the last is refused.

**The dependency graph** fills each slice's `Depends-on`: one edge per dependency read off the impact — a contract and its consumers, shared state two slices both write, a data flow from one into the other, and two slices that cannot pass the bar apart. Across repositories, the slice that provides a contract precedes the slices that consume it.

**Design-foundation slice.** When the change touches a front surface and the project has no `PRODUCT.md`/`DESIGN.md`, the first slice is design-foundation, as `SHARED/front-surface.md`'s PLAN wiring states.

**Readiness**, per repository the plan touches, before the plan is presented: run `oso-state ready` from that repository. It refuses on uncommitted or untracked work, because each slice commits everything it finds, and on oso's git hook not running there, because a commit could then record files no receipt covered. Each refusal names its fix line: bring it to the operator — commit or stash their work, never discard it; wire the hook — and run it again after. A plan never starts on a repository it cannot commit in.

**The execution disposition** is its own question: run §7 and §8 NORMAL, with the operator at every decision point — the default and the recommendation — or under AUTO; an operator who already said auto has answered it. An AUTO answer arms it: read `SHARED/unattended.md` now.

Record the slices and the disposition, dated, in the ledger.

## 6. Approval

**Coherence pass**, yours, before the document is shown — no agent. Read the whole plan once as the operator will and make it agree with itself: recap, decisions and their states, contracts, scope lists, diagrams, behavior rules and slices say the same thing; every number is recomputed; every vendor, library or standard assumption cites its documentation or is marked unverified; every §3 boundary case is covered by a rule and a slice check; every answer listed as the repository's cites a line that states it, or goes back to §3; every decision's owner matches the conversation and a recap never puts your words in their mouth; and a decision whose wording changed after the operator saw it is not carried as accepted — an operator-owned one returns to §3 (and §4 when a diagram changes) before approval.

**The approval document** heads with the **Repaso de cambios**, short, in the operator's language and depth, in three sections:

1. **Qué se va a realizar** — the change in plain terms, one level above code.
2. **Decisiones acordadas que lo moldean** — the frozen decisions that shaped this design, and why they matter.
3. **Cómo va a funcionar** — how the pieces connect once the change is live.

Then the full detail: the ledger with every decision's state (**Decided by me without your answer** first), the impact summary, §4's rules and maps, the slices with their fields, and the verification bar. The detail opens with a compact **Planning disposition**: the size; intent approved; impact analysed; ledger frozen with the doubt-pass outcome; maps drawn or declined; slicing completed with the slice count and the repositories; readiness passed; approval document ready.

No confirmation loop, question round or design confirmation apart: one delivery, and there is exactly one approval gate, named by the reference file — hand it the document; only that native control approves. A material change after presentation invalidates approval: re-present the complete plan and pass the gate again.

**On approval**, cross the reference file's execution boundary, then:

1. **Publish the plan**, in every repository the plan touches, since every receipt reads it: write the approved document, byte for byte, to the file `git rev-parse --path-format=absolute --git-path oso-approved-plan.md` names, then publish it as the reference file's **Publishing the plan** states. A slice's `Repo` resolves against the planning repository; verify and commit refuse it anywhere else. A ROADMAP child publishes as `roadmap/SKILL.md` §4 states.
2. **Save the plan**: `mem_save(title: "oso/{change}/plan — {human description}", topic_key: "oso/{change}/plan", type: "architecture", capture_prompt: false, content: the plan digest + the repositories + slices with [ ] marks + current position)`.
3. **Update the index**: create `oso/index` if missing, else `mem_update` (merge, never overwrite other rows) the row `{change} — {human description} — status: executing`. The rich title `oso/index — {project}: {n} changes, active: {change}` stays current on every upsert; a `NEXT:` line at the top names the active change, slice position and what follows. Status vocabulary is exactly `planning/executing/done/roadmap`; the detail column cites literal topic keys (`oso/{change}/plan`, `oso/{change}/summary`) and names explicit pendings.
4. **Initialize the state**, in every repository the plan touches, no slice armed: `oso-state set mode=plan active_slice=none verify_green=false execution=thin`, reading the echo. Under AUTO, the marker and the run's own branch join this write per `SHARED/unattended.md`.

A plan amended later goes back to the operator through the reference file's amendment lane, shaped by `SHARED/amendments.md`, and is published again the same way; before republishing, copy `oso-state report`'s thin execution section into the ledger (`mem_update`), since the report shows only the plan held now.

## 7. Execution — slice by slice

Goal: every slice built to the rubric and the ledger, its own checks green, and committed under a receipt. Done when every slice is closed or escalated `[!]`.

You build in this conversation, holding the ledger, the impact map and the rubric. For each slice, in `Depends-on` order, every command run from the slice's repository:

1. **Arm** — `oso-state set mode=plan active_slice=S<n> verify_green=false`, reading the echo.
2. **Build** — the slice's goal within its `Files`, to the rubric and the ledger decisions it rests on. A decision the code shows was wrong or missing stops the slice: bring it to the operator as a §3 question, never settle it yourself. Delegate only where it pays: an explorer for an unread area; for a large slice whose parts are separable, the `oso-applier` agent in the slice's repository with the slice, its ledger decisions verbatim and the rubric path, its report read before step 3.
3. **Verify** — `oso-state verify` runs the slice's approved Verify commands and records a receipt bound to the files as they are. On a red check, find the cause in its output before running anything again; after the fix run that check alone, then verify. Never repeat a red check on unchanged code hoping it passes: diagnose it, retry it alone, and only then run the rest; after two fixes that leave the same check red, stop and bring the operator the diagnosis — the check, what you tried, what you think is wrong. Under AUTO or a ROADMAP, `SHARED/unattended.md` routes it. Heavy commands run one after another, never together. When verify refuses because oso's git hook does not run in this repository, report its fix line to the operator; never work around it.
4. **Commit** — read the changed-file list verify printed: a change you did not make stops the slice for the operator. Then, in its own call, `git add -A && git commit -m "<conventional commit>"`, no option before `commit`, never `--no-verify`, no AI credit or `Co-Authored-By` trailer, never push. A refusal that files changed after the receipt means verify again on the final files. A warning about files outside the plan lets the commit stand; the final review judges each file.
5. **Close the slice** — `oso-state close-slice S<n>`. Local state carries progress; no `mem_update` per slice. The last slice's close runs straight into §8, with no «go».

Any edit to an approved slice after its receipt needs a fresh `oso-state verify` before its commit. Edits during §8 are not slices: they run the checks §8 names and go in its closing commit. A material change to the plan goes back to the operator through the reference file's amendment lane.

**Stop-the-line.** Breakage the slice did not cause — a pre-existing failure, a check that was green turning red for reasons outside the slice — is never fixed in passing: name it, stop the slice, and bring it to the operator; their call is recorded in the ledger and the slice continues.

**Compaction.** The plan record, `oso-state show`, `oso-state report` and `git log <base ref>..HEAD` hold the position; a file read before a compaction counts as unread.

## 8. Close

Goal: the change judged fresh, every finding fixed or in the operator's hands, recorded and committed — judged by someone else. Done when `oso-state close` has run in every repository the plan touched.

Under a ROADMAP the machine entry condition stands in for the operator: the last slice is green, committed and closed. Under AUTO the close owes the operator one final report, sequenced with its disarm per `SHARED/unattended.md`. Steps 1 to 4 run per repository the plan touched.

1. **The full bar, once** — arm `oso-state set mode=plan active_slice=close verify_green=false`, then `oso-state verify`, which runs the plan's `Full bar:` line and records the result with the exact files. What is red is handled as §7 step 3 states, until all is green at zero warnings; commit those fixes then, as §7 step 4. A plan with no such line: run the Verification row's commands yourself, and `oso-state set verify_green=true` before the commit.
2. **What execution recorded** — `oso-state report` lists each Verify-exception and each file committed outside the plan; add the copies the ledger kept from before each amendment. Both go to the final reviewer with the change, and to the operator's final report.
3. **The final review** — never yours, at any size: invoke the debt-sweep judge in its own fresh context with the repository, its base ref, and the frozen ledger as bare decisions and scope, never the rationale or rejected alternatives. For a multi-project change it also receives every other repository with its base ref, read-only, so its conformance axis checks each cross-repository contract against both sides. Reviewing the change yourself in this conversation does not count. It returns two verdicts: `Debt Sweep: clean` or `Debt Sweep: findings`, and `Conformance: clean`, `Conformance: findings`, or `Conformance: skipped — no ledger provided` — the last never a pass. `Debt Sweep: blocked` is a whole-report token: resolve what it names missing and invoke it again fresh. Store every report as it arrives, whole: `oso-state review record`, with the report on its stdin. `oso-state close` does not run until that judge has returned its two verdicts, and the operator's final report quotes them.
4. **Fix** — you fix findings yourself, or through the `oso-applier` agent where the fix is large and separable. You never dismiss a finding: each one is fixed, or recorded in the ledger as `pending-operator` with its evidence and in `oso-state review left "<the finding and why it stays open>"`, which stays in the final summary until `oso-state review settled "<the same text>"` says it was fixed or dismissed.
   - **A conformance finding** is the operator's triage, one at a time, with two readings: the code diverged (fix it), or the decision changed (amend the ledger — a dated entry appended, never edited, via `mem_update`). Under a ROADMAP the policy never amends.
   - **`Unimplemented`** is built as one more fix of the round, with its own failing check first. One too large for that goes to the operator, who may make it a slice.
   - When the judge runs again, when the loop ends and its cap are `SHARED/closing.md`'s review loop. A new run receives every finding raised so far with its bare disposition (`fixed`, `operator-dismissed`, `accepted-residual`).
   - A `pending-operator` finding is neither clean nor dismissed: the exit bar is met when every other finding is closed, and the pending ones are listed first in the operator's final report. Under AUTO, an open important finding, a conformance gap among them, parks the run as `SHARED/unattended.md` states and no PR opens; a `pending-operator` minor one goes to the final report.
5. **Design audit** (front surface only, optional) — offered after the review meets its exit bar; record the operator's choice in the ledger. When accepted, run as `SHARED/front-surface.md`'s PLAN wiring states.
6. **Records** — update the change's `oso/index` row to `status: done` and its plan record, closed slices marked `[x]` (`mem_update`), keeping the title and `NEXT:` line current; an Engram failure with a valid local copy never stops the close; say so in the final report. Save a session summary to engram (`"oso/{change}/summary — {human description}"`) — decisions and outcomes only, never phase artifacts.
7. **Green, last** — once the review meets its exit bar, and the design audit, if it ran, meets its own or the operator accepted its residual: run the full bar on the final files as step 1 does, unless `oso-state report` says the full bar passed on the current files; a red one follows `SHARED/closing.md`, never a commit of its own. Then `oso-state set mode=plan active_slice=close verify_green=true` in each repository. Nothing edits code after this write: a path that must — an accepted security fix, a late correction — re-arms `verify_green=false`, lands the edit, re-runs the bar, then repeats this step. A named residual is no such edit and never resets this flag.
8. **Commit** what the close landed, in one commit, as §7 step 4, after step 7's green. Push and PR wait for the operator to ask; under an unattended run they are the finish instead, per `SHARED/unattended.md`, one branch and one PR per repository. A PR body carries the frozen decision ledger and the slice summary. Before this commit, and before any push or PR, if the ledger recorded an auth, payments or data-model derived category, run `SHARED/closing.md`'s security offer, passing the base ref.
9. **Close the state, last** — after step 8, the push and PR an unattended run finishes with, and the AUTO disarm: run `oso-state close` in every repository the plan touched, this flow's last state writes. It releases this session's triple and leaves a chain's `roadmap`, `auto` and `auto_change` standing. The final report then follows `SHARED/reporting.md`'s closing summary.
