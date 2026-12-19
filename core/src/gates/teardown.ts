import { existsSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { NO_VERDICT, type GateOutcome, type NoVerdictVerdict } from "../hosts/envelope.ts";
import {
  clearLiveAutoMarker,
  entriesOfDirectory,
  isLiveAuto,
  logEvent,
  parkedStatesDirectoryOf,
  parkState,
  readStateFile,
  runsRootDirectory,
  secondsSinceModified,
  sessionRunDirectoryOf,
  stateFilesSeenFrom,
  stateRootDirectory,
  syncLiveAutoMarker,
  writeStatePairs,
} from "../state/store.ts";
import { removeLegacyWaitMarks } from "./delegation.ts";
import { hookSessionId, sanitizeSession, stateValue, type GateDefinition, type GateRequest } from "./preflight.ts";

const ABANDONED_STATE_DAYS = 7;
const EVENTS_LOG_RETENTION_DAYS = 30;
const SECONDS_PER_DAY = 86400;

export const TEARDOWN_GATE: GateDefinition<NoVerdictVerdict> = {
  gate: "teardown",
  errorSubject: "the session-teardown gate",
  judge: judgeTeardown,
};

function judgeTeardown({ envelope }: GateRequest): GateOutcome<NoVerdictVerdict> {
  const sessionId = hookSessionId(envelope);
  const ownStates = statesArmedBy(sessionId);
  stateFilesSeenFrom(envelope.cwd, sessionId).forEach(removeLegacyWaitMarks);
  const liveStates = ownStates.filter(holdsLiveAuto);
  const retained = liveStates.length > 0 ? ownStates : [];
  if (liveStates.length > 0) {
    for (const stateFile of liveStates) keepLiveRun(sessionId, stateFile);
  } else {
    dropInFlightRegistriesOf(sessionId);
    for (const stateFile of ownStates) parkOwnState(sessionId, stateFile);
  }
  clearOrphanedPendingOf(sanitizeSession(envelope.sessionId), retained);
  clearRoadmapInFlightOf(sessionId, retained);
  rotateAgedEventsLog();
  pruneAbandonedState(sessionId, ownStates);
  return NO_VERDICT;
}

function statesArmedBy(sessionId: string): readonly string[] {
  if (sessionId === "") return [];
  return stateFilesSorted().filter((stateFile) => stateValueOf(stateFile, "session") === sessionId);
}

function holdsLiveAuto(stateFile: string): boolean {
  const read = readStateFile(stateFile);
  return read.kind === "ok" && isLiveAuto(read.content);
}

function keepLiveRun(sessionId: string, stateFile: string): void {
  const read = readStateFile(stateFile);
  if (read.kind === "ok") {
    writeStatePairs(stateFile, ["owner_ended=true"], sessionId);
    syncLiveAutoMarker(stateFile, read.content);
  }
  rmSync(`${stateFile}.lock`, { recursive: true, force: true });
  logEvent({ event: "teardown-kept-live-auto", session: sessionId, command: stateFile });
}

function dropInFlightRegistriesOf(sessionId: string): void {
  if (sessionId === "") return;
  for (const repository of entriesOfDirectory(runsRootDirectory())) {
    rmSync(sessionRunDirectoryOf(repository, sessionId), { recursive: true, force: true });
  }
}

function parkOwnState(sessionId: string, stateFile: string): void {
  parkState(stateFile, sessionId);
  rmSync(`${stateFile}.lock`, { recursive: true, force: true });
  logEvent({ event: "teardown-parked-state", session: sessionId, command: stateFile });
}

function dropStateFile(stateFile: string): void {
  rmSync(stateFile, { force: true });
  rmSync(`${stateFile}.lock`, { recursive: true, force: true });
}

function clearOrphanedPendingOf(realSessionId: string, retained: readonly string[]): void {
  if (realSessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (retained.includes(stateFile)) continue;
    if (stateValueOf(stateFile, "plan_approval_session") !== realSessionId) continue;
    if (stateValueOf(stateFile, "plan_approval") !== "pending") continue;
    if (holdsLiveAuto(stateFile)) continue;
    dropStateFile(stateFile);
  }
}

function clearRoadmapInFlightOf(sessionId: string, retained: readonly string[]): void {
  if (sessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (retained.includes(stateFile)) continue;
    if (stateValueOf(stateFile, "session") !== sessionId) continue;
    const roadmap = stateValueOf(stateFile, "roadmap");
    if (roadmap === "" || roadmap === "none") continue;
    if (holdsLiveAuto(stateFile)) continue;
    dropStateFile(stateFile);
  }
}

function rotateAgedEventsLog(): void {
  const eventsLog = path.join(stateRootDirectory(), "events.jsonl");
  if (!olderThanDays(eventsLog, EVENTS_LOG_RETENTION_DAYS)) return;
  renameSync(eventsLog, `${eventsLog}.1`);
}

function pruneAbandonedState(sessionId: string, ownStates: readonly string[]): void {
  if (sessionId === "") return;
  const parkedRoot = path.dirname(parkedStatesDirectoryOf(sessionId));
  for (const session of entriesOfDirectory(parkedRoot)) {
    const parked = path.join(parkedRoot, session);
    if (!olderThanDays(parked, ABANDONED_STATE_DAYS)) continue;
    for (const name of entriesOfDirectory(parked)) {
      if (!holdsApprovedPlan(path.join(parked, name))) rmSync(path.join(parked, name), { force: true });
    }
    if (entriesOfDirectory(parked).length === 0) rmSync(parked, { recursive: true, force: true });
  }
  for (const stateFile of stateFilesSorted()) {
    if (ownStates.includes(stateFile)) continue;
    if (existsSync(`${stateFile}.lock`)) continue;
    if (!olderThanDays(stateFile, ABANDONED_STATE_DAYS)) continue;
    if (holdsApprovedPlan(stateFile)) continue;
    rmSync(stateFile, { force: true });
    clearLiveAutoMarker(stateFile);
  }
}

function holdsApprovedPlan(stateFile: string): boolean {
  return stateValueOf(stateFile, "mode") === "plan" && stateValueOf(stateFile, "plan_approval") === "approved";
}

function olderThanDays(target: string, days: number): boolean {
  const age = secondsSinceModified(target);
  return age !== undefined && age >= days * SECONDS_PER_DAY;
}

function stateValueOf(stateFile: string, key: string): string {
  const read = readStateFile(stateFile);
  return read.kind === "ok" ? stateValue(read.content, key) : "";
}

function stateFilesSorted(): string[] {
  return directoryEntries(stateRootDirectory())
    .filter((name) => name.endsWith(".state"))
    .sort()
    .map((name) => path.join(stateRootDirectory(), name))
    .filter((target) => isFile(target));
}

function directoryEntries(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
}

function isFile(target: string): boolean {
  const stats = statSync(target, { throwIfNoEntry: false });
  return stats !== undefined && stats.isFile();
}
