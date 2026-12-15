export type Priority = "low" | "normal" | "high";

export type Recurrence = "daily" | "weekly" | "monthly";

export type Task = {
  id: string;
  title: string;
  status: "open" | "done";
  priority: Priority;
  costCents: number;
};

export type Report = {
  name: string;
  run(tasks: readonly Task[]): string;
};
