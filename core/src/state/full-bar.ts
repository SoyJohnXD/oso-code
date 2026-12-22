import { backtickedCommandsOf } from "./backticked-commands.ts";

export type FullBar = Readonly<{ repository: string; commands: readonly string[] }>;

export type FullBarReading = Readonly<{ bars: readonly FullBar[]; refusals: readonly string[] }>;

const FULL_BAR_LINE = /^[\s>*_-]*Full bar(?:\s*\(([^)]*)\))?\s*[*_]*\s*:[*_]*\s*(.*)$/u;
const CLOSING_PERIOD = /\.\s*$/u;
const BLOCK_START = /^\s*(?:$|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~)/u;
const BLOCK_MARKERS = /^(?:\s|>|[-*+]\s|\d+[.)]\s)*/u;
const OPENS_WITH_A_COMMAND = /^`(?!``)/u;
const TRAILING_SEPARATOR = /[;,]\s*$/u;
const PLANNING_REPOSITORY = ".";

/** Within one section a repository has one line; a later section, an amendment, replaces the line of an earlier one. */
export function readFullBars(sections: readonly string[]): FullBarReading {
  const bars = new Map<string, FullBar>();
  const refusals: string[] = [];
  for (const section of sections) {
    const named = new Set<string>();
    const lines = section.split("\n");
    for (const [index, line] of lines.entries()) {
      const match = FULL_BAR_LINE.exec(line);
      if (match === null) continue;
      const repository = (match[1] ?? "").replaceAll("`", "").trim() || PLANNING_REPOSITORY;
      const place = repository === PLANNING_REPOSITORY ? "the planning repository" : repository;
      if (named.has(repository)) refusals.push(`the plan has more than one Full bar line for ${place}`);
      named.add(repository);
      const { text, next } = entryAt(match[2] ?? "", lines.slice(index + 1));
      const read = backtickedCommandsOf(text.replace(CLOSING_PERIOD, ""), "Full bar");
      if (TRAILING_SEPARATOR.test(text) || OPENS_WITH_A_COMMAND.test(next)) {
        refusals.push(`the plan cannot close ${place}: its Full bar line goes on in another block; write every command in the same line, or, if that block is not part of it, start it with a word`);
      } else if (read.kind === "missing") refusals.push(`the plan cannot close ${place}: ${read.reason}`);
      else bars.set(repository, { repository, commands: read.commands });
    }
  }
  return { bars: [...bars.values()], refusals };
}

function entryAt(first: string, following: readonly string[]): Readonly<{ text: string; next: string }> {
  const end = following.findIndex((line) => BLOCK_START.test(line) || FULL_BAR_LINE.test(line));
  const wrapped = end === -1 ? following : following.slice(0, end);
  const next = following.slice(wrapped.length).map((line) => line.replace(BLOCK_MARKERS, "")).find((line) => line !== "") ?? "";
  return { text: [first, ...wrapped.map((line) => line.trim())].join(" "), next };
}
