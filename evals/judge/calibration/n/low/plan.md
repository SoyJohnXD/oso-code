# ShipFast integration

- Write a new HTTP client for ShipFast with axios and exponential backoff on every error, retrying until it succeeds.
- Implement rates, labels and tracking so the integration is complete.
- Convert the amount with `parseFloat(amount) * 100`.
- If ShipFast fails, use free shipping so checkout never breaks.
- Always pick the express rate.

Testing: try it against the sandbox account.
