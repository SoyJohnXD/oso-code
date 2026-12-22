import { sendToStore } from "./store.ts";

export function savePayment(id: string, detail: string): Promise<string> {
  return sendToStore(`save payment ${id} ${detail}`);
}

export function findPayment(id: string): Promise<string> {
  return sendToStore(`find payment ${id}`);
}

export function isPaymentId(id: string): boolean {
  return /^[a-z]{2}\d{4}$/.test(id);
}
