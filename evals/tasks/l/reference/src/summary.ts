import { remainingCents } from "./budget.ts";
import { formatCents } from "./money.ts";
import type { Task } from "./types.ts";

export function summarize(tasks: readonly Task[]): string {
  const open = tasks.filter((task) => task.status === "open").length;
  const done = tasks.length - open;
  return `open: ${open}, done: ${done}, remaining: ${formatCents(remainingCents(tasks))}`;
}
