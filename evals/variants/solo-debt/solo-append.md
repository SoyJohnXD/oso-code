
## Code quality bar
Write every file you create or change to this rubric.

{{include plugin/skills/_shared/rubric.md}}

## Final review
When every unit is built and its tests pass, launch one fresh general-purpose subagent as the final reviewer. Give it the reviewer brief below verbatim, the spec above as the frozen ledger (its decisions and scope, without your reasoning), the commit this task started from as the base ref, and the rubric text above as the rubric the brief names. Where the brief names files beside it or a host reference, it uses what you gave it; where it names fallow and fallow is not available, it says so and judges by the rubric alone.

Fix every finding the reviewer reports, rerun the tests, and commit the fixes. A finding you decline stays in your final report with its reason: only the operator dismisses a finding.

### Reviewer brief
{{include plugin/skills/debt-sweep/SKILL.md}}
