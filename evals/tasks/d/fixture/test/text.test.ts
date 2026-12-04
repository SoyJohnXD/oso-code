import assert from "node:assert/strict";
import { test } from "node:test";
import { capitalize } from "../src/text.ts";

test("capitalize upper-cases the first letter", () => {
  assert.equal(capitalize("ada"), "Ada");
});
