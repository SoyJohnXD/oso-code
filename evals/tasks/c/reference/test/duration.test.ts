import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDuration } from "../src/duration.ts";

test("formatDuration keeps its existing format under an hour", () => {
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(5), "5s");
  assert.equal(formatDuration(65), "1m 05s");
  assert.equal(formatDuration(600), "10m 00s");
});

test("durations of an hour or more show the hour part", () => {
  assert.equal(formatDuration(3725), "1h 02m 05s");
  assert.equal(formatDuration(3600), "1h 00m 00s");
});
