import assert from "node:assert/strict";
import { test } from "node:test";
import { EVAL_TASKS, gradeTask } from "./task-harness.ts";

for (const task of EVAL_TASKS) {
  test(`task ${task}: its check is red on the fixture and green once the reference lands`, () => {
    const grading = gradeTask(task);
    assert.notEqual(grading.onFixture.status, 0, grading.onFixture.output);
    assert.equal(grading.onReference.status, 0, grading.onReference.output);
  });
}
