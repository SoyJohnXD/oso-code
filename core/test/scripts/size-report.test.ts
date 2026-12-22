import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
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

const PLAN_SKILLS = { "Claude Code": ["plugin/skills/plan", "claude"], OpenCode: ["opencode/skills/oso-plan", "opencode"] } as const;

for (const [host, [skill, name]] of Object.entries(PLAN_SKILLS)) {
  test(`the size report prints the words /plan always reads on ${host}`, () => {
    const shared = "plugin/skills/_shared";
    const always = [`${skill}/SKILL.md`, `${skill}/references/${name}.md`, `${shared}/references/${name}.md`, `${shared}/reporting.md`, `${shared}/rubric.md`];
    const words = always.reduce((sum, file) => sum + wordCountOf(readFileSync(path.join(repositoryRoot, file), "utf8")), 0);
    const run = spawnSync(process.execPath, [sizeReportScript], { cwd: repositoryRoot, encoding: "utf8" });
    assert.match(run.stdout, new RegExp(`^${host}\\s+${words}$`, "m"));
  });
}
