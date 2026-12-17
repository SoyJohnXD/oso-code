import assert from "node:assert/strict";
import { test } from "node:test";
import open from "../src/reports/open.ts";
import type { Task } from "../src/types.ts";

const tasks: Task[] = [
  { id: "1", title: "Write docs", status: "open", priority: "low", costCents: 100 },
  { id: "2", title: "Ship v1", status: "done", priority: "high", costCents: 200 },
];

test("the open report lists open titles", () => {
  assert.equal(open.run(tasks), "Write docs");
});
