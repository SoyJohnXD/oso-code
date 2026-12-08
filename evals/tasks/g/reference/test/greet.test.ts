import assert from "node:assert/strict";
import { test } from "node:test";
import { greet } from "../src/greet.ts";

test("greet says hello to the capitalized name", () => {
  assert.equal(greet("ada"), "Hello, Ada!");
});
