import { receiptGovernsCommit, thinPlaceOf, untilGreenMessage, verifyIsGreen } from "../gates/commit.ts";
import { armedFlowOwnedBy, displacedMessage, displacingSession, readArmedState, sanitizeSession, unusableStateMessage } from "../gates/preflight.ts";
import { gateErrorText } from "../hosts/hook-run.ts";
import { logEvent, resumeHoldRefusal, stateFileFor, type LoggedEvent } from "../state/store.ts";
import { stagedTreeOf, thinCommitRefusal } from "../verdict/green-receipt.ts";
import { outOfPlanWarning } from "../verdict/scope.ts";

type PreCommitRun = Readonly<{ exit: number; stderr: string; events: readonly LoggedEvent[] }>;

const COMMIT_PROCEEDS: PreCommitRun = { exit: 0, stderr: "", events: [] };
const ABORTED_EXIT = 1;
const HOOK_ERROR_EXIT = 2;

function preCommitRun(cwd: string, marker: string): PreCommitRun {
  const session = sanitizeSession(marker);
  if (session === "") return COMMIT_PROCEEDS;

  const stateFile = stateFileFor(cwd);
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return COMMIT_PROCEEDS;
  if (state.kind === "unusable") {
    return aborted(unusableStateMessage(stateFile, session), "state-unreadable", session);
  }
  const displacer = displacingSession(state.content, session);
  if (displacer !== undefined) return aborted(displacedMessage(displacer), "commit-denied", session);
  if (!armedFlowOwnedBy(state.content, session)) return COMMIT_PROCEEDS;
  const held = resumeHoldRefusal(stateFile);
  if (held !== undefined) return aborted(`oso-code: ${held}.`, "commit-denied", session);
  if (receiptGovernsCommit(cwd, state.content)) {
    const place = thinPlaceOf(stateFile, state.content, session, stagedTreeOf(cwd));
    const refusal = thinCommitRefusal(cwd, place);
    if (refusal !== undefined) return aborted(`oso-code: ${refusal}.`, "commit-denied", session);
    const warning = place.slice === undefined ? undefined : outOfPlanWarning(cwd, stateFile, session, place.slice);
    return warning === undefined ? COMMIT_PROCEEDS : { exit: 0, stderr: `${warning}\n`, events: [{ event: "out-of-plan", session }] };
  }
  if (verifyIsGreen(state.content)) return COMMIT_PROCEEDS;
  return aborted(untilGreenMessage(state.content), "commit-denied", session);
}

function commitMarkerIn(environment: Readonly<Record<string, string | undefined>>): string {
  const named = environment["CLAUDE_CODE_SESSION_ID"];
  if (named !== undefined && named !== "") return named;
  return environment["OSO_AGENT"] ?? "";
}

function aborted(reason: string, event: string, session: string): PreCommitRun {
  return { exit: ABORTED_EXIT, stderr: `${reason}\n`, events: [{ event, session }] };
}

function hookFailedClosed(cause: unknown): PreCommitRun {
  const explained = cause instanceof Error ? cause.message : String(cause);
  return {
    exit: HOOK_ERROR_EXIT,
    stderr: `${gateErrorText("the commit hook")}oso-code: cause: ${explained}\n`,
    events: [],
  };
}

function attemptPreCommit(): PreCommitRun {
  try {
    return preCommitRun(process.cwd(), commitMarkerIn(process.env));
  } catch (cause) {
    return hookFailedClosed(cause);
  }
}

const run = attemptPreCommit();
if (run.stderr !== "") process.stderr.write(run.stderr);
for (const event of run.events) logEvent(event);
process.exit(run.exit);
