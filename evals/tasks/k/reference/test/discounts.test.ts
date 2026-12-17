import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDiscount } from "../src/discounts.ts";
import { LedgerError } from "../src/errors.ts";
import { addItem, createInventory } from "../src/inventory.ts";
import { placeOrder } from "../src/orders.ts";

function order() {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 335, quantity: 10 });
  return placeOrder(inventory, { id: "o1", lines: [{ sku: "A1", quantity: 3 }] });
}

test("applyDiscount takes a whole-percent discount in whole cents", () => {
  const discounted = applyDiscount(order(), { percent: 15 });
  assert.equal(discounted.subtotalCents, 1005);
  assert.equal(discounted.discountCents, 151);
  assert.equal(discounted.totalCents, 854);
  assert.ok(Object.isFrozen(discounted));
});

test("applyDiscount leaves its input alone and rejects bad percents", () => {
  const original = order();
  applyDiscount(original, { percent: 10 });
  assert.equal(original.totalCents, 1005);
  assert.throws(() => applyDiscount(original, { percent: 12.5 }), (error: unknown) => error instanceof LedgerError && error.code === "INVALID_AMOUNT");
  assert.throws(() => applyDiscount(original, { percent: 101 }), LedgerError);
});
