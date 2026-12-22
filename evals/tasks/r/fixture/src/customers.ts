import { sendToStore } from "./store.ts";

export function saveCustomer(id: string, detail: string): Promise<string> {
  return sendToStore(`save customer ${id} ${detail}`);
}

export function findCustomer(id: string): Promise<string> {
  return sendToStore(`find customer ${id}`);
}

export function isCustomerId(id: string): boolean {
  return /^[a-z]{2}\d{4}$/.test(id);
}
