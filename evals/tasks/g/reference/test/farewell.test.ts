import assert from "node:assert/strict";
import { test } from "node:test";
import { farewell } from "../src/farewell.ts";

test("farewell says goodbye to the capitalized name", () => {
  assert.equal(farewell("ada"), "Goodbye, Ada!");
});
