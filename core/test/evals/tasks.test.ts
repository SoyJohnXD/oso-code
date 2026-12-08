import assert from "node:assert/strict";
import { test } from "node:test";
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
