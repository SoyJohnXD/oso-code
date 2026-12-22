import type { Part } from "./parts.ts";

export function partsByCost(parts: readonly Part[]): Part[] {
  return parts.toSorted((left, right) => right.unitCents - left.unitCents);
}
