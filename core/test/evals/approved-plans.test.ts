import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readScopeSpec } from "../../../evals/lib/scope.ts";
import { approvedSliceText, sliceFieldOf, sliceTextsOf } from "../../../core/src/state/plan.ts";
import { approvedVerifyOf } from "../../../core/src/verdict/green-receipt.ts";
import { plannedFilesOf } from "../../../core/src/verdict/scope.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");
const APPROVED_PLAN_HEADING = /^## oso\/[^/]+\/plan \(approved\)$/;
const WAVE_WORDING = /\bwaves?\b|\bwidths?\b|worktree|oso-state integrate|WAVE START|SEQUENTIAL|initialize/i;
const SOLO_UNIT = /^(\d+)\. [^.]+\. Goal: (.+?) Files: (.+?)\. Verify: `npm test` green, including (.+?)\. Depends-on: (.+?)\.(?: Risk: low\.)?$/;

const EXPECTED_SLICES: Readonly<Record<string, readonly string[]>> = {
  a: ["S1"],
  b: ["S1"],
  c: ["S1"],
  i: ["S1", "S2"],
  j: ["S1", "S2"],
  k: ["S5", "S6", "S7", "S8"],
  l: ["S1", "S2", "S3", "S4", "S5", "S6", "S7"],
};

const promptOf = (task: string, file = "prompt.md"): string => readFileSync(path.join(TASKS_DIR, task, file), "utf8");

function approvedPlanOf(prompt: string): string | undefined {
  const lines = prompt.split("\n");
  const start = lines.findIndex((line) => APPROVED_PLAN_HEADING.test(line));
  if (start === -1) return undefined;
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

function fieldLine(sliceText: string, name: string): string | undefined {
  return sliceText.split("\n").find((line) => line.trimStart().startsWith(`${name}:`))?.trim().slice(name.length + 1).trim();
}

test("every task whose prompt carries an approved plan is one whose slices are pinned here", () => {
  const carrying = readdirSync(TASKS_DIR).filter((task) => existsSync(path.join(TASKS_DIR, task, "prompt.md")) && approvedPlanOf(promptOf(task)) !== undefined);
  assert.deepEqual(carrying.sort(), Object.keys(EXPECTED_SLICES).sort());
});

for (const [task, labels] of Object.entries(EXPECTED_SLICES)) {
  test(`task ${task}: its approved plan parses to ${labels.length} slice(s), each with backticked files and a runnable Verify`, () => {
    const plan = approvedPlanOf(promptOf(task));
    assert.ok(plan !== undefined);
    assert.equal(sliceTextsOf(plan).length, labels.length);
    for (const label of labels) {
      const slice = approvedSliceText(plan, label);
      assert.ok(slice !== undefined, `no slice ${label}`);
      assert.deepEqual(approvedVerifyOf(slice), { kind: "commands", commands: ["npm test"] }, label);
      assert.ok(plannedFilesOf(slice).length > 0, `${label} plans no file`);
      assert.match(fieldLine(slice, "Risk") ?? "", /^(low|high)\.$/, label);
    }
    const scope = readScopeSpec(path.join(TASKS_DIR, task));
    if (scope !== null) assert.deepEqual([...plannedFilesOf(plan)].sort(), [...scope.planned].sort());
  });

  test(`task ${task}: prompt.md carries no wave execution wording`, () => {
    assert.doesNotMatch(promptOf(task), WAVE_WORDING);
    assert.match(promptOf(task), /Resume into thin execution at §7 with slice S\d+/);
  });

  if (!existsSync(path.join(TASKS_DIR, task, "prompt.solo.md"))) continue;

  test(`task ${task}: each approved slice keeps the goal, files, failing check and dependencies of its solo unit`, () => {
    const plan = approvedPlanOf(promptOf(task))!;
    const units = promptOf(task, "prompt.solo.md")
      .split("\n")
      .flatMap((line) => {
        const unit = SOLO_UNIT.exec(line);
        return unit === null ? [] : [unit];
      });
    assert.equal(units.length, labels.length);
    for (const [, number, goal, files, failingCheck, dependsOn] of units) {
      const slice = approvedSliceText(plan, `S${number}`);
      assert.ok(slice !== undefined, `no slice S${number}`);
      assert.equal(fieldLine(slice, "Goal"), goal, `S${number} goal`);
      assert.deepEqual(plannedFilesOf(slice), files!.split(", "), `S${number} files`);
      assert.equal(sliceFieldOf(slice, "Verify"), `\`npm test\`; failing-check: ${failingCheck}.`, `S${number} verify`);
      const dependencies = dependsOn === "nothing" ? "nothing" : dependsOn!.split(", ").map((unit) => `S${unit}`).join(", ");
      assert.equal(fieldLine(slice, "Depends-on"), `${dependencies}.`, `S${number} depends-on`);
    }
  });
}
