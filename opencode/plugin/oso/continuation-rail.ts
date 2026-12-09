import {
  AUTO_TEXT_TURN_UNREADABLE_EVENT,
  appendJournal,
  delegationOverdueAtMs,
  hostEnvelope,
  isLiveAutoValue,
  journalFileFor,
  logEvent,
  overdueDelegation,
  readValue,
  runGate,
  RUN_HELD_EVENT,
  stateFileFor,
  type OverdueDelegation,
} from "@oso-code/core";
import { callerFor } from "./gates.ts";
import { recordTrace } from "./trace.ts";
import { messageOf } from "./wave.ts";

export interface ContinuationRequest {
  sessionID: string;
  directory: string;
  admitTurn: (order: string) => Promise<void>;
  lastReply?: string | Readonly<{ unreadable: string }>;
  now?: () => number;
}

export type ContinuationOutcome =
  | { kind: "stood-down" }
  | { kind: "admitted"; order: string }
  | { kind: "failed"; reason: string }
  | { kind: "not-this-runs-session" }
  | { kind: "already-driving" };

export interface SessionEvent {
  type: string;
  data?: { sessionID?: string; parentID?: string };
}

type ChildPhase = "running" | "reported" | "completed";

interface ChildSession {
  parentID: string;
  startedMs: number;
  lastActivityMs: number;
  phase: ChildPhase;
}

type ChildSessionsOfRun = Readonly<{ active: readonly string[]; completed: readonly string[] }>;

type ContinuationStep =
  | { kind: "push"; order: string }
  | { kind: "held"; children: readonly string[] }
  | { kind: "stop" };

export interface ChildReportDelivery {
  parentID: string;
  childID: string;
  report: string;
  admit: (report: string) => Promise<void>;
}

interface HeldRun {
  request: ContinuationRequest;
  wake: ReturnType<typeof setTimeout>;
}

const ENDING_EVENTS: ReadonlySet<string> = new Set([
  "session.idle",
  "session.deleted",
  "session.execution.failed",
  "session.execution.interrupted",
]);

const childSessions = new Map<string, ChildSession>();
const driving = new Set<string>();
const heldRuns = new Map<string, HeldRun>();
const reportsInFlight = new Set<string>();

export function trackSessionEvent(event: SessionEvent, nowMs: number = Date.now()): void {
  const { sessionID = "", parentID = "" } = event.data ?? {};
  if (event.type === "session.created") {
    recordLaunchedChild(sessionID, parentID, nowMs);
    return;
  }
  const child = childSessions.get(sessionID);
  if (child === undefined || child.phase === "completed") {
    return;
  }
  if (endsTheSession(event) && !reportsInFlight.has(sessionID)) {
    child.phase = "completed";
    redriveHeldRun(child.parentID);
    return;
  }
  child.lastActivityMs = nowMs;
}

function recordLaunchedChild(sessionID: string, parentID: string, nowMs: number): void {
  if (sessionID !== "" && parentID !== "" && !childSessions.has(sessionID)) {
    childSessions.set(sessionID, { parentID, startedMs: nowMs, lastActivityMs: nowMs, phase: "running" });
  }
}

export function expectChildReport(childID: string, parentID: string, nowMs: number = Date.now()): void {
  reportsInFlight.add(childID);
  childSessions.set(childID, { parentID, startedMs: nowMs, lastActivityMs: nowMs, phase: "running" });
}

export async function deliverChildReport({ parentID, childID, report, admit }: ChildReportDelivery): Promise<void> {
  reportsInFlight.delete(childID);
  const child = childSessions.get(childID);
  if (child !== undefined) {
    child.phase = "completed";
  }
  try {
    await admit(report);
  } catch (error) {
    recordTrace({
      origin: "wave-report",
      detail: `the report of child session ${childID} did not reach session ${parentID}: ${messageOf(error)}`,
      severity: "advisory",
      sessionID: parentID,
    });
    redriveHeldRun(parentID);
  }
}

function endsTheSession(event: SessionEvent): boolean {
  return ENDING_EVENTS.has(event.type);
}

export function continueUnattendedRun(request: ContinuationRequest): Promise<ContinuationOutcome> {
  if (request.sessionID === "" || childSessions.has(request.sessionID)) {
    return Promise.resolve({ kind: "not-this-runs-session" });
  }
  if (driving.has(request.sessionID)) {
    return Promise.resolve({ kind: "already-driving" });
  }
  driving.add(request.sessionID);
  return postUntilTheRunStops(request)
    .catch((error: unknown) => standDownTraced(request, `the continuation rail failed: ${messageOf(error)}`))
    .finally(() => {
      driving.delete(request.sessionID);
    });
}

export function releaseHeldRuns(): void {
  for (const held of heldRuns.values()) {
    clearTimeout(held.wake);
  }
  heldRuns.clear();
}

async function postUntilTheRunStops(request: ContinuationRequest): Promise<ContinuationOutcome> {
  let step: ContinuationStep;
  try {
    step = nextContinuationStep(request);
  } catch (error) {
    endHold(request.sessionID);
    return standDownTraced(request, `the unattended run could not be read: ${messageOf(error)}`);
  }
  if (step.kind === "held") {
    holdUntilAChildSettles(request, step.children);
    return { kind: "stood-down" };
  }
  endHold(request.sessionID);
  if (step.kind === "stop") {
    return { kind: "stood-down" };
  }
  try {
    await request.admitTurn(step.order);
  } catch (error) {
    return standDownTraced(request, `the continuation turn did not land: ${messageOf(error)}`);
  }
  return { kind: "admitted", order: step.order };
}

function nextContinuationStep(request: ContinuationRequest): ContinuationStep {
  releaseOverdueChildren(request);
  const children = childSessionsOf(request.sessionID);
  const envelope = hostEnvelope(callerFor(request.directory), {
    sessionId: request.sessionID,
    cwd: request.directory,
    backgroundTasks: { kind: "object", ...children },
    lastAssistantMessage: typeof request.lastReply === "string" ? request.lastReply : "",
  });
  const run = runGate(["autocontinue"], envelope);
  for (const event of run.events) {
    logEvent(event);
  }
  if (typeof request.lastReply === "object" && isLiveAutoValue(readValue(stateFileFor(request.directory), "auto") ?? "")) {
    logEvent({ event: AUTO_TEXT_TURN_UNREADABLE_EVENT, session: request.sessionID, command: request.lastReply.unreadable });
  }
  if (run.verdict.kind === "push") {
    return { kind: "push", order: run.verdict.reason };
  }
  const held = children.active.length > 0 && run.events.some((event) => event.event === RUN_HELD_EVENT);
  return held ? { kind: "held", children: children.active } : { kind: "stop" };
}

function holdUntilAChildSettles(request: ContinuationRequest, children: readonly string[]): void {
  const previous = heldRuns.get(request.sessionID);
  if (previous === undefined) {
    traceRun(request, `the run is held while child sessions run: ${children.join(", ")}`);
  } else {
    clearTimeout(previous.wake);
  }
  const untilOverdueMs = Math.max(0, earliestOverdueMs(children) - nowOf(request));
  const wake = setTimeout(() => redriveHeldRun(request.sessionID), untilOverdueMs).unref();
  heldRuns.set(request.sessionID, { request, wake });
}

function earliestOverdueMs(children: readonly string[]): number {
  const clocks = children.flatMap((childID) => childSessions.get(childID) ?? []);
  return Math.min(...clocks.map(delegationOverdueAtMs));
}

function redriveHeldRun(parentID: string): void {
  const held = heldRuns.get(parentID);
  if (held !== undefined) {
    void continueUnattendedRun(held.request);
  }
}

function endHold(parentID: string): void {
  const held = heldRuns.get(parentID);
  if (held !== undefined) {
    clearTimeout(held.wake);
    heldRuns.delete(parentID);
  }
}

function releaseOverdueChildren(request: ContinuationRequest): void {
  const nowMs = nowOf(request);
  for (const [childID, child] of childSessions) {
    if (child.parentID !== request.sessionID || child.phase !== "running") {
      continue;
    }
    const overdue = overdueDelegation(child, nowMs);
    if (overdue !== undefined) {
      child.phase = "reported";
      reportOverdueChild(request, childID, overdue);
    }
  }
}

function reportOverdueChild(request: ContinuationRequest, childID: string, overdue: OverdueDelegation): void {
  const report = `child session ${childID} ${overdue.kind}:${overdue.measure} — released from the hold`;
  traceRun(request, report);
  try {
    appendJournal(journalFileFor(request.directory), `auto-continue: ${report}`);
  } catch (error) {
    traceRun(request, `the report on child session ${childID} could not be journaled: ${messageOf(error)}`);
  }
}

function childSessionsOf(parentID: string): ChildSessionsOfRun {
  const children = [...childSessions].filter(([, child]) => child.parentID === parentID);
  return {
    active: children.filter(([, child]) => child.phase === "running").map(([childID]) => childID),
    completed: children.filter(([, child]) => child.phase === "completed").map(([childID]) => childID),
  };
}

function standDownTraced(request: ContinuationRequest, reason: string): ContinuationOutcome {
  traceRun(request, reason);
  return { kind: "failed", reason };
}

function traceRun(request: ContinuationRequest, detail: string): void {
  recordTrace({ origin: "auto-continue", detail, severity: "advisory", sessionID: request.sessionID });
}

function nowOf(request: ContinuationRequest): number {
  return (request.now ?? Date.now)();
}
