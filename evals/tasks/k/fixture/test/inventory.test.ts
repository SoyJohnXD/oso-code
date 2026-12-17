import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "../src/errors.ts";
import { addItem, createInventory, getItem, listItems } from "../src/inventory.ts";

test("an added item can be read back and is frozen", () => {
  const inventory = createInventory();
  const item = addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  assert.equal(getItem(inventory, { sku: "A1" }), item);
  assert.ok(Object.isFrozen(item));
});

test("a duplicate sku and a missing sku raise LedgerErrors", () => {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  assert.throws(() => addItem(inventory, { sku: "A1", name: "nut", priceCents: 50, quantity: 1 }), (error: unknown) => error instanceof LedgerError && error.code === "DUPLICATE_SKU");
  assert.throws(() => getItem(inventory, { sku: "ZZ" }), (error: unknown) => error instanceof LedgerError && error.code === "NOT_FOUND");
});

test("listItems is sorted by sku", () => {
  const inventory = createInventory();
  addItem(inventory, { sku: "B2", name: "nut", priceCents: 50, quantity: 1 });
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  assert.deepEqual(listItems(inventory).map((item) => item.sku), ["A1", "B2"]);
});
