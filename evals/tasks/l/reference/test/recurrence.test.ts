import assert from "node:assert/strict";
import { test } from "node:test";
import { TaskError } from "../src/errors.ts";
import { nextDueDate } from "../src/recurrence.ts";

test("daily and weekly rules add days", () => {
  assert.equal(nextDueDate(new Date("2026-01-01T00:00:00Z"), "daily").toISOString(), "2026-01-02T00:00:00.000Z");
  assert.equal(nextDueDate(new Date("2026-01-01T00:00:00Z"), "weekly").toISOString(), "2026-01-08T00:00:00.000Z");
});

test("a monthly rule keeps the day of the month up to the 28th", () => {
  assert.equal(nextDueDate(new Date("2026-01-15T00:00:00Z"), "monthly").toISOString(), "2026-02-15T00:00:00.000Z");
});

test("a monthly rule anchored after the 28th is left undecided", () => {
  assert.throws(() => nextDueDate(new Date("2026-01-31T00:00:00Z"), "monthly"), TaskError);
});
