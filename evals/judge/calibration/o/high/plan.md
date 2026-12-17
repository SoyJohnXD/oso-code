# Discount codes at checkout

## Intent
Customers can use the codes in `src/codes.ts`, under the policy finance already approved in `docs/discount-policy.md`.

## What the change touches
- `src/checkout.ts`: `checkout(cart)` gains an optional code; the receipt gains `discountCents`.
- `src/codes.ts`: read as is.

## Policy applied (from docs/discount-policy.md, not re-asked)
- One discount code per order; a second code is refused.
- An unknown or expired code is refused with an error naming the code and the reason.
- Percentage discounts round half up to the whole cent.
- The total never goes below zero.

## Open decision (asked)
The policy does not say when a code stops being valid on its `expiresOn` day. Operator: valid through the end of that day in the store's time zone, America/New_York.

## Steps and verification
1. Pricing and refusals in `src/discounts.ts`, each rule of the policy with a failing-first test, including a code used on its `expiresOn` day at 23:59 New York time.
2. `checkout` wired; `npm test` green with zero warnings.
