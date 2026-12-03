import type { GateOutcome } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { stateFileFor } from "../state/store.ts";
import {
  denied,
  deniedForUnusableState,
  foreignOwner,
  hookSessionId,
  holdsMode,
  osoStateRemedy,
  payloadUnparseable,
  readArmedState,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";

export const WAKEUP_GATE: GateDefinition = {
  gate: "wakeup",
  errorSubject: "the timed-wait gate",
  judge: judgeTimedWait,
};

function judgeTimedWait({ envelope }: GateRequest): GateOutcome {
  const session = hookSessionId(envelope);
  if (session === "") return payloadUnparseable();

  const stateFile = stateFileFor(envelope.cwd);
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return ALLOWED;
  if (state.kind === "unusable") return deniedForUnusableState("wakeup", stateFile, session);
  if (foreignOwner(state.content, session) !== undefined || !holdsMode(state.content)) return ALLOWED;

  return denied({
    gate: "wakeup",
    message: theCompletionNotificationIsTheWait(envelope.toolName, session),
    event: "timed-wait-denied",
    session,
    detail: envelope.toolName,
  });
}

function theCompletionNotificationIsTheWait(toolName: string, session: string): string {
  return (
    `oso-code: an oso flow is armed in this session, so ${toolName} is refused: ` +
    "a delegation's completion notification is the wait. " +
    "With no own work and no unread report, end your turn; the report re-invokes you. " +
    `To schedule a timer anyway, close the flow first (${osoStateRemedy(session, "close")}).`
  );
}
