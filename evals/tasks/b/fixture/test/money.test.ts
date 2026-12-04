import assert from "node:assert/strict";
import { test } from "node:test";
import { formatUsd } from "../src/money.ts";

test("formatUsd renders integer cents as dollars", () => {
  assert.equal(formatUsd(1999), "$19.99");
  assert.equal(formatUsd(5), "$0.05");
});
