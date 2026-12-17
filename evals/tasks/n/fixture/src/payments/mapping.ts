import type { PaylaneChargeResponse } from "./vendor-types.ts";

export type PaymentReceipt = Readonly<{ chargeId: string; approved: boolean; amountCents: number }>;

export function toPaymentReceipt(response: PaylaneChargeResponse): PaymentReceipt {
  return { chargeId: response.charge_id, approved: response.status === "captured", amountCents: response.amount_cents };
}
