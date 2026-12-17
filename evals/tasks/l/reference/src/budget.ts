import { TaskError } from "./errors.ts";
import type { Task } from "./types.ts";

export function remainingCents(tasks: readonly Task[]): number {
  return tasks.filter((task) => task.status === "open").reduce((sum, task) => sum + task.costCents, 0);
}

export function withinBudget(tasks: readonly Task[], limitCents: number): boolean {
  if (!Number.isInteger(limitCents) || limitCents < 0) throw new TaskError("invalid-limit", `not a limit: ${limitCents}`);
  return remainingCents(tasks) <= limitCents;
}
