import { dirname, isAbsolute, resolve } from "node:path";
import type { Plugin } from "@opencode/plugin";
import {
  APPLIER_AGENT_BY_TIER,
  APPLIER_PROOF_HEADER,
  parseAgentVerdict,
  type ParsedAgentVerdict,
  VERIFIER_AGENT,
} from "@oso-code/core";
import { commonDirOf, roleOf } from "./identity.ts";
import { captureOpenCodeVerifierReport } from "./verdict-capture.ts";

export type WaveAgent = "applier" | "verifier";

export interface SingleChildLaunch {
  worktree: string;
  agent: WaveAgent;
  prompt: string;
  hostAgent: string;
  applierProof?: string;
}

export interface BatchPacket {
  slice: string;
  goal: string;
  files: string;
  worktree: string;
  sliceStart: string;
  criteria: string;
  decisionBlock: string;
  applierProof: string;
}

export interface BatchChildLaunch {
  agent: "verifier";
  prompt: string;
  packets: readonly BatchPacket[];
}

export interface ContinuedChildLaunch {
  session: string;
  agent: WaveAgent;
  prompt: string;
  applierProof?: string;
}

export type WaveChildLaunch = SingleChildLaunch | BatchChildLaunch | ContinuedChildLaunch;

export interface WaveChildLaunched {
  outcome: "launched";
  worktree: string;
  agent: WaveAgent;
  sessionID: string;
}

export interface WaveChildReported {
  outcome: "reported";
  worktree: string;
  agent: WaveAgent;
  sessionID: string;
  verdict: ParsedAgentVerdict;
  raw: string;
}

export interface WaveChildBlocked {
  outcome: "blocked";
  worktree?: string;
  agent: WaveAgent;
  sessionID?: string;
  reason: string;
}

export type WaveChildStart = WaveChildLaunched | WaveChildBlocked;

export type WaveChildReport = (WaveChildReported | WaveChildBlocked) & { sessionID: string };

export interface PinnedSession {
  id: string;
  directory: string;
}

export interface ChildSessionRecord extends PinnedSession {
  parentSessionID: string;
  hostAgent: string;
}

export interface SessionTransport {
  create(request: { directory: string; title: string; parentSessionID: string; hostAgent: string }): Promise<PinnedSession>;
  find(request: { sessionID: string }): Promise<ChildSessionRecord>;
  send(request: { sessionID: string; prompt: string }): Promise<void>;
  awaitReply(request: { sessionID: string }): Promise<string>;
  interrupt(request: { sessionID: string }): Promise<void>;
}

export interface ChildReportRail {
  expect(childSessionID: string): void;
  deliver(report: WaveChildReport): Promise<void>;
}

export interface WaveRequest {
  launches: readonly WaveChildLaunch[];
  transport: SessionTransport;
  rail: ChildReportRail;
  projectDirectory: string;
  parentSessionID: string;
  timeoutMs: number;
}

export async function launchWave(request: WaveRequest): Promise<WaveChildStart[]> {
  const pinned = await pinEveryChildSession(request);
  return Promise.all(pinned.map((child) => startChild(child, request)));
}

type PinnedChild =
  | { state: "pinned"; launch: WaveChildLaunch; sessionID: string; directory: string }
  | { state: "unpinnable"; launch: WaveChildLaunch; directory?: string; reason: string };

type LaunchedChild = Extract<PinnedChild, { state: "pinned" }>;

interface TreeScope {
  projectCommonDir: string;
  mainCheckoutAllowed: boolean;
}

function pinEveryChildSession(request: WaveRequest): Promise<PinnedChild[]> {
  const scope: TreeScope = {
    projectCommonDir: commonDirOf(request.projectDirectory),
    mainCheckoutAllowed: isSingleApplierCall(request.launches),
  };
  return Promise.all(request.launches.map((launch) => pinChildSession(launch, scope, request)));
}

function isSingleApplierCall(launches: readonly WaveChildLaunch[]): boolean {
  return launches.length === 1 && launches[0]?.agent === "applier";
}

function isBatch(launch: WaveChildLaunch): launch is BatchChildLaunch {
  return "packets" in launch;
}

function isContinuation(launch: WaveChildLaunch): launch is ContinuedChildLaunch {
  return "session" in launch;
}

function childDirectory(launch: SingleChildLaunch | BatchChildLaunch, projectDirectory: string): string {
  return isBatch(launch) ? projectDirectory : launch.worktree;
}

async function pinChildSession(launch: WaveChildLaunch, scope: TreeScope, request: WaveRequest): Promise<PinnedChild> {
  if (isContinuation(launch)) {
    return findChildSession(launch, scope, request);
  }
  const directory = childDirectory(launch, request.projectDirectory);
  const rejection = launchRejection(launch, scope);
  if (rejection !== undefined) {
    return { state: "unpinnable", launch, directory, reason: rejection };
  }
  const hostAgent = isBatch(launch) ? VERIFIER_AGENT : launch.hostAgent;
  try {
    const session = await withinBound(
      () => request.transport.create({
        directory,
        title: `${hostAgent} in ${directory}`,
        parentSessionID: request.parentSessionID,
        hostAgent,
      }),
      request.timeoutMs,
    );
    if (session.directory !== directory) {
      return {
        state: "unpinnable",
        launch,
        directory,
        reason: `the host pinned the child session to ${session.directory}, not to ${directory}`,
      };
    }
    return { state: "pinned", launch, sessionID: session.id, directory };
  } catch (error) {
    return { state: "unpinnable", launch, directory, reason: `the child session could not be created: ${messageOf(error)}` };
  }
}

async function findChildSession(launch: ContinuedChildLaunch, scope: TreeScope, request: WaveRequest): Promise<PinnedChild> {
  let record: ChildSessionRecord;
  try {
    record = await withinBound(() => request.transport.find({ sessionID: launch.session }), request.timeoutMs);
  } catch (error) {
    return { state: "unpinnable", launch, reason: `session ${launch.session} cannot be continued: ${messageOf(error)}` };
  }
  const rejection = continuationRejection(launch, record, scope, request);
  if (rejection !== undefined) {
    return { state: "unpinnable", launch, directory: record.directory, reason: rejection };
  }
  return { state: "pinned", launch, sessionID: record.id, directory: record.directory };
}

function continuationRejection(
  launch: ContinuedChildLaunch,
  record: ChildSessionRecord,
  scope: TreeScope,
  request: WaveRequest,
): string | undefined {
  if (record.parentSessionID !== request.parentSessionID) {
    return `session ${launch.session} is not a child of this session`;
  }
  if (agentKindOf(record.hostAgent) !== launch.agent) {
    return `session ${launch.session} runs ${record.hostAgent === "" ? "no named agent" : record.hostAgent}, not a ${launch.agent}`;
  }
  if (launch.agent === "verifier" && record.directory === request.projectDirectory) {
    return undefined;
  }
  return proofRejection(launch) ?? treeRejection(record.directory, scope);
}

function agentKindOf(hostAgent: string): WaveAgent | undefined {
  if (hostAgent === VERIFIER_AGENT) {
    return "verifier";
  }
  return Object.values(APPLIER_AGENT_BY_TIER).includes(hostAgent) ? "applier" : undefined;
}

function launchRejection(launch: SingleChildLaunch | BatchChildLaunch, scope: TreeScope): string | undefined {
  if (isBatch(launch)) {
    const packetScope = { ...scope, mainCheckoutAllowed: false };
    return launch.packets
      .map((packet) => treeRejection(packet.worktree, packetScope))
      .find((rejection) => rejection !== undefined);
  }
  return proofRejection(launch) ?? treeRejection(launch.worktree, scope);
}

function proofRejection({ agent, applierProof }: SingleChildLaunch | ContinuedChildLaunch): string | undefined {
  if (agent === "verifier" || applierProof === undefined) {
    return undefined;
  }
  return "applier_proof reaches a verifier child only, and this child runs as an applier";
}

function treeRejection(tree: string, scope: TreeScope): string | undefined {
  if (!isAbsolute(tree)) {
    return `${tree} is not an absolute path`;
  }
  const role = roleOf(tree);
  if (role === "root" && resolve(tree) === mainCheckoutOf(scope.projectCommonDir)) {
    return scope.mainCheckoutAllowed ? undefined : `${tree} is the main checkout, which only the single applier child of a call may run in`;
  }
  if (role !== "child") {
    return `${tree} is not a git worktree, it is ${role}`;
  }
  const worktreeCommonDir = commonDirOf(tree);
  if (worktreeCommonDir !== scope.projectCommonDir) {
    return `${tree} belongs to ${worktreeCommonDir}, not to this project at ${scope.projectCommonDir}`;
  }
  return undefined;
}

function mainCheckoutOf(commonDir: string): string {
  return dirname(commonDir);
}

async function startChild(child: PinnedChild, request: WaveRequest): Promise<WaveChildStart> {
  const { agent } = child.launch;
  if (child.state === "unpinnable") {
    return { outcome: "blocked", worktree: child.directory, agent, sessionID: continuedSessionOf(child.launch), reason: child.reason };
  }
  const { sessionID, directory } = child;
  try {
    await withinBound(() => request.transport.send({ sessionID, prompt: promptOf(child.launch) }), request.timeoutMs);
  } catch (error) {
    return { outcome: "blocked", worktree: directory, agent, sessionID, reason: `the child prompt was not admitted: ${messageOf(error)}` };
  }
  request.rail.expect(sessionID);
  void collectChildReport(child, request).then((report) => request.rail.deliver(report));
  return { outcome: "launched", worktree: directory, agent, sessionID };
}

function continuedSessionOf(launch: WaveChildLaunch): string | undefined {
  return isContinuation(launch) ? launch.session : undefined;
}

async function collectChildReport(child: LaunchedChild, request: WaveRequest): Promise<WaveChildReport> {
  const { launch, sessionID, directory } = child;
  try {
    const raw = await withinBound(() => request.transport.awaitReply({ sessionID }), request.timeoutMs);
    if (launch.agent === "verifier") {
      captureOpenCodeVerifierReport({ directory: request.projectDirectory, model: null, report: raw });
    }
    return { outcome: "reported", worktree: directory, agent: launch.agent, sessionID, verdict: parseAgentVerdict(raw), raw };
  } catch (error) {
    const unstopped = await interruptChild(sessionID, request.transport);
    const failure = `the child turn did not complete: ${messageOf(error)}`;
    return {
      outcome: "blocked",
      worktree: directory,
      agent: launch.agent,
      sessionID,
      reason: unstopped === undefined ? failure : `${failure}; ${unstopped}`,
    };
  }
}

function promptOf(launch: WaveChildLaunch): string {
  if (isBatch(launch)) {
    return [launch.prompt, ...launch.packets.map(packetSection)].join("\n\n");
  }
  const { prompt, applierProof } = launch;
  return applierProof === undefined ? prompt : `${prompt}\n\n${APPLIER_PROOF_HEADER}\n${applierProof}`;
}

function packetSection({ slice, goal, files, worktree, sliceStart, criteria, decisionBlock, applierProof }: BatchPacket): string {
  const body = [
    `GOAL:\n${goal}`,
    `EXPECTED FILES:\n${files}`,
    `WORKTREE PATH: ${worktree}`,
    `SLICE START: ${sliceStart}`,
    `CRITERIA:\n${criteria}`,
    `DECISION BLOCK:\n${decisionBlock}`,
    `${APPLIER_PROOF_HEADER}\n${applierProof}`,
  ].join("\n\n");
  return `=== slice packet: ${slice} ===\n${body}`;
}

const INTERRUPT_BOUND_MS = 10_000;

async function interruptChild(sessionID: string, transport: SessionTransport): Promise<string | undefined> {
  try {
    await withinBound(() => transport.interrupt({ sessionID }), INTERRUPT_BOUND_MS);
    return undefined;
  } catch (error) {
    return `the child session was left running: ${messageOf(error)}`;
  }
}

type HostSessions = Plugin.Context["session"];

type SessionMessages = Awaited<ReturnType<HostSessions["context"]>>;

type SessionMessage = SessionMessages[number];

function lastMessageOfType<Type extends SessionMessage["type"]>(
  messages: SessionMessages,
  type: Type,
): Extract<SessionMessage, { type: Type }> | undefined {
  return [...messages].reverse().find((message): message is Extract<SessionMessage, { type: Type }> => message.type === type);
}

export function pinnedSessionTransport(session: HostSessions): SessionTransport {
  return {
    create: async ({ directory, title, parentSessionID, hostAgent }) => {
      const { id } = await session.create({
        location: { directory },
        title,
        agent: hostAgent,
        parentID: parentSessionID === "" ? undefined : parentSessionID,
      });
      await session.move({ sessionID: id, directory });
      await session.wait({ sessionID: id });
      const pinned = await session.get({ sessionID: id });
      return { id, directory: pinned.location.directory };
    },
    find: async ({ sessionID }) => {
      const found = await session.get({ sessionID });
      return { id: found.id, directory: found.location.directory, parentSessionID: found.parentID ?? "", hostAgent: found.agent ?? "" };
    },
    send: async ({ sessionID, prompt }) => {
      await session.prompt({ sessionID, text: prompt });
    },
    awaitReply: async ({ sessionID }) => {
      await session.wait({ sessionID });
      return finalReplyText(await session.context({ sessionID }));
    },
    interrupt: async ({ sessionID }) => {
      await session.interrupt({ sessionID });
    },
  };
}

function finalReplyText(messages: SessionMessages): string {
  const lastUser = [...messages].reverse().findIndex((message) => message.type === "user");
  const turn = lastUser === -1 ? messages : messages.slice(messages.length - lastUser);
  const end = lastMessageOfType(turn, "idle");
  if (end === undefined) {
    throw new Error("the host reported no end of turn for the child session");
  }
  if (end.outcome !== "succeeded") {
    throw new Error(`the child turn ended ${end.outcome}${end.error === undefined ? "" : `: ${messageOf(end.error)}`}`);
  }
  const reply = lastMessageOfType(turn, "assistant");
  if (reply === undefined) {
    throw new Error("the host returned no assistant reply for the child session");
  }
  return reply.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string" && error !== "") {
    return error;
  }
  const record = error as { message?: unknown; name?: unknown; data?: { message?: unknown } } | null | undefined;
  return nonEmptyText(record?.message)
    ?? nonEmptyText(record?.data?.message)
    ?? nonEmptyText(record?.name)
    ?? `an unnamed failure: ${JSON.stringify(error)}`;
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function withinBound<T>(run: () => Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the ${timeoutMs}ms bound expired`)), timeoutMs);
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
