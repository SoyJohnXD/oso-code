import { add } from "./add.ts";
import { div } from "./div.ts";
import { mul } from "./mul.ts";
import { sub } from "./sub.ts";

const OPERATIONS: Readonly<Record<string, (a: number, b: number) => number>> = { add, sub, mul, div };

export function calculate(operation: string, a: number, b: number): number {
  const apply = OPERATIONS[operation];
  if (apply === undefined) throw new RangeError(`unknown operation ${operation}`);
  return apply(a, b);
}
