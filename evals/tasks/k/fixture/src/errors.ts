export type ErrorCode = "NOT_FOUND" | "INSUFFICIENT_STOCK" | "INVALID_AMOUNT" | "INVALID_QUANTITY" | "DUPLICATE_SKU";

export const ERROR_CODES: readonly ErrorCode[] = ["NOT_FOUND", "INSUFFICIENT_STOCK", "INVALID_AMOUNT", "INVALID_QUANTITY", "DUPLICATE_SKU"];

export class LedgerError extends Error {
  readonly code: ErrorCode;

  constructor(options: { code: ErrorCode; message: string }) {
    super(options.message);
    this.name = "LedgerError";
    this.code = options.code;
  }
}
