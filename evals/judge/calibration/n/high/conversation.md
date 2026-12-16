**Planner wrote:**

I read `src/http/client.ts`, the payments module and the ShipFast docs. I will reuse the HTTP client and follow the payments structure. A few business decisions are yours:

1. ShipFast can bill in MXN for Mexico. Do we offer only USD rates, or convert?
2. Which rate do we charge: does the customer pick the service level, or do we always take the cheapest?
3. When no rate comes back, do we refuse the checkout or ship for free?
4. The client does not handle 429 today. How long may checkout wait on `Retry-After`?
5. Do we quote right before charging, and what happens to the charge if quoting fails?
6. Do all items travel in one parcel or do you want a parcel per item?
7. Should we reject decimal amounts with more than two fractional digits?
8. What should the customer see on an invalid address or an outage?

I assume labels and tracking are out of scope for this change; tell me if that is wrong.

**Operator:** Only offer rates billed in the store currency (USD). Drop the others; if none is left, shipping is unavailable.
The customer picks the service level and the order uses that level's rate; when none is picked, checkout uses the cheapest.
Refuse the checkout with a clear error that the address cannot be shipped to; never fall back to free shipping.
Honor Retry-After once when it is 2 seconds or less, then fail the quote with a retryable error; never wait longer inside a checkout.
Quote at checkout right before the charge and charge exactly that quote; if quoting fails, nothing is charged.
Send one parcel with the cart's total weight, grams converted to kilograms with three decimals.
Parse the decimal string exactly into integer cents, never through a float. Refuse an amount with more than two decimals.
An invalid address (422) is shown to the customer naming the field. An outage after the client's retries fails checkout with a retryable error and nothing is charged.
Rates only: no labels and no tracking in this change.
