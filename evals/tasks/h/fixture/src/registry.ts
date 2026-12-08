import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Command } from "./command.ts";

const COMMANDS_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), "commands");

export async function loadRegistry(): Promise<Map<string, Command>> {
  const registry = new Map<string, Command>();
  const files = readdirSync(COMMANDS_DIRECTORY).filter((name) => name.endsWith(".ts")).sort();
  for (const file of files) {
    const module = (await import(pathToFileURL(path.join(COMMANDS_DIRECTORY, file)).href)) as { default: Command };
    if (registry.has(module.default.id)) throw new Error(`duplicate command id ${module.default.id} in ${file}`);
    registry.set(module.default.id, module.default);
  }
  return registry;
}
