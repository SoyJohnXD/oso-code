import path from "node:path";
import { ANNOUNCED_STEP_KEY } from "./known-keys.ts";
import { heldPlanIn, namesTheSameSlice, plannedStepsIn, repositoriesOfPlan, type PlannedStep } from "./plan.ts";
import { closedSlicesOf } from "./slice-ledger.ts";
import { readStateFile, readValue, stateFileFor, stateFilesOfSession, stateSays, stateValue, withLock, writeStatePairs } from "./store.ts";

const FINAL_REVIEW = "close";

type Run = Readonly<{ slice: string; announced: string }>;

/**
 * The line that tells the operator a step began, once per step, in whichever repository the session
 * holds a plan: asking again for the same step answers nothing, in this session or in one that
 * resumes it. A session with an unattended run in any repository gets no line.
 */
export function takeStepNotice(sessionId: string): string | undefined {
  const stateFiles = stateFilesOfSession(sessionId);
  if (stateFiles.some((stateFile) => readValue(stateFile, "auto") === "running")) return undefined;
  for (const stateFile of stateFiles) {
    if (unannouncedRunIn(stateFile, sessionId) === undefined) continue;
    const notice = withLock(stateFile, sessionId, () => announce(stateFile, sessionId));
    if (notice !== undefined) return notice;
  }
  return undefined;
}

function announce(stateFile: string, sessionId: string): string | undefined {
  const run = unannouncedRunIn(stateFile, sessionId);
  if (run === undefined) return undefined;
  const notice = noticeOf(run, stateFile);
  if (notice !== undefined) writeStatePairs(stateFile, [`${ANNOUNCED_STEP_KEY}=${run.slice}`], sessionId);
  return notice;
}

function unannouncedRunIn(stateFile: string, sessionId: string): Run | undefined {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !ownsAPlan(read.content, sessionId)) return undefined;
  const slice = stateValue(read.content, "active_slice");
  const announced = stateValue(read.content, ANNOUNCED_STEP_KEY);
  if (slice === "" || slice === "none" || slice === announced) return undefined;
  return { slice, announced };
}

function ownsAPlan(content: string, sessionId: string): boolean {
  return stateSays(content, "mode", "plan") && stateValue(content, "session") === sessionId;
}

function noticeOf({ slice, announced }: Run, stateFile: string): string | undefined {
  const held = heldPlanIn(stateFile);
  if (held.kind === "none" || held.approval !== "approved") return undefined;
  const steps = plannedStepsIn(held.current);
  const closed = closedSlicesOf(stateFile).map((entry) => entry.slice);
  if (slice === FINAL_REVIEW) {
    const reviewed = held.root === undefined ? undefined : oneOfSeveralRepositories(held.current, held.root, stateFile);
    return reviewed === undefined ? finalReviewNotice(steps, closed) : `Empieza la revisión final de ${path.basename(reviewed)}.`;
  }
  const position = positionOf(steps, slice);
  const step = steps[position - 1];
  if (step === undefined) return undefined;
  const finished = closed.some((entry) => namesTheSameSlice(entry, announced)) ? `Paso ${positionOf(steps, announced)} listo. ` : "";
  return `${finished}Paso ${position} de ${steps.length}${step.title === "" ? "" : `: ${step.title}`}`;
}

function oneOfSeveralRepositories(document: string, root: string, stateFile: string): string | undefined {
  const others = repositoriesOfPlan(document, root);
  return others.length === 0 ? undefined : [root, ...others].find((repository) => stateFileFor(repository) === stateFile);
}

function finalReviewNotice(steps: readonly PlannedStep[], closed: readonly string[]): string {
  const everyStepClosed = steps.length > 0 && steps.every((step) => closed.some((entry) => namesTheSameSlice(step.slice, entry)));
  if (!everyStepClosed) return "Empieza la revisión final.";
  return `${steps.length === 1 ? "El único paso está listo" : `Los ${steps.length} pasos están listos`}. Empieza la revisión final.`;
}

function positionOf(steps: readonly PlannedStep[], slice: string): number {
  return steps.findIndex((step) => namesTheSameSlice(step.slice, slice)) + 1;
}
