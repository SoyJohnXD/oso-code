import assert from "node:assert/strict";
import { test } from "node:test";
import { loadReports } from "../src/reports/registry.ts";

test("the registry loads every report and holds all", async () => {
  const reports = await loadReports();
  assert.ok(reports.has("all"));
});
