import assert from "node:assert/strict";
import { test } from "node:test";
import { titleCase } from "../src/title.ts";

test("titleCase capitalizes each word", () => {
  assert.equal(titleCase("hello wORLD"), "Hello World");
});

test("titleCase rejects a non-string", () => {
  assert.throws(() => titleCase(42 as unknown as string), TypeError);
});
