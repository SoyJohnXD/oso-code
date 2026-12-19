import type { GateOutcome } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import {
  denied,
  displacedMessage,
  displacingSession,
  foreignOwner,
  osoStateRemedy,
  repositoryDirectoryOfFile,
  sessionStateFor,
  stateRecords,
  stateSays,
  type GateDefinition,
  type GateRequest,
  writeTargetsOf,
} from "./preflight.ts";

export const EDITS_GATE: GateDefinition = {
  gate: "edits",
  errorSubject: "the slice gate",
  judge: judgeEdits,
};

function judgeEdits({ envelope }: GateRequest): GateOutcome {
  const targets = envelope.filePath !== "" ? [envelope.filePath] : writeTargetsOf(envelope);
  const directories = new Set((targets.length === 0 ? [""] : targets).map((target) => repositoryDirectoryOfFile(envelope.cwd, target)));
  for (const directory of directories) {
    const outcome = judgeEditIn(envelope, directory, targets.join(", "));
    if (outcome.verdict.kind !== "allow" || (outcome.events?.length ?? 0) > 0) return outcome;
  }
  return ALLOWED;
}

function judgeEditIn(envelope: GateRequest["envelope"], directory: string, detail: string): GateOutcome {
  const state = sessionStateFor("edits", envelope, directory);
  if (state.kind === "settled") return state.outcome;
  const { session, content } = state;

  const displacer = displacingSession(content, session);
  if (displacer !== undefined) {
    return denied({ gate: "edits", message: displacedMessage(displacer), event: "edit-denied", session, detail });
  }
  if (!planAwaitsItsSlice(content, session)) return ALLOWED;

  return denied({
    gate: "edits",
    message: `oso-code: plan mode is active but no slice is active. Activate it first (${sliceArmingRemedy(session)}), then retry the edit.`,
    event: "edit-denied",
    session,
    detail,
  });
}

export function planAwaitsItsSlice(stateContent: string, session: string): boolean {
  if (foreignOwner(stateContent, session) !== undefined) return false;
  return stateSays(stateContent, "mode", "plan") && !aSliceIsActive(stateContent);
}

export function sliceArmingRemedy(session: string): string {
  return osoStateRemedy(session, "set active_slice=<n>");
}

function aSliceIsActive(stateContent: string): boolean {
  const slices = stateRecords(stateContent, "active_slice");
  return slices.some((slice) => slice !== "") && !slices.includes("none");
}
