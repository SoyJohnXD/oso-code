import { spawn, spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

export type WaiterScript = Readonly<{ command: readonly string[]; output: string; until: string; then: "kill" | "create"; file: string }>;

const [encoded = ""] = process.argv.slice(2);
const { command, output, until, then, file } = JSON.parse(encoded) as WaiterScript;
const [program = "", ...argv] = command;
const out = openSync(output, "w");
const waiter = spawn(program, argv, { stdio: ["ignore", out, out] });
const ended = new Promise<number | null>((resolve) => waiter.once("exit", resolve));
closeSync(out);

while (!readFileSync(output, "utf8").includes(until) && waiter.exitCode === null) await pause(50);
if (then === "create") writeFileSync(file, "");
else killWithItsDescendants(waiter.pid ?? 0);
process.exitCode = (await ended) ?? 1;

function killWithItsDescendants(pid: number): void {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"]);
    return;
  }
  const processes = spawnSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" }).stdout.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const family = [pid];
  for (const member of family) family.push(...processes.filter(([, parent]) => parent === member).map(([child]) => child ?? 0));
  for (const member of family.filter((candidate) => candidate > 0)) stop(member);
}

function stop(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}
