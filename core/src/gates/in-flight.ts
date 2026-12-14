import path from "node:path";
import type { BackgroundTasks } from "../hosts/background-tasks.ts";
import { NO_VERDICT, type GateOutcome, type HookEnvelope, type NoVerdictVerdict } from "../hosts/envelope.ts";
import { gateRow, type GateId } from "../routes/routes.ts";
import {
  forgetAgent,
  markEndedWithoutNotice,
  readRegistry,
  recordCompletion,
  registeredIdsIn,
  writeRegisteredAgent,
  type RegisteredAgent,
  type RegistryReading,
  type UnreadableEntry,
} from "../state/in-flight-registry.ts";
import {
  completedAgentsLogOf,
  inFlightRegistryOf,
  isDirectory,
  isNameToken,
  isoTimestamp,
  jsonObjectOf,
  readFileIfPresent,
  stateFileFor,
} from "../state/store.ts";
import { captureVerifierReport, isVerifierAgent } from "../verdict/capture.ts";
import { parseAgentVerdict } from "../verdict/grammar.ts";
import { recordUsage, roleOfAgent } from "../verdict/usage.ts";
import {
  hookSessionId,
  ownRunState,
  RUN_ARMED,
  sanitizeSession,
  stateValue,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";

export type InFlightResolution = Readonly<{
  agentIds: readonly string[];
  endedWithoutNotice: readonly string[];
  unreadable: readonly UnreadableEntry[];
}>;

type SessionRun = Readonly<{ sessionId: string; stateFile: string }>;

type ReportedAgent = Readonly<{ agentId: string; agentType: string }>;

type Sighting = Readonly<{
  registry: string | undefined;
  registered: RegistryReading;
  reported: readonly ReportedAgent[] | undefined;
  stoppingAgentId: string | undefined;
}>;

const SUBAGENT_TASK = "subagent";
const SUBAGENT_STOP_EVENT = "SubagentStop";
const SUBAGENT_HANDBACK_TOOL = "SubagentHandback";
const NOTHING_REGISTERED: RegistryReading = { agents: [], unreadable: [] };

export const SUBAGENT_START_GATE: GateDefinition<NoVerdictVerdict> = {
  gate: "subagentstart",
  errorSubject: "the in-flight registry's subagent-start gate",
  judge: registerStartedAgent,
};

export const SUBAGENT_STOP_GATE: GateDefinition<NoVerdictVerdict> = {
  gate: "subagentstop",
  errorSubject: "the in-flight registry's subagent-stop gate",
  judge: forgetStoppedAgent,
};

function registerStartedAgent({ envelope }: GateRequest): GateOutcome<NoVerdictVerdict> {
  const run = armedRunOf(envelope);
  if (run === undefined) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstart");
  writeRegisteredAgent(inFlightRegistryOf(run.stateFile, run.sessionId), {
    agentId: envelope.agentId,
    agentType: envelope.agentType,
    transcriptPath: derivedTranscriptPath(envelope, envelope.agentId),
    startedAt: isoTimestamp(),
  });
  return NO_VERDICT;
}

function forgetStoppedAgent({ envelope }: GateRequest): GateOutcome<NoVerdictVerdict> {
  captureVerifierStop(envelope);
  recordSubagentUsage(envelope);
  const run = armedRunOf(envelope);
  if (run === undefined) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstop");
  forgetAgent(inFlightRegistryOf(run.stateFile, run.sessionId), envelope.agentId);
  recordCompletion(completedAgentsLogOf(run.stateFile, run.sessionId), envelope.agentId);
  flagEndedWithoutNotice(envelope);
  return NO_VERDICT;
}

function recordSubagentUsage(envelope: HookEnvelope): void {
  const session = hookSessionId(envelope);
  if (session === "" || !isDirectory(envelope.cwd) || !isNameToken(envelope.agentId)) return;
  recordUsage({
    stateFile: stateFileFor(envelope.cwd),
    session,
    scope: "subagent",
    agent: envelope.agentId,
    role: roleOfAgent(envelope.agentType),
    transcript: agentTranscriptOf(envelope),
  });
}

function captureVerifierStop(envelope: HookEnvelope): void {
  if (!isVerifierAgent(envelope.agentType)) return;
  const transcript = agentTranscriptOf(envelope);
  captureVerifierReport({
    host: envelope.caller.host,
    cwd: envelope.cwd,
    session: hookSessionId(envelope),
    model: launchedModelOf(transcript),
    report: verifierReportOf(envelope.lastAssistantMessage, transcript),
  });
}

function agentTranscriptOf(envelope: HookEnvelope): string {
  return isNameToken(envelope.agentId) ? derivedTranscriptPath(envelope, envelope.agentId) : "";
}

function verifierReportOf(finalMessage: string, transcript: string): string {
  return parseAgentVerdict(finalMessage).verdict === undefined ? handbackReportOf(transcript) : finalMessage;
}

function handbackReportOf(transcript: string): string {
  if (transcript === "") return "";
  const lines = (readFileIfPresent(transcript, "skip") ?? "").split("\n");
  const messages = lines.flatMap(handbackMessagesIn);
  return messages.at(-1) ?? "";
}

function handbackMessagesIn(line: string): string[] {
  const content = (jsonObjectOf(line)?.["message"] as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return [];
  const blocks: Array<{ type?: unknown; name?: unknown; input?: { message?: unknown } } | null> = content;
  return blocks
    .filter((block) => block?.type === "tool_use" && block.name === SUBAGENT_HANDBACK_TOOL)
    .map((block) => block?.input?.message)
    .filter((message): message is string => typeof message === "string");
}

function launchedModelOf(transcript: string): string | null {
  if (transcript === "") return null;
  const meta = readFileIfPresent(transcript.replace(/\.jsonl$/, ".meta.json"), "skip");
  const model = meta === undefined ? undefined : jsonObjectOf(meta)?.["model"];
  return typeof model === "string" ? model : null;
}

export function resolveInFlight(envelope: HookEnvelope): InFlightResolution {
  const sighting = sightingOf(envelope);
  const { agents, unreadable } = sighting.registered;
  if (sighting.reported === undefined) {
    const agentIds = registeredIdsIn(sighting.registered).filter((agentId) => agentId !== sighting.stoppingAgentId);
    return { agentIds, endedWithoutNotice: [], unreadable };
  }
  return {
    agentIds: sighting.reported.map((agent) => agent.agentId),
    endedWithoutNotice: [...flaggedIn(agents), ...newlyEndedIn(sighting)],
    unreadable,
  };
}

export function flagEndedWithoutNotice(envelope: HookEnvelope): void {
  const sighting = sightingOf(envelope);
  const { registry } = sighting;
  if (registry === undefined) return;
  for (const agentId of newlyEndedIn(sighting)) markEndedWithoutNotice(registry, agentId);
}

export function adoptUnregistered(envelope: HookEnvelope): void {
  const sighting = sightingOf(envelope);
  const { registry, reported } = sighting;
  if (registry === undefined || reported === undefined) return;
  const known = registeredIdsIn(sighting.registered);
  const unregisteredAgents = reported.filter(({ agentId }) => isNameToken(agentId) && !known.includes(agentId));
  for (const agent of unregisteredAgents) {
    writeRegisteredAgent(registry, {
      ...agent,
      transcriptPath: derivedTranscriptPath(envelope, agent.agentId),
      startedAt: isoTimestamp(),
    });
  }
}

function sightingOf(envelope: HookEnvelope): Sighting {
  const registry = registryOf(envelope);
  const stoppingAgentId = stoppingAgentOf(envelope);
  return {
    registry,
    registered: registry === undefined ? NOTHING_REGISTERED : readRegistry(registry),
    reported: reportedInFlight(envelope.backgroundTasks)?.filter((agent) => agent.agentId !== stoppingAgentId),
    stoppingAgentId,
  };
}

function newlyEndedIn({ registered, reported, stoppingAgentId }: Sighting): string[] {
  if (reported === undefined) return [];
  const stillReported = (agentId: string): boolean => reported.some((agent) => agent.agentId === agentId);
  return registered.agents
    .filter((agent) => !agent.endedWithoutNotice && agent.agentId !== stoppingAgentId && !stillReported(agent.agentId))
    .map((agent) => agent.agentId);
}

function stoppingAgentOf(envelope: HookEnvelope): string | undefined {
  return envelope.hookEventName === SUBAGENT_STOP_EVENT ? envelope.agentId : undefined;
}

function reportedInFlight(backgroundTasks: BackgroundTasks): ReportedAgent[] | undefined {
  switch (backgroundTasks.kind) {
    case "array":
      return backgroundTasks.tasks
        .filter((task) => task.type === SUBAGENT_TASK)
        .map((task) => ({ agentId: task.id, agentType: task.agentType }));
    case "object":
      return backgroundTasks.active.map((agentId) => ({ agentId, agentType: "" }));
    case "absent":
    case "unrecognized":
      return undefined;
  }
}

function flaggedIn(registered: readonly RegisteredAgent[]): string[] {
  return registered.filter((agent) => agent.endedWithoutNotice).map((agent) => agent.agentId);
}

function registryOf(envelope: HookEnvelope): string | undefined {
  const run = sessionRunOf(envelope);
  return run === undefined ? undefined : inFlightRegistryOf(run.stateFile, run.sessionId);
}

function armedRunOf(envelope: HookEnvelope): SessionRun | undefined {
  const run = sessionRunOf(envelope);
  if (run === undefined) return undefined;
  const content = ownRunState(run.stateFile, run.sessionId);
  return content !== undefined && stateValue(content, "auto") === RUN_ARMED ? run : undefined;
}

function sessionRunOf(envelope: HookEnvelope): SessionRun | undefined {
  const sessionId = hookSessionId(envelope);
  if (sessionId === "" || !isDirectory(envelope.cwd)) return undefined;
  return { sessionId, stateFile: stateFileFor(envelope.cwd) };
}

function derivedTranscriptPath(envelope: HookEnvelope, agentId: string): string {
  const sessionId = sanitizeSession(envelope.sessionId);
  if (envelope.transcriptPath === "" || sessionId === "") return "";
  return path.join(path.dirname(envelope.transcriptPath), sessionId, "subagents", `agent-${agentId}.jsonl`);
}

function unregistered(envelope: HookEnvelope, gate: GateId): GateOutcome<NoVerdictVerdict> {
  const route = gateRow(gate);
  return {
    verdict: { kind: "noVerdict" },
    events: [
      {
        event: "in-flight-unregistered",
        session: hookSessionId(envelope),
        command: envelope.agentId,
        gate: route.script,
        hookEvent: route.event,
      },
    ],
  };
}
