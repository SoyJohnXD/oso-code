import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDuration } from "../src/duration.ts";

test("formatDuration keeps its existing format under an hour", () => {
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(5), "5s");
  assert.equal(formatDuration(65), "1m 05s");
  assert.equal(formatDuration(600), "10m 00s");
});
