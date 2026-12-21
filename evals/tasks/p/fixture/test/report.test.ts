import assert from "node:assert/strict";
import { test } from "node:test";
import { reportCsv } from "../src/report.ts";

test("the report has one row per branch", () => {
  const csv = reportCsv([{ id: "b-01", name: "Centro" }], "2026-01-31", () => [{ pesos: 5000, refund: false }]);
  assert.equal(csv, "branch,total\nCentro,5000");
});
