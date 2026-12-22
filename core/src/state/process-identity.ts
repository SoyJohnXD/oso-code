import { spawnSync } from "node:child_process";
import { isErrnoException, readFileIfPresent } from "./store.ts";

export type ProcessIdentity = Readonly<{ pid: number; start: string }>;

const START_TIME_FIELD_AFTER_COMMAND = 19;

export function currentProcess(): ProcessIdentity {
  return { pid: process.pid, start: startOnAnySystem(process.pid) ?? "" };
}

/** A pid is reused, so a process is the recorded one only when it also started at the same time. */
export function stillRuns({ pid, start }: ProcessIdentity, startOf: (pid: number) => string | undefined = startOnAnySystem): boolean {
  if (!processLives(pid)) return false;
  const found = startOf(pid);
  return found === undefined || found === start;
}

function startOnAnySystem(pid: number): string | undefined {
  return processStartOf(pid) ?? startToldByPs(pid) ?? startToldByWindows(pid);
}

export function startToldByPs(pid: number): string | undefined {
  const { stdout } = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  const started = Date.parse((stdout ?? "").trim());
  return Number.isNaN(started) ? undefined : String(started);
}

function startToldByWindows(pid: number): string | undefined {
  const query = `(Get-Process -Id ${pid}).StartTime.ToFileTimeUtc()`;
  const { stdout } = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", query], { encoding: "utf8", windowsHide: true });
  return /^\d+$/u.exec((stdout ?? "").trim())?.[0];
}

export function processLives(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrnoException(error) && error.code === "EPERM") return true;
    if (isErrnoException(error) && error.code === "ESRCH") return false;
    throw error;
  }
}

export function processStartOf(pid: number): string | undefined {
  const stat = readFileIfPresent(`/proc/${pid}/stat`);
  if (stat === undefined) return undefined;
  const fieldsAfterCommand = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fieldsAfterCommand[START_TIME_FIELD_AFTER_COMMAND];
}
