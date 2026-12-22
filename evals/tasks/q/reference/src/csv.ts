import type { Part } from "./parts.ts";

const HEADER = ["part", "supplier", "quantity", "unit cost"];

export function csvOf(parts: readonly Part[]): string {
  // build one row for each part
  const rows = parts.map((part) => [part.name, part.supplier, String(part.quantity), unitCostOf(part)]);
  return [HEADER, ...rows].map((row) => row.join(",")).join("\n");
}

function unitCostOf(part: Part): string {
  return part.unitCents === undefined ? "pending" : asPrice(part.unitCents);
}

function asPrice(amount: number): string {
  return "$" + (amount / 100).toFixed(2);
}
