import assert from "node:assert/strict";
import { test } from "node:test";
import { findCustomer, isCustomerId, saveCustomer } from "../src/customers.ts";

for (const id of ["ab0001", "cd0002", "ef0003", "gh0004", "ij0005", "kl0006"]) {
  test(`${id} is a valid customer id`, () => {
    assert.equal(isCustomerId(id), true);
  });
}

test("a saved customer is confirmed", async () => {
  assert.equal(await saveCustomer("ab0001", "blue"), "saved");
});

test("a customer saved twice is kept once", async () => {
  await saveCustomer("cd0002", "red");
  assert.equal(await saveCustomer("cd0002", "red"), "already there");
});

test("a saved customer is found by its id", async () => {
  await saveCustomer("ef0003", "green");
  assert.equal(await findCustomer("ef0003"), "green");
});

test("a customer nobody saved is not found", async () => {
  assert.equal(await findCustomer("zz9999"), "missing");
});

test("a customer keeps its last detail", async () => {
  await saveCustomer("gh0004", "white");
  await saveCustomer("gh0004", "black");
  assert.equal(await findCustomer("gh0004"), "black");
});
