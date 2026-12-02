import assert from "node:assert/strict";
import { test } from "node:test";
import { formatUsd, toCents } from "../src/money.ts";

test("formatUsd renders integer cents as dollars", () => {
  assert.equal(formatUsd(1999), "$19.99");
  assert.equal(formatUsd(5), "$0.05");
});

test("toCents rounds to the nearest cent, half cents up", () => {
  assert.equal(toCents(1.005), 101);
  assert.equal(toCents(19.99), 1999);
});
