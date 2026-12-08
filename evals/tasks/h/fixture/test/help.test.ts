import assert from "node:assert/strict";
import { test } from "node:test";
import help from "../src/commands/help.ts";

test("help lists the commands", () => {
  assert.equal(help.run(), "list of commands");
});
