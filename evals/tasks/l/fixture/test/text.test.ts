import assert from "node:assert/strict";
import { test } from "node:test";
import { pluralize, slugify } from "../src/util/text.ts";

test("pluralize keeps one singular and pluralizes two", () => {
  assert.equal(pluralize(1, "task"), "1 task");
  assert.equal(pluralize(2, "task"), "2 tasks");
});

test("slugify joins words with dashes", () => {
  assert.equal(slugify(" Ship It "), "ship-it");
});
