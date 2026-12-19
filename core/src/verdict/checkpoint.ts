import { spawnSync } from "node:child_process";
import { RESUME_HOLD_KEY } from "../state/known-keys.ts";
import { logEvent, NO_CHECKPOINT, readFileIfPresent, stateValue, withLock, writeStatePairs } from "../state/store.ts";
import { committedTreeOf, stagedTreeOf, workingTreeOf } from "./green-receipt.ts";

export const HELD_CHANGES_NOTICE =
  "oso-code: the files of this plan changed while this session was away, or no record of them exists. " +
  "verify, commit and close-slice stay refused until the changes are reviewed: read git status and git diff HEAD, " +
  "ask the operator whether to keep them (an unattended run parks and waits), then run oso-state accept-changes.";

const CHANGED_SINCE_CHECKPOINT = "changed-since-checkpoint";

function checkpointPairsOf(repository: string): readonly string[] | undefined {
  const working = workingTreeOf(repository);
  const index = stagedTreeOf(repository);
  if (working === undefined || index === undefined) return undefined;
  return [`checkpoint_tree=${working}`, `checkpoint_index=${index}`];
}

function holdsAPlanOf(stateFile: string, session: string): boolean {
  const content = readFileIfPresent(stateFile, "skip") ?? "";
  return stateValue(content, "mode") === "plan" && stateValue(content, "session") === session;
}

export function takeCheckpoint(stateFile: string, session: string, repository: string): void {
  if (!holdsAPlanOf(stateFile, session)) return;
  withLock(stateFile, session, () => {
    const content = readFileIfPresent(stateFile, "skip") ?? "";
    if (stateValue(content, "mode") !== "plan" || stateValue(content, "session") !== session) return;
    if (stateValue(content, RESUME_HOLD_KEY) !== "") return;
    const pairs = checkpointPairsOf(repository);
    if (pairs !== undefined) writeStatePairs(stateFile, pairs, session);
  });
}

export function holdIfChangedSinceCheckpoint(stateFile: string, session: string, repository: string): string | undefined {
  if (!holdsAPlanOf(stateFile, session)) return undefined;
  return withLock(stateFile, session, () => {
    const content = readFileIfPresent(stateFile, "skip") ?? "";
    if (stateValue(content, "mode") !== "plan" || stateValue(content, "session") !== session) return undefined;
    const held = stateValue(content, RESUME_HOLD_KEY);
    if (held !== "") return held;
    const working = workingTreeOf(repository);
    const index = stagedTreeOf(repository);
    if (working === undefined || index === undefined) return undefined;
    const recorded = stateValue(content, "checkpoint_tree");
    const committed = committedTreeOf(repository);
    const unchanged =
      recorded === ""
        ? working === committed && index === committed
        : working === recorded && index === stateValue(content, "checkpoint_index");
    if (unchanged) return undefined;
    const reason = recorded === "" ? NO_CHECKPOINT : CHANGED_SINCE_CHECKPOINT;
    writeStatePairs(stateFile, [`${RESUME_HOLD_KEY}=${reason}`], session);
    logEvent({ event: "resume-hold", session, command: reason });
    return reason;
  });
}

export function acceptHeldChanges(stateFile: string, session: string, repository: string): "accepted" | "nothing-held" {
  const content = readFileIfPresent(stateFile, "skip") ?? "";
  if (stateValue(content, RESUME_HOLD_KEY) === "") return "nothing-held";
  writeStatePairs(stateFile, checkpointPairsOf(repository) ?? [], session, [RESUME_HOLD_KEY]);
  logEvent({ event: "changes-accepted", session });
  return "accepted";
}

export function changedPathsVsHead(repository: string): readonly string[] | undefined {
  const working = workingTreeOf(repository);
  const head = committedTreeOf(repository);
  if (working === undefined || head === undefined) return undefined;
  const run = spawnSync("git", ["-C", repository, "diff-tree", "-r", "--name-only", "-z", head, working], { encoding: "utf8" });
  if (run.status !== 0) return undefined;
  return run.stdout.split("\0").filter((entry) => entry !== "");
}
