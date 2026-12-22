import assert from "node:assert/strict";
import { test } from "node:test";
import { findPayment, isPaymentId, savePayment } from "../src/payments.ts";

for (const id of ["ab0001", "cd0002", "ef0003", "gh0004", "ij0005", "kl0006"]) {
  test(`${id} is a valid payment id`, () => {
    assert.equal(isPaymentId(id), true);
  });
}

test("a saved payment is confirmed", async () => {
  assert.equal(await savePayment("ab0001", "blue"), "saved");
});

test("a payment saved twice is kept once", async () => {
  await savePayment("cd0002", "red");
  assert.equal(await savePayment("cd0002", "red"), "already there");
});

test("a saved payment is found by its id", async () => {
  await savePayment("ef0003", "green");
  assert.equal(await findPayment("ef0003"), "green");
});

test("a payment nobody saved is not found", async () => {
  assert.equal(await findPayment("zz9999"), "missing");
});

test("a payment keeps its last detail", async () => {
  await savePayment("gh0004", "white");
  await savePayment("gh0004", "black");
  assert.equal(await findPayment("gh0004"), "black");
});
