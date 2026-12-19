import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { GateOutcome, GateVerdict, HookEnvelope, PreToolUseVerdict } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { GATE_BUNDLE, gateRow, type GateId } from "../routes/routes.ts";
import {
  adoptedFromOf,
  foreignOwner,
  holdsMode,
  isInsideGitRepository,
  liveAutoRunWithoutState,
  type LiveAutoRun,
  readFileIfPresent,
  readStateFile,
  stateFileFor,
  stateFilesSeenFrom,
  stateValue,
} from "../state/store.ts";

export { foreignOwner, holdsMode, stateRecords, stateSays, stateValue } from "../state/store.ts";

export const RUN_ARMED = "running";

export type GateRequest = Readonly<{ envelope: HookEnvelope; argv: readonly string[] }>;

export type GateDefinition<V extends GateVerdict = PreToolUseVerdict> = Readonly<{
  gate: GateId;
  errorSubject: string;
  judge: (request: GateRequest) => GateOutcome<V>;
}>;

export type ArmedState =
  | { readonly kind: "absent" }
  | { readonly kind: "unusable" }
  | { readonly kind: "readable"; readonly content: string };

export type SessionState =
  | { readonly kind: "settled"; readonly outcome: GateOutcome; readonly absentStateFile?: string }
  | { readonly kind: "readable"; readonly session: string; readonly stateFile: string; readonly content: string };

export type GateDenial = Readonly<{
  gate: GateId;
  message: string;
  event: string;
  session: string;
  detail?: string;
}>;

export function sanitizeSession(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}

export function hookSessionId(envelope: HookEnvelope): string {
  const named = envelope.caller.agentSession;
  return sanitizeSession(named !== "" ? named : envelope.sessionId);
}

export function payloadUnparseable(): GateOutcome {
  return { verdict: { kind: "allow" }, events: [{ event: "payload-unparseable", session: "" }] };
}

export function ownRunState(stateFile: string, sessionId: string): string | undefined {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok") return undefined;
  return stateValue(read.content, "session") === sessionId ? read.content : undefined;
}

export function readArmedState(stateFile: string): ArmedState {
  const read = readStateFile(stateFile);
  if (read.kind === "absent") return { kind: "absent" };
  if (read.kind === "unreadable") return { kind: "unusable" };
  return { kind: "readable", content: read.content };
}

export function sessionStateFor(gate: GateId, envelope: HookEnvelope, cwd: string = envelope.cwd): SessionState {
  const session = hookSessionId(envelope);
  if (session === "") return { kind: "settled", outcome: payloadUnparseable() };
  return sessionStateOf(gate, session, stateFileFor(cwd));
}

export function strictestOverSessionStates(
  gate: GateId,
  envelope: HookEnvelope,
  judge: (state: SessionState) => GateOutcome,
): GateOutcome {
  let lenient: GateOutcome | undefined;
  for (const state of sessionStatesFor(gate, envelope)) {
    const outcome = judge(state);
    if (outcome.verdict.kind === "deny") return outcome;
    lenient ??= outcome;
  }
  return lenient ?? ALLOWED;
}

function sessionStatesFor(gate: GateId, envelope: HookEnvelope): readonly SessionState[] {
  const session = hookSessionId(envelope);
  if (session === "") return [{ kind: "settled", outcome: payloadUnparseable() }];
  return stateFilesSeenFrom(envelope.cwd, session).map((stateFile) => sessionStateOf(gate, session, stateFile));
}

function sessionStateOf(gate: GateId, session: string, stateFile: string): SessionState {
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return { kind: "settled", outcome: ALLOWED, absentStateFile: stateFile };
  if (state.kind === "unusable") return { kind: "settled", outcome: deniedForUnusableState(gate, stateFile, session) };
  return { kind: "readable", session, stateFile, content: state.content };
}

export function displacingSession(stateContent: string, session: string): string | undefined {
  if (!adoptedFromOf(stateContent).includes(session)) return undefined;
  return foreignOwner(stateContent, session);
}

export function displacedMessage(owner: string): string {
  return (
    `oso-code: session ${owner} took over this worktree's plan, so this session no longer writes in it. ` +
    "Work from a worktree of its own (git worktree add) or ask the operator to adopt the plan back."
  );
}

export function armedFlowOwnedBy(stateContent: string, session: string): boolean {
  return holdsMode(stateContent) && foreignOwner(stateContent, session) === undefined;
}

export function osoStateRemedy(session: string, verbAndArguments: string): string {
  return `oso-state --session ${session} ${verbAndArguments}`;
}

export function denied(denial: GateDenial): GateOutcome {
  const route = gateRow(denial.gate);
  return {
    verdict: { kind: "deny", message: denial.message },
    events: [
      {
        event: denial.event,
        session: denial.session,
        command: denial.detail ?? "",
        gate: route.script,
        hookEvent: route.event,
      },
    ],
  };
}

export function unusableStateMessage(stateFile: string, session: string): string {
  return (
    `oso-code: this session is armed but its state file (${stateFile}) cannot be read, ` +
    `so the gate cannot tell whether this call is safe. ` +
    `Remove or repair it (${osoStateRemedy(session, "clear")}), then retry.`
  );
}

export function deniedForUnusableState(gate: GateId, stateFile: string, session: string): GateOutcome {
  return denied({
    gate,
    message: unusableStateMessage(stateFile, session),
    event: "state-unreadable",
    session,
  });
}

export function deniedForMissingLiveAuto(gate: GateId, stateFile: string, session: string, detail: string): GateOutcome | undefined {
  const run = liveAutoRunWithoutState(stateFile);
  if (run === undefined) return undefined;
  return denied({
    gate,
    message:
      `${liveRunStateGone("this call cannot be judged")} Re-anchor from the run journal and re-arm the state ` +
      `(${liveRunRearmRemedy(session, run)}), then retry.`,
    event: "state-missing-live-auto",
    session,
    detail,
  });
}

export function liveRunStateGone(consequence: string): string {
  return `oso-code: an unattended run of this repository is still live in its journal, but its state is gone, so ${consequence}.`;
}

export function liveRunRearmRemedy(session: string, run: LiveAutoRun): string {
  const change = run.change === "" ? "<change>" : run.change;
  return osoStateRemedy(session, `set mode=plan auto=${run.auto} auto_change=${change}`);
}

export function allowedWithResidueCounted(session: string, command: string): GateOutcome {
  return { verdict: { kind: "allow" }, events: [{ event: "residue-allowed", session, command }] };
}

export function pluginRootDirectory(): string {
  const configured = process.env["CLAUDE_PLUGIN_ROOT"];
  if (configured !== undefined && configured !== "") return configured;
  return pluginRootAbove(path.dirname(fileURLToPath(import.meta.url)));
}

const PLUGIN_ROOT_WRAPPERS: readonly (readonly string[])[] = [[], ["plugin"]];
const HOOKS_MANIFEST_LOCATIONS: readonly (readonly string[])[] = [["hooks.json"], ["hooks", "hooks.json"]];
const HOOKS_MANIFEST_FINGERPRINT = `/${GATE_BUNDLE}`;

export function pluginRootAbove(moduleDirectory: string): string {
  let candidate = moduleDirectory;
  while (true) {
    for (const wrapper of PLUGIN_ROOT_WRAPPERS) {
      const root = path.join(candidate, ...wrapper);
      if (existsSync(path.join(root, "bin", "oso-state")) && isVerifiedOsoCodeRoot(root)) return root;
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) {
      throw new Error(
        `no ancestor of ${moduleDirectory} carries a verified oso-code bin/oso-state, directly or one level ` +
          "under plugin/, to anchor the plugin root on",
      );
    }
    candidate = parent;
  }
}

function isVerifiedOsoCodeRoot(root: string): boolean {
  return HOOKS_MANIFEST_LOCATIONS.some((segments) => hooksManifestFingerprinted(path.join(root, ...segments)));
}

function hooksManifestFingerprinted(manifestFile: string): boolean {
  return readFileIfPresent(manifestFile, "skip")?.includes(HOOKS_MANIFEST_FINGERPRINT) ?? false;
}

const PATCH_TARGET_MARKER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;

export function writeTargetsOf({ toolName, filePath, patchText }: HookEnvelope): string[] {
  if (toolName === "edit" || toolName === "write") return filePath === "" ? [] : [filePath];
  if (toolName === "patch") return [...patchText.matchAll(PATCH_TARGET_MARKER)].map((marker) => (marker[1] ?? "").trim());
  return [];
}

export function repositoryDirectoryOfFile(cwd: string, file: string): string {
  if (file === "") return cwd;
  let directory = path.dirname(path.resolve(cwd, file));
  while (!existsSync(directory)) {
    const parent = path.dirname(directory);
    if (parent === directory) return cwd;
    directory = parent;
  }
  return isInsideGitRepository(directory) ? directory : cwd;
}
