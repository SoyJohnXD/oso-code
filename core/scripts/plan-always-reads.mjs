const SHARED = "plugin/skills/_shared";

function readsOf(skill, host) {
  return [`${skill}/SKILL.md`, `${skill}/references/${host}.md`, `${SHARED}/references/${host}.md`, `${SHARED}/reporting.md`, `${SHARED}/rubric.md`];
}

export const PLAN_ALWAYS_READS = {
  "Claude Code": readsOf("plugin/skills/plan", "claude"),
  OpenCode: readsOf("opencode/skills/oso-plan", "opencode"),
};
