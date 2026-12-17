import type { PaymentReceipt } from "../payments/mapping.ts";
import type { PaymentsGateway } from "../payments/gateway.ts";
import { type Cart, subtotalCents } from "./cart.ts";

export type Order = Readonly<{ id: string; subtotalCents: number; shippingCents: number; totalCents: number; payment: PaymentReceipt }>;

export type CheckoutDeps = Readonly<{ payments: PaymentsGateway; newOrderId: () => string }>;

export async function checkout(cart: Cart, deps: CheckoutDeps): Promise<Order> {
  const subtotal = subtotalCents(cart);
  const shipping = 0;
  const id = deps.newOrderId();
  const payment = await deps.payments.charge(id, subtotal + shipping);
  return { id, subtotalCents: subtotal, shippingCents: shipping, totalCents: subtotal + shipping, payment };
}
