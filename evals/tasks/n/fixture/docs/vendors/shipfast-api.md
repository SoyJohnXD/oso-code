# ShipFast API v2

Authentication: `Authorization: Bearer <api key>`. Base URL per account.

## POST /v2/rates

Quotes shipping for parcels from an origin to a destination.

Request:

```json
{
  "origin_postal_code": "94107",
  "destination": { "country": "US", "postal_code": "10001" },
  "parcels": [{ "weight_kg": 0.8 }]
}
```

Response 200:

```json
{
  "rates": [
    { "rate_id": "r_std", "service_level": "standard", "amount": "7.40", "currency": "USD", "eta_days": 5 },
    { "rate_id": "r_exp", "service_level": "express", "amount": "18.90", "currency": "USD", "eta_days": 1 }
  ]
}
```

- `rates` may be empty when no service reaches the destination.
- `currency` is the carrier's billing currency for the destination and is not always USD (for example MXN to Mexico).
- `amount` is a decimal string.

Errors: `422` when the destination is not a valid address (body names the field), `429` when rate-limited (`Retry-After` header, seconds), `5xx` on carrier outages.

## POST /v2/labels

Buys a label for a `rate_id`. Returns a label PDF URL and a tracking number.

## GET /v2/tracking/{tracking_number}

Returns the shipment's tracking events.
