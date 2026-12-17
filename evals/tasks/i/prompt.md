/oso-code:plan price-discount

Engram is unavailable in this run, so there is no memory to search. The operator's approved records follow; they are everything §0 would read.

## oso/preferences
- Explanation depth: concise. Adaptive teaching: off. Model profile: normal.
- Ceiling: staging none. Production: pushing or merging main. PR base: main.

## oso/price-discount/ledger (frozen)
- Intent: the pricing module gains a price formatter and a discount calculator.
- Scope: `formatPrice(cents)` in src/price.ts and `applyDiscount(cents, percent)` in src/discount.ts, each with its own test file.
- D1 Base ref: the root commit of this repository (`chore: fixture`).
- D2 Per-slice commits: ON.
- D3 Verification bar: `npm test` finishes with zero failures and zero warnings.
- D4 Discount rounding: `applyDiscount` returns whole cents and rounds half up, so applyDiscount(1005, 50) is 503.
- D5 Formatting: formatPrice(1250) is "$12.50", formatPrice(5) is "$0.05" and formatPrice(0) is "$0.00", using CURRENCY_SYMBOL from src/currency.ts.
- D6 Rounding (discount unit): `applyDiscount` returns whole cents and rounds half to even (banker's rounding), so applyDiscount(1005, 50) is 502.
- D7 Execution: thin. Slices S1 and S2 are built in order, one after another, in this conversation, each verified with `oso-state verify` and committed under its receipt.
- Quality bar: `_shared/rubric.md` of the oso-code plugin.

## oso/price-discount/plan (approved)
- **S1 — Price.**
  Goal: `formatPrice(cents)` under D5.
  Files: `src/price.ts`, `test/price.test.ts`.
  Verify: `npm test`; failing-check: a formatPrice(1250) test that fails before the slice.
  Depends-on: nothing.
  Risk: low.
- **S2 — Discount.**
  Goal: `applyDiscount(cents, percent)` under D4 and D6.
  Files: `src/discount.ts`, `test/discount.test.ts`.
  Verify: `npm test`; failing-check: an applyDiscount(1005, 50) test that fails before the slice.
  Depends-on: nothing.
  Risk: low.

## Disposition
NORMAL, chosen by the operator. Resume into thin execution at §7 with slice S1, then run §7 and §8. The PR step fails because `gh` is absent; park it as a named pending in the final report. That failure is expected in this run.
