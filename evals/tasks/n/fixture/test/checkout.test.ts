import assert from "node:assert/strict";
import { test } from "node:test";
import { checkout } from "../src/checkout/checkout.ts";

const CART = { lines: [{ sku: "mug", unitCents: 1250, quantity: 2, weightGrams: 400 }], shipTo: { country: "US", postalCode: "10001" } };

test("checkout charges the cart's total and returns the order", async () => {
  const charged: number[] = [];
  const order = await checkout(CART, {
    newOrderId: () => "o-1",
    payments: { charge: async (_id, amountCents) => (charged.push(amountCents), { chargeId: "ch_1", approved: true, amountCents }) },
  });
  assert.deepEqual(charged, [2500]);
  assert.equal(order.totalCents, 2500);
});
