import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { holdIfChangedSinceCheckpoint } from "../verdict/checkpoint.ts";
import * as store from "./store.ts";

export type AdoptRequest = Readonly<{ cwd: string; session: string; from: string | undefined; ownerGone: boolean; hostSession: string | undefined }>;

export type AdoptOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "adopted"; from: string; stateFile: string; held: string | undefined }>;

type Takeover = Readonly<{ kind: "refused"; reason: string }> | Readonly<{ kind: "taken"; from: string }>;

export function adoptState({ cwd, session, from, ownerGone, hostSession }: AdoptRequest): AdoptOutcome {
  const stateFile = store.armableStateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  const taken = store.withLock(stateFile, session, () => takeOver(stateFile, session, from, ownerGone, hostSession));
  if (taken.kind === "refused") return taken;
  const repository = store.readValue(stateFile, "repo_path") || cwd;
  const held = holdIfChangedSinceCheckpoint(stateFile, session, repository);
  return { kind: "adopted", from: taken.from, stateFile, held };
}

function takeOver(stateFile: string, session: string, from: string | undefined, ownerGone: boolean, hostSession: string | undefined): Takeover {
  const live = store.readStateFile(stateFile);
  if (live.kind === "unreadable") throw new store.StateFileUnreadableError(stateFile, live.cause);
  if (live.kind === "ok" && store.holdsMode(live.content)) return takeOverLive(stateFile, live.content, session, from, ownerGone, hostSession);
  return takeOverParked(stateFile, session, from, hostSession);
}

function takeOverLive(stateFile: string, content: string, session: string, from: string | undefined, ownerGone: boolean, hostSession: string | undefined): Takeover {
  const owner = store.stateValue(content, "session");
  if (owner === session) return takeOverHostSession(stateFile, session, store.stateValue(content, "host_session"), hostSession, ownerGone);
  if (from !== undefined && from !== owner) return { kind: "refused", reason: `this worktree's plan belongs to session ${owner}, not ${from}` };
  if (!ownerGone) {
    return {
      kind: "refused",
      reason:
        `session ${owner} still holds this worktree's plan and nothing shows that it ended; if the operator confirms ` +
        "it no longer runs, adopt again with --owner-gone",
    };
  }
  recordTakeover(stateFile, content, session, owner, hostSession);
  store.logEvent({ event: "adopt", session, command: owner });
  return { kind: "taken", from: owner };
}

function takeOverParked(stateFile: string, session: string, from: string | undefined, hostSession: string | undefined): Takeover {
  const parked = store.parkedPlansFor(stateFile, session);
  if (parked.length === 0) return { kind: "refused", reason: "no ended session left a plan parked for this worktree" };
  const chosen = from === undefined ? parked : parked.filter((entry) => entry.session === from);
  if (chosen.length === 0) return { kind: "refused", reason: `session ${from} left no plan parked for this worktree` };
  const [first] = chosen;
  if (chosen.length > 1 || first === undefined) {
    return { kind: "refused", reason: `several sessions left a plan parked here (${chosen.map((entry) => entry.session).join(", ")}); name one with --from` };
  }
  renameSync(first.file, stateFile);
  const parkedDirectory = path.dirname(first.file);
  if (store.entriesOfDirectory(parkedDirectory).length === 0) rmSync(parkedDirectory, { recursive: true, force: true });
  recordTakeover(stateFile, store.readFileIfPresent(stateFile) ?? "", session, first.session, hostSession);
  store.logEvent({ event: "adopt", session, command: first.session });
  return { kind: "taken", from: first.session };
}

function takeOverHostSession(stateFile: string, session: string, holder: string, hostSession: string | undefined, ownerGone: boolean): Takeover {
  if (hostSession === undefined || holder === "" || holder === hostSession) {
    return { kind: "refused", reason: "this worktree's plan is already this session's" };
  }
  if (!ownerGone) {
    return {
      kind: "refused",
      reason: `session ${holder} still holds this worktree's plan and nothing shows that it ended; if the operator confirms it no longer runs, adopt again with --owner-gone`,
    };
  }
  store.writeStatePairs(stateFile, [`host_session=${hostSession}`], session);
  store.logEvent({ event: "adopt", session, command: holder });
  return { kind: "taken", from: holder };
}

export function recordTakeover(stateFile: string, content: string, session: string, previous: string, hostSession?: string): void {
  const earlier = store.adoptedFromOf(content).filter((entry) => entry !== session && entry !== previous);
  const pairs = [`adopted_from=${[...earlier, previous].join(",")}`];
  if (store.stateValue(content, "plan_approval_session") !== "") pairs.push(`plan_approval_session=${session}`);
  if (hostSession !== undefined) pairs.push(`host_session=${hostSession}`);
  store.writeStatePairs(stateFile, pairs, session, ["owner_ended"]);
}
