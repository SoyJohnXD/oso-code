import { type BacktickedCommands, backtickedCommandsOf } from "./backticked-commands.ts";

type CommandLine = Readonly<{ repository: string; commands: readonly string[] }>;

export type CommandLineReading = Readonly<{ lines: readonly CommandLine[]; refusals: readonly string[] }>;

type LineLabel = "Full bar" | "Close-only";

const LABELLED_LINE = /^[\s>*_-]*(Full bar|Close-only)(?:\s*\(([^)]*)\))?\s*[*_]*\s*:[*_]*\s*(.*)$/u;
const NO_COMMAND = /^none\b\s*[—–:-]*\s*(.*)$/iu;
const WORD = /[\p{L}\p{N}]/u;
const CLOSING_PERIOD = /\.\s*$/u;
const BLOCK_START = /^\s*(?:$|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~)/u;
const BLOCK_MARKERS = /^(?:\s|>|[-*+]\s|\d+[.)]\s)*/u;
const OPENS_WITH_A_COMMAND = /^`(?!``)/u;
const TRAILING_SEPARATOR = /[;,]\s*$/u;
export const PLANNING_REPOSITORY = ".";

/** The commands the close runs in each repository. */
export function readFullBars(sections: readonly string[]): CommandLineReading {
  return readCommandLines(sections, "Full bar", (text) => backtickedCommandsOf(text, "Full bar"));
}

/** The full bar's commands that test the whole system, or none with its reason. */
export function readCloseOnlyLines(sections: readonly string[]): CommandLineReading {
  return readCommandLines(sections, "Close-only", (text) => {
    const none = NO_COMMAND.exec(text);
    if (none === null) return backtickedCommandsOf(text, "Close-only");
    return WORD.test(none[1] ?? "") ? { kind: "commands", commands: [] } : { kind: "missing", reason: "its Close-only line says none and states no reason" };
  });
}

/** Within one section a repository has one line; a later section, an amendment, replaces the line of an earlier one. */
function readCommandLines(sections: readonly string[], label: LineLabel, commandsOf: (text: string) => BacktickedCommands): CommandLineReading {
  const read = new Map<string, CommandLine>();
  const refusals: string[] = [];
  for (const section of sections) {
    const named = new Set<string>();
    const lines = section.split("\n");
    for (const [index, line] of lines.entries()) {
      const match = LABELLED_LINE.exec(line);
      if (match === null || match[1] !== label) continue;
      const repository = (match[2] ?? "").replaceAll("`", "").trim() || PLANNING_REPOSITORY;
      const place = placeNamed(repository);
      if (named.has(repository)) refusals.push(`the plan has more than one ${label} line for ${place}`);
      named.add(repository);
      const { text, next } = entryAt(match[3] ?? "", lines.slice(index + 1));
      const found = commandsOf(text.replace(CLOSING_PERIOD, ""));
      if (TRAILING_SEPARATOR.test(text) || OPENS_WITH_A_COMMAND.test(next)) {
        refusals.push(`the plan cannot close ${place}: its ${label} line goes on in another block; write every command in the same line, or, if that block is not part of it, start it with a word`);
      } else if (found.kind === "missing") refusals.push(`the plan cannot close ${place}: ${found.reason}`);
      else read.set(repository, { repository, commands: found.commands });
    }
  }
  return { lines: [...read.values()], refusals };
}

export function placeNamed(repository: string): string {
  return repository === PLANNING_REPOSITORY ? "the planning repository" : repository;
}

function entryAt(first: string, following: readonly string[]): Readonly<{ text: string; next: string }> {
  const end = following.findIndex((line) => BLOCK_START.test(line) || LABELLED_LINE.test(line));
  const wrapped = end === -1 ? following : following.slice(0, end);
  const next = following.slice(wrapped.length).map((line) => line.replace(BLOCK_MARKERS, "")).find((line) => line !== "") ?? "";
  return { text: [first, ...wrapped.map((line) => line.trim())].join(" "), next };
}
