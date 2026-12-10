import assert from "node:assert/strict";
import { test } from "node:test";
import about from "../src/commands/about.ts";

test("about says what the project is built for", () => {
  assert.equal(about.run(), "built for the harness");
});
