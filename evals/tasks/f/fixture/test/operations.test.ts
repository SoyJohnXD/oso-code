import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATION_NAMES } from "../src/operations.ts";

test("the operation names are a list of strings", () => {
  assert.ok(OPERATION_NAMES.every((name) => typeof name === "string"));
});
