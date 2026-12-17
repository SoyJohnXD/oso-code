import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "../src/errors.ts";
import { addItem, createInventory } from "../src/inventory.ts";
import { stockValue } from "../src/valuation.ts";

function stocked() {
  const inventory = createInventory();
  addItem(inventory, { sku: "A1", name: "bolt", priceCents: 125, quantity: 10 });
  addItem(inventory, { sku: "B2", name: "nut", priceCents: 50, quantity: 3 });
  return inventory;
}

test("stockValue totals every item in cents", () => {
  assert.equal(stockValue(stocked()), 1400);
});

test("stockValue can be limited to some skus and rejects unknown ones", () => {
  assert.equal(stockValue(stocked(), { skus: ["B2"] }), 150);
  assert.throws(() => stockValue(stocked(), { skus: ["ZZ"] }), (error: unknown) => error instanceof LedgerError && error.code === "NOT_FOUND");
});
