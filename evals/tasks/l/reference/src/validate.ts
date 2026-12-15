import { TaskError } from "./errors.ts";
import { toCents } from "./money.ts";
import type { Priority, Task } from "./types.ts";

const PRIORITIES: readonly Priority[] = ["low", "normal", "high"];

export type TaskInput = { id: string; title: string; priority: string; cost: string };

export function parseTask(input: TaskInput): Task {
  const title = input.title.trim();
  if (title === "") throw new TaskError("empty-title", "a task needs a title");
  const priority = PRIORITIES.find((candidate) => candidate === input.priority);
  if (priority === undefined) throw new TaskError("invalid-priority", `unknown priority: ${input.priority}`);
  return { id: input.id, title, status: "open", priority, costCents: toCents(input.cost) };
}
