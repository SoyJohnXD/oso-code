import assert from "node:assert/strict";
import { test } from "node:test";
import { sub } from "../src/sub.ts";

test("sub(3, 2) is 1", () => {
  assert.equal(sub(3, 2), 1);
});
