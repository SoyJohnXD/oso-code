import assert from "node:assert/strict";
import { test } from "node:test";
import { add } from "../src/add.ts";

test("add(1, 2) is 3", () => {
  assert.equal(add(1, 2), 3);
});
