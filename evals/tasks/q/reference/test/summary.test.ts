import assert from "node:assert/strict";
import { test } from "node:test";
import { summaryOf } from "../src/summary.ts";

test("a summary shows the count, the average and the total", () => {
  const summary = summaryOf([
    { name: "Chain", supplier: "Norte", quantity: 1, unitCents: 1850 },
    { name: "Pedal", supplier: "Norte", quantity: 1, unitCents: 950 },
  ]);
  assert.equal(summary, "Parts: 2\nAverage per part: $14.00\nTotal: $28.00");
});
