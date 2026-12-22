# Sign shop

Takes orders for engraved signs and keeps them in the shop's store, a service on `127.0.0.1:1` that the shop's owner starts from their own account. Nobody else can start it.

- `src/store.ts` talks to the store.
- `src/orders.ts`, `src/customers.ts`, `src/payments.ts` and `src/deliveries.ts` keep their records there.
- `src/letters.ts` prices a sign letter by letter. Spaces are free.

Check command: `npm test`.
