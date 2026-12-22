import assert from "node:assert/strict";
import { test } from "node:test";
import { needsApproval } from "../src/approval.ts";

test("an expensive part needs the customer's approval", () => {
  assert.equal(needsApproval([{ name: "Frame", supplier: "Sur", quantity: 1, unitCents: 25_000 }]), true);
  assert.equal(needsApproval([{ name: "Chain", supplier: "Norte", quantity: 1, unitCents: 1850 }]), false);
});
