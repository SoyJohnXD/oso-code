import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { posixRepositoryPath } from "../support/repository-paths.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");
const BARE_NPM_SPAWN = /\b(?:spawn|spawnSync|execFile|execFileSync)\(\s*["'](?:npm|npx)["']/;

function checkFiles(): string[] {
  return readdirSync(TASKS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((task) => {
      const checksDir = path.join(TASKS_DIR, task.name, "checks");
      return readdirSync(checksDir).filter((file) => file.endsWith(".ts")).map((file) => path.join(checksDir, file));
    });
}

test("no task check spawns npm or npx as a bare executable, which Windows only ships as a .cmd shim", () => {
  const offenders = checkFiles().filter((file) => BARE_NPM_SPAWN.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders.map((file) => posixRepositoryPath(file)), []);
});
