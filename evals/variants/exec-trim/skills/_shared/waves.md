# Waves — the wave loop

Every slice runs inside a WAVE (§4); a slice alone is a wave of width 1. One wave goes from arming to integration before the next arms, so two waves are never in flight at once.

**Place each member.** Run it in the shared main checkout by default, writing only its planned files; a worktree only by exception: its planned files overlap another member's real source files, it touches `package.json` or a lockfile, or the bar needs exclusive resources §3's isolation recipe cannot give. Generated outputs never count as overlap. A base ref of `none`, or per-slice commits off, forces width 1 in the main checkout.

**Who writes, risk first.** You write what needs your context. Separable work is delegated by separability, never by size and never as an obligation, a piece or a whole slice, a broad and unread area included. High-risk goes to a fresh applier on the high tier, never a fork; low-risk to default; light only for a mechanical edit. Register a piece with `oso-state applier-launch <slice> <model> <effort> <risk> piece --files <file> ...`. A piece's `conflict:` report is coordination, not a lock: assign the file, resolve it or continue the piece. Your own writing runs on your own model. Knobs: `concurrency_cap` (default 4) bounds width; `inline_high: off` sends every high-risk slice to an applier; `continue_fixes: off` makes every fix round fresh; `verify_depth: slice` (default `wave`) gives every slice its own verifier; set with `oso profile set <profile> --concurrency-cap <n> --inline-high off --continue-fixes off --verify-depth slice`.

**Arm the wave.** `oso-state set mode=plan active_slice=wave-<n> verify_green=false repo_path=<absolute path of the main checkout>`, then `oso-state wave start wave-<n> --change <change> [--generated <pathspec> ...] <slice>=<low|high>@<main|worktree>[:<file>,<file>...] ...` with every member, its §4 risk, place and a main member's planned files; read each echo. `integrate` must receive the same `--generated` list. `wave start` refuses two main members sharing a planned source file, or a main member planning `package.json` or a lockfile: move one to a worktree. `oso-state mark <word> <slice>` writes a slice's markers. Journal the Arming milestone with `oso-state journal`.

**Worktree members**, cut from WAVE START: `git -C <main checkout> worktree add -b oso/<change>/<slice> <worktree root>/<slice> <wave start>`. Wave 1's WAVE START is the main HEAD when it arms; later waves use the previous `oso-state integrate`'s `next_wave_start`. Each takes its own install (`npm ci`) inside it, never a symlink; retry a failed install once with `--prefer-offline`, then move the member to the main checkout if its files allow. Record `oso-state event worktree-created "<the worktree path>"`. A stale same-name branch or worktree without unintegrated work is removed, else rename; never force.

**Launch, then keep working.** Launch every applier of the wave in one message without ending your turn, each on its own slice's tier, registered with `oso-state applier-launch <slice> <model> <effort> <risk>` before it runs; your own writing as `oso-state applier-launch <slice> <model> <effort> <risk> inline`. Payload: step 2's assignment, WORKTREE PATH (the main checkout for a shared member) and SLICE START = WAVE START. A shared member runs only its targeted tests; a worktree member skips its own self-check. Then write your own slice. With no own work and no unread report, end your turn: the report re-invokes you. Read every report first; record each with `oso-state applier-done <slice> <child> <done|blocked|empty>`. A report lost to compaction is re-requested from that child.

- A `blocked` the ledger does not answer takes step 2's route; after the answer, complete the slice inline or by a fresh applier in the same tree.
- A shared member blocked on a file outside its planned files: `oso-state wave files wave-<n> <slice> <file>...` if no other member collides, else move it to a worktree cut from WAVE START with its pending work. Escalate only if neither works.

**Judge each slice.** The wave gate is the primary judge. Under `verify_depth: wave`, the default:

- Low risk: commits on the applier's proof plus `oso-state recheck <slice> --verify "<cmd>" [--verify "<cmd>" ...]`, which runs the Verify commands in its tree and records the pass in its receipt, opening its green window. It has no per-slice verifier, and never masks a recorded verifier `fail`. A failing command returns the slice to its applier as a red slice.
- High risk (at §4 or promoted): keeps a fresh solo verifier on the profile's verifier tier, never strong; only its pass opens its green window.
- Every wave closes through the integration gate: a `gate <wave> pass` record and a fresh integration verifier, which reads every member's diff and may promote a low-risk slice to high.

**Risk by change.** A slice is high only when its diff changes a risk surface (auth, payments, data model, migrations, rollback or infra, deploy, a many-consumer contract), cited by `file:line` or new path. Record a promotion (applier `risk-surface:`, verifier `risk: high`, integration `promote:`) with `oso-state promote <slice> <reason>`; no redo.

`oso profile set <profile> --verify-depth slice` is the rollback at any time.

A shared member's verifier starts once every shared member has reported, judging its planned files against WAVE START on the combined main checkout; a worktree member's judges its worktree. A high-risk slice goes to a solo verifier; low-risk slices batch up to 3.

A per-slice verifier is tokened: `oso-state launch-token wave-<n> <token> <slice> [<slice> ...]` before it runs (refused for a batch token holding a high-risk slice), and `TOKEN: <token>` in the payload. It reports in block shape, `token:` then `slice:`. A solo payload is step 3's plus the slice's tree and SLICE START; a batch payload is one packet per slice: slice id, tree, SLICE START, goal, files, criteria, decision block, `applier_proof`. The payload is a closed list: no orchestrator ruling or "do not judge" note; a ruling enters the ledger first.

Route each block:

- `pass` — keeps it.
- `fail` — leaves the batch, counts as round 1, continues solo under the two-round cap via the red-slice route.
- `risk: high`, or an applier `risk-surface:` naming one — promoted, solo verifier, no round consumed.
- Malformed or missing block — relaunch that slice solo.
- Batch-level `blocked` — relaunch as solo verifiers, no round.

**The green window, one at a time.** Only on one slice's valid `pass` or recorded verify-recheck pass, with nothing between:

- `oso-state set mode=plan active_slice=wave-<n> verify_green=true green_slice=<slice>`, refused without its receipt
- the commit: a worktree member `git -C <its worktree> add -A` and `commit` on its branch; a main member `git -C <main checkout> add -- <its planned files>` and `commit` — never `add -A`, never a generated output. Conventional message, no AI attribution or `Co-Authored-By`.
- `oso-state set mode=plan active_slice=wave-<n> verify_green=false`

No verifier, applier or operator question runs inside a window; other verdicts wait.

**All-green barrier.** A wave integrates only when every slice is green and committed (unless per-slice commits are off).

**Merge the wave.** Run `oso-state integrate <change> wave-<n>` with `--generated <pathspec> ...` (the `wave start` list), `--regenerate <build command>` and `--check <no-diff check>` at every wave close, even with zero worktree members. It merges worktree branches, removes each, regenerates and commits generated outputs; a re-run resumes after a resolved conflict. It judges nothing. Route by exit code:

- **exit 0** (`status: done`) — hold `next_wave_start:`. Each `left_standing:` line: retry cleanup at the wave close, escalate only if work would be lost, never force. Go to the gate.
- **exit 2** (`status: conflict`) — `at:`, `files:`, `slices:`. The slices are yours: you resolve the conflict in the main checkout, commit the merge and re-run `oso-state integrate`; the gate judges the result. Escalate only if resolution must pick between two ledger decisions, or the gate stays red; under a ROADMAP that sets the change aside.
- **exit 3** (`status: failed`) — diagnose, retry once, then escalate with `at:` and `git:` lines verbatim.
- **exit 1** — `oso-state: integrate refused: <reason>`, nothing touched: reconcile from git and re-run; escalate only if that could lose work. Never merge a guessed subset.

**The integration gate.** Nothing has judged the merged tree, so you run the gate by script on the merged main checkout: the project's full bar and every wave slice's regression check, none omitted, each a command whose exit code you read: their exit codes are the gate's verdict. Record `oso-state gate wave-<n> <pass|fail> "<the failing check, or none>"`. Beside it a fresh `oso-verifier` integration gate runs on every wave, launched with no launch token while `active_slice=wave-<n>`, on the tier `oso-state report` names as `integration_verifier_tier`. Payload, field for field: the goal, the expected files, the verify criteria with each member's failing check named by its slice id, the zero-warnings commands, the rubric path (`_shared/rubric.md`), the main checkout as WORKTREE PATH, WAVE START and the wave's ledger decisions as the decision block, with `previous_findings` only on a delta re-verify. A front-surface wave (`_shared/front-surface.md`) adds the visual gate: render every touched screen across the states × viewports matrix, the operator's own viewports from `oso/preferences` among them, and review each. The wave closes only when the scripted bar is green, the fresh gate passes and the visual review finds nothing — then `oso-state set mode=plan active_slice=none verify_green=true`. Mark every slice `[x]` (`mem_update`, merge), journal a note per slice, confirm `git -C <main checkout> worktree list` and `git -C <main checkout> branch --list 'oso/<change>/*'` name none of its slices, report that cleanup in the closing milestone, and arm the next.

**Failure routing:**

- **A red slice** — `_shared/fix-rounds.md` in its tree, two-round cap, naming the slice in every `recheck` and `mark`. Siblings run on.
- **A merge conflict** — exit 2's route.
- **A red integration** — the wave returns as a unit; attribute it to no single slice. Record the gate's `fail` (logs `integration-red`), report the failing check with the wave's slices; the fix enters as a new slice, never a continuation, with its own budget. A gate red twice in one wave goes to triage and narrows the next wave with `gate-red-twice`.

**Narrowing** needs a recorded cause. Only the next wave narrows, via `oso-state wave start --narrowed <cause>`:

- `conflict-twice` — two consecutive integrations conflicted.
- `gate-red-twice` — run triage, then narrow. The run parks only if the narrowed wave also goes red.
- `chain` — what remains of the graph is a chain.

A narrowed wave runs in the main checkout; after a clean integration the next returns to the graph's width. Journaled, never an offer.

**Concurrency.** With a declared isolation recipe verifications run side by side; with none, or shared remote resources, they serialize and a fix's re-verification jumps the queue. At the first worktree wave record in §3's Verification row (`mem_update`, merge) whether it built on its own install.

**Stop-the-line.** Breakage unrelated to the wave is never fixed in passing: name it, stop, offer DEBUG; a decline is recorded in the ledger. Breakage attributable to a member takes failure routing.

**Attribution before the route.** When a wave goes red on a check no diff plainly explains, invoke the triage judge first (fresh, isolated). Its ARGUMENTS, per its `argument-hint`: the scripted gate's failing check with its exit code and output verbatim (or the fresh gate's finding), the wave's slices, WAVE START — not CHANGE BASE.

- `Triage: attributable` — failure routing; the fix is its own slice.
- `Triage: pre-existing` — stop-the-line with its evidence.
- `Triage: skipped — attribution not established` — route to the operator with what it could not show.
- `Triage: blocked` — resolve what it names, invoke fresh.

**Standing worktrees and orphans**, at §0's resume and each arming: `git -C <main checkout> worktree list`; report this change's standing worktrees by slice. Offer cleanup of orphans under this host's worktree root, never automatic, never outside that root; an orphan's branch is deleted only with `git branch -d`.

**Teardown at §7's close.** `git -C <main checkout> worktree remove <path>` (never `rm -rf`), `git -C <main checkout> worktree prune`, then `git -C <main checkout> branch -d oso/<change>/<slice>`, never `-D`. A refused removal or delete holds work: name it with its slice, never force.
