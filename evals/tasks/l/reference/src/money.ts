import { TaskError } from "./errors.ts";

const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;

export function toCents(amount: string): number {
  const match = AMOUNT.exec(amount);
  if (match === null) throw new TaskError("invalid-amount", `not an amount: ${amount}`);
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function formatCents(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new TaskError("invalid-cents", `not a cent count: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
