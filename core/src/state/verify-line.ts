import { type BacktickedCommands, backtickedCommandsOf, leavesABacktickOpen } from "./backticked-commands.ts";

export const FAILING_CHECK = /failing-check:/iu;
export const VERIFY_EXCEPTION = "Verify-exception:";

export function verifyCommandsOf(field: string): BacktickedCommands {
  if (leavesABacktickOpen(field)) return { kind: "missing", reason: "its Verify line leaves a backtick unclosed" };
  const parts = field.split("`");
  const delimiter = parts.findIndex((part, index) => index % 2 === 0 && FAILING_CHECK.test(part));
  if (delimiter === -1) return { kind: "missing", reason: "its Verify line names no failing-check: outside its commands" };
  const before = parts.slice(0, delimiter + 1).map((part, index) => (index === delimiter ? (part.split(FAILING_CHECK)[0] ?? "") : part));
  if (before.some((part, index) => index % 2 === 0 && part.includes(VERIFY_EXCEPTION))) {
    return { kind: "missing", reason: "its Verify line mixes commands with a Verify-exception" };
  }
  return backtickedCommandsOf(before.join("`"), "Verify", " before failing-check:");
}
