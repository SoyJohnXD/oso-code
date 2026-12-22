import assert from "node:assert/strict";
import { test } from "node:test";
import { partsByCost } from "../src/order-sheet.ts";

test("the order sheet starts with the most expensive part", () => {
  const chain = { name: "Chain", supplier: "Norte", quantity: 1, unitCents: 1850 };
  const frame = { name: "Frame", supplier: "Sur", quantity: 1, unitCents: 25_000 };
  assert.deepEqual(partsByCost([chain, frame]), [frame, chain]);
});
