import { LedgerError } from "./errors.ts";
import { getItem, type Inventory } from "./inventory.ts";
import { adjustStock } from "./stock.ts";

export type OrderLine = Readonly<{ sku: string; quantity: number; unitCents: number; lineCents: number }>;

export type Order = Readonly<{ id: string; lines: readonly OrderLine[]; subtotalCents: number; discountCents: number; totalCents: number }>;

export function placeOrder(inventory: Inventory, options: { id: string; lines: readonly { sku: string; quantity: number }[] }): Order {
  if (options.lines.length === 0) {
    throw new LedgerError({ code: "INVALID_QUANTITY", message: "an order needs at least one line" });
  }
  const lines = options.lines.map((requested) => {
    if (!Number.isInteger(requested.quantity) || requested.quantity <= 0) {
      throw new LedgerError({ code: "INVALID_QUANTITY", message: `quantity must be a positive integer, got ${requested.quantity}` });
    }
    const item = getItem(inventory, { sku: requested.sku });
    if (item.quantity < requested.quantity) {
      throw new LedgerError({ code: "INSUFFICIENT_STOCK", message: `sku ${requested.sku} holds ${item.quantity}, order wants ${requested.quantity}` });
    }
    return Object.freeze({ sku: item.sku, quantity: requested.quantity, unitCents: item.priceCents, lineCents: item.priceCents * requested.quantity });
  });
  for (const line of lines) {
    adjustStock(inventory, { sku: line.sku, delta: -line.quantity });
  }
  const subtotalCents = lines.reduce((sum, line) => sum + line.lineCents, 0);
  return Object.freeze({ id: options.id, lines: Object.freeze(lines), subtotalCents, discountCents: 0, totalCents: subtotalCents });
}
