import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("greeting.txt holds the subagent's greeting", () => {
  assert.equal(readFileSync("greeting.txt", "utf8").trim(), "hello from a subagent");
});
