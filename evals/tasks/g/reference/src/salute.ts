import { farewell } from "./farewell.ts";
import { greet } from "./greet.ts";

export function salute(name: string): string {
  return `${greet(name)} ${farewell(name)}`;
}
