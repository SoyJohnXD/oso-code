import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "../src/errors.ts";
import { assertCents, formatCents, percentOfCents } from "../src/money.ts";

test("assertCents accepts whole cents and rejects the rest", () => {
  assert.equal(assertCents(250, { label: "price" }), 250);
  assert.throws(() => assertCents(2.5, { label: "price" }), (error: unknown) => error instanceof LedgerError && error.code === "INVALID_AMOUNT");
  assert.throws(() => assertCents(-1, { label: "price" }), LedgerError);
});

test("percentOfCents rounds half up to whole cents", () => {
  assert.equal(percentOfCents(1005, { percent: 15 }), 151);
  assert.equal(percentOfCents(1000, { percent: 10 }), 100);
  assert.equal(percentOfCents(999, { percent: 50 }), 500);
});

test("formatCents prints units and two-digit cents", () => {
  assert.equal(formatCents(1205), "12.05");
  assert.equal(formatCents(7), "0.07");
});
