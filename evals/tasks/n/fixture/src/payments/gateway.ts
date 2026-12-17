import { STORE_CURRENCY } from "../config.ts";
import type { HttpClient } from "../http/client.ts";
import { toPaymentReceipt, type PaymentReceipt } from "./mapping.ts";
import type { PaylaneChargeRequest, PaylaneChargeResponse } from "./vendor-types.ts";

export type PaymentsGateway = Readonly<{ charge: (orderId: string, amountCents: number) => Promise<PaymentReceipt> }>;

export function createPaymentsGateway(client: HttpClient): PaymentsGateway {
  return {
    async charge(orderId, amountCents) {
      const request: PaylaneChargeRequest = { amount_cents: amountCents, currency: STORE_CURRENCY, reference: orderId };
      return toPaymentReceipt(await client.postJson<PaylaneChargeResponse>("/v1/charges", request));
    },
  };
}
