import { type CommandLineReading, placeNamed } from "./full-bar.ts";

export type PlannedChecks = Readonly<{ label: string; repository: string; highRisk: boolean; commands: readonly string[]; settled: boolean }>;

type WholeSuiteReading = Readonly<{
  fullBars: CommandLineReading["lines"];
  closeOnly: CommandLineReading;
  slices: readonly PlannedChecks[];
  markRequired: boolean;
}>;

/** Why the plan would run a whole-system command where it repeats work: a low-risk slice that is not the last one of its repository. */
export function wholeSuiteRefusals({ fullBars, closeOnly, slices, markRequired }: WholeSuiteReading): readonly string[] {
  const unmarked = markRequired ? fullBars.filter(({ repository }) => !closeOnly.lines.some((line) => line.repository === repository)) : [];
  const absent =
    closeOnly.refusals.length > 0
      ? []
      : unmarked.map(({ repository }) => `the plan has no Close-only line for ${placeNamed(repository)}; name there, in its own paragraph, the Full bar commands that test the whole system, or write none — <reason>`);
  const unknown = closeOnly.lines.flatMap(({ repository, commands }) => {
    const bar = fullBars.find((line) => line.repository === repository)?.commands ?? [];
    return commands.filter((command) => !bar.includes(command)).map((command) => `the Close-only line of ${placeNamed(repository)} names ${command}, which is not in its Full bar line`);
  });
  const repeated = closeOnly.lines.flatMap(({ repository, commands }) =>
    slices
      .filter((slice) => slice.repository === repository)
      .slice(0, -1)
      .filter(({ highRisk, settled }) => !highRisk && !settled)
      .flatMap((slice) =>
        slice.commands
          .filter((command) => commands.includes(command))
          .map((command) => `slice ${slice.label} runs ${command}, which tests the whole system; a low-risk slice before the last one runs the tests of what it touches`),
      ),
  );
  return [...closeOnly.refusals, ...absent, ...unknown, ...repeated];
}
