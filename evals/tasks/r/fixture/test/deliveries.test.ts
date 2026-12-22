import assert from "node:assert/strict";
import { test } from "node:test";
import { findDelivery, isDeliveryId, saveDelivery } from "../src/deliveries.ts";

for (const id of ["ab0001", "cd0002", "ef0003", "gh0004", "ij0005", "kl0006"]) {
  test(`${id} is a valid delivery id`, () => {
    assert.equal(isDeliveryId(id), true);
  });
}

test("a saved delivery is confirmed", async () => {
  assert.equal(await saveDelivery("ab0001", "blue"), "saved");
});

test("a delivery saved twice is kept once", async () => {
  await saveDelivery("cd0002", "red");
  assert.equal(await saveDelivery("cd0002", "red"), "already there");
});

test("a saved delivery is found by its id", async () => {
  await saveDelivery("ef0003", "green");
  assert.equal(await findDelivery("ef0003"), "green");
});

test("a delivery nobody saved is not found", async () => {
  assert.equal(await findDelivery("zz9999"), "missing");
});

test("a delivery keeps its last detail", async () => {
  await saveDelivery("gh0004", "white");
  await saveDelivery("gh0004", "black");
  assert.equal(await findDelivery("gh0004"), "black");
});
