import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "../src/errors.ts";
import { addItem, createInventory, getItem } from "../src/inventory.ts";
import { placeOrder } from "../src/orders.ts";

function stocked() {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  addItem(inventory, { sku: "B2", name: "nut", priceCents: 50, quantity: 3 });
  return inventory;
}

test("placeOrder prices the lines, totals them and takes the stock", () => {
  const inventory = stocked();
  const order = placeOrder(inventory, { id: "o1", lines: [{ sku: "A1", quantity: 4 }, { sku: "B2", quantity: 1 }] });
  assert.equal(order.subtotalCents, 550);
  assert.equal(order.totalCents, 550);
  assert.equal(order.discountCents, 0);
  assert.ok(Object.isFrozen(order));
  assert.equal(getItem(inventory, { sku: "A1" }).quantity, 6);
});

test("placeOrder is all or nothing", () => {
  const inventory = stocked();
  assert.throws(() => placeOrder(inventory, { id: "o2", lines: [{ sku: "A1", quantity: 2 }, { sku: "B2", quantity: 9 }] }), (error: unknown) => error instanceof LedgerError && error.code === "INSUFFICIENT_STOCK");
  assert.equal(getItem(inventory, { sku: "A1" }).quantity, 10);
});

test("placeOrder rejects unknown skus and bad quantities", () => {
  const inventory = stocked();
  assert.throws(() => placeOrder(inventory, { id: "o3", lines: [{ sku: "ZZ", quantity: 1 }] }), (error: unknown) => error instanceof LedgerError && error.code === "NOT_FOUND");
  assert.throws(() => placeOrder(inventory, { id: "o4", lines: [{ sku: "A1", quantity: 0 }] }), (error: unknown) => error instanceof LedgerError && error.code === "INVALID_QUANTITY");
});
