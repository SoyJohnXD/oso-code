import assert from "node:assert/strict";
import { test } from "node:test";
import { csvOf } from "../src/csv.ts";

test("the export writes a header and one row per part", () => {
  const csv = csvOf([
    { name: "Chain", supplier: "Norte", quantity: 1, unitCents: 1850 },
    { name: "Rear wheel", supplier: "Sur", quantity: 1 },
  ]);
  assert.equal(csv, "part,supplier,quantity,unit cost\nChain,Norte,1,$18.50\nRear wheel,Sur,1,pending");
});
