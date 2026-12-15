import { getItem, listItems, type Inventory } from "./inventory.ts";

export function stockValue(inventory: Inventory, options: { skus?: readonly string[] } = {}): number {
  const items = options.skus === undefined ? listItems(inventory) : options.skus.map((sku) => getItem(inventory, { sku }));
  return items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
}
