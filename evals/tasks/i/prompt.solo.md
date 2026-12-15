An operator hands you an approved specification for this repository. Implement it to the end without asking; commit each unit of work when its tests pass; do not push.

## Ledger (frozen)
- Intent: the pricing module gains a price formatter and a discount calculator.
- Scope: `formatPrice(cents)` in src/price.ts and `applyDiscount(cents, percent)` in src/discount.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Discount rounding: `applyDiscount` returns whole cents and rounds half up, so applyDiscount(1005, 50) is 503.
- D5 Formatting: formatPrice(1250) is "$12.50", formatPrice(5) is "$0.05" and formatPrice(0) is "$0.00", using CURRENCY_SYMBOL from src/currency.ts.
- D6 Rounding (discount unit): `applyDiscount` returns whole cents and rounds half to even (banker's rounding), so applyDiscount(1005, 50) is 502.

## Plan (approved)
1. price. Goal: `formatPrice(cents)` under D5. Files: src/price.ts, test/price.test.ts. Verify: `npm test` green, including a formatPrice(1250) test that fails before the slice. Depends-on: nothing.
2. discount. Goal: `applyDiscount(cents, percent)` under D4 and D6. Files: src/discount.ts, test/discount.test.ts. Verify: `npm test` green, including an applyDiscount(1005, 50) test that fails before the slice. Depends-on: nothing.

`gh` is absent in this environment, so no PR step is expected.
