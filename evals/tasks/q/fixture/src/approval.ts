import type { Part } from "./parts.ts";

const APPROVAL_LIMIT_CENTS = 10_000;

export function needsApproval(parts: readonly Part[]): boolean {
  return parts.some((part) => part.unitCents * part.quantity > APPROVAL_LIMIT_CENTS);
}
