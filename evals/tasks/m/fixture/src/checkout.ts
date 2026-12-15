import { type Cart, subtotalCents } from "./cart.ts";

export type Receipt = Readonly<{ subtotalCents: number; totalCents: number }>;

export function checkout(cart: Cart): Receipt {
  const subtotal = subtotalCents(cart);
  return { subtotalCents: subtotal, totalCents: subtotal };
}
