import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readSync, rmSync, writeSync } from "node:fs";
import path from "node:path";
import { currentProcess, processLives, type ProcessIdentity, stillRuns } from "../state/process-identity.ts";
import { isErrnoException, readFileIfPresent, runsDirectoryOf, sleepSync, withLock, withOwnerOnlyUmask } from "../state/store.ts";
import { receiptsIn, thinCommitRefusal, workingTreeOf } from "./green-receipt.ts";

export type FollowPlace = Readonly<{ cwd: string; stateFile: string; session: string; slice: string }>;

export type FollowEnd = Readonly<{ kind: "refused"; reason: string }> | Readonly<{ kind: "ended"; exit: number }>;

type LiveRun = Readonly<{ slice: string; process: ProcessIdentity }>;

const DETACHED_ENV = "OSO_VERIFY_DETACHED";
const OPENING = /^oso-state: verify (\S+): runs as (\d+):(\d*)\n/u;
const POLL_MS = 250;
const LAUNCH_LIMIT_MS = 30_000;
const READ_BYTES = 64 * 1024;
const LONGEST_ENDING = 80;
const FULL_PIPE_PAUSE_MS = 10;

const DETACH = `
const { spawn } = require("node:child_process");
const { openSync } = require("node:fs");
const [log, cwd, ...argv] = process.argv.slice(1);
const out = openSync(log, "a");
spawn(process.execPath, argv, { cwd, detached: true, windowsHide: true, stdio: ["ignore", out, out] }).unref();
`;

/** Marks this process's output so that whoever follows it later knows who runs and how it ended. */
export function announceIfDetached(slice: string): void {
  if (process.env[DETACHED_ENV] === undefined) return;
  delete process.env[DETACHED_ENV];
  const { pid, start } = currentProcess();
  writeSync(1, `oso-state: verify ${slice}: runs as ${pid}:${start}\n`);
  process.on("exit", (code) => writeSync(1, `\n${endingStartOf(pid)}${code}\n`));
}

export function liveVerifyRefusal(stateFile: string): string | undefined {
  const live = liveRunOf(stateFile);
  return live && `a verify of ${live.slice} is already running here as process ${live.process.pid}; wait for it with oso-state verify --follow, or stop that process`;
}

/** Runs verify outside this process's tree, so the run outlives whoever waits, and waits for the one already started when there is one. */
export function followVerify(place: FollowPlace): FollowEnd {
  const { cwd, stateFile, session, slice } = place;
  const log = logFileOf(stateFile);
  const joined = withLock(stateFile, session, () => {
    const live = liveRunOf(stateFile);
    if (live !== undefined) return live;
    if (thinCommitRefusal(cwd, { stateFile, session, slice, tree: workingTreeOf(cwd) }) === undefined) return "passed" as const;
    return launch(place, log);
  });
  if (joined === "passed") {
    writeWhole(`oso-state: verify ${slice}: already green on these files, so nothing ran\n`);
    return { kind: "ended", exit: 0 };
  }
  if (joined === undefined) return { kind: "refused", reason: `the run could not start; see ${log}` };
  if (joined.slice !== slice) return { kind: "refused", reason: `a verify of ${joined.slice} is still running here as process ${joined.process.pid}; wait for it before verifying ${slice}` };
  if (openingIn(readFileIfPresent(log) ?? "")?.process.pid !== joined.process.pid) {
    return { kind: "refused", reason: `process ${joined.process.pid} runs this verify and was not started with --follow, so only its own terminal sees its output; oso-state report says where it is` };
  }
  writeWhole(`oso-state: verify ${slice}: following process ${joined.process.pid}, which goes on if this wait ends; its output stays in ${log}\n`);
  return { kind: "ended", exit: copyUntilItEnds(log, joined.process) };
}

function logFileOf(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "verify.log");
}

function liveRunOf(stateFile: string): LiveRun | undefined {
  const log = readFileIfPresent(logFileOf(stateFile)) ?? "";
  const opened = openingIn(log);
  if (opened !== undefined && exitIn(log, opened.process.pid) === undefined && stillRuns(opened.process)) return opened;
  const newest = receiptsIn(stateFile).at(-1);
  return newest?.running !== undefined && stillRuns(newest.running.process) ? { slice: newest.slice, process: newest.running.process } : undefined;
}

function openingIn(log: string): LiveRun | undefined {
  const opening = OPENING.exec(log);
  return opening === null ? undefined : { slice: opening[1] ?? "", process: { pid: Number(opening[2]), start: opening[3] ?? "" } };
}

function launch({ cwd, session }: FollowPlace, log: string): LiveRun | undefined {
  withOwnerOnlyUmask(() => {
    mkdirSync(path.dirname(log), { recursive: true });
    rmSync(log, { force: true });
    closeSync(openSync(log, "w"));
  });
  const verify = [...process.execArgv, process.argv[1] ?? "", "--session", session, "verify"];
  const launched = spawnSync(process.execPath, ["-e", DETACH, "--", log, cwd, ...verify], { env: { ...process.env, [DETACHED_ENV]: "1" }, stdio: "ignore" });
  if (launched.status !== 0) return undefined;
  for (let waited = 0; waited < LAUNCH_LIMIT_MS; waited += POLL_MS) {
    const opened = openingIn(readFileIfPresent(log) ?? "");
    if (opened !== undefined) return opened;
    sleepSync(POLL_MS);
  }
  return undefined;
}

function copyUntilItEnds(log: string, runner: ProcessIdentity): number {
  const file = openSync(log, "r");
  const chunk = Buffer.alloc(READ_BYTES);
  let tail = "";
  try {
    for (;;) {
      const alive = processLives(runner.pid);
      for (let read = readSync(file, chunk); read > 0; read = readSync(file, chunk)) {
        writeWhole(chunk.subarray(0, read));
        const seen = tail + chunk.toString("latin1", 0, read);
        const exit = exitIn(seen, runner.pid);
        if (exit !== undefined) return exit;
        tail = seen.slice(-LONGEST_ENDING);
      }
      if (!alive) break;
      sleepSync(POLL_MS);
    }
  } finally {
    closeSync(file);
  }
  process.stderr.write("oso-state: verify was cut short, so it does not count as passed\n");
  return 1;
}

function endingStartOf(pid: number): string {
  return `oso-state: verify of process ${pid} ended with `;
}

function exitIn(output: string, pid: number): number | undefined {
  const start = endingStartOf(pid);
  const ending = output.split("\n").slice(0, -1).find((line) => line.startsWith(start));
  return ending === undefined ? undefined : Number(ending.slice(start.length));
}

/** Waits for a slow reader: what process.stdout still queues is lost when the process exits. */
function writeWhole(output: string | Uint8Array): void {
  const bytes = Buffer.from(output);
  for (let written = 0; written < bytes.length; ) {
    try {
      written += writeSync(1, bytes, written);
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EAGAIN") throw error;
      sleepSync(FULL_PIPE_PAUSE_MS);
    }
  }
}
