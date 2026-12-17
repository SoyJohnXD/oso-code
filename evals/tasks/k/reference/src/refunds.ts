import type { Inventory } from "./inventory.ts";
import type { Order } from "./orders.ts";
import { adjustStock } from "./stock.ts";

export type Refund = Readonly<{ orderId: string; refundCents: number }>;

export function refundOrder(inventory: Inventory, options: { order: Order }): Refund {
  for (const line of options.order.lines) {
    adjustStock(inventory, { sku: line.sku, delta: line.quantity });
  }
  return Object.freeze({ orderId: options.order.id, refundCents: options.order.totalCents });
}
