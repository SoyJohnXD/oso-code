export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function toCents(amount: number): number {
  return Math.round(Number((amount * 100).toPrecision(12)));
}
