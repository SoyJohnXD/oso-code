import { deliverChildReport, expectChildReport } from "./continuation-rail.ts";
import { commonDirOf } from "./identity.ts";
import { DIRECT_CALL, type OsoTool, type OsoToolContext, type ToolHost } from "./tool.ts";
import {
  APPLIER_AGENT_BY_TIER,
  BATCH_MAX_SLICES,
  isSliceId,
  launchTiersFor,
  readProfile,
  readSliceBlocks,
  readWaveLog,
  stateFileFor,
  VERIFIER_AGENT,
  wavesFileFor,
} from "@oso-code/core";
import {
  launchWave,
  pinnedSessionTransport,
  type BatchPacket,
  type ChildReportRail,
  type WaveAgent,
  type WaveChildLaunch,
  type WaveChildReport,
  type WaveChildReported,
  type WaveChildStart,
} from "./wave.ts";

const CHILD_BOUND_MS = 30 * 60 * 1000;
const MAX_WAVE_CHILDREN = 4;

export function waveTool(host: ToolHost): OsoTool {
  return {
    name: "oso_wave",
    description: "Launches one oso-code wave: every child is an oso-applier or oso-verifier session pinned to its own"
      + " git worktree of this project (a verifier child may instead carry a batch of up to 3 packets and run pinned to the"
      + " project directory, and the main checkout is accepted for a call's single applier child and for any verifier child or"
      + " batch packet), a call holds at most 4 children,"
      + " and all children are opened before any of them is prompted. The call returns each child's session id at once;"
      + " each child's report, with its status/verdict line, arrives later as a message in this session. A child naming"
      + " `session` continues that existing child session of this session instead of opening one. A child that cannot be"
      + " pinned or continued, cannot run, or outlives its bound comes back blocked with the reason and never as a verdict.",
    input: {
      type: "object",
      properties: {
        children: {
          type: "array",
          description: "One entry per wave child. Every worktree must already exist and belong to this project.",
          items: {
            type: "object",
            properties: {
              worktree: {
                type: "string",
                description: "Absolute path of the git worktree the child runs inside, or the main checkout for a verifier child or a call's"
                  + " single applier child.",
              },
              session: {
                type: "string",
                description: "The session id an earlier oso_wave call returned for a child of this session: the prompt continues that"
                  + " child in place, in place of worktree, packets and slice. An unknown session comes back blocked, never as a fresh child.",
              },
              agent: { type: "string", enum: ["applier", "verifier"], description: "Which oso-code agent the child runs as." },
              prompt: { type: "string", description: "The full assignment the child receives as its turn." },
              applier_proof: {
                type: "string",
                description: "The applier's proof, scan, and decisions_used report blocks for the slice this child verifies,"
                  + " verbatim and alone — a verifier child's field, which an applier child offered it comes back blocked for.",
              },
              slice: {
                type: "string",
                description: "The slice an applier child builds. Its risk in the armed wave picks the applier's tier, and so its variant agent;"
                  + " without it the child runs on the default tier.",
              },
              packets: {
                type: "array",
                description: "A verifier child's batch: up to 3 slice packets, in place of worktree and applier_proof."
                  + " The child runs pinned to the project directory and each packet's worktree and applier_proof reach it.",
                items: {
                  type: "object",
                  properties: {
                    slice: { type: "string", description: "The slice id, unique within the batch." },
                    goal: { type: "string", description: "The slice's goal, verbatim." },
                    files: { type: "string", description: "The slice's expected files, verbatim." },
                    worktree: { type: "string", description: "Absolute path of the slice's git worktree, or the main checkout." },
                    slice_start: { type: "string", description: "The ref the slice's diff is judged against." },
                    criteria: { type: "string", description: "The slice's verify criteria, verbatim." },
                    decision_block: { type: "string", description: "The ledger decisions relevant to the slice, verbatim." },
                    applier_proof: { type: "string", description: "The slice's applier proof, scan, and decisions_used blocks, verbatim and alone." },
                  },
                  required: ["slice", "goal", "files", "worktree", "slice_start", "criteria", "decision_block", "applier_proof"],
                },
              },
            },
            required: ["agent", "prompt"],
          },
        },
      },
      required: ["children"],
    },
    options: DIRECT_CALL,
    execute: async (input, call) => {
      const projectDirectory = await host.directoryOf(call.sessionID);
      if (commonDirOf(projectDirectory) === "") {
        throw new Error(`oso_wave must run inside a git repository, and ${projectDirectory} is not one`);
      }
      const starts = await launchWave({
        launches: parseLaunches(input, projectDirectory),
        transport: pinnedSessionTransport(host.session),
        rail: reportRailInto(host, call.sessionID),
        projectDirectory,
        parentSessionID: call.sessionID,
        timeoutMs: CHILD_BOUND_MS,
      });
      return {
        content: starts.map(renderStart).join("\n\n"),
        metadata: { title: waveTitle(starts), children: starts.length, blocked: blockedCount(starts), sessions: launchedSessions(starts) },
      };
    },
  };
}

function reportRailInto(host: ToolHost, parentID: OsoToolContext["sessionID"]): ChildReportRail {
  return {
    expect: (childID) => expectChildReport(childID, parentID),
    deliver: (report) => deliverChildReport({
      parentID,
      childID: report.sessionID,
      report: renderReport(report),
      admit: async (text) => {
        await host.session.synthetic({ sessionID: parentID, text, description: `oso_wave report of ${report.sessionID}`, delivery: "queue" });
      },
    }),
  };
}

function parseLaunches(args: unknown, projectDirectory: string): WaveChildLaunch[] {
  const children = (args as { children?: unknown } | null | undefined)?.children;
  if (!Array.isArray(children) || children.length === 0) {
    throw new Error("oso_wave needs a children array carrying at least one child");
  }
  if (children.length > MAX_WAVE_CHILDREN) {
    throw new Error(`oso_wave runs at most ${MAX_WAVE_CHILDREN} children per call, and this call carries ${children.length}`);
  }
  return children.map((child, index) => parseLaunch(child, index, projectDirectory));
}

function applierAgentFor(projectDirectory: string, slice: string | undefined): string {
  const reading = readProfile(projectDirectory);
  if (reading.kind === "unmirrored") {
    return APPLIER_AGENT_BY_TIER.default;
  }
  return APPLIER_AGENT_BY_TIER[launchTiersFor(reading, recordedRiskOf(projectDirectory, slice)).applier];
}

function recordedRiskOf(projectDirectory: string, slice: string | undefined) {
  if (slice === undefined) {
    return undefined;
  }
  const wave = readWaveLog(wavesFileFor(stateFileFor(projectDirectory)))
    .waves.filter((record) => record.slices.some((member) => member.slice === slice))
    .at(-1);
  return wave?.slices.find((member) => member.slice === slice)?.risk;
}

function parseLaunch(child: unknown, index: number, projectDirectory: string): WaveChildLaunch {
  const record = (typeof child === "object" && child !== null ? child : {}) as Record<string, unknown>;
  const { worktree, packets, slice, session } = record;
  if (session !== undefined) {
    return parseContinuation(record, index);
  }
  if (slice !== undefined && record.agent !== "applier") {
    throw new Error(`oso_wave child ${index} names a slice, which only an applier child may`);
  }
  if (packets !== undefined) {
    return parseBatchLaunch(record, index);
  }
  if (typeof worktree !== "string" || worktree === "") {
    throw new Error(`oso_wave child ${index} needs a worktree path, not ${JSON.stringify(worktree)}`);
  }
  const { agent, prompt, applierProof } = parseAssignment(record, index);
  if (slice !== undefined && (typeof slice !== "string" || !isSliceId(slice))) {
    throw new Error(`oso_wave child ${index} needs a slice id matching the slice id rule, not ${JSON.stringify(slice)}`);
  }
  const hostAgent = agent === "applier" ? applierAgentFor(projectDirectory, slice) : VERIFIER_AGENT;
  return { worktree, agent, hostAgent, prompt, applierProof };
}

function parseContinuation(record: Record<string, unknown>, index: number): WaveChildLaunch {
  const { worktree, packets, slice, session } = record;
  if (typeof session !== "string" || session === "") {
    throw new Error(`oso_wave child ${index} needs a session id, not ${JSON.stringify(session)}`);
  }
  if (worktree !== undefined || packets !== undefined || slice !== undefined) {
    throw new Error(`oso_wave child ${index} continues session ${session}, so it names no worktree, packets or slice`);
  }
  return { session, ...parseAssignment(record, index) };
}

function parseAssignment(record: Record<string, unknown>, index: number): { agent: WaveAgent; prompt: string; applierProof?: string } {
  const { agent, prompt, applier_proof: applierProof } = record;
  if (!isWaveAgent(agent)) {
    throw new Error(`oso_wave child ${index} needs agent "applier" or "verifier", not ${JSON.stringify(agent)}`);
  }
  if (typeof prompt !== "string" || prompt === "") {
    throw new Error(`oso_wave child ${index} needs a prompt`);
  }
  if (applierProof !== undefined && (typeof applierProof !== "string" || applierProof === "")) {
    throw new Error(`oso_wave child ${index} needs applier_proof as the applier's three report blocks, not ${JSON.stringify(applierProof)}`);
  }
  return { agent, prompt, applierProof };
}

function parseBatchLaunch(record: Record<string, unknown>, index: number): WaveChildLaunch {
  const { worktree, agent, prompt, applier_proof: applierProof, packets } = record;
  if (agent !== "verifier") {
    throw new Error(`oso_wave child ${index} carries packets, which only a verifier child may, not ${JSON.stringify(agent)}`);
  }
  if (worktree !== undefined || applierProof !== undefined) {
    throw new Error(`oso_wave child ${index} carries packets, so its worktree and applier_proof belong inside each packet`);
  }
  if (typeof prompt !== "string" || prompt === "") {
    throw new Error(`oso_wave child ${index} needs a prompt`);
  }
  if (!Array.isArray(packets) || packets.length === 0) {
    throw new Error(`oso_wave child ${index} needs packets carrying at least one packet`);
  }
  if (packets.length > BATCH_MAX_SLICES) {
    throw new Error(`oso_wave child ${index} carries ${packets.length} packets, and a batch holds at most ${BATCH_MAX_SLICES}`);
  }
  const parsed = packets.map((packet, packetIndex) => parsePacket(packet, index, packetIndex));
  const duplicate = parsed.find((packet, position) => parsed.findIndex((other) => other.slice === packet.slice) !== position);
  if (duplicate !== undefined) {
    throw new Error(`oso_wave child ${index} names the slice id ${duplicate.slice} in more than one packet`);
  }
  return { agent, prompt, packets: parsed };
}

function parsePacket(packet: unknown, childIndex: number, index: number): BatchPacket {
  const record = (typeof packet === "object" && packet !== null ? packet : {}) as Record<string, unknown>;
  const { slice, goal, files, worktree, slice_start: sliceStart, criteria, decision_block: decisionBlock, applier_proof: applierProof } = record;
  const where = `oso_wave child ${childIndex} packet ${index}`;
  if (typeof slice !== "string" || !isSliceId(slice)) {
    throw new Error(`${where} needs a slice id matching the slice id rule, not ${JSON.stringify(slice)}`);
  }
  return {
    slice,
    goal: requiredText(goal, "goal", where),
    files: requiredText(files, "files", where),
    worktree: requiredText(worktree, "a worktree path", where),
    sliceStart: requiredText(sliceStart, "slice_start", where),
    criteria: requiredText(criteria, "criteria", where),
    decisionBlock: requiredText(decisionBlock, "decision_block", where),
    applierProof: requiredText(applierProof, "applier_proof as the applier's three report blocks", where),
  };
}

function requiredText(value: unknown, need: string, where: string): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(`${where} needs ${need}, not ${JSON.stringify(value)}`);
  }
  return value;
}

function isWaveAgent(value: unknown): value is WaveAgent {
  return value === "applier" || value === "verifier";
}

function waveTitle(starts: readonly WaveChildStart[]): string {
  const blocked = blockedCount(starts);
  const children = starts.length === 1 ? "1 child" : `${starts.length} children`;
  return blocked === 0 ? `wave: ${children} launched` : `wave: ${children}, ${blocked} blocked`;
}

function blockedCount(starts: readonly WaveChildStart[]): number {
  return starts.filter((start) => start.outcome === "blocked").length;
}

function launchedSessions(starts: readonly WaveChildStart[]): string[] {
  return starts.flatMap((start) => (start.outcome === "launched" ? [start.sessionID] : []));
}

function renderStart(start: WaveChildStart): string {
  if (start.outcome === "blocked") {
    return `=== ${childHeading(start)} — blocked: ${start.reason} ===`;
  }
  return `=== ${childHeading(start)} — launched; its report arrives as a message in this session ===`;
}

function renderReport(report: WaveChildReport): string {
  if (report.outcome === "blocked") {
    return `=== ${childHeading(report)} — blocked: ${report.reason} ===`;
  }
  return `=== ${childHeading(report)} — ${verdictSummary(report)} ===\n${report.raw}`;
}

function childHeading({ worktree, agent, sessionID }: { worktree?: string; agent: WaveAgent; sessionID?: string }): string {
  const tree = worktree ?? "an unknown tree";
  return sessionID === undefined ? `${tree} (${agent})` : `${tree} (${agent}, session ${sessionID})`;
}

function verdictSummary({ verdict: parsed, raw }: WaveChildReported): string {
  const lines: string[] = [];
  if (parsed.status !== undefined) {
    lines.push(`status: ${parsed.status}`);
  }
  const blocks = readSliceBlocks(raw);
  if (blocks.length > 1) {
    lines.push(`verdict: ${blocks.map((block) => `${block.slice ?? "unnamed"} ${block.verdict}`).join(", ")}`);
  } else if (parsed.verdict !== undefined) {
    lines.push(`verdict: ${parsed.verdict}`);
  }
  return lines.length === 0 ? "no verdict line" : lines.join(", ");
}
