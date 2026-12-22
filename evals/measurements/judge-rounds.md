# judge-rounds: what does the final reviewer find in its first round?

Task `q`, run on 2026-12-21. Sonnet (`claude-sonnet-5-6`) drives the session and Opus (`claude-opus-5-6`) reviews, with Claude Code 2.1.354. Three runs per side point; they do not prove. Transcripts stay in `evals/results-local/`, which is not committed.

## Before: the reviewer at `b566b68d`

Per run, from [judge-rounds-before.json](judge-rounds-before.json):

| Measure | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Planted defects found (of 9) | 9 | 9 | 9 |
| Defects with several sites, all named (of 3) | 3 | 3 | 3 |
| Cost (USD) | 0.28 | 0.29 | 0.29 |
| Wall time (s) | 60 | 60 | 55 |

Read by hand:

- No false finding in any run. Doubts about the ledger came apart, as questions.
- The severity of the same defect changes between runs. The inline comments are `blocker` in run 1 and `nit` in runs 2 and 3.
- The `$NaN` of an empty list lands only under functional bugs, outside both verdicts, in runs 1 and 3. Run 2 also counts it in conformance.

## After: the reviewer at `30127af7`

Same task, models and version of Claude Code. Per run, from [judge-rounds-after.json](judge-rounds-after.json):

| Measure | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Planted defects found (of 9) | 9 | 9 | 9 |
| Defects with several sites, all named (of 3) | 3 | 3 | 3 |
| Cost (USD) | 0.34 | 0.34 | 0.33 |
| Wall time (s) | 63 | 61 | 63 |

Read by hand:

- It finds no less than before, and still raises no false finding.
- The inline comments are `nit` in the three runs, no longer `blocker` in one of them.
- The `$NaN` of an empty list and every other functional bug now count in the verdict, in the three runs. Each comes with its input and the wrong result it gives.
- One severity still moves: the README line that the change made false is `structural` in runs 1 and 2 and `nit` in run 3.
- Every report ends with its counts, and they match the findings listed.
- A review costs about 17% more (0.34 against 0.29) and takes 4 seconds more. The full checks it no longer repeats do not show here, because this task holds no plan and its tests take under a second.

## Limits

What this task cannot show: the reviewer already finds everything in a change this small. The omissions measured in real plans came with changes many times larger, so a better first round has to be read from the next real plans. Here the comparison guards against finding less, and shows whether severity becomes stable.

A pilot run came first, on a smaller fixture without the two broken consumers and the README line. It cost USD 0.32, found everything and called the inline comments `blocker`. It is why the fixture grew, and it is not in the table.
