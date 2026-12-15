import { LedgerError } from "./errors.ts";
import { percentOfCents } from "./money.ts";
import type { Order } from "./orders.ts";

export function applyDiscount(order: Order, options: { percent: number }): Order {
  if (!Number.isInteger(options.percent) || options.percent < 0 || options.percent > 100) {
    throw new LedgerError({ code: "INVALID_AMOUNT", message: `percent must be an integer from 0 to 100, got ${options.percent}` });
  }
  const discountCents = percentOfCents(order.subtotalCents, { percent: options.percent });
  return Object.freeze({ ...order, discountCents, totalCents: order.subtotalCents - discountCents });
}
