import { stillRuns } from "../state/process-identity.ts";
import { type CommandRun, type GreenReceiptRecord, receiptsIn, receiptsOfPlan, type RunningCommand } from "./green-receipt.ts";

type Attempt = Readonly<{ slice: string; done: readonly CommandRun[]; at: RunningCommand }>;

export type VerifyStatus =
  | (Attempt & Readonly<{ state: "running"; elapsed_seconds: number; last_seconds: number | null }>)
  | (Attempt & Readonly<{ state: "cut-short" }>)
  | Readonly<{ state: "passed" | "failed"; slice: string; tree: string; done: readonly CommandRun[] }>;

export function verifyStatusOf(stateFile: string, planDigest: string | undefined): VerifyStatus | undefined {
  const newest = planDigest === undefined ? undefined : receiptsOfPlan(stateFile, planDigest).at(-1);
  if (newest === undefined) return undefined;
  const { slice, commands: done, running: at, tree, passed } = newest;
  if (at === undefined) return { state: passed ? "passed" : "failed", slice, tree, done };
  if (!stillRuns(at.process)) return { state: "cut-short", slice, done, at };
  const elapsed = Math.max(0, Math.round((Date.now() - Date.parse(at.started)) / 1000));
  return { state: "running", slice, done, at, elapsed_seconds: elapsed, last_seconds: lastPassingSecondsOf(receiptsIn(stateFile), at.command) ?? null };
}

export function startNoticeOf(stateFile: string, slice: string, { command, position, total }: RunningCommand): string {
  const last = lastPassingSecondsOf(receiptsIn(stateFile), command);
  return `oso-state: verify ${slice}: ${position} of ${total}, ${command}${last === undefined ? "" : `, ${durationText(last)} last time`}\n`;
}

function lastPassingSecondsOf(receipts: readonly GreenReceiptRecord[], command: string): number | undefined {
  return receipts.flatMap(({ commands }) => commands).filter((run) => run.command === command && run.exit === 0 && run.seconds !== undefined).at(-1)?.seconds;
}

export function renderVerifyStatus(status: VerifyStatus | undefined): string {
  if (status === undefined) return "";
  return `verify  ${status.slice} ${headlineOf(status)}\n${status.done.map((run) => `  ${runText(run)}\n`).join("")}`;
}

function headlineOf(status: VerifyStatus): string {
  switch (status.state) {
    case "running": {
      const last = status.last_seconds === null ? "" : `, ${durationText(status.last_seconds)} last time`;
      return `is running ${placeOf(status.at)}: ${durationText(status.elapsed_seconds)} so far${last}`;
    }
    case "cut-short":
      return `was cut short at ${placeOf(status.at)}; it does not count as passed`;
    case "passed":
    case "failed":
      return `${status.state}${status.tree === "" ? "" : ` on tree ${status.tree}`}`;
  }
}

function placeOf({ command, position, total }: RunningCommand): string {
  return `${position} of ${total}, ${command}`;
}

function runText({ command, exit, seconds }: CommandRun): string {
  return `${command} exited ${exit}${seconds === undefined ? "" : ` in ${durationText(seconds)}`}`;
}

function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min ${seconds % 60} s` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
