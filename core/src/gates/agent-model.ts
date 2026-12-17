import type { GateOutcome, HookEnvelope } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { APPLIER_AGENT_BY_TIER } from "../prose/routes.ts";
import { launchesFileFor, launchWindowStartOf, openLaunches, readLaunchLog } from "../verdict/launch.ts";
import { readVerdicts, verdictsFileFor } from "../verdict/record.ts";
import {
  consumeStrongLaunchReason,
  FORK_AGENT,
  strongLaunchesFileFor,
  strongModelClassOf,
  type StrongClass,
} from "../verdict/strong-launch.ts";
import {
  armedFlowOwnedBy,
  denied,
  osoStateRemedy,
  stateValue,
  strictestOverSessionStates,
  type GateDefinition,
  type GateRequest,
  type SessionState,
} from "./preflight.ts";

export const AGENT_MODEL_GATE: GateDefinition = {
  gate: "agentmodel",
  errorSubject: "the agent-model gate",
  judge: judgeAgentLaunch,
};

type StrongLaunch = Readonly<{
  stateFile: string;
  activeSlice: string | null;
  session: string;
  subagentType: string;
  strongClass: StrongClass;
}>;

function judgeAgentLaunch({ envelope }: GateRequest): GateOutcome {
  if (envelope.agentId !== "") return ALLOWED;
  return strictestOverSessionStates("agentmodel", envelope, (state) => judgeLaunchUnder(envelope, state));
}

function judgeLaunchUnder(envelope: HookEnvelope, state: SessionState): GateOutcome {
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;

  const { subagentType, subagentModel } = envelope;
  if (subagentModel === "") return refused(envelope, session, theModelIsUnnamed(envelope.toolName, session));
  const strongClass = strongModelClassOf(subagentModel) ?? (subagentType === FORK_AGENT ? FORK_AGENT : undefined);
  if (strongClass === undefined) return ALLOWED;
  if (isJustified({ stateFile, activeSlice: activeSliceOf(content), session, subagentType, strongClass })) return ALLOWED;
  return refused(envelope, session, theStrongLaunchIsUnjustified(envelope, session, strongClass));
}

function activeSliceOf(content: string): string | null {
  const slice = stateValue(content, "active_slice");
  return slice === "" || slice === "none" ? null : slice;
}

function isJustified(launch: StrongLaunch): boolean {
  return (
    hasOpenStrongApplierLaunch(launch) ||
    consumeStrongLaunchReason(strongLaunchesFileFor(launch.stateFile), launch.session, launch.strongClass)
  );
}

function hasOpenStrongApplierLaunch(launch: StrongLaunch): boolean {
  if (!isApplierAgent(launch.subagentType)) return false;
  const entries = readVerdicts(verdictsFileFor(launch.stateFile)).entries;
  const log = readLaunchLog(launchesFileFor(launch.stateFile));
  return openLaunches(log, launchWindowStartOf(entries, launch.activeSlice)).some(
    (open) => open.session === launch.session && strongModelClassOf(open.model) === launch.strongClass,
  );
}

const APPLIER_AGENTS = Object.values(APPLIER_AGENT_BY_TIER);

function isApplierAgent(subagentType: string): boolean {
  return APPLIER_AGENTS.some((agent) => subagentType === agent || subagentType.endsWith(`:${agent}`));
}

function refused(envelope: HookEnvelope, session: string, message: string): GateOutcome {
  return denied({
    gate: "agentmodel",
    message,
    event: "agent-model-denied",
    session,
    detail: [envelope.toolName, envelope.subagentType, envelope.subagentModel].filter((part) => part !== "").join(" "),
  });
}

const LIGHTER_RELAUNCH =
  "Relaunch naming model: sonnet for volume work, haiku for point lookups, " +
  "and subagent_type oso-code:oso-explorer for read-only mapping.";

function theModelIsUnnamed(toolName: string, session: string): string {
  return (
    `oso-code: an oso flow is armed in this session, so a ${toolName} launch from the main thread must name its model, ` +
    `and this one names none. ${LIGHTER_RELAUNCH} ` +
    "An opus or fable launch, or a fork, also needs its justification registered first: " +
    `${osoStateRemedy(session, "applier-launch <slice> opus <effort> <risk>")} for a strong applier, ` +
    `or ${osoStateRemedy(session, "strong-launch <model> <reason>")} for one launch.`
  );
}

function theStrongLaunchIsUnjustified(envelope: HookEnvelope, session: string, strongClass: StrongClass): string {
  const reasonRemedy = `${osoStateRemedy(session, `strong-launch ${strongClass} <reason>`)} for this one launch`;
  if (strongClass === FORK_AGENT) {
    return (
      `oso-code: an oso flow is armed in this session, so a ${envelope.toolName} fork from the main thread, ` +
      "which inherits the session model, needs a justification, and no unused strong-launch reason names a fork. " +
      `${LIGHTER_RELAUNCH} Or register the reason first: ${reasonRemedy}.`
    );
  }
  return (
    `oso-code: an oso flow is armed in this session, so a ${envelope.toolName} launch on ${envelope.subagentModel} ` +
    `from the main thread needs a justification, and none is registered: no open applier launch of this session's armed slice runs on ${strongClass}, ` +
    "and no unused strong-launch reason names it. " +
    `${LIGHTER_RELAUNCH} Or register the justification first: ` +
    `${osoStateRemedy(session, `applier-launch <slice> ${strongClass} <effort> <risk>`)} for a strong applier, or ${reasonRemedy}.`
  );
}
