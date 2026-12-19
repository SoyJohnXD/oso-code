# Taking over a plan another session holds

Read at §0 when the worktree's state names another session, or after a resume, adoption or takeover reports `resume_hold`.

## Taking the plan

`oso-state adopt` takes the plan of this worktree from another session, and the displaced session can neither edit nor commit there afterwards:

- A finished session's plan is parked: `adopt` takes it, and `--from <session>` names the one to take when several are parked.
- A live plan, or a live unattended run, is taken only with `--owner-gone`, after the operator confirms in the conversation that the other session no longer runs. `oso-state resume` of a live run follows the same rule: it works without the flag only when the owner's session ended.
- Never take a plan by `clear`, never because time passed, and never when the operator has not said the owner is gone. `oso-state clear` of a state another session owns needs `--force` for the same reason.
- A new plan cannot start over a parked plan another session left here: adopt it and continue or close it, or plan from a worktree of its own (`git worktree add`).

## The held changes

The harness snapshots the files at the end of each turn. After `adopt`, a resumed session or a taken-over run, when the files differ from the last snapshot — or no snapshot exists and files are uncommitted — it sets `resume_hold`, and `oso-state verify`, the commit and `oso-state close-slice` refuse until the operator decides:

1. Read `git status` and `git diff HEAD`.
2. Ask the operator whether to keep those changes; never decide it yourself. An unattended run parks with the question.
3. Run `oso-state accept-changes`, which releases the hold and renews the snapshot.

## A slice already committed

When the ended session committed the active slice before it stopped, and its latest receipt, the ended session's included, is green on the tree HEAD holds, `oso-state close-slice S<n>` closes it without a new `verify`. Any other slice is armed again and verified before its commit.
