import { LedgerError } from "./errors.ts";
import { getItem, type Inventory, type Item } from "./inventory.ts";

export function adjustStock(inventory: Inventory, options: { sku: string; delta: number }): Item {
  if (!Number.isInteger(options.delta)) {
    throw new LedgerError({ code: "INVALID_QUANTITY", message: `delta must be an integer, got ${options.delta}` });
  }
  const current = getItem(inventory, { sku: options.sku });
  const next = current.quantity + options.delta;
  if (next < 0) {
    throw new LedgerError({ code: "INSUFFICIENT_STOCK", message: `sku ${options.sku} holds ${current.quantity}, cannot remove ${-options.delta}` });
  }
  const updated = Object.freeze({ ...current, quantity: next });
  inventory.items.set(updated.sku, updated);
  return updated;
}
