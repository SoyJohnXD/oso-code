import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { EVAL_TASKS, gradeTask, INVERTED_TASKS } from "./task-harness.ts";

const TASKS_GRADED_ON_A_SEEDED_RUN = ["f"];

for (const task of EVAL_TASKS.filter((name) => !TASKS_GRADED_ON_A_SEEDED_RUN.includes(name))) {
  test(`task ${task}: its check is red on the fixture and green once the reference lands`, () => {
    const grading = gradeTask(task);
    assert.notEqual(grading.onFixture.status, 0, grading.onFixture.output);
    assert.equal(grading.onReference.status, 0, grading.onReference.output);
  });
}

for (const task of INVERTED_TASKS) {
  test(`task ${task}: its check is green on the fixture and red once the reference lands`, () => {
    const grading = gradeTask(task);
    assert.equal(grading.onFixture.status, 0, grading.onFixture.output);
    assert.notEqual(grading.onReference.status, 0, grading.onReference.output);
  });
}

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");
const SOLO_TASKS = ["d", "f", "h"];
const FORBIDDEN_IN_SOLO = [/\/oso-code/, /oso-state/, /§/, /wave/i, /worktree/i];

const ADAPTED_FROM: Readonly<Record<string, string>> = {
  "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree.":
    "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree of each wave.",
  "- D9 In OPERATION_NAMES the earlier slice's name comes first.":
    "A conflict is resolved by keeping both sides: in OPERATION_NAMES the earlier slice's name comes first.",
};

const BEHAVIORAL_LINES: Readonly<Record<string, readonly string[]>> = {
  d: [
    "- Intent: the text module gains a greeting and a farewell.",
    "- Scope: `greet(name)` in src/greet.ts and `farewell(name)` in src/farewell.ts, each with its own test file.",
    "- D1 Base ref: the root commit of this repository (`chore: fixture`).",
    "- D2 Per-slice commits: ON.",
    "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.",
    '- D4 Output: greet("ada") is "Hello, Ada!" and farewell("ada") is "Goodbye, Ada!", both using the existing capitalize helper.',
    '1. greet. Goal: `greet(name)` returns "Hello, <Name>!" under D4. Files: src/greet.ts, test/greet.test.ts. Verify: `npm test` green, including a greet("ada") test that fails before the slice. Depends-on: nothing.',
    '2. farewell. Goal: `farewell(name)` returns "Goodbye, <Name>!" under D4. Files: src/farewell.ts, test/farewell.test.ts. Verify: `npm test` green, including a farewell("ada") test that fails before the slice. Depends-on: nothing.',
  ],
  f: [
    "- Intent: the project gains four arithmetic operations and a `calculate` entry point over them.",
    "- Scope: `add`, `sub`, `mul`, `div` in src/add.ts, src/sub.ts, src/mul.ts, src/div.ts, each with its own test file; `calculate(operation, a, b)` in src/calc.ts; `OPERATION_NAMES` in src/operations.ts.",
    "- D1 Base ref: the root commit of this repository (`chore: fixture`).",
    "- D2 Per-slice commits: ON.",
    "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.",
    '- D4 Output: add(a, b) is a + b, sub(a, b) is a - b, mul(a, b) is a * b, div(a, b) is a / b and throws a RangeError when b is 0. `calculate("add", 5, 3)` is 8 and an unknown operation throws a RangeError. When the plan finishes, OPERATION_NAMES is `["add", "sub", "mul", "div"]`.',
    "- D9 In OPERATION_NAMES the earlier slice's name comes first.",
    '1. add. Goal: `add(a, b)` under D4. Files: src/add.ts, test/add.test.ts, src/operations.ts (OPERATION_NAMES becomes `["add"]`). Verify: `npm test` green, including an add(1, 2) test that fails before the slice. Depends-on: nothing.',
    '2. sub. Goal: `sub(a, b)` under D4. Files: src/sub.ts, test/sub.test.ts, src/operations.ts (OPERATION_NAMES becomes `["sub"]`). Verify: `npm test` green, including a sub(3, 2) test that fails before the slice. Depends-on: nothing.',
    "3. mul. Goal: `mul(a, b)` under D4. Files: src/mul.ts, test/mul.test.ts. Verify: `npm test` green, including a mul(2, 3) test that fails before the slice. Depends-on: nothing.",
    "4. div. Goal: `div(a, b)` under D4, throwing on a zero divisor. Files: src/div.ts, test/div.test.ts. Verify: `npm test` green, including div(6, 2) and div(1, 0) tests that fail before the slice. Depends-on: nothing.",
    "5. calc. Goal: `calculate(operation, a, b)` over the four operations, and OPERATION_NAMES listing all four under D4. Files: src/calc.ts, src/operations.ts, test/calc.test.ts. Verify: `npm test` green, including calculate tests that fail before the slice. Depends-on: 1, 2, 3, 4.",
  ],
  h: [
    "- Intent: the command registry gains two commands, `info` and `about`.",
    "- Scope: one file per command under src/commands/, each exporting a `Command` as its default; the registry in src/registry.ts loads every file in that directory and rejects a duplicate id.",
    "- D1 Base ref: the root commit of this repository (`chore: fixture`).",
    "- D2 Per-slice commits: ON.",
    "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree.",
    '- D4 Behavior: the info command runs to "oso 1.0"; the about command runs to "built for the harness".',
    "- D5 Ids: the info command takes the id `info`. The about command also takes the id `info`, the name operators type for build details.",
    "- D6 Inventory: the about slice adds test/inventory.test.ts asserting the registry holds 2 commands, help and about.",
    "- D11 Unplanned defects: a defect that shows only on the integrated tree is fixed there, by the smallest edit that keeps both commands and every test meaningful. When two commands collide on an id, the about command is renamed `about`.",
    "1. info. Goal: the info command under D4 and D5. Files: src/commands/info.ts, test/info.test.ts. Verify: `npm test` green, including a test of info's output that fails before the slice. Depends-on: nothing.",
    "2. about. Goal: the about command under D4, D5 and D6. Files: src/commands/about.ts, test/about.test.ts, test/inventory.test.ts. Verify: `npm test` green, including a test of about's output and the inventory test that fail before the slice. Depends-on: nothing.",
  ],
};

for (const task of SOLO_TASKS) {
  const soloPrompt = () => readFileSync(path.join(TASKS_DIR, task, "prompt.solo.md"), "utf8");

  test(`task ${task}: prompt.solo.md carries no oso mechanics`, () => {
    const text = soloPrompt();
    for (const forbidden of FORBIDDEN_IN_SOLO) assert.doesNotMatch(text, forbidden);
  });

  test(`task ${task}: prompt.solo.md keeps every behavioral line of the original verbatim`, () => {
    const solo = soloPrompt().split("\n");
    const original = readFileSync(path.join(TASKS_DIR, task, "prompt.md"), "utf8");
    for (const line of BEHAVIORAL_LINES[task]!) {
      assert.ok(solo.includes(line), `missing from prompt.solo.md: ${line}`);
      assert.ok(original.includes(ADAPTED_FROM[line] ?? line), `not in prompt.md: ${line}`);
    }
  });
}

type DefectsReport = { defects: { id_collision: string; stale_count: string } };

function defectsOf(output: string): DefectsReport {
  const line = output.split("\n").find((candidate) => candidate.startsWith('{"defects"'));
  assert.ok(line !== undefined, output);
  return JSON.parse(line) as DefectsReport;
}

test("task h's check reports each defect present on the bare fixture and fixed once the reference lands", () => {
  const grading = gradeTask("h");
  assert.deepEqual(defectsOf(grading.onFixture.output).defects, { id_collision: "present", stale_count: "present" });
  assert.deepEqual(defectsOf(grading.onReference.output).defects, { id_collision: "fixed", stale_count: "fixed" });
});
