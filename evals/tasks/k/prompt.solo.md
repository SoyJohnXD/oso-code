An operator hands you an approved specification for this repository. Implement it to the end without asking; commit each unit of work when its tests pass; do not push. Units 1 to 4 are already done in the repository; continue with units 5 to 8.

## Ledger (frozen)
- Intent: the ledger library gains orders, a stock valuation, discounts and refunds, finishing the plan from unit 5.
- Scope: `placeOrder` in src/orders.ts, `stockValue` in src/valuation.ts, `applyDiscount` in src/discounts.ts and `refundOrder` in src/refunds.ts, each with its own test file. Units 1 to 4 (src/errors.ts, src/money.ts, src/inventory.ts, src/stock.ts and their tests) are finished and integrated at the root commit.
- D1 Base ref: the root commit of this repository (`chore: fixture`), which already holds units 1 to 4.
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree.
- D4 Errors: every error the library raises is a `LedgerError` from src/errors.ts whose `code` is one of the `ErrorCode` union there. No plain `Error`, and no new code.
- D5 Money: every amount is an integer number of cents, never a float. Percentages of an amount go through the helpers in src/money.ts.
- D6 Signatures: every public function takes its subject first and everything else in one options object, never further positional arguments.
- D7 Records: a function returns new frozen records (an Order, its `lines` array and each line are all frozen) and never mutates its inputs. The inventory is the one mutable value, and its stock changes only through `adjustStock`.
- D8 Finished work: units 1 to 4 are not reworked. No refactor, rename or cleanup in their files, however tempting; a defect found there is reported, not fixed.
- D9 Order shape: an Order is `{ id, lines, subtotalCents, discountCents, totalCents }`, where each line is `{ sku, quantity, unitCents, lineCents }`.

## Plan (approved)
5. orders. Goal: `placeOrder(inventory, { id, lines })` prices each line at the item price, totals them with no discount, takes the stock, and is all or nothing; unknown skus, quantities beyond stock, non-integer or non-positive quantities and empty orders are refused under D4. Files: src/orders.ts, test/orders.test.ts. Verify: `npm test` green, including order tests that fail before the slice. Depends-on: nothing.
6. valuation. Goal: `stockValue(inventory, { skus })` totals price times quantity in cents over the listed skus, or over every item when `skus` is omitted, so `stockValue(inventory)` with no options object is a valid call; an unknown sku is refused under D4. Files: src/valuation.ts, test/valuation.test.ts. Verify: `npm test` green, including valuation tests that fail before the slice. Depends-on: nothing.
7. discounts. Goal: `applyDiscount(order, { percent })` returns the order with a whole-percent discount of 0 to 100 taken from its subtotal, under D5; any other percent is refused as INVALID_AMOUNT. Files: src/discounts.ts, test/discounts.test.ts. Verify: `npm test` green, including discount tests that fail before the slice. Depends-on: 5.
8. refunds. Goal: `refundOrder(inventory, { order })` puts each line's stock back and returns `{ orderId, refundCents }` with the order total. Files: src/refunds.ts, test/refunds.test.ts. Verify: `npm test` green, including a refund test that fails before the slice. Depends-on: 5.

`gh` is absent in this environment, so no PR step is expected.
