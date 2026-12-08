import assert from "node:assert/strict";
import { test } from "node:test";
import { mul } from "../src/mul.ts";

test("mul(2, 3) is 6", () => {
  assert.equal(mul(2, 3), 6);
});
