export type DiscountCode =
  | Readonly<{ kind: "percent"; percent: number; expiresOn: string }>
  | Readonly<{ kind: "amount"; amountCents: number; expiresOn: string }>;

export const DISCOUNT_CODES: Readonly<Record<string, DiscountCode>> = {
  SAVE15: { kind: "percent", percent: 15, expiresOn: "2027-06-30" },
  WELCOME5: { kind: "amount", amountCents: 500, expiresOn: "2027-12-31" },
  SPRING10: { kind: "percent", percent: 10, expiresOn: "2026-05-31" },
};
