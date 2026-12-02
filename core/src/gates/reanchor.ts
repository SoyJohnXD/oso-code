import { ALLOWED, type GateOutcome, type SessionStartVerdict } from "../hosts/envelope.ts";
import { isDirectory, journalFileFor, readFileIfPresent, stateFileFor } from "../state/store.ts";
import { wavesFileFor } from "../verdict/wave.ts";
import { hookSessionId, stateValue, type GateDefinition, type GateRequest } from "./preflight.ts";

export const REANCHOR_GATE: GateDefinition<SessionStartVerdict> = {
  gate: "reanchor",
  errorSubject: "the re-anchor gate",
  judge: judgeReanchor,
};

function judgeReanchor({ envelope }: GateRequest): GateOutcome<SessionStartVerdict> {
  if (envelope.source !== "compact") return ALLOWED;

  const sessionId = hookSessionId(envelope);
  if (sessionId === "") return ALLOWED;
  if (!isDirectory(envelope.cwd)) return ALLOWED;

  const stateFile = stateFileFor(envelope.cwd);
  const runMarker = unattendedRunMarker(stateFile, sessionId);
  if (runMarker === undefined) return ALLOWED;

  let unattendedRun = false;
  if (runMarker === "running") {
    unattendedRun = true;
  } else if (!sliceIsArmed(stateFile)) {
    return ALLOWED;
  }

  const context = reanchorContext(journalFileFor(envelope.cwd), wavesFileFor(stateFile), unattendedRun);
  return { verdict: { kind: "context", additionalContext: context }, events: [] };
}

function unattendedRunMarker(stateFile: string, sessionId: string): string | undefined {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === undefined) return undefined;
  if (stateValue(content, "session") !== sessionId) return undefined;
  return stateValue(content, "auto");
}

function sliceIsArmed(stateFile: string): boolean {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === undefined) return false;
  if (stateValue(content, "mode") !== "plan") return false;
  const activeSlice = stateValue(content, "active_slice");
  return activeSlice !== "" && activeSlice !== "none";
}

function reanchorContext(journalFile: string, wavesFile: string, unattendedRun: boolean): string {
  const lines = [
    "oso-code: this session was compacted while a run was in flight — the window that held the position is " +
      "gone, the run is not. Re-read the position before the next action, from what outlives a compaction:",
    "- the change position: mem_search oso/index, then mem_get_observation on the row it returns, and read " +
      "its NEXT: line.",
    "- the arming: the Arming milestone in the run journal names the slice or wave, the plan topic and the " +
      "decision IDs; the active plan slice is in the oso/<change>/plan topic, read with mem_search and " +
      "mem_get_observation.",
    "- the run flags: oso-state show (mode, active_slice, verify_green, auto).",
  ];
  if (journalFile !== "") {
    lines.push(`- the milestones already landed: the run journal at ${journalFile}.`);
  }
  lines.push(
    "- the wave members already landed, if a wave is in flight: git log <WAVE START>..HEAD, WAVE START being " +
      `the start of the newest wave record in ${wavesFile}.`,
    "- the applier reports not yet read: oso-state report, whose pending launches row lists each launch with " +
      "no applier-done. Read each such report, then record it with oso-state applier-done <slice> <child> " +
      "<done|blocked|empty>.",
    "- the work in progress: git diff <SLICE START>, SLICE START being the ref the arming names.",
    "- the rules: do not re-run a red check to rediscover it; it was journaled when it first went red. A lost " +
      "applier report is re-requested from that child, and a re-request is not a launch. A file read before " +
      "the compaction does not count as read.",
  );
  lines.push("Every milestone from here on is still appended with oso-state journal.");
  if (unattendedRun) {
    lines.push(
      "This run is unattended and still in flight: continue it now rather than waiting, and park it per the " +
        "rules of its own flow if a decision needs the operator.",
    );
  }
  return lines.join("\n");
}
