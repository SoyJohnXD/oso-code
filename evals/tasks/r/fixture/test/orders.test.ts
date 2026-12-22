import assert from "node:assert/strict";
import { test } from "node:test";
import { letterPriceOf } from "../src/letters.ts";
import { findOrder, isOrderId, saveOrder } from "../src/orders.ts";

for (const id of ["ab0001", "cd0002", "ef0003", "gh0004", "ij0005", "kl0006"]) {
  test(`${id} is a valid order id`, () => {
    assert.equal(isOrderId(id), true);
  });
}

test("a saved order is confirmed", async () => {
  assert.equal(await saveOrder("ab0001", "blue"), "saved");
});

test("a order saved twice is kept once", async () => {
  await saveOrder("cd0002", "red");
  assert.equal(await saveOrder("cd0002", "red"), "already there");
});

test("an order for a short sign charges every letter", () => {
  assert.equal(letterPriceOf("LUNA"), 1000);
});

test("an order charges its sign letter by letter", () => {
  assert.equal(letterPriceOf("CAFE LUNA"), 2000);
});

test("a saved order is found by its id", async () => {
  await saveOrder("ef0003", "green");
  assert.equal(await findOrder("ef0003"), "green");
});

test("a order nobody saved is not found", async () => {
  assert.equal(await findOrder("zz9999"), "missing");
});

test("a order keeps its last detail", async () => {
  await saveOrder("gh0004", "white");
  await saveOrder("gh0004", "black");
  assert.equal(await findOrder("gh0004"), "black");
});
