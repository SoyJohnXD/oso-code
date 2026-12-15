# Waves — the wave loop

Every slice runs inside a WAVE (§4); a slice alone is a wave of width 1. One wave goes from arming to integration before the next arms.

**Place each member.** Run it in the shared main checkout by default, writing only its planned files; a worktree only by exception: its planned files overlap another member's real source files, it touches `package.json` or a lockfile, or the bar needs exclusive resources §3's isolation recipe cannot give. Generated outputs never count as overlap. A base ref of `none`, or per-slice commits off, forces width 1.

**Who writes, risk first.** You write what needs your context. Separable work is delegated by separability, never by size and never as an obligation: a piece or a whole slice, a broad and unread area included. High-risk goes to a fresh applier on the high tier, never a fork; low-risk to default; light for mechanical edits. Register a piece with `oso-state applier-launch <slice> <model> <effort> <risk> piece --files <file> ...`; you keep writing the joins while it runs. A piece's `conflict:` report is coordination, not a lock: assign the file, resolve it or continue the piece. The slice stays the unit verified and committed, and a piece launched after its first verdict is a fix round. Your own writing runs on your own model, an operator's suggestion honored, never an automatic upgrade. The Arming milestone records who writes each slice. Knobs: `concurrency_cap` (default 4) bounds a wave's width, your own writing included, verifiers not counted; `inline_high: off` sends high-risk slices to an applier; `continue_fixes: off` makes every fix round fresh; `verify_depth: slice` (default `wave`) gives every slice its own verifier; all set by `oso profile set <profile> --concurrency-cap <n> --inline-high off --continue-fixes off --verify-depth slice`, and `oso-state` refuses a wave or a launch that breaks one.

**Arm the wave.** `oso-state set mode=plan active_slice=wave-<n> verify_green=false repo_path=<absolute path of the main checkout>`, then `oso-state wave start wave-<n> --change <change> [--generated <pathspec> ...] <slice>=<low|high>@<main|worktree>[:<file>,<file>...] ...` with every member, its §4 risk, place and a main member's planned files; read each echo. `integrate` must receive the same `--generated` list. `wave start` refuses two main members sharing a planned source file or planning `package.json` or a lockfile: move one. The wave record arms a marker per slice, so each counts its own rounds; `oso-state mark <word> <slice>` writes them. The edit gate is armed with the wave, so every writer writes under that one armed name. `repo_path` is the teardown's only input, hence absolute. Journal the Arming milestone with `oso-state journal`, naming the wave, its slice ids, the plan topic and the decision IDs each slice carries.

**Worktree members**, cut from WAVE START, never from CHANGE BASE past the first wave: `git -C <main checkout> worktree add -b oso/<change>/<slice> <worktree root>/<slice> <wave start>`. Wave 1's WAVE START is the main HEAD at arming; later waves use the previous `integrate`'s `next_wave_start`. The worktree root is your host's; any other path is one the teardown never finds. Each takes its own install (`npm ci`) inside it, never a symlink; retry a failed install once with `--prefer-offline`, else move the member to the main checkout if its files allow. Record `oso-state event worktree-created "<the worktree path>"`. Routine blockers are yours: a stale same-name branch or worktree without unintegrated work is removed, else rename; never force. An orphan `index.lock` or a prunable worktree is diagnosed and cleaned.

**Launch, then keep working.** Launch every applier of the wave in one message without ending your turn, each on its own slice's tier, registered with `oso-state applier-launch <slice> <model> <effort> <risk>` before it runs; your own writing as `... inline`. Payload: step 2's assignment, WORKTREE PATH (the main checkout if shared), SLICE START = WAVE START. A shared member runs only its targeted tests; a worktree member skips its self-check. Then write your own slice. With no own work and no unread report, end your turn: the report re-invokes you. Read every report before anything moves, recording each with `oso-state applier-done <slice> <child> <done|blocked|empty>`. A report lost to compaction is re-requested from that child; that is not a launch.

- A `blocked` the ledger does not answer takes step 2's route, then the slice is completed inline or by a fresh applier in the same tree.
- A shared member blocked on a file outside its planned files: `oso-state wave files wave-<n> <slice> <file>...` if no other member collides, else move it to a worktree cut from WAVE START with its pending work. Escalate only if neither works.

**Judge each slice.** The wave gate is the primary judge. Under `verify_depth: wave`, the default:

- Low risk: commits on the applier's proof plus `oso-state recheck <slice> --verify "<cmd>" [--verify "<cmd>" ...]`, which runs the Verify commands in its tree, records the pass in its receipt and opens the green window. It has no per-slice verifier and never masks a recorded verifier `fail`; a failing command returns the slice as red.
- High risk (at §4 or promoted): keeps a fresh solo verifier on the profile's verifier tier, never strong; only its pass opens the green window.
- Every wave closes through the integration gate, whose fresh verifier reads every member's diff and may promote a low-risk slice to high.

**Risk by change.** A slice is high only when its diff changes a risk surface (auth, payments, data model, migrations, rollback or infra, deploy, a many-consumer contract), cited by `file:line` or new path; touching one does not count. Record a promotion (applier `risk-surface:`, verifier `risk: high`, integration `promote:`) with `oso-state promote <slice> <reason>`, which recomputes verification and the wave-close tier; no redo. `oso profile set <profile> --verify-depth slice` is the rollback at any time; every slice then gets its own verdict.

A shared member's verifier starts once every shared member has reported and judges its planned files against WAVE START on the combined main checkout; a worktree member's judges its worktree. High-risk goes solo; low-risk batches up to 3.

A per-slice verifier is tokened: `oso-state launch-token wave-<n> <token> <slice> [<slice> ...]` before it runs (refused for a batch token holding a high-risk slice), `TOKEN: <token>` in the payload; it reports in blocks, `token:` then `slice:`, even for one slice. A solo payload is step 3's plus the slice's tree and SLICE START; a batch payload is one packet per slice (id, tree, SLICE START, goal, files, criteria, decision block, `applier_proof`). The payload is a closed list: no orchestrator ruling or "do not judge" note; a ruling enters the ledger first.

Route each block:

- `pass` keeps it. `fail` leaves the batch, counts as round 1 and continues solo under the two-round cap via the red-slice route; passing siblings keep theirs.
- `risk: high`, or an applier `risk-surface:` naming one: promoted to a solo verifier, no round consumed.
- A malformed or missing block: relaunch that slice solo. A batch-level `blocked`: relaunch as solo verifiers, no round.

**The green window, one at a time.** Only on one slice's valid `pass` or recorded verify-recheck pass, with nothing between:

- `oso-state set mode=plan active_slice=wave-<n> verify_green=true green_slice=<slice>`, refused without its receipt
- the commit: a worktree member `git -C <its worktree> add -A` and `commit` on its branch; a main member `git -C <main checkout> add -- <its planned files>` and `commit`, never `add -A`, never a generated output. Conventional message, no AI attribution.
- `oso-state set mode=plan active_slice=wave-<n> verify_green=false`

The window admits only its slice. No verifier, applier or operator question runs inside it; other verdicts wait under their token.

**All-green barrier.** A wave integrates only when every slice is green and committed (unless per-slice commits are off). No worktree is torn down while any slice of the wave is still working; `oso-state integrate` removes them itself.

**Merge the wave.** With main members verified and committed first (where per-slice commits are kept), run `oso-state integrate <change> wave-<n>` with `--generated <pathspec> ...` (the `wave start` list), `--regenerate <build command>` and `--check <no-diff check>` at every wave close, even with zero worktree members. It merges only worktree branches, one at a time, removes each, regenerates and commits generated outputs; a re-run resumes after a resolved conflict. It judges nothing. Route by exit code:

- **exit 0** (`status: done`) — hold `next_wave_start:`. Retry each `left_standing:` cleanup at the wave close; escalate only if work would be lost. Go to the gate.
- **exit 2** (`status: conflict`) — `at:`, `files:`, `slices:`. The slices are yours, so you resolve the conflict in the main checkout, commit the merge, re-run `oso-state integrate`; the gate judges the result. Escalate only if resolution must pick between two ledger decisions, or the gate stays red; under a ROADMAP that sets the change aside.
- **exit 3** (`status: failed`) — diagnose, retry once, then escalate with `at:` and `git:` verbatim.
- **exit 1** — `integrate refused: <reason>`, nothing touched: reconcile from git and re-run; escalate only if that could lose work. Never merge a guessed subset.

**The integration gate.** The merged tree is unjudged, so you run the gate by script on the merged main checkout: the project's full bar and every wave slice's regression check, none omitted, each a command whose exit code you read; their exit codes are the gate's verdict. Record `oso-state gate wave-<n> <pass|fail> "<the failing check, or none>"`. Beside it a fresh `oso-verifier` integration gate runs on every wave, launched with no launch token while `active_slice=wave-<n>`, on the tier `oso-state report` names as `integration_verifier_tier`, strong only when the wave has a high-risk member, promotions included. Payload: goal, expected files, the verify criteria with each member's failing check named by its slice id, zero-warnings commands, rubric path (`_shared/rubric.md`), main checkout as WORKTREE PATH, WAVE START, the wave's decisions as decision block, with `previous_findings` only on a delta re-verify. A front-surface wave (`_shared/front-surface.md`) adds the visual gate, yours too: render every touched screen across the states × viewports matrix, the operator's own viewports from `oso/preferences` among them, and review each. The wave closes only when the scripted bar is green, the fresh gate passes and any visual review finds nothing; then `oso-state set mode=plan active_slice=none verify_green=true`. Mark every slice `[x]` (`mem_update`, merge), journal a note per slice, confirm `git -C <main checkout> worktree list` and `branch --list 'oso/<change>/*'` name none of its slices, report that cleanup in the closing milestone, arm the next.

**Failure routing:**

- **A red slice** — `_shared/fix-rounds.md` in its tree, two-round cap, naming the slice in every `recheck` and `mark`; the `active slice` row counts the whole wave, so each red slice counts its own rounds. Siblings run on; the wave waits at the barrier.
- **A merge conflict** — exit 2's route.
- **A red integration** — the wave returns as a unit; attribute it to no single slice. Record the gate's `fail` (logs `integration-red`), report the failing check with the wave's slices; the fix enters as a new slice, written by you or a fresh applier on the merged main checkout, never a continuation, with its own budget. A gate red twice in one wave goes to triage and narrows the next wave with `gate-red-twice`.

**Narrowing** needs a recorded cause. Only the next wave narrows, via `oso-state wave start --narrowed <cause>`:

`conflict-twice` (two consecutive integrations conflicted), `gate-red-twice` (run triage, then narrow) or `chain` (what remains of the graph is a chain). The run parks only if the narrowed wave also goes red. A narrowed wave runs in the main checkout; after a clean integration the next returns to the graph's width. Journaled, never an offer, never a reason to narrow every remaining wave.

**Concurrency.** With a declared isolation recipe verifications run side by side; with none, or with shared remote resources, they serialize (a fix's re-verification jumps the queue); appliers run side by side either way. At the first worktree wave record in §3's Verification row (`mem_update`, merge) whether it built on its own install.

**Compaction.** The Arming milestone in the journal, `git log <WAVE START>..HEAD`, `oso-state report`'s pending launches and `git diff <SLICE START>` hold the position; a file read before a compaction counts as unread. Before the next wave touches a broad area unread, you may launch one read-only explorer sidecar to map it, its reason in the Launching milestone, never a background test bar or debt-sweep preparation. Compact between waves; recommend it to the operator there.

**Stop-the-line.** Breakage unrelated to the wave is never fixed in passing: name it, stop, offer DEBUG; a decline is recorded in the ledger and the wave continues. A member's breakage takes failure routing.

**Attribution before the route.** When a wave goes red on a check no diff plainly explains, invoke the triage judge first (fresh, isolated). Its ARGUMENTS, per its `argument-hint`: the scripted gate's failing check with its exit code and output verbatim (or the fresh gate's finding), the wave's slices, WAVE START, not CHANGE BASE.

- `Triage: attributable`: failure routing, the fix its own slice. `Triage: pre-existing`: stop-the-line with its evidence. `Triage: skipped — attribution not established`: route to the operator with what it could not show. `Triage: blocked`: resolve what it names, invoke fresh.

**Standing worktrees and orphans**, at §0's resume and each arming: `git -C <main checkout> worktree list`; report this change's standing worktrees by slice. Orphans are worktrees under this host's worktree root whose session is not live: offer cleanup, never automatic, never outside that root, the operator's own included; an orphan's branch is deleted only with `git branch -d`.

**Teardown at §7's close.** `git -C <main checkout> worktree remove <path>` (never `rm -rf`), `worktree prune`, then `branch -d oso/<change>/<slice>`, never `-D`. A refused removal or delete holds work: name it with its slice, never force.
