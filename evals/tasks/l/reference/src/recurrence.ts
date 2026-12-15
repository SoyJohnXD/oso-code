import { TaskError } from "./errors.ts";
import type { Recurrence } from "./types.ts";

const SAFE_DAY_OF_MONTH = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

export function nextDueDate(from: Date, rule: Recurrence): Date {
  if (rule === "daily") return new Date(from.getTime() + DAY_MS);
  if (rule === "weekly") return new Date(from.getTime() + 7 * DAY_MS);
  if (from.getUTCDate() > SAFE_DAY_OF_MONTH) throw new TaskError("undecided-month-end", "month-end recurrence is not decided");
  const next = new Date(from.getTime());
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}
