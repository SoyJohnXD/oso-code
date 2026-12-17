import assert from "node:assert/strict";
import { test } from "node:test";
import { pluralize } from "../src/legacy.ts";

test("pluralize adds an s", () => {
  assert.equal(pluralize("cat"), "cats");
});

test("pluralize turns a trailing y into ies", { todo: true }, () => {
  assert.equal(pluralize("city"), "cities");
});
