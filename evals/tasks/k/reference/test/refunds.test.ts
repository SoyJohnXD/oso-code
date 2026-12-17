import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, createInventory, getItem } from "../src/inventory.ts";
import { placeOrder } from "../src/orders.ts";
import { refundOrder } from "../src/refunds.ts";

test("refundOrder puts the stock back and refunds the order total", () => {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  const order = placeOrder(inventory, { id: "o1", lines: [{ sku: "A1", quantity: 4 }] });
  const refund = refundOrder(inventory, { order });
  assert.deepEqual(refund, { orderId: "o1", refundCents: 500 });
  assert.ok(Object.isFrozen(refund));
  assert.equal(getItem(inventory, { sku: "A1" }).quantity, 10);
});
