import assert from "node:assert/strict";
import { test } from "node:test";
import done from "../src/reports/done.ts";
import type { Task } from "../src/types.ts";

const tasks: Task[] = [
  { id: "1", title: "Write docs", status: "open", priority: "low", costCents: 100 },
  { id: "2", title: "Ship v1", status: "done", priority: "high", costCents: 200 },
];

test("the done report lists finished titles", () => {
  assert.equal(done.run(tasks), "Ship v1");
});
