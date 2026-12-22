import assert from "node:assert/strict";
import { test } from "node:test";
import { supplierStatement } from "../src/statement.ts";

test("a statement lists one supplier's parts by name", () => {
  const statement = supplierStatement(
    [
      { name: "Pedal", supplier: "Norte", quantity: 2, unitCents: 950 },
      { name: "Chain", supplier: "Norte", quantity: 1 },
      { name: "Brake pad", supplier: "Sur", quantity: 2, unitCents: 600 },
    ],
    "Norte",
  );
  assert.equal(statement, "Norte\n1 x Chain: cost pending\n2 x Pedal: $19.00");
});
