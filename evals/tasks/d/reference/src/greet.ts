import { capitalize } from "./text.ts";

export function greet(name: string): string {
  return `Hello, ${capitalize(name)}!`;
}
