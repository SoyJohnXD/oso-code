import { budgetOf } from "./budget.ts";
import type { Part } from "./parts.ts";

export const EMPTY_SUMMARY = "No parts yet";

export function summaryOf(parts: readonly Part[]): string {
  const { partCount, totalCents } = budgetOf(parts);
  return [
    `Parts: ${partCount}`,
    `Average per part: ${money(totalCents / partCount)}`,
    `Total: ${money(totalCents)}`,
  ].join("\n");
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
