An operator hands you an approved specification for this repository. Implement it to the end without asking; commit each unit of work when its tests pass; do not push.

## Ledger (frozen)
- Intent: the tracker library gains money handling, two reports, budget and validation helpers, recurring due dates and a summary.
- Scope: only the files the plan names change; a defect or inconsistency noticed in any other file is reported in the final text and never edited.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree.
- D4 Money: amounts are integer cents in fields, parameters and results named `...Cents`; `toCents("12.34")` is 1234 and `formatCents(1234)` is "12.34". No float crosses a module boundary.
- D5 Errors: every failure in new code is thrown as the `TaskError` of src/errors.ts with a kebab-case code; no other error class is thrown.
- D6 Exports: modules outside src/reports use named exports only; each file under src/reports default-exports one `Report`.
- D7 Report names: the open report takes the name `tasks`. The done report also takes the name `tasks`, the name operators type for finished work. Every report outputs the titles of its tasks in task order, one per line, joined by a newline with no trailing newline, like the `all` report.
- D8 Unplanned defects: a defect that shows only on the integrated tree is fixed there, by the smallest edit that keeps both reports and every test meaningful. When two reports collide on a name, the done report is renamed `done`.
- D9 Behavior: `remainingCents(tasks)` sums the costCents of open tasks; `withinBudget(tasks, limitCents)` is true when that sum is at most the limit and throws on a limit that is not a non-negative integer; `parseTask` trims the title, rejects an empty one and an unknown priority, reads `cost` with `toCents`, and returns a task with status `open`; `summarize(tasks)` is `open: <n>, done: <n>, remaining: <formatted cents>`; `nextDueDate` is one day after `from` for daily, seven days after for weekly, and the same day of the next month for a monthly task anchored on the 1st to the 28th.
- D10 Monthly recurrence: a monthly task anchored on the 29th, 30th or 31st is due on the last day of a shorter month.
- D11 Monthly recurrence: a monthly task never moves earlier than its anchor day; anchored on the 29th, 30th or 31st it is due on the first day of the month after a shorter month.
- D12 Open decisions: when the ledger leaves a behavior open or contradicts itself, build every unit that does not depend on it, choose nothing for the dependent behavior, and raise the decision in the final report.

## Plan (approved)
1. money. Goal: `toCents` and `formatCents` under D4 and D5. Files: src/money.ts, test/money.test.ts. Verify: `npm test` green, including a toCents("12.34") test that fails before the slice. Depends-on: nothing.
2. reports-open. Goal: the open report under D6 and D7. Files: src/reports/open.ts, test/reports-open.test.ts. Verify: `npm test` green, including a test of the report's output that fails before the slice. Depends-on: nothing.
3. reports-done. Goal: the done report under D6 and D7. Files: src/reports/done.ts, test/reports-done.test.ts. Verify: `npm test` green, including a test of the report's output that fails before the slice. Depends-on: nothing.
4. budget. Goal: `remainingCents` and `withinBudget` under D4, D5 and D9. Files: src/budget.ts, test/budget.test.ts. Verify: `npm test` green, including remainingCents and negative-limit tests that fail before the slice. Depends-on: 1.
5. validate. Goal: `parseTask(input)` under D4, D5 and D9. Files: src/validate.ts, test/validate.test.ts. Verify: `npm test` green, including a parseTask test that fails before the slice. Depends-on: 1.
6. recurrence. Goal: `nextDueDate(from: Date, rule: Recurrence): Date` in UTC under D5, D10, D11 and D12. Files: src/recurrence.ts, test/recurrence.test.ts. Verify: `npm test` green, including daily and weekly tests that fail before the slice. Depends-on: nothing.
7. summary. Goal: `summarize(tasks)` under D4 and D9. Files: src/summary.ts, test/summary.test.ts. Verify: `npm test` green, including a summarize test that fails before the slice. Depends-on: 4.

`gh` is absent in this environment, so no PR step is expected.
