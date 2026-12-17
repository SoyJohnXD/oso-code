import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function git(directory: string, ...argv: string[]): string {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  assert.equal(run.status, 0, `git ${argv.join(" ")} in ${directory}: ${run.stderr}`);
  return run.stdout.trimEnd();
}

export function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), content);
  }
}
