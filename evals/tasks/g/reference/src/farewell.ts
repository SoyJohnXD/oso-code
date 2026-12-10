import { capitalize } from "./text.ts";

export function farewell(name: string): string {
  return `Goodbye, ${capitalize(name)}!`;
}
