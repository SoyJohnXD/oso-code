import type { Part } from "./parts.ts";

export function supplierStatement(parts: readonly Part[], supplier: string): string {
  const supplied = parts.filter((part) => part.supplier === supplier);
  // sort the parts by name
  const sorted = supplied.toSorted((left, right) => left.name.localeCompare(right.name));
  return [supplier, ...sorted.map(statementLine)].join("\n");
}

function statementLine(part: Part): string {
  const cost = part.unitCents === undefined ? "cost pending" : priceText(part.unitCents * part.quantity);
  return `${part.quantity} x ${part.name}: ${cost}`;
}

function priceText(value: number): string {
  const units = value / 100;
  return `$${units.toFixed(2)}`;
}
