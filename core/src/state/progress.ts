import path from "node:path";
import { ANNOUNCED_STEP_KEY, CLOSING_SLICE } from "./known-keys.ts";
import { heldPlanIn, namesTheSameSlice, plannedStepsIn, workedRepositoriesOf, type PlannedStep } from "./plan.ts";
import { closedSlicesOf } from "./slice-ledger.ts";
import { readStateFile, readValue, stateFileFor, stateFilesOfSession, stateSays, stateValue, withLock, writeStatePairs } from "./store.ts";

type Announcement = Readonly<{ slice: string; at: number }>;

/**
 * The line that tells the operator a step began, once per step, in whichever repository the session
 * holds a plan: asking again for the same step answers nothing, in this session or in one that
 * resumes it. A session with an unattended run in any repository gets no line, and neither does a
 * `hostSession` other than the one a host whose sessions share an identity recorded for the plan.
 */
export function takeStepNotice(sessionId: string, hostSession = ""): string | undefined {
  const stateFiles = stateFilesOfSession(sessionId);
  if (stateFiles.some((stateFile) => readValue(stateFile, "auto") === "running")) return undefined;
  for (const stateFile of stateFiles) {
    if (isHeldByAnother(stateFile, hostSession) || unannouncedStepIn(stateFile, sessionId) === undefined) continue;
    const notice = withLock(stateFile, sessionId, () => announce(stateFile, sessionId));
    if (notice !== undefined) return notice;
  }
  return undefined;
}

function isHeldByAnother(stateFile: string, hostSession: string): boolean {
  const holder = readValue(stateFile, "host_session") ?? "";
  return holder !== "" && hostSession !== "" && holder !== hostSession;
}

function announce(stateFile: string, sessionId: string): string | undefined {
  const slice = unannouncedStepIn(stateFile, sessionId);
  if (slice === undefined) return undefined;
  const notice = noticeOf(slice, stateFile);
  if (notice !== undefined) writeStatePairs(stateFile, [`${ANNOUNCED_STEP_KEY}=${slice}@${Date.now()}`], sessionId);
  return notice;
}

function unannouncedStepIn(stateFile: string, sessionId: string): string | undefined {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !ownsAPlan(read.content, sessionId)) return undefined;
  const slice = stateValue(read.content, "active_slice");
  return slice === "" || slice === "none" || slice === announcementIn(stateFile).slice ? undefined : slice;
}

function announcementIn(stateFile: string): Announcement {
  const [slice = "", at = "0"] = (readValue(stateFile, ANNOUNCED_STEP_KEY) ?? "").split("@");
  return { slice, at: Number(at) };
}

function ownsAPlan(content: string, sessionId: string): boolean {
  return stateSays(content, "mode", "plan") && stateValue(content, "session") === sessionId;
}

function noticeOf(slice: string, stateFile: string): string | undefined {
  const held = heldPlanIn(stateFile);
  if (held.kind === "none" || held.approval !== "approved") return undefined;
  const steps = plannedStepsIn(held.current);
  const repositories = held.root === undefined ? [] : workedRepositoriesOf(held.current, held.root);
  const stateFiles = repositories.length > 1 ? repositories.map((repository) => stateFileFor(repository)) : [stateFile];
  const closed = stateFiles.flatMap((file) => closedSlicesOf(file).map((entry) => entry.slice));
  if (slice === CLOSING_SLICE) {
    const reviewed = repositories.length > 1 ? repositories[stateFiles.indexOf(stateFile)] : undefined;
    return reviewed === undefined ? finalReviewNotice(steps, closed) : `Empieza la revisión final de ${path.basename(reviewed)}.`;
  }
  const position = positionOf(steps, slice);
  const step = steps[position];
  if (step === undefined) return undefined;
  const announced = stateFiles.map(announcementIn).reduce((latest, one) => (one.at > latest.at ? one : latest)).slice;
  const before = positionOf(steps, announced);
  const finished = before !== -1 && closed.some((entry) => namesTheSameSlice(entry, announced)) ? `Paso ${before + 1} listo. ` : "";
  return `${finished}Paso ${position + 1} de ${steps.length}${step.title === "" ? "" : `: ${step.title}`}`;
}

function finalReviewNotice(steps: readonly PlannedStep[], closed: readonly string[]): string {
  const everyStepClosed = steps.length > 0 && steps.every((step) => closed.some((entry) => namesTheSameSlice(step.slice, entry)));
  if (!everyStepClosed) return "Empieza la revisión final.";
  return `${steps.length === 1 ? "El único paso está listo" : `Los ${steps.length} pasos están listos`}. Empieza la revisión final.`;
}

function positionOf(steps: readonly PlannedStep[], slice: string): number {
  return steps.findIndex((step) => namesTheSameSlice(step.slice, slice));
}
