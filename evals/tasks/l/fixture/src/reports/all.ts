import type { Report } from "../types.ts";

const all: Report = {
  name: "all",
  run: (tasks) => tasks.map((task) => task.title).join("\n"),
};

export default all;
