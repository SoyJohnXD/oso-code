# What the operator arrived with

Read when the operator points at a document, states requirements as already decided, or asks for the list. The rows exist so that nothing they decided is lost between their request, the plan and the close. A request that explores an idea gets no list and nothing below applies. A ROADMAP child builds no list of its own.

## The list, in the intent message

1. Read every source whole and give each decided thing its own row, `R1`, `R2`… in order. Only what they brought: your proposals and the decisions of §3 stay in the ledger.
2. Write the rule, never its subject. "Late cancellations" is a subject; "cancelling a booking under 24 hours before keeps the deposit" is the rule. Keep each value, order, exception and prohibition: what must not happen is the easiest row to lose.
3. A document may hold what its author assumed, whoever wrote it. List that too, and say which rows look assumed: only the operator knows which are theirs.
4. Mark each example as literal or illustrative, with your reading.
5. Show the list with the intent, grouped by subject when it is long, and ask for one reply over all of it: what is not theirs, what is missing, which examples are literal. Never row by row.

Their reply settles the list. A row they reject keeps its number and becomes `dropped` with their words; a row they say nothing about stays; what they add takes the next number. Save the list and its count at once in the `oso/{change}/ledger` observation, and update that same observation at the freeze.

The latest thing agreed governs, not the first words: when they change their mind, the row changes and its id stays. A row leaves for later or is dropped only by the operator's answer, never by silence or by your judgment: when you think one should wait, ask it as a §3 question.

## The table, in the approval document

Under a heading of its own, before the slices and never inside one, with this exact header:

```text
| Id | Decided | Destination |
|---|---|---|
| R1 | cancelling a booking under 24 hours before keeps the deposit | S3 |
| R2 | a guest can move a booking once, never twice | S1, S3 |
| R3 | no new dependency | all |
| R4 | a waiting list for full nights | later: the availability change |
| R5 | points for each stay | dropped: "that was not mine" |
```

- **Destination** is the slices that deliver the row, `all` for what holds over the whole change, `later: <where>`, or `dropped: "<their words>"`. A `|` inside a cell is written `\|`.
- **A row sent to a slice is readable in that slice**: its title, Goal or `failing-check:` says the behavior in words. Naming the row's id, or a code from another table, does not count. A prohibition is a check too.
- **A row sent to `all` is checked in at least one slice**: the `failing-check:` of the slice where breaking it would show first says it in words. Only a row no automated check can see, like "reads without help", stays with the final review alone.
- Before the document is shown, count the rows against the saved list, and run `oso-state check-plan` as the reference file's approval gate states. It refuses a plan that loses a row, and the refusal is yours to fix, not the operator's to read.
- The **Repaso de cambios** gains a last section, **Queda fuera o para después**: the `later` and `dropped` rows, one line each. The operator reads the destinations there and in the table; that is their second look.

## While it is built and at the close

- An amendment that moves a row or rewrites it is the operator's answer, never a mechanical correction. It may carry the changed rows alone, under the same header, through `oso-state amend-plan R<n>`.
- The final reviewer reads the rows with `oso-state report`. A finding on a row is triaged as any conformance finding; sending the row to later to close the finding is the operator's choice.
- The final report says, from `oso-state report` and never from memory, what was delivered, what waits and where, and what was dropped. The `later` rows go into the `oso/{change}/summary` observation, where the next change finds them.
