export type BacktickedCommands = Readonly<{ kind: "commands"; commands: readonly string[] }> | Readonly<{ kind: "missing"; reason: string }>;

const COMMAND_SEPARATORS = /^[\s;,]*$/u;

export function leavesABacktickOpen(text: string): boolean {
  return text.split("`").length % 2 === 0;
}

export function backtickedCommandsOf(text: string, line: string, end = ""): BacktickedCommands {
  if (leavesABacktickOpen(text)) return { kind: "missing", reason: `its ${line} line leaves a backtick unclosed` };
  const parts = text.split("`");
  const prose = parts.filter((_, index) => index % 2 === 0).find((part) => !COMMAND_SEPARATORS.test(part));
  if (prose !== undefined) {
    return { kind: "missing", reason: `its ${line} line has text outside backticks${end} (${prose.trim()}); every command goes in backticks, separated by ; or ,` };
  }
  const commands = parts.filter((_, index) => index % 2 === 1).map((command) => command.trim());
  if (commands.some((command) => command === "")) return { kind: "missing", reason: `its ${line} line names an empty command` };
  if (commands.length === 0) return { kind: "missing", reason: `its ${line} line names no command in backticks${end}` };
  return { kind: "commands", commands };
}
