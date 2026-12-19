import path from "node:path";
import {
  ALLOWED,
  type GateOutcome,
  type HookCaller,
  type HookEnvelope,
  type SessionStartVerdict,
} from "../hosts/envelope.ts";
import type { HostName, PerHost } from "../routes/routes.ts";
import { CHANGE_SLUG_PATTERN, isDirectory, readStateFile, stateFilesSeenFrom, stateRootDirectory } from "../state/store.ts";
import { removeLegacyWaitMarks } from "./delegation.ts";
import {
  holdsMode,
  hookSessionId,
  pluginRootDirectory,
  RUN_ARMED,
  stateValue,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";
import { RETIRED_MODES } from "../state/known-keys.ts";

const ROADMAP_DISARMED_SENTINEL = "none";
const ROADMAP_PLACEHOLDER = "{roadmap}";

export const STALE_GATE: GateDefinition<SessionStartVerdict> = {
  gate: "stale",
  errorSubject: "the stale-state gate",
  judge: judgeStale,
};

function judgeStale({ envelope }: GateRequest): GateOutcome<SessionStartVerdict> {
  if (!isDirectory(stateRootDirectory())) return ALLOWED;

  const stateFiles = stateFilesSeenFrom(envelope.cwd, hookSessionId(envelope));
  const advisories = stateFiles.flatMap((stateFile) => advisoriesFor(envelope, stateFile));
  stateFiles.forEach(removeLegacyWaitMarks);
  if (advisories.length === 0) return ALLOWED;

  return { verdict: { kind: "context", additionalContext: advisories.join(" ") }, events: [] };
}

function advisoriesFor(envelope: HookEnvelope, stateFile: string): string[] {
  const read = readStateFile(stateFile);
  if (read.kind === "absent") return [];
  const content = read.kind === "ok" ? read.content : undefined;
  return staleStateAdvisory(envelope.caller, stateFile, content, hookSessionId(envelope));
}

function staleStateAdvisory(
  caller: HookCaller,
  stateFile: string,
  content: string | undefined,
  sessionId: string,
): string[] {
  if (content === undefined) return [staleStateContext(caller, stateFile, "", sessionId)];
  if (stateValue(content, "session") === sessionId) return [];
  if (!holdsMode(content) && stateValue(content, "auto") !== RUN_ARMED) return [];
  return [staleStateContext(caller, stateFile, content, sessionId)];
}

function staleStateContext(caller: HookCaller, stateFile: string, content: string, sessionId: string): string {
  const skillPrefix = skillPrefixFor(caller.host);
  const stateBin = quoted(stateBinPath(caller));
  const clearCommand = `${stateBin} --session ${quoted(sessionId)} clear --force`;
  const adoptCommand = `${stateBin} --session ${quoted(sessionId)} adopt`;
  const leftByAnother =
    `oso-code: this repository's own runtime state (${path.basename(stateFile)}) was left by another session, ` +
    "and its flags arm this session's gates too";

  const mode = stateValue(content, "mode");
  if (RETIRED_MODES.has(mode)) {
    return `${leftByAnother} — it was armed by the retired ${mode} mode, which nothing resumes any more, so ${clearCommand} drops it.`;
  }

  const roadmapValue = stateValue(content, "roadmap");
  const roadmapInFlight = roadmapValue === ROADMAP_DISARMED_SENTINEL ? "" : roadmapValue;
  if (roadmapInFlight === "") {
    return (
      `${leftByAnother} — if the user is resuming an oso-code plan change, run ${skillPrefix}plan {change} ` +
      `so step 0 restores the position and re-arms the runtime state; if the other session ended, ${adoptCommand} takes the plan over, ` +
      `and only the operator's word that it is gone allows ${adoptCommand} --owner-gone; otherwise work in a separate worktree.`
    );
  }

  const routeSlug = CHANGE_SLUG_PATTERN.test(roadmapInFlight) ? roadmapInFlight : ROADMAP_PLACEHOLDER;
  const disarmCommand = `${stateBin} --session ${quoted(sessionId)} set roadmap=none`;
  return (
    `${leftByAnother}, and it names a roadmap in flight — if the user is resuming that roadmap, run ` +
    `${skillPrefix}roadmap ${routeSlug} so its chain re-reads its own record and arms the child that record ` +
    `leaves un-run; if that roadmap's session ended, ${adoptCommand} takes it over and ${disarmCommand} then drops the claim it makes on this ` +
    `repository; otherwise work in a separate worktree.`
  );
}

const SKILL_PREFIXES: PerHost<string> = { claude: "/oso-code:", opencode: "/oso-" };

function skillPrefixFor(host: HostName): string {
  return SKILL_PREFIXES[host];
}

function stateBinPath(caller: HookCaller): string {
  if (caller.stateBin !== "") return caller.stateBin;
  return path.join(pluginRootDirectory(), "bin", "oso-state");
}

function quoted(value: string): string {
  return `"${value}"`;
}
