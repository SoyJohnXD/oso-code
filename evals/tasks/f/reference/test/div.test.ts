import assert from "node:assert/strict";
import { test } from "node:test";
import { div } from "../src/div.ts";

test("div(6, 2) is 3", () => {
  assert.equal(div(6, 2), 3);
});

test("div by zero throws a RangeError", () => {
  assert.throws(() => div(1, 0), RangeError);
});
