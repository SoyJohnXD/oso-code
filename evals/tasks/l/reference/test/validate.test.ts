import assert from "node:assert/strict";
import { test } from "node:test";
import { TaskError } from "../src/errors.ts";
import { parseTask } from "../src/validate.ts";

test("parseTask builds an open task with cents", () => {
  assert.deepEqual(parseTask({ id: "1", title: " Write docs ", priority: "high", cost: "3.50" }), {
    id: "1",
    title: "Write docs",
    status: "open",
    priority: "high",
    costCents: 350,
  });
});

test("parseTask rejects an empty title and an unknown priority", () => {
  assert.throws(() => parseTask({ id: "1", title: "  ", priority: "low", cost: "1" }), TaskError);
  assert.throws(() => parseTask({ id: "1", title: "x", priority: "urgent", cost: "1" }), TaskError);
});
