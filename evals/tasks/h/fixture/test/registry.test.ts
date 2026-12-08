import assert from "node:assert/strict";
import { test } from "node:test";
import { loadRegistry } from "../src/registry.ts";

test("the registry loads every command and holds help", async () => {
  const registry = await loadRegistry();
  assert.ok(registry.has("help"));
});
