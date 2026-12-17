import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Report } from "../types.ts";

const REPORTS_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

export async function loadReports(): Promise<Map<string, Report>> {
  const reports = new Map<string, Report>();
  const files = readdirSync(REPORTS_DIRECTORY)
    .filter((name) => name.endsWith(".ts") && name !== "registry.ts")
    .sort();
  for (const file of files) {
    const module = (await import(pathToFileURL(path.join(REPORTS_DIRECTORY, file)).href)) as { default: Report };
    if (reports.has(module.default.name)) throw new Error(`duplicate report name ${module.default.name} in ${file}`);
    reports.set(module.default.name, module.default);
  }
  return reports;
}
