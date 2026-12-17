import assert from "node:assert/strict";
import { test } from "node:test";

test("the module exposes the v2 default definition and nothing else", async () => {
  const moduleNamespace: Record<string, unknown> = await import("../oso-code.ts");
  assert.deepEqual(Object.keys(moduleNamespace), ["default"]);
});
