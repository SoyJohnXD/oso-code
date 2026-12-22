import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetOf } from "../src/budget.ts";

test("a budget adds every part at its quantity", () => {
  const budget = budgetOf([
    { name: "Chain", supplier: "Norte", quantity: 1, unitCents: 1850 },
    { name: "Brake pad", supplier: "Sur", quantity: 2, unitCents: 600 },
  ]);
  assert.deepEqual(budget, { partCount: 2, totalCents: 3050 });
});
