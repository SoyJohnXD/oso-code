# Fix — OpenCode

## Shared-file paths

Wherever the neutral body names a file as `_shared/<file>.md`, it is spelled `../_shared/<file>.md` here, resolved against the directory holding the `SKILL.md` you were routed through.

## Naming and invoking the harness's own skills

| The body says | Here it is | Reached by |
| --- | --- | --- |
| the PLAN mode | `/oso-plan` | the operator invokes it — a mode is never model-invoked |
| the debt-sweep judge | the `oso-debt-sweep` agent | the `subagent` tool, passing the installed `oso-debt-sweep` wrapper's absolute path as SKILL PATH and the repository path with the base ref, or none, as ARGUMENTS |
| the security-pass judge | the `oso-security-reviewer` agent | the `subagent` tool, passing the installed `oso-security-pass` wrapper's absolute path as SKILL PATH and the base ref, or exactly `none`, as ARGUMENTS |

The child's returned message is its whole report: a launch that errors or returns no verdict is said so, never read as clean.
