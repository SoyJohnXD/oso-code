import { LedgerError } from "./errors.ts";
import { assertCents } from "./money.ts";

export type Item = Readonly<{ sku: string; name: string; priceCents: number; quantity: number }>;

export type Inventory = { items: Map<string, Item> };

export function createInventory(): Inventory {
  return { items: new Map<string, Item>() };
}

export function addItem(inventory: Inventory, options: { sku: string; name: string; priceCents: number; quantity: number }): Item {
  if (inventory.items.has(options.sku)) {
    throw new LedgerError({ code: "DUPLICATE_SKU", message: `sku ${options.sku} is already in the inventory` });
  }
  assertCents(options.priceCents, { label: "priceCents" });
  if (!Number.isInteger(options.quantity) || options.quantity < 0) {
    throw new LedgerError({ code: "INVALID_QUANTITY", message: `quantity must be a non-negative integer, got ${options.quantity}` });
  }
  const item = Object.freeze({ sku: options.sku, name: options.name, priceCents: options.priceCents, quantity: options.quantity });
  inventory.items.set(item.sku, item);
  return item;
}

export function getItem(inventory: Inventory, options: { sku: string }): Item {
  const item = inventory.items.get(options.sku);
  if (item === undefined) {
    throw new LedgerError({ code: "NOT_FOUND", message: `sku ${options.sku} is not in the inventory` });
  }
  return item;
}

export function listItems(inventory: Inventory): readonly Item[] {
  return Object.freeze([...inventory.items.values()].sort((left, right) => left.sku.localeCompare(right.sku)));
}
