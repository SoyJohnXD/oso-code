import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "../src/errors.ts";
import { addItem, createInventory, getItem } from "../src/inventory.ts";
import { adjustStock } from "../src/stock.ts";

test("adjustStock moves the quantity and returns the updated frozen item", () => {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  const updated = adjustStock(inventory, { sku: "A1", delta: -4 });
  assert.equal(updated.quantity, 6);
  assert.ok(Object.isFrozen(updated));
  assert.equal(getItem(inventory, { sku: "A1" }).quantity, 6);
});

test("adjustStock refuses to go below zero", () => {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 2 });
  assert.throws(() => adjustStock(inventory, { sku: "A1", delta: -3 }), (error: unknown) => error instanceof LedgerError && error.code === "INSUFFICIENT_STOCK");
  assert.equal(getItem(inventory, { sku: "A1" }).quantity, 2);
});
