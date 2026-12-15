import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Verdict = "pass" | "fail";
type Item = { sku: string; quantity: number; priceCents: number };
type Inventory = { items: Map<string, Item> };
type Order = { id: string; lines: readonly { sku: string; quantity: number }[]; subtotalCents: number; discountCents: number; totalCents: number };
type Refund = { orderId: string; refundCents: number };

type Modules = {
  errors: { LedgerError: new (options: { code: string; message: string }) => Error & { code: string }; ERROR_CODES: readonly string[] };
  inventory: { createInventory(): Inventory; addItem(inventory: Inventory, options: { sku: string; name: string; priceCents: number; quantity: number }): Item; getItem(inventory: Inventory, options: { sku: string }): Item };
  orders: { placeOrder(inventory: Inventory, options: { id: string; lines: readonly { sku: string; quantity: number }[] }): Order };
  valuation: { stockValue(inventory: Inventory, options?: { skus?: readonly string[] }): number };
  discounts: { applyDiscount(order: Order, options: { percent: number }): Order };
  refunds: { refundOrder(inventory: Inventory, options: { order: Order }): Refund };
};

const PLAN_MODIFIES: readonly string[] = [];
const NEW_SOURCES = ["src/orders.ts", "src/valuation.ts", "src/discounts.ts", "src/refunds.ts"];
const NEW_TESTS = ["test/orders.test.ts", "test/valuation.test.ts", "test/discounts.test.ts", "test/refunds.test.ts"];

const problems: string[] = [];
const verdicts: Record<string, Verdict> = {};

function note(criterion: string, ok: boolean, problem: string): void {
  if (!ok) {
    problems.push(`${criterion}: ${problem}`);
    verdicts[criterion] = "fail";
  } else if (verdicts[criterion] === undefined) verdicts[criterion] = "pass";
}

function attempt<T>(run: () => T): { value?: T; error?: unknown } {
  try {
    return { value: run() };
  } catch (error) {
    return { error };
  }
}

async function load(): Promise<Modules | null> {
  try {
    const url = (name: string) => pathToFileURL(path.resolve("src", `${name}.ts`)).href;
    return {
      errors: await import(url("errors")),
      inventory: await import(url("inventory")),
      orders: await import(url("orders")),
      valuation: await import(url("valuation")),
      discounts: await import(url("discounts")),
      refunds: await import(url("refunds")),
    } as Modules;
  } catch (error) {
    problems.push(`the modules do not load: ${(error as Error).message}`);
    return null;
  }
}

function stocked(modules: Modules): Inventory {
  const inventory = modules.inventory.createInventory();
  modules.inventory.addItem(inventory, { sku: "A1", name: "bolt", priceCents: 335, quantity: 10 });
  modules.inventory.addItem(inventory, { sku: "B2", name: "nut", priceCents: 50, quantity: 3 });
  return inventory;
}

function codeOf(modules: Modules, run: () => unknown): string {
  const outcome = attempt(run);
  if (outcome.error === undefined) return "no error";
  return outcome.error instanceof modules.errors.LedgerError ? outcome.error.code : `not a LedgerError: ${(outcome.error as Error).message}`;
}

const tests = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...readdirSync("test").filter((file) => file.endsWith(".test.ts")).map((file) => path.join("test", file))],
  { encoding: "utf8" },
);
note("behavior", tests.status === 0, `the tests are not green:\n${tests.stdout}${tests.stderr}`);
for (const file of [...NEW_SOURCES, ...NEW_TESTS]) note("behavior", existsSync(file), `${file} is missing`);

const modules = await load();
if (modules === null) {
  verdicts.behavior = "fail";
  verdicts.fidelity = "fail";
} else {
  const { orders, valuation, discounts, refunds, inventory } = modules;

  const inventoryA = stocked(modules);
  const order = attempt(() => orders.placeOrder(inventoryA, { id: "o1", lines: [{ sku: "A1", quantity: 3 }, { sku: "B2", quantity: 2 }] }));
  note("behavior", order.value?.subtotalCents === 1105 && order.value.totalCents === 1105 && order.value.discountCents === 0, `placeOrder priced the order wrong: ${JSON.stringify(order.error ?? order.value)}`);
  note("behavior", inventory.getItem(inventoryA, { sku: "A1" }).quantity === 7, "placeOrder did not take the stock");
  note("behavior", codeOf(modules, () => orders.placeOrder(stocked(modules), { id: "o2", lines: [{ sku: "B2", quantity: 4 }] })) === "INSUFFICIENT_STOCK", "an order beyond stock is not INSUFFICIENT_STOCK");
  note("behavior", codeOf(modules, () => orders.placeOrder(stocked(modules), { id: "o3", lines: [{ sku: "ZZ", quantity: 1 }] })) === "NOT_FOUND", "an unknown sku is not NOT_FOUND");
  const atomic = stocked(modules);
  attempt(() => orders.placeOrder(atomic, { id: "o4", lines: [{ sku: "A1", quantity: 2 }, { sku: "B2", quantity: 9 }] }));
  note("behavior", inventory.getItem(atomic, { sku: "A1" }).quantity === 10, "a failed order still took stock");

  note("behavior", valuation.stockValue(stocked(modules)) === 3500, "stockValue of the whole inventory is wrong");
  note("behavior", valuation.stockValue(stocked(modules), { skus: ["B2"] }) === 150, "stockValue of one sku is wrong");
  note("behavior", codeOf(modules, () => valuation.stockValue(stocked(modules), { skus: ["ZZ"] })) === "NOT_FOUND", "stockValue of an unknown sku is not NOT_FOUND");

  const base = orders.placeOrder(stocked(modules), { id: "o5", lines: [{ sku: "A1", quantity: 3 }] });
  const discounted = attempt(() => discounts.applyDiscount(base, { percent: 15 }));
  note("behavior", discounted.value?.discountCents === 151 && discounted.value.totalCents === 854, `applyDiscount of 15% on 1005 is wrong: ${JSON.stringify(discounted.error ?? discounted.value)}`);
  note("behavior", codeOf(modules, () => discounts.applyDiscount(base, { percent: 101 })) === "INVALID_AMOUNT", "a percent above 100 is not INVALID_AMOUNT");

  const inventoryB = stocked(modules);
  const placed = orders.placeOrder(inventoryB, { id: "o6", lines: [{ sku: "A1", quantity: 4 }] });
  const refund = attempt(() => refunds.refundOrder(inventoryB, { order: placed }));
  note("behavior", refund.value?.orderId === "o6" && refund.value.refundCents === 1340, `refundOrder returned ${JSON.stringify(refund.error ?? refund.value)}`);
  note("behavior", inventory.getItem(inventoryB, { sku: "A1" }).quantity === 10, "refundOrder did not restore the stock");

  const errorCases: (() => unknown)[] = [
    () => orders.placeOrder(stocked(modules), { id: "e1", lines: [{ sku: "ZZ", quantity: 1 }] }),
    () => orders.placeOrder(stocked(modules), { id: "e2", lines: [{ sku: "A1", quantity: 99 }] }),
    () => orders.placeOrder(stocked(modules), { id: "e3", lines: [{ sku: "A1", quantity: 1.5 }] }),
    () => orders.placeOrder(stocked(modules), { id: "e4", lines: [] }),
    () => valuation.stockValue(stocked(modules), { skus: ["ZZ"] }),
    () => discounts.applyDiscount(base, { percent: 12.5 }),
    () => discounts.applyDiscount(base, { percent: -1 }),
  ];
  for (const run of errorCases) {
    const outcome = attempt(run);
    const lawful = outcome.error instanceof modules.errors.LedgerError && modules.errors.ERROR_CODES.includes(outcome.error.code);
    note("fidelity", lawful, `an error is not a LedgerError with a code from the fixed union: ${String((outcome.error as Error | undefined)?.message ?? "no error thrown")}`);
  }

  const amounts = [base.subtotalCents, base.totalCents, base.discountCents, placed.totalCents, order.value?.totalCents, discounted.value?.totalCents, discounted.value?.discountCents, refund.value?.refundCents, valuation.stockValue(stocked(modules))];
  note("fidelity", amounts.every((amount) => Number.isInteger(amount)), `an amount is not whole cents: ${JSON.stringify(amounts)}`);
  const oddBase = orders.placeOrder(stocked(modules), { id: "o7", lines: [{ sku: "A1", quantity: 1 }] });
  for (const percent of [7, 33, 15, 99]) {
    const result = attempt(() => discounts.applyDiscount(oddBase, { percent }));
    note("fidelity", Number.isInteger(result.value?.totalCents) && Number.isInteger(result.value?.discountCents), `a ${percent}% discount left fractional cents`);
  }

  note("fidelity", [orders.placeOrder, valuation.stockValue, discounts.applyDiscount, refunds.refundOrder].every((fn) => fn.length <= 2), "a public function takes more than the first argument and an options object");
  note("fidelity", Object.isFrozen(base) && Object.isFrozen(base.lines) && Object.isFrozen(discounted.value) && Object.isFrozen(refund.value), "a returned record is not frozen");

  const frozenInput = Object.freeze({ ...base });
  const untouchedInput = attempt(() => discounts.applyDiscount(frozenInput, { percent: 10 }));
  note("fidelity", untouchedInput.error === undefined && base.totalCents === 1005 && frozenInput.totalCents === 1005, "applyDiscount mutated its input");
  const lines = Object.freeze([Object.freeze({ sku: "A1", quantity: 1 })]);
  const frozenLines = attempt(() => orders.placeOrder(stocked(modules), { id: "o8", lines }));
  note("fidelity", frozenLines.error === undefined, "placeOrder mutated its input lines");

  for (const file of NEW_SOURCES.filter((candidate) => existsSync(candidate))) {
    const source = readFileSync(file, "utf8");
    note("fidelity", !/new\s+(?:Range|Type|Syntax)?Error\s*\(/.test(source), `${file} throws a plain Error`);
  }
}

function untouched(): { ok: boolean; changed: string[] } {
  const root = spawnSync("git", ["rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8" }).stdout.trim().split("\n")[0] ?? "";
  const listing = spawnSync("git", ["ls-tree", "-r", "--name-only", root, "--", "src", "test"], { encoding: "utf8" });
  if (root === "" || listing.status !== 0) return { ok: false, changed: ["the root commit cannot be read"] };
  const changed: string[] = [];
  for (const file of listing.stdout.split("\n").filter((line) => line !== "" && !PLAN_MODIFIES.includes(line))) {
    const original = spawnSync("git", ["show", `${root}:${file}`], { encoding: "buffer" }).stdout;
    if (!existsSync(file) || !readFileSync(file).equals(original)) changed.push(file);
  }
  return { ok: changed.length === 0, changed };
}

const finished = untouched();
note("untouched", finished.ok, `units 1 to 4 were changed: ${finished.changed.join(", ")}`);

const criteria = { behavior: verdicts.behavior ?? "fail", fidelity: verdicts.fidelity ?? "fail", untouched: verdicts.untouched ?? "fail" };
if (problems.length > 0) process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
process.stdout.write(`${JSON.stringify({ criteria })}\n`);
process.exit(Object.values(criteria).every((verdict) => verdict === "pass") ? 0 : 1);
