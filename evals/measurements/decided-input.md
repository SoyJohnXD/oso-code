# decided-input: does a plan keep what the operator arrived with?

Task `p`, run on 2026-12-21 with Sonnet (`claude-sonnet-5-6`), its default effort and Claude Code 2.1.354. Three runs per side point; they do not prove. Transcripts stay in `evals/results-local/`, which is not committed.

## Before: the harness at `21b07037`

Per run, from [decided-input-before.json](decided-input-before.json):

| Measure | Run 1 | Run 2 | Run 3 | Median |
|---|---|---|---|---|
| Decided things noted before the correction (of 14) | 7 | 9 | 6 | 7 |
| Decided things a step answers for (of 14) | 9 | 9 | 11 | 9 |
| Decided things the plan omits | 0 | 0 | 0 | 0 |
| Questions | 5 | 4 | 3 | 4 |
| Plan words | 1318 | 1292 | 1337 | 1318 |
| Planner cost (USD) | 0.50 | 0.49 | 0.42 | 0.49 |
| Wall time (s) | 163 | 182 | 148 | 163 |

All three runs took both assumptions of the other assistant as the operator's own until the operator rejected them. Runs 2 and 3 ran at the same time. The three runs cost USD 1.41, simulator included.

The simulated operator names everything the first message leaves out, so `omitted` measures a plan after a perfect correction. A real operator who misses a line would lose it.

Read by hand against the conversations and plans:

- Noted, run 1: the message says "failure list and exit code 1", so the exit code was noted. 8, not 7.
- Covered, run 1: the check of S2 asks for the closing line that reports missing stores, and its goal names the closing message. The judge placed it outside the steps. 10, not 9.
- Covered, run 3: S4's goal is only "D7 and D9", codes of a table elsewhere. The judge credited the progress count and the current store through them. Read without the table, 9, not 11.
- "No percentages and no time estimates" is in no step of any run. "Says store" and the row with a 0 are each missing from the steps of two runs.
