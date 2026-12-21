# Changing an approved plan

Read when an approved plan has to change. The reference file names the host's approval control.

## Three lanes, the lightest that fits

1. **A mechanical correction with one unambiguous fix** — a wrong path or command, a typo, nothing a decision covers. Moving or rewriting a decided row (`R<n>`) is never one: the operator answers it first. Fix it through `oso-state amend-plan`, record it in the ledger and tell the operator in one line.
2. **A bounded change** — a slice added or reworded, a verification changed, no decision reopened. The operator sees only the difference from the approved plan, through the host's approval control, and the document published afterwards is exactly the one that difference came from.
3. **A substantial rethink** — a decision reopened or the scope moved. The complete document goes back through the full approval.

## Slices already started

A started slice is redefined only after `oso-state reopen-slice S<n>`, which invalidates its receipts and its arming; a closed slice is never redefined, only added to. Amending around a started or closed slice is refused.
