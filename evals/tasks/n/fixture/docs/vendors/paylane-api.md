# Paylane API (payments)

`POST /v1/charges` with `{ amount_cents, currency, reference }` returns `{ charge_id, status, amount_cents }`.
Authentication: `Authorization: Bearer <api key>`.
