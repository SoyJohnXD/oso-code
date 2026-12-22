import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PLAN_ALWAYS_READS } from "../../scripts/plan-always-reads.mjs";
import { wordCountOf } from "../support/prose-sentences.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const sizeReportScript = path.join(repositoryRoot, "core", "scripts", "size-report.mjs");

test("the size report exits 0 and prints a row per area plus a total", () => {
  const run = spawnSync(process.execPath, [sizeReportScript], { cwd: repositoryRoot, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^core\/src\s+[1-9]\d*\s+[1-9]\d*\s+[1-9]\d*$/m);
  assert.match(run.stdout, /^core\/test\s+[1-9]\d*\s+[1-9]\d*\s+[1-9]\d*$/m);
  assert.match(run.stdout, /^total\s+[1-9]\d*\s+[1-9]\d*\s+[1-9]\d*$/m);
});

for (const [host, always] of Object.entries(PLAN_ALWAYS_READS)) {
  test(`the size report prints the words /plan always reads on ${host}`, () => {
    const words = always.reduce((sum, file) => sum + wordCountOf(readFileSync(path.join(repositoryRoot, file), "utf8")), 0);
    const run = spawnSync(process.execPath, [sizeReportScript], { cwd: repositoryRoot, encoding: "utf8" });
    assert.match(run.stdout, new RegExp(`^${host}\\s+${words}$`, "m"));
  });
}
