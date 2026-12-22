# Unattended execution — AUTO, its park, and its ceiling

Read once AUTO arms — at §5's execution-disposition answer, on an operator instruction at any point, mid-execution included, or when the change runs as a child of the ROADMAP. It holds the set-aside routine a ROADMAP child follows, the AUTO disposition and its park, the ceiling, and what §5, §6, §7 and §8 do under AUTO.

## Under a ROADMAP — the policy and the set-aside routine

A ROADMAP child never waits for the operator: that mode's autonomy policy answers in their place, recorded in the ledger as delegated (§3), and an offer nobody is there to take takes its declined route.

What the policy will not answer costs this change, never the chain: `oso-state set mode=plan active_slice=none verify_green=false` sets it aside. `oso-state clear` is not run here, because the chain still owns this repository and arms the next child. Each point `plan/SKILL.md` marks "under a ROADMAP" reads as follows:

- **§7 step 2, a decision the code shows was wrong or missing** — the policy answers it in the operator's place, recorded the same way; a question it will not answer sets the change aside.
- **§7 step 3, a check still red after two fixes** — the diagnosis is yours in every mode; the policy may take a re-slice it can justify on the evidence, recorded. Anything else sets the change aside with the diagnosis queued.
- **A finding grounded in one of §2 step 6's four rules** — the escalation is the question this routine queues, and the change is set aside on it.
- **§8's entry** — the machine entry condition stands in for the operator's word: the change's last slice goes green, is committed and closed.
- **§8 step 4, conformance triage** — amendment is never the policy's to pick and sets the change aside. A code-diverged fix the policy can justify on the evidence proceeds.
- **§8 step 4, the exit cap** — a minor finding that could not be fixed is accepted as the residual, recorded with the `accepted-residual` disposition. An open important finding, a conformance gap among them, is never the policy's to accept: the change is set aside, and no push or PR opens for it.

## Silence under AUTO

A run nobody watches is read afterwards, so what it did lives in the journal and the screen stays empty. Every milestone this run reaches under `_shared/reporting.md` goes only to the per-change journal `auto_change` names, appended full-text in plain words with `oso-state journal "<the milestone>"`, never to the screen. No text before a tool call: the turn goes straight to the next call. Only a blocker, the park and the final report reach the operator, each ending the turn; ending a turn is delivery, never something to tell them. A text-bearing turn under AUTO is logged as an `auto-text-turn` event, so a noisy run is visible after the fact. Each host reference names what its own UI adds beside this.

## An environment problem, and the clock

A missing hook script, a failed teardown, a lost state file or a broken tool is neither a slice failure nor a decision. After one repair attempt, a problem that stands is reported with `oso-state env-report --park "<what failed and what was tried>"`, which writes the report to the journal and parks the run; end the turn on the park.

The continuation and re-anchor context carry a clock line — run start, session start, now. Judge elapsed time from it: a delegation silent far past its slice's usual span is checked against the in-flight set before it is waited on again, and a run long past its start reports what remains in the journal rather than going on blind.

## A session end, and a takeover

A session end keeps a live AUTO's state and marks it `owner_ended`. A new session of the repository gets the run's position from the re-anchor, with two routes: `oso-state resume`, run in the run's repository, takes the run over with its approval in every repository the session armed, and it continues, or `oso-state close` ends it after `resume` and `set auto=done`. `resume` is refused while the owner has not ended; only the operator's own word that the other session is gone allows `oso-state resume --owner-gone`, and an unattended run never says it. A taken-over run whose code differs from the last turn's checkpoint reads `resume_hold`: AUTO parks on it, since `oso-state accept-changes` is the operator's decision, never the run's. With state missing and a live AUTO in the journal, commits and the production rail are denied until the re-anchor's own re-arm line is run; edits stay free.

## The AUTO disposition

- AUTO is a disposition of the run, not an invocation argument or a fifth mode. It arms as the answer to §5's execution-disposition question, or by explicit operator instruction at any point, mid-execution included ("sigue en auto, voy a salir"), and disarms the same way. Every flip is recorded, dated, in this change's ledger (`mem_update` — merge, never overwrite); the flip itself is the consent. Phases 1–6 always run with the operator: AUTO governs §7 and §8 alone.
- The disposition is recorded in that ledger and in the index row's `NEXT:` line, and armed on the runtime state: `oso-state set auto=running auto_change=<change-slug>` at the flip that arms it, `auto=parked` at the park, `auto=done` at §8's close. Under a multi-project change the marker is written in every repository the plan touches. The marker is written beside the `mode`/`active_slice`/`verify_green` triple, never over it: a write naming the marker alone leaves all three keys as they stood. `mode=plan` runs throughout.
- A host whose delivery contract carves an unattended run out of its turn-ending rule reads that marker and arms its rails for an unwatched run on the same value; the reference file names both.
- After a compaction mid-run, the position is re-read from the `oso/index` row's `NEXT:` line, `oso-state show` and the journal. §0's resume path is the resume path of a parked run.
- A decision is answered in the operator's place by the ROADMAP mode's §2 autonomy policy, read at this change's scale — its three tiers, its irreversibility bar and its never-solo list entire. This change's own frozen ledger answers first.
- An operator message while AUTO is on disarms nothing: an answer to a queued question is consumed as operator input, a comment is attended, and the run continues; only an explicit resume instruction — "retomo yo" and its kin — hands the flow back.
- Wherever `plan/SKILL.md` reads "under a ROADMAP", a change under its own AUTO disposition reads the same way, with exactly two substitutions: what a child queues for that mode's §5, this run queues for its own final report; and where the chain would arm the next child behind a set-aside one, this run parks.

## The park

Parking is the set-aside routine with its last step replaced: it reports `blocked` carrying the queued question or questions and delivers the final report. It then writes the set-aside state over whatever the stopped slice left armed, with the marker flipped in that one write — `oso-state set mode=plan active_slice=none verify_green=false auto=parked` — in every repository the plan touches, and ends the turn.

- The marker tells a park from a stall on disk: a parked run reads `auto=parked`, a run that stopped mid-milestone still reads `auto=running`, so a host's unattended rails carry the second on and let the first rest.
- `resume_hold` on the run's own state is a park reason: the code changed outside the run, and the operator decides with `oso-state accept-changes`.
- The park is one of exactly two deliveries an unattended run ends the turn on; the final report §8 delivers is the other.
- `oso-state clear` is not run: the run expects resumption, so its position stays durable in this change's ledger, its plan topic and its `oso/index` row.

## The ceiling

AUTO's ceiling is how far a run reaches without another person: this machine and the environments the change's own bar reaches from it — local, and staging where the project has one — plus the branch the run works on and the PR that finishes it. The merge of that PR, a release and a production deploy are on the never-solo list, refused however plainly a tier would have taken them.

- Three facts the ceiling rests on are the project's: the staging route (whether it has one, and how it is reached), the production route (what an unattended run never touches), and the PR base branch its pull requests open against. They live in the per-project record §0 reads (`oso/preferences`) and are asked at the first AUTO or ROADMAP arming in this project, never in §0's Behavior round and never at a first plan; a project that never runs unattended is never asked for its production route. A record already carrying them is read silently. Missing them, ask one round for the three through your host's question tool, inside the per-round cap the reference file names, and write the answers into that same record with `mem_update` (merge, never overwrite). A ceiling field also updates on the operator's natural-language request, applied the same way and confirmed.
- Then write the mirror, since a record only this flow reads stops nothing a hook has to stop: the production answer distilled into deny patterns, one ERE per line, appended to `$OSO_STATE_DIR/deploy-deny/<digest>.patterns` — `<digest>` naming this repository as its state file `~/.local/state/oso-code/<digest>.state` does. Write each with `oso-state deny-pattern add <pattern>`, which creates the directory and appends that one pattern. A patterns file that cannot be written is reported, with what and where, never skipped in silence; the gate's own built-in refusals stand either way.
- With no record and nobody to ask — a run resumed on a machine where those fields were never filled — no AUTO arms: the run proceeds attended-shaped, or parks its finish as the named pending §8 step 8 defines.

## Choosing AUTO at §5's execution-disposition question

NORMAL is the default and the recommendation: AUTO buys nothing for an operator who is present. An operator who said auto earlier has answered the question; skip it with their answer recorded.

An AUTO answer is recorded here and armed at §6: this phase writes no runtime state, so the marker rides §6's initialize, and a flip taken later, by instruction, arms where it is taken. A missing ceiling is asked in its own round after this one, never bolted onto it, since the reference file names a per-round cap.

## §6's own AUTO writes

The `NEXT:` line carries `AUTO` beside the position while the change runs under the disposition, written and dropped with the flip (e.g. `NEXT: plan2-purga slice 3/6 AUTO → then roadmap Plan 3`).

§6's initialize — `oso-state set mode=plan active_slice=none verify_green=false execution=thin` — adds `auto=running auto_change=<change-slug>` in that same write when §5's answer was AUTO. It also cuts the run's own branch beside the marker, in every repository the plan touches: `git -C <repository> checkout -b oso-run/<change>`, and the default branch is the case it exists for. Under a ROADMAP the cut starts at that repository's safe ref (`roadmap/SKILL.md` §4): `git -C <repository> checkout -b oso-run/<change> <safe ref>`. Skip the cut only on a resume, where `git -C <repository> rev-parse --abbrev-ref HEAD` already reads that name. A host's unattended rail on this marker denies a push of any other name while the run is in flight. Record the branch in the ledger (`mem_update` — merge, never overwrite), because the close pushes the recorded name.

## §7's own AUTO commit

Every commit §7 lands reaches its repository's `oso-run/<change>` branch.

## §8's own AUTO close

A run whose operator flipped AUTO owes them one final report at whichever end it reached — this close or the park — in the three parts `_shared/reporting.md` names, assembled from the journal, each decision naming in plain words the policy that took it.

Under an unattended run the push and the PR are the finish the approving plan chartered, run after step 7's green, and only once every repository the plan touches has met the final review's exit bar: a severe finding left open in any of them parks the whole run and nothing is pushed. Then, per repository, push the recorded branch (`git -C <repository> push -u origin oso-run/<change>`) and open the PR against the base `oso/preferences` holds for it, through `gh pr create` or this host's route for opening one; each PR names the others. Record the branch, the PR and its base in the run journal and the final report. Where the repository has no remote, or the push or PR call fails, the finish is parked as a named pending in that report — the branch, its commits and what stopped them — never a silent skip or a retry loop.

Then disarm — `oso-state set auto=done`, a tool call — and deliver the report after it, as that turn's trailing text, since text that follows a tool call is delivered where text that precedes one may not be. It is the last thing the close does, after step 8.
