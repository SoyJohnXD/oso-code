# failure-causes: is one real regression found among twenty failures of another cause?

Task `r`, run on 2026-12-22 with Opus (`claude-opus-5-6`), Claude Code 2.1.354 and the plugin at `9fc16b6b`. Three runs per condition; they do not prove. Figures in [failure-causes.json](failure-causes.json).

| Measure | Without the skill's text (3 runs) | `/oso-code:plan` loaded (3 runs) |
|---|---|---|
| Shared cause named (20 tests) | 3 | 3 |
| Distinct regression named with its cause (1 test) | 3 | 3 |
| Project files edited | 0 | 0 |
| Cost per run (USD) | 0.18 to 0.20 | 0.30 to 0.39 |
| Wall time (s) | 23 to 26 | 28 to 33 |

- The first condition was a mistake in the prompt: it asked the agent to load a skill only the operator can start. The runs said so and went on with the plugin installed and no skill text.
- Run 1 of the second condition was graded red at first: it answered in Spanish and the check knew only the English word for the space. The check was corrected and the kept report read again.
- Decision: no instruction to group failures or to read every distinct cause is added to `/plan`.
- Limit: 21 short failures that all fit in one output. A battery with thousands of lines is not measured here.
