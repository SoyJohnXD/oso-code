import { isErrnoException, readFileIfPresent } from "./store.ts";

export type ProcessIdentity = Readonly<{ pid: number; start: string }>;

const START_TIME_FIELD_AFTER_COMMAND = 19;

export function currentProcess(): ProcessIdentity {
  return { pid: process.pid, start: processStartOf(process.pid) ?? "" };
}

/** Where the system tells no start time, a process that took over the pid counts as the same one. */
export function stillRuns({ pid, start }: ProcessIdentity): boolean {
  const found = processStartOf(pid);
  return found === undefined ? processLives(pid) : found === start;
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
