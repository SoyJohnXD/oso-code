
## Code quality bar
Write every file you create or change to this rubric.

{{include plugin/skills/_shared/rubric.md}}

## Final review
When every unit is built and its tests pass, launch one fresh general-purpose subagent as an independent reviewer. Give it the spec above, the list of files you created or changed, and the full rubric text. It judges that code against the spec and the rubric, reports each finding with file:line, and edits nothing. Fix every finding that contradicts the spec or the rubric, rerun the tests, and commit the fixes. A finding you decline stays in your final report with its reason: only the operator dismisses a finding.
