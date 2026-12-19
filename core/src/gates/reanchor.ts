import { holdIfChangedSinceCheckpoint } from "../verdict/checkpoint.ts";
import { ALLOWED, type GateOutcome, type HookEnvelope, type SessionStartVerdict } from "../hosts/envelope.ts";
import {
  isDirectory,
  isLiveAuto,
  isoTimestamp,
  journalFileOf,
  liveAutoRunWithoutState,
  readFileIfPresent,
  restoreParkedStates,
  runClockLine,
  stateFilesSeenFrom,
} from "../state/store.ts";
import {
  hookSessionId,
  liveRunRearmRemedy,
  liveRunStateGone,
  RUN_ARMED,
  stateValue,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";

export const REANCHOR_GATE: GateDefinition<SessionStartVerdict> = {
  gate: "reanchor",
  errorSubject: "the re-anchor gate",
  judge: judgeReanchor,
};

const OPENING_BY_SOURCE: ReadonlyMap<string, string> = new Map([
  [
    "compact",
    "oso-code: this session was compacted while a run was in flight — the window that held the position is " +
      "gone, the run is not. Re-read the position before the next action, from what outlives a compaction:",
  ],
  [
    "resume",
    "oso-code: this session was resumed while a run was in flight — the window that held the position is " +
      "gone, the run is not. Re-read the position before the next action, from what outlives a session:",
  ],
  [
    "startup",
    "oso-code: this session opened while a run of this repository was in flight — nothing in the window " +
      "holds its position, the run does. Re-read the position before the next action, from what outlives a session:",
  ],
]);

type Reanchoring = Readonly<{ envelope: HookEnvelope; sessionId: string; opening: string; stateFile: string }>;

function judgeReanchor({ envelope }: GateRequest): GateOutcome<SessionStartVerdict> {
  const sessionId = hookSessionId(envelope);
  const restored = sessionId === "" ? [] : restoreParkedStates(sessionId);
  const events = restored.map((stateFile) => ({ event: "state-restored-on-resume", session: sessionId, command: stateFile }));
  const opening = OPENING_BY_SOURCE.get(envelope.source);
  if (opening === undefined || sessionId === "" || !isDirectory(envelope.cwd)) return { ...ALLOWED, events };

  const stateFiles = stateFilesSeenFrom(envelope.cwd, sessionId);
  const joined = contextsJoined(stateFiles.map((stateFile) => reanchoredOn({ envelope, sessionId, opening, stateFile })));
  return { ...joined, events: [...events, ...joined.events] };
}

function reanchoredOn(reanchoring: Reanchoring): GateOutcome<SessionStartVerdict> {
  const held = heldChangesLineOn(reanchoring);
  const outcome = positionOutcomeOn(reanchoring);
  return held === undefined ? outcome : contextsJoined([contextOutcome([held]), outcome]);
}

function heldChangesLineOn({ envelope, sessionId, stateFile }: Reanchoring): string | undefined {
  if (envelope.source !== "resume") return undefined;
  const content = readFileIfPresent(stateFile, "skip");
  if (content === undefined || stateValue(content, "session") !== sessionId) return undefined;
  const held = holdIfChangedSinceCheckpoint(stateFile, sessionId, stateValue(content, "repo_path") || envelope.cwd);
  if (held === undefined) return undefined;
  return (
    "oso-code: the files of this plan changed while this session was away, or no record of them exists. " +
    "verify, commit and close-slice stay refused until the changes are reviewed: read git status and git diff HEAD, " +
    "ask the operator whether to keep them (an unattended run parks and waits), then run oso-state accept-changes."
  );
}

function positionOutcomeOn({ envelope, sessionId, opening, stateFile }: Reanchoring): GateOutcome<SessionStartVerdict> {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === undefined) return judgeMissingState(sessionId, stateFile);

  const journalFile = journalFileOf(stateFile);
  if (stateValue(content, "session") !== sessionId) {
    if (envelope.source === "compact" || !isLiveAuto(content)) return ALLOWED;
    const lines = [...foreignRunRoutes(content, sessionId), ...positionLines(journalFile), runClockLine(content, isoTimestamp())];
    return contextOutcome(lines);
  }
  if (envelope.source === "startup" && !isLiveAuto(content)) return ALLOWED;

  const unattendedRun = stateValue(content, "auto") === RUN_ARMED;
  if (!unattendedRun && !sliceIsArmed(content)) return ALLOWED;
  const clock = isLiveAuto(content) ? [runClockLine(content)] : [];
  return contextOutcome([opening, ...positionLines(journalFile), ...clock, ...closingLines(unattendedRun)]);
}

function judgeMissingState(sessionId: string, stateFile: string): GateOutcome<SessionStartVerdict> {
  const run = liveAutoRunWithoutState(stateFile);
  if (run === undefined) return ALLOWED;
  const lines = [
    `${liveRunStateGone("production deploys and commits are denied until it is re-armed")} ` +
      `Re-arm it before anything else: ${liveRunRearmRemedy(sessionId, run)}.`,
    ...positionLines(journalFileOf(stateFile)),
    ...closingLines(run.auto === RUN_ARMED),
  ];
  const context = { kind: "context" as const, additionalContext: lines.join("\n") };
  return { verdict: context, events: [{ event: "state-missing-live-auto", session: sessionId }] };
}

function contextsJoined(outcomes: readonly GateOutcome<SessionStartVerdict>[]): GateOutcome<SessionStartVerdict> {
  const contexts = outcomes.flatMap(({ verdict }) => (verdict.kind === "context" ? [verdict.additionalContext] : []));
  const events = outcomes.flatMap((outcome) => outcome.events);
  if (contexts.length === 0) return { ...ALLOWED, events };
  return { verdict: { kind: "context", additionalContext: contexts.join("\n") }, events };
}

function foreignRunRoutes(content: string, sessionId: string): string[] {
  const change = stateValue(content, "auto_change");
  const owner = stateValue(content, "session");
  return [
    `oso-code: an unattended run of this repository is still live (auto=${stateValue(content, "auto")}` +
      `${change === "" ? "" : `, change ${change}`}), owned by session ${owner}, not by this one. Two routes:`,
    `- resume it: \`oso-state --session ${sessionId} resume\` takes the state over for this session, then ` +
      "re-read the position as below and continue the run. It is refused while the owner never ended; add " +
      "--owner-gone only after the operator confirms that session no longer runs.",
    `- end it: \`oso-state --session ${sessionId} resume\` (same rule), then \`oso-state --session ${sessionId} set auto=done\` ` +
      `and \`oso-state --session ${sessionId} close\`.`,
    "Re-read the position before the next action, from what outlives a session:",
  ];
}

function contextOutcome(lines: readonly string[]): GateOutcome<SessionStartVerdict> {
  return { verdict: { kind: "context", additionalContext: lines.join("\n") }, events: [] };
}

function sliceIsArmed(content: string): boolean {
  if (stateValue(content, "mode") !== "plan") return false;
  const activeSlice = stateValue(content, "active_slice");
  return activeSlice !== "" && activeSlice !== "none";
}

function positionLines(journalFile: string): string[] {
  const lines = [
    "- the change position: mem_search oso/index, then mem_get_observation on the row it returns, and read " +
      "its NEXT: line.",
    "- the arming: the Arming milestone in the run journal names the slice, the plan topic and the " +
      "decision IDs; the active plan slice is in the oso/<change>/plan topic, read with mem_search and " +
      "mem_get_observation.",
    "- the run flags: oso-state show (mode, active_slice, verify_green, auto).",
  ];
  if (journalFile !== "") {
    lines.push(`- the milestones already landed: the run journal at ${journalFile}.`);
  }
  lines.push(
    "- the applier reports not yet read: oso-state report, whose pending launches row lists each launch with " +
      "no applier-done. Read each such report, then record it with oso-state applier-done <slice> <child> " +
      "<done|blocked|empty>.",
    "- the work in progress: git diff <SLICE START>, SLICE START being the ref the arming names.",
    "- the rules: do not re-run a red check to rediscover it; it was journaled when it first went red. A lost " +
      "applier report is re-requested from that child, and a re-request is not a launch. A file read before " +
      "the compaction does not count as read.",
  );
  return lines;
}

function closingLines(unattendedRun: boolean): string[] {
  const lines = ["Every milestone from here on is still appended with oso-state journal."];
  if (unattendedRun) {
    lines.push(
      "This run is unattended and still in flight: continue it now rather than waiting, and park it per the " +
        "rules of its own flow if a decision needs the operator.",
    );
  }
  return lines;
}
