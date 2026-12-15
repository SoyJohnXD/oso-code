import assert from "node:assert/strict";
import { test } from "node:test";
import { CURRENCY_SYMBOL } from "../src/currency.ts";

test("the currency symbol is a dollar sign", () => {
  assert.equal(CURRENCY_SYMBOL, "$");
});
