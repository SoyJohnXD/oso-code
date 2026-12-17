import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createHttpClient, UpstreamError } from "../src/http/client.ts";
import { createPaymentsGateway } from "../src/payments/gateway.ts";

const CHARGE = readFileSync(new URL("./fixtures/payments-charge.json", import.meta.url), "utf8");

function fakeFetch(responses: readonly (() => Response)[]): typeof fetch {
  let call = 0;
  return (async () => responses[Math.min(call++, responses.length - 1)]!()) as typeof fetch;
}

function gatewayOver(fetchImpl: typeof fetch) {
  return createPaymentsGateway(createHttpClient({ service: "paylane", baseUrl: "https://paylane.test", apiKey: "k", retries: 1, fetchImpl }));
}

test("a captured charge maps to an approved receipt", async () => {
  const receipt = await gatewayOver(fakeFetch([() => new Response(CHARGE, { status: 200 })])).charge("o-1", 2999);
  assert.deepEqual(receipt, { chargeId: "ch_123", approved: true, amountCents: 2999 });
});

test("a server error is retried before it succeeds", async () => {
  const receipt = await gatewayOver(fakeFetch([() => new Response("busy", { status: 503 }), () => new Response(CHARGE, { status: 200 })])).charge("o-1", 2999);
  assert.equal(receipt.approved, true);
});

test("a client error surfaces as an upstream error naming the service", async () => {
  await assert.rejects(gatewayOver(fakeFetch([() => new Response("bad card", { status: 402 })])).charge("o-1", 2999), (error: unknown) => {
    assert.ok(error instanceof UpstreamError);
    assert.equal(error.service, "paylane");
    assert.equal(error.status, 402);
    return true;
  });
});
