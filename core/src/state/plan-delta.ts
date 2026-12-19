import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { planDeltaOf, renderPlanDelta } from "../plan/delta.ts";
import { DELTA_CANDIDATE_KEY } from "./known-keys.ts";
import { heldPlanOf, PlanFailure } from "./plan.ts";
import * as store from "./store.ts";


export function planDeltaReport(cwd: string, sessionId: string, file: string): string {
  const stateFile = store.armableStateFileFor(cwd);
  const candidate = candidateText(cwd, file);
  if (candidate.length === 0) throw new PlanFailure("plan-delta requires a non-empty candidate document");
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = heldPlanOf(cwd);
    if (held.kind !== "held" || held.approval !== "approved") throw new PlanFailure("plan-delta requires an approved plan");
    const pending = store.readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "";
    if (pending !== "") {
      throw new PlanFailure(`a delta candidate (${pending}) is already pending; publish it or run oso-state cancel-delta first`);
    }
    const report = renderPlanDelta(planDeltaOf({ base: held.document, next: candidate, current: held.current }));
    store.writeStatePairs(stateFile, [`${DELTA_CANDIDATE_KEY}=${store.sha256Hex(candidate)}`], sessionId);
    store.logEvent({ event: "plan-delta-candidate", session: sessionId, command: store.sha256Hex(candidate) });
    return report;
  });
}

function candidateText(cwd: string, file: string): string {
  try {
    return readFileSync(path.resolve(cwd, file), "utf8");
  } catch (cause) {
    throw new PlanFailure(`plan-delta cannot read ${file}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export function runCancelDelta(cwd: string, sessionId: string): number {
  const stateFile = store.armableStateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    if ((store.readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "") === "") throw new PlanFailure("cancel-delta found no pending delta candidate");
    store.writeStatePairs(stateFile, [], sessionId, [DELTA_CANDIDATE_KEY]);
    store.logEvent({ event: "plan-delta-cancelled", session: sessionId });
    return 0;
  });
}
