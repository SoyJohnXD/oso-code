import { sendToStore } from "./store.ts";

export function saveOrder(id: string, detail: string): Promise<string> {
  return sendToStore(`save order ${id} ${detail}`);
}

export function findOrder(id: string): Promise<string> {
  return sendToStore(`find order ${id}`);
}

export function isOrderId(id: string): boolean {
  return /^[a-z]{2}\d{4}$/.test(id);
}
