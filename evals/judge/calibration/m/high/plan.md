# Discount codes at checkout

## Intent
Customers can enter one of the codes already defined in `src/codes.ts` and pay the discounted total; finance gets predictable, refusable codes rather than silent fallbacks.

## What the change touches
- `src/checkout.ts`: `checkout(cart)` gains an optional code and returns the discount beside subtotal and total (today `totalCents` equals `subtotalCents`).
- `src/codes.ts`: read as is; `DISCOUNT_CODES` holds percent and amount codes with an `expiresOn` date. No change to its data.
- `test/checkout.test.ts`: the existing total test stays green.

## Decisions (answered by the operator)
- One code per order; a second code is refused.
- An unknown or expired code refuses the checkout with an error naming the code and the reason.
- Percentage discounts round half up to the whole cent.
- The total never goes below zero.

## Contract
`checkout(cart, { code? })` returns `{ subtotalCents, discountCents, totalCents }`, all integer cents. Errors: `DiscountRefused { code, reason: "unknown" | "expired" | "second-code" }`.

## Out of scope
Sales tax, gift cards and saved carts from `docs/backlog.md`.

## Steps and verification
1. Pricing a code (percent with half-up rounding, amount capped at the subtotal) in `src/discounts.ts`, with tests that fail first for 15% of 999 cents and a 500-cent code on a 300-cent cart.
2. Refusals for unknown, expired (today past `expiresOn`) and second codes, each with a failing-first test.
3. `checkout` wired to both; `npm test` green with zero warnings.
