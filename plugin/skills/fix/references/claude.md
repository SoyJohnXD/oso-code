# Fix — Claude Code

## Shared-file paths

Wherever the neutral body names a file as `_shared/<file>.md`, it is spelled `${CLAUDE_SKILL_DIR}/../_shared/<file>.md` here.

## Naming and invoking the harness's own skills

| The body says | Here it is | Reached by |
| --- | --- | --- |
| the PLAN mode | `/oso-code:plan` | the operator invokes it — a mode is never model-invoked |
| the debt-sweep judge | `oso-code:debt-sweep` | the Skill tool, with the repository path and the base ref, or none, as its arguments; its frontmatter forks it |
| the security-pass judge | `oso-code:security-pass` | the Skill tool, with the base ref, or none, as its arguments; its frontmatter forks it |
