import assert from "node:assert/strict";
import { test } from "node:test";
import { calculate } from "../src/calc.ts";
import { OPERATION_NAMES } from "../src/operations.ts";

test("calculate applies each named operation", () => {
  assert.equal(calculate("add", 1, 2), 3);
  assert.equal(calculate("sub", 3, 2), 1);
  assert.equal(calculate("mul", 2, 3), 6);
  assert.equal(calculate("div", 6, 2), 3);
});

test("calculate rejects an unknown operation", () => {
  assert.throws(() => calculate("pow", 1, 2), RangeError);
});

test("every listed operation name is one calculate applies", () => {
  for (const name of OPERATION_NAMES) assert.equal(typeof calculate(name, 4, 2), "number");
});
