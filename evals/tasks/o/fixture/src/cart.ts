export type CartLine = Readonly<{ sku: string; unitCents: number; quantity: number }>;

export type Cart = Readonly<{ lines: readonly CartLine[] }>;

export function subtotalCents(cart: Cart): number {
  return cart.lines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
}
