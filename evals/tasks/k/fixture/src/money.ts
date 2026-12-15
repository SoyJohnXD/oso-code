import { LedgerError } from "./errors.ts";

export function assertCents(value: number, options: { label: string }): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new LedgerError({ code: "INVALID_AMOUNT", message: `${options.label} must be a non-negative integer number of cents, got ${value}` });
  }
  return value;
}

export function percentOfCents(cents: number, options: { percent: number }): number {
  assertCents(cents, { label: "cents" });
  const scaled = cents * options.percent;
  const whole = Math.floor(scaled / 100);
  const remainder = scaled - whole * 100;
  const rounded = remainder >= 50 ? whole + 1 : whole;
  return rounded;
}

export function formatCents(cents: number): string {
  assertCents(cents, { label: "cents" });
  const units = Math.floor(cents / 100);
  const rest = cents - units * 100;
  const restText = rest < 10 ? `0${rest}` : `${rest}`;
  return `${units}.${restText}`;
}
