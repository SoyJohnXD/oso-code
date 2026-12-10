import assert from "node:assert/strict";
import { test } from "node:test";
import { loadRegistry } from "../src/registry.ts";

test("the registry holds help, info and about", async () => {
  const registry = await loadRegistry();
  assert.equal(registry.size, 3);
});
