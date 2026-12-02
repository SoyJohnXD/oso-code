import assert from "node:assert/strict";
import { test } from "node:test";
import { mean, sum } from "../src/stats.ts";

test("sum adds the values", () => {
  assert.equal(sum([1, 2, 3]), 6);
});

test("mean averages the values and is 0 for an empty list", () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([]), 0);
});

test("mean of finite values never overflows to Infinity", () => {
  assert.equal(mean([Number.MAX_VALUE, Number.MAX_VALUE]), Number.MAX_VALUE);
});
