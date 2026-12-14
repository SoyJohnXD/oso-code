import type { GateOutcome, HookEnvelope } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { integrationVerifierTierOfWave } from "../install/profile.ts";
import { APPLIER_AGENT_BY_TIER } from "../prose/routes.ts";
import { wavesFileFor } from "../state/store.ts";
import { isVerifierAgent } from "../verdict/capture.ts";
import { launchesFileFor, openLaunches, readLaunchLog, type LaunchLog } from "../verdict/launch.ts";
import {
  consumeStrongLaunchReason,
  FORK_AGENT,
  strongLaunchesFileFor,
  strongModelClassOf,
  type StrongClass,
} from "../verdict/strong-launch.ts";
import { newestWave, readWaveLog, type WaveRecord } from "../verdict/wave.ts";
import {
  armedFlowOwnedBy,
  denied,
  osoStateRemedy,
  sessionStateFor,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";

export const AGENT_MODEL_GATE: GateDefinition = {
  gate: "agentmodel",
  errorSubject: "the agent-model gate",
  judge: judgeAgentLaunch,
};

type StrongLaunch = Readonly<{
  workingDirectory: string;
  stateFile: string;
  session: string;
  subagentType: string;
  strongClass: StrongClass;
}>;

type LaunchHistory = Readonly<{ log: LaunchLog; wave: WaveRecord | undefined }>;

function judgeAgentLaunch({ envelope }: GateRequest): GateOutcome {
  if (envelope.agentId !== "") return ALLOWED;
  const state = sessionStateFor("agentmodel", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;

  const { subagentType, subagentModel } = envelope;
  if (subagentModel === "") return refused(envelope, session, theModelIsUnnamed(envelope.toolName, session));
  const strongClass = strongModelClassOf(subagentModel) ?? (subagentType === FORK_AGENT ? FORK_AGENT : undefined);
  if (strongClass === undefined) return ALLOWED;
  if (isJustified({ workingDirectory: envelope.cwd, stateFile, session, subagentType, strongClass })) return ALLOWED;
  return refused(envelope, session, theStrongLaunchIsUnjustified(envelope, session, strongClass));
}

function isJustified(launch: StrongLaunch): boolean {
  const history: LaunchHistory = {
    log: readLaunchLog(launchesFileFor(launch.stateFile)),
    wave: newestWave(readWaveLog(wavesFileFor(launch.stateFile))),
  };
  return (
    hasOpenStrongApplierLaunch(history, launch) ||
    isStrongIntegrationVerifier(history, launch) ||
    consumeStrongLaunchReason(strongLaunchesFileFor(launch.stateFile), launch.session, launch.strongClass)
  );
}

function hasOpenStrongApplierLaunch({ log, wave }: LaunchHistory, launch: StrongLaunch): boolean {
  if (!isApplierAgent(launch.subagentType)) return false;
  const sinceWave = wave === undefined ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  return openLaunches(log, sinceWave).some(
    (open) => open.session === launch.session && strongModelClassOf(open.model) === launch.strongClass,
  );
}

const APPLIER_AGENTS = Object.values(APPLIER_AGENT_BY_TIER);

function isApplierAgent(subagentType: string): boolean {
  return APPLIER_AGENTS.some((agent) => subagentType === agent || subagentType.endsWith(`:${agent}`));
}

function isStrongIntegrationVerifier({ log, wave }: LaunchHistory, launch: StrongLaunch): boolean {
  if (launch.strongClass === FORK_AGENT || !isVerifierAgent(launch.subagentType) || wave === undefined) return false;
  return integrationVerifierTierOfWave(launch.workingDirectory, wave, log) === "strong";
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
    `from the main thread needs a justification, and none is registered: no open applier launch of this session runs on ${strongClass}, ` +
    "no oso verifier is due on the strong integration tier, and no unused strong-launch reason names it. " +
    `${LIGHTER_RELAUNCH} Or register the justification first: ` +
    `${osoStateRemedy(session, `applier-launch <slice> ${strongClass} <effort> <risk>`)} for a strong applier, or ${reasonRemedy}.`
  );
}
