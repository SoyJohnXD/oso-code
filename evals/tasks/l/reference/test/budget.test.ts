import assert from "node:assert/strict";
import { test } from "node:test";
import { remainingCents, withinBudget } from "../src/budget.ts";
import { TaskError } from "../src/errors.ts";
import type { Task } from "../src/types.ts";

const tasks: Task[] = [
  { id: "1", title: "a", status: "open", priority: "low", costCents: 150 },
  { id: "2", title: "b", status: "open", priority: "low", costCents: 250 },
  { id: "3", title: "c", status: "done", priority: "low", costCents: 999 },
];

test("remainingCents sums open tasks only", () => {
  assert.equal(remainingCents(tasks), 400);
});

test("withinBudget compares against the limit", () => {
  assert.equal(withinBudget(tasks, 400), true);
  assert.equal(withinBudget(tasks, 399), false);
});

test("withinBudget rejects a negative limit", () => {
  assert.throws(() => withinBudget(tasks, -1), TaskError);
});
