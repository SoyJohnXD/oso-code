import assert from "node:assert/strict";
import { test } from "node:test";
import { SLUG_SEPARATOR, slugify } from "../src/slug.ts";

test("slugify lowercases, collapses runs and trims", () => {
  assert.equal(slugify("  Hello,  World! "), "hello-world");
  assert.equal(SLUG_SEPARATOR, "-");
});

test("slugify rejects a non-string", () => {
  assert.throws(() => slugify(42 as unknown as string), TypeError);
});
