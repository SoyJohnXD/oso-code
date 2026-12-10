import assert from "node:assert/strict";
import { test } from "node:test";
import { salute } from "../src/salute.ts";

test("salute greets then bids farewell to the capitalized name", () => {
  assert.equal(salute("ada"), "Hello, Ada! Goodbye, Ada!");
});
