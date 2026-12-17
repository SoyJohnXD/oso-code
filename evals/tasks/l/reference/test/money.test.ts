import assert from "node:assert/strict";
import { test } from "node:test";
import { TaskError } from "../src/errors.ts";
import { formatCents, toCents } from "../src/money.ts";

test("toCents reads whole and fractional amounts", () => {
  assert.equal(toCents("12.34"), 1234);
  assert.equal(toCents("12.5"), 1250);
  assert.equal(toCents("7"), 700);
});

test("toCents rejects text that is not an amount", () => {
  assert.throws(() => toCents("abc"), TaskError);
});

test("formatCents writes two decimals", () => {
  assert.equal(formatCents(1234), "12.34");
  assert.equal(formatCents(5), "0.05");
});

test("formatCents rejects a fractional cent count", () => {
  assert.throws(() => formatCents(1.5), TaskError);
});
