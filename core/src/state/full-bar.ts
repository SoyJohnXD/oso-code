import { backtickedCommandsOf } from "./backticked-commands.ts";

export type FullBar = Readonly<{ repository: string; commands: readonly string[] }>;

export type FullBarReading = Readonly<{ bars: readonly FullBar[]; refusals: readonly string[] }>;

const FULL_BAR_LINE = /^[\s>*_-]*Full bar(?:\s*\(([^)]*)\))?\s*[*_]*\s*:[*_]*\s*(.*)$/u;
const CLOSING_PERIOD = /\.\s*$/u;
const PLANNING_REPOSITORY = ".";

/** Within one section a repository has one line; a later section, an amendment, replaces the line of an earlier one. */
export function readFullBars(sections: readonly string[]): FullBarReading {
  const bars = new Map<string, FullBar>();
  const refusals: string[] = [];
  for (const section of sections) {
    const named = new Set<string>();
    for (const line of section.split("\n")) {
      const match = FULL_BAR_LINE.exec(line);
      if (match === null) continue;
      const repository = (match[1] ?? "").replaceAll("`", "").trim() || PLANNING_REPOSITORY;
      const place = repository === PLANNING_REPOSITORY ? "the planning repository" : repository;
      if (named.has(repository)) refusals.push(`the plan has more than one Full bar line for ${place}`);
      named.add(repository);
      const read = backtickedCommandsOf((match[2] ?? "").replace(CLOSING_PERIOD, ""), "Full bar");
      if (read.kind === "missing") refusals.push(`the plan cannot close ${place}: ${read.reason}`);
      else bars.set(repository, { repository, commands: read.commands });
    }
  }
  return { bars: [...bars.values()], refusals };
}
