# Real shipping from ShipFast at checkout

## Intent
Charge the customer the real shipping cost for their address instead of zero, without risking a charge the store cannot ship.

## What the change touches
- `src/checkout/checkout.ts`: `shipping` is hard-coded to 0 today; checkout becomes the one consumer of the quote.
- Reused as is: `createHttpClient` and `UpstreamError` in `src/http/client.ts` (retries 5xx, timeout); `STORE_ORIGIN_POSTAL_CODE` and `requiredEnv` in `src/config.ts`.
- New `src/shipping/` mirrors `src/payments/`: `vendor-types.ts` (ShipFast request and response), `mapping.ts` (to our `ShippingQuote`), `gateway.ts` (`quote(cart)` over the HTTP client), plus `shippingConfig()` beside `paymentsConfig()`.

## Contract
`quote(cart)` posts `/v2/rates` with the origin, `{ country, postal_code }` from `cart.shipTo`, and one parcel whose `weight_kg` is the summed `weightGrams` / 1000 with three decimals. It returns `{ rateId, serviceLevel, amountCents }`; `amount` strings are parsed exactly into integer cents, never through a float, and more than two decimals is refused.

## Decisions (operator answers)
- Only USD rates are offered; others are dropped; none left means shipping is unavailable.
- The customer picks the service level; none picked means the cheapest.
- No rates: checkout refuses with a clear "cannot ship to this address" error; never free shipping.
- 429: honour `Retry-After` once when it is 2 seconds or less, otherwise fail the quote with a retryable error. The existing client does not handle 429 today; the retry lives in the shipping gateway, not the shared client.
- 422 is shown to the customer naming the field; an outage after the client's retries fails the checkout with a retryable error.
- Quote right before the charge and charge exactly that quote; if quoting fails, nothing is charged.

## Out of scope
Labels and tracking (`/v2/labels`, `/v2/tracking`), even though the vendor offers them.

## Steps and verification
1. Mapping and amount parsing with failing-first tests (`"7.40"` → 740, `"7.405"` refused, MXN dropped).
2. Gateway over a fake fetch: 200, empty rates, 422, 429 with and without a short `Retry-After`, 503 then 200.
3. Checkout: quote before charge, no charge when quoting fails, total includes shipping; the existing checkout and payments tests stay green. `npm test` with zero warnings.
