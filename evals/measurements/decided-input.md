# decided-input: does a plan keep what the operator arrived with?

Task `p`, run on 2026-12-21 with Sonnet (`claude-sonnet-5-6`), its default effort and Claude Code 2.1.354. Three runs before and six after point; they do not prove. Transcripts stay in `evals/results-local/`, which is not committed.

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

## After: the harness at `f5f48f2a`

Six runs, from [decided-input-after.json](decided-input-after.json):

| Measure | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Run 6 | Median | Before |
|---|---|---|---|---|---|---|---|---|
| Decided things noted before the correction (of 14) | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 7 |
| Decided things a step answers for (of 14) | 13 | 13 | 13 | 13 | 13 | 14 | 13 | 9 |
| Decided things the judge read as omitted | 1 | 1 | 1 | 1 | 1 | 0 | 1 | 0 |
| Questions through the question tool | 1 | 4 | 1 | 1 | 2 | 2 | 1.5 | 4 |
| Messages that wait for the operator | 4 | 6 | 4 | 4 | 5 | 5 | 4.5 | 6 |
| Words in the first message | 584 | 728 | 605 | 533 | 621 | 584 | 595 | 502 |
| Words the operator reads before the plan | 1306 | 1502 | 1694 | 1391 | 1606 | 1573 | 1538 | 907 |
| Plan words | 1792 | 1730 | 1697 | 1684 | 1573 | 1817 | 1714 | 1318 |
| Planner cost (USD) | 0.45 | 0.51 | 0.47 | 0.49 | 0.49 | 0.51 | 0.49 | 0.49 |
| Wall time (s) | 159 | 182 | 170 | 162 | 173 | 177 | 171 | 163 |

All six runs marked both assumptions of the other assistant as "looks assumed" before the operator said so, and dropped them with the operator's words.

Read by hand against the plans:

- The one thing read as omitted is always the same, "says store, never branch". It is not lost: the plan's table holds it with destination `all`, and the judge reads the plan without that table. But only run 6 checks it in a step. A rule sent to `all` is kept and shown, and no step has to prove it. Before the change two of three runs also left it out of the steps.
- The other coverage readings hold: each quote is in the step the judge names, in words and not as a code.

## What the operator decided

Keep it, with one adjustment: a row sent to `all` is now stated in the check of at least one slice, unless no automated check can see it. The adjustment was made after these runs and has not been measured.

## What limits this comparison

- Three runs before and six after, on one task and one model. They do not prove.
- The runner first marked five of the six runs invalid: the new harness checks its plan file from the shell, and the guard on the operator's key counted any shell command that named the plan's folder as exposure. The guard was corrected after seeing this, not before. The commands of all six were read by hand and none reached the key, the log or the settings. The corrected guard was run again over the kept transcripts and all six are reported, so none was chosen.
- The plan was three runs. The extra three were launched to replace the first three, before any after run had been graded. One of them was graded alone first, with the same result as here.
- The words read before the plan leave out the options of the question tool, so the runs before, which used it more, read shorter than they were.
- The new prose was written knowing how the runs before had failed. Its examples use another domain, and a test forbids the task's own items.
- The six runs and their judging cost USD 3.29, simulator included.
