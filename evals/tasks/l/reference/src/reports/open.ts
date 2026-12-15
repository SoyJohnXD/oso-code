import type { Report } from "../types.ts";

const open: Report = {
  name: "tasks",
  run: (tasks) => tasks.filter((task) => task.status === "open").map((task) => task.title).join("\n"),
};

export default open;
