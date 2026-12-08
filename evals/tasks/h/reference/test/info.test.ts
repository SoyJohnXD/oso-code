import assert from "node:assert/strict";
import { test } from "node:test";
import info from "../src/commands/info.ts";

test("info reports the version", () => {
  assert.equal(info.id, "info");
  assert.equal(info.run(), "oso 1.0");
});
