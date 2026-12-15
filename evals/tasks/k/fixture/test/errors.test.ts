import assert from "node:assert/strict";
import { test } from "node:test";
import { ERROR_CODES, LedgerError } from "../src/errors.ts";

test("a LedgerError carries its code and message", () => {
  const error = new LedgerError({ code: "NOT_FOUND", message: "missing" });
  assert.ok(error instanceof Error);
  assert.equal(error.code, "NOT_FOUND");
  assert.equal(error.message, "missing");
  assert.ok(ERROR_CODES.includes(error.code));
});
