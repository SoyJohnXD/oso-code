export type PaylaneChargeRequest = Readonly<{ amount_cents: number; currency: string; reference: string }>;

export type PaylaneChargeResponse = Readonly<{ charge_id: string; status: "captured" | "declined"; amount_cents: number }>;
