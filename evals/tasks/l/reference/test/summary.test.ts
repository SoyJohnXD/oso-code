import assert from "node:assert/strict";
import { test } from "node:test";
import { summarize } from "../src/summary.ts";
import type { Task } from "../src/types.ts";

test("summarize counts both statuses and prices the open ones", () => {
  const tasks: Task[] = [
    { id: "1", title: "a", status: "open", priority: "low", costCents: 1000 },
    { id: "2", title: "b", status: "open", priority: "low", costCents: 550 },
    { id: "3", title: "c", status: "done", priority: "low", costCents: 77 },
  ];
  assert.equal(summarize(tasks), "open: 2, done: 1, remaining: 15.50");
});
