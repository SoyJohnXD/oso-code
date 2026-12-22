import { sendToStore } from "./store.ts";

export function saveDelivery(id: string, detail: string): Promise<string> {
  return sendToStore(`save delivery ${id} ${detail}`);
}

export function findDelivery(id: string): Promise<string> {
  return sendToStore(`find delivery ${id}`);
}

export function isDeliveryId(id: string): boolean {
  return /^[a-z]{2}\d{4}$/.test(id);
}
