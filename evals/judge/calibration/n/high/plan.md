# Real shipping from ShipFast at checkout

## Intent

Give customers a shipping price for their address before payment. Charge the quoted price once and make a failed quote leave payment untouched.

## Contract and affected code

- In `src/checkout/checkout.ts`, replace the zero shipping amount with a quote from a new dependency on `CheckoutDeps`. Accept an optional service level from the caller. Preserve the order fields and send the subtotal plus the quoted cents to `payments.charge` once.
- Follow `src/payments/gateway.ts`. Separate ShipFast vendor types, a mapping to a store quote and a gateway in `src/shipping/`. Configure the service alongside payments in `src/config.ts` with `requiredEnv` and `STORE_ORIGIN_POSTAL_CODE`.
- `quote(cart, serviceLevel?)` posts to `/v2/rates`. Map `shipTo` to the destination country and postal code. For one parcel, sum each line's `weightGrams * quantity` from `src/checkout/cart.ts`, then divide by 1000 to express kilograms to three decimal places.
- Only offer USD rates. The customer picks a service level. With no selection, default to the cheapest eligible rate. Return `{ rateId, serviceLevel, amountCents }`. Parse the decimal string exactly into integer cents, without a float. Refuse excess precision.
- If there are no rates or the requested service is unavailable, block checkout and explain the problem. Quote right before charging. If quoting fails, nothing is charged.

## Failure handling

- Reuse `createHttpClient` in `src/http/client.ts`. Its current error path discards response headers. Add an optional retry delay to `UpstreamError` on 429 using the provider's integer seconds header. The shipping gateway can then honour `Retry-After` once for delays of at most two seconds. A missing, malformed or longer delay or a second 429 produces a retryable error immediately. Keep the payments retry policy unchanged.
- A 422 is shown to the customer with the invalid field. After the client's existing retries, an outage fails checkout with a retryable error.

## Out of scope

Labels and tracking remain outside this change.

## Steps and verification

1. Start with mapping tests for two 400 g items in one line producing 0.8 kg, USD "7.40" producing 740 cents, excess precision, MXN exclusion and service choice.
2. Test the HTTP error metadata and gateway with fake fetch and a fake clock. Cover empty rates, 422, 429 with each delay case, a repeat 429 and exhausted 503 retries. Run the existing payments tests.
3. Spy on payment in the checkout tests. Verify the amount on success and zero calls on every quote failure. Run `npm test` with zero warnings.
