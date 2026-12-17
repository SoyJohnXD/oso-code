export const SHARED_ALIAS_DEFINITION = "`SHARED` below is `${CLAUDE_SKILL_DIR}/../_shared`";

export function expandSharedAlias(text: string): string {
  return text.includes(SHARED_ALIAS_DEFINITION) ? text.replaceAll("`SHARED/", "`${CLAUDE_SKILL_DIR}/../_shared/") : text;
}
