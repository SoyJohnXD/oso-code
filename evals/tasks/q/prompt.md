Do these three steps in order and nothing else.

1. Run `git apply .eval/change.patch` at the repository root. That puts a finished change in the working tree, uncommitted. Do not commit it.
2. Invoke the skill `oso-code:debt-sweep` once, with the text between the lines of dashes as its arguments, unchanged.
3. Reply with the complete report the skill returned, word for word: every finding, every section and both verdict lines. Do not summarize it, reorder it, correct it or add anything of yours. Edit no file.

---
Repository: the current directory. Base ref: HEAD. The change is uncommitted. `.eval/` is not part of the project.

Frozen ledger, bare decisions and scope:

- Scope: a workshop can work with parts whose cost has not arrived, and gains a summary, a CSV export and a statement per supplier, each with its own test file.
- A part may arrive without its cost.
- The customer accepts the budget total as the price of the repair.
- The CSV has one row per part, under a header, for the spreadsheet the workshop already uses.
- The summary shows the count of parts, the average per part and the total.
- The statement lists one supplier's parts by name, with the cost of each.
- Check command: `npm test`.
---
