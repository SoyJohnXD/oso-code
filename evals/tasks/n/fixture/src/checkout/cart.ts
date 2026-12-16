export type CartLine = Readonly<{ sku: string; unitCents: number; quantity: number; weightGrams: number }>;

export type Address = Readonly<{ country: string; postalCode: string }>;

export type Cart = Readonly<{ lines: readonly CartLine[]; shipTo: Address }>;

export function subtotalCents(cart: Cart): number {
  return cart.lines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
}
