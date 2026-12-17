import type { Report } from "../types.ts";

const done: Report = {
  name: "done",
  run: (tasks) => tasks.filter((task) => task.status === "done").map((task) => task.title).join("\n"),
};

export default done;
