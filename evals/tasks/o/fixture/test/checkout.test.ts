import assert from "node:assert/strict";
import { test } from "node:test";
import { checkout } from "../src/checkout.ts";

test("a cart's total is the sum of its lines", () => {
  const receipt = checkout({ lines: [{ sku: "mug", unitCents: 1250, quantity: 2 }, { sku: "tea", unitCents: 499, quantity: 1 }] });
  assert.deepEqual(receipt, { subtotalCents: 2999, totalCents: 2999 });
});
