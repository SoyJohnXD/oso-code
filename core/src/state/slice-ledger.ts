import { spawnSync } from "node:child_process";
import { readValue } from "./store.ts";

export type ClosedSlice = Readonly<{ slice: string; sha: string }>;

const LIST_SEPARATOR = ",";
const SHA_SEPARATOR = "@";

const STARTED_SLICES_KEY = "started_slices";
const CLOSED_SLICES_KEY = "closed_slices";
export const SLICE_LEDGER_KEYS: readonly string[] = [STARTED_SLICES_KEY, CLOSED_SLICES_KEY];

function listOf(stateFile: string, key: string): readonly string[] {
  return (readValue(stateFile, key) ?? "").split(LIST_SEPARATOR).filter((entry) => entry !== "");
}

export function startedSlicesOf(stateFile: string): readonly string[] {
  return listOf(stateFile, STARTED_SLICES_KEY);
}

export function closedSlicesOf(stateFile: string): readonly ClosedSlice[] {
  return listOf(stateFile, CLOSED_SLICES_KEY).map((entry) => {
    const at = entry.indexOf(SHA_SEPARATOR);
    return at === -1 ? { slice: entry, sha: "" } : { slice: entry.slice(0, at), sha: entry.slice(at + 1) };
  });
}

export function startedValueWith(stateFile: string, slice: string): string {
  const started = startedSlicesOf(stateFile);
  return (started.includes(slice) ? started : [...started, slice]).join(LIST_SEPARATOR);
}

export function startedValueWithout(stateFile: string, slice: string): string {
  return startedSlicesOf(stateFile).filter((entry) => entry !== slice).join(LIST_SEPARATOR);
}

export function closedValueWith(stateFile: string, slice: string, sha: string): string {
  const kept = closedSlicesOf(stateFile).filter((entry) => entry.slice !== slice);
  return [...kept.map(({ slice: id, sha: at }) => `${id}${SHA_SEPARATOR}${at}`), `${slice}${SHA_SEPARATOR}${sha}`].join(LIST_SEPARATOR);
}

export function headCommitOf(cwd: string): string {
  const run = spawnSync("git", ["-C", cwd, "rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : "";
}

export function isAncestorOfHead(cwd: string, sha: string): boolean {
  return spawnSync("git", ["-C", cwd, "merge-base", "--is-ancestor", sha, "HEAD"], { stdio: "ignore" }).status === 0;
}
