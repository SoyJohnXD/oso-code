import { readTrackedText, trackedRepositoryFiles } from "./tracked-files.ts";

export const skillSources = (): string[] =>
  trackedRepositoryFiles().filter((file) => file.startsWith("plugin/skills/") && file.endsWith(".md") && !file.endsWith("/references/opencode.md"));

export const textOf = (file: string): string => readTrackedText(file).text;
