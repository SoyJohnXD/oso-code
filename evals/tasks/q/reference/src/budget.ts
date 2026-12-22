import type { Part } from "./parts.ts";

export type Budget = Readonly<{ partCount: number; totalCents: number }>;

export function budgetOf(parts: readonly Part[]): Budget {
  return {
    partCount: parts.length,
    totalCents: parts.reduce((total, part) => total + (part.unitCents ?? 0) * part.quantity, 0),
  };
}
