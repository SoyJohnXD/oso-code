import { readValue, stateFileFor, writeStateValues } from "@oso-code/core";

const parents = new Map<string, string>();

const WRITING_OSO_STATE_VERBS: ReadonlySet<string> = new Set([
  "set", "clear", "close", "close-slice", "reopen-slice", "accept-changes", "resume", "capture-plan", "approve-plan",
  "cancel-plan", "amend-plan", "child-plan", "restore-plan", "deny-pattern", "verify", "review", "mark", "env-report",
  "applier-launch", "applier-done", "plan-delta", "cancel-delta", "strong-launch",
]);

const WRITING_GIT_VERBS: ReadonlySet<string> = new Set([
  "add", "commit", "commit-tree", "update-ref", "push", "merge", "rebase", "reset", "cherry-pick", "checkout",
  "switch", "restore", "stash", "apply", "am", "rm", "mv", "clean",
]);

const GIT_OPTIONS_WITH_A_VALUE: ReadonlySet<string> = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);

const WRITING_TOOLS = /^(edit|write|patch|.*fix_apply)$/u;

export function recordSessionParent(sessionID: string, parentID: string | undefined): void {
  if (sessionID !== "" && parentID !== undefined && parentID !== "") parents.set(sessionID, parentID);
}

export function hostSessionOf(directory: string): string {
  return readValue(stateFileFor(directory), "host_session") ?? "";
}

export function recordHostSession(repositories: readonly string[], owner: string, sessionID: string): void {
  for (const repository of repositories) writeStateValues(repository, owner, [`host_session=${sessionID}`]);
}

function sessionBelongsToPlan(sessionID: string, holder: string): boolean {
  const seen = new Set<string>();
  for (let current: string | undefined = sessionID; current !== undefined && !seen.has(current); current = parents.get(current)) {
    if (current === holder) return true;
    seen.add(current);
  }
  return false;
}

export function isForeignToPlan(sessionID: string, directory: string): boolean {
  const holder = hostSessionOf(directory);
  return holder !== "" && sessionID !== "" && !sessionBelongsToPlan(sessionID, holder);
}

export function foreignPlanMessage(holder: string): string {
  return (
    `oso-code: session ${holder} holds this worktree's plan, so this session does not write in it. ` +
    "Work from a worktree of its own (git worktree add), or ask the operator to run oso-state adopt here."
  );
}

export function ownershipRefusal(input: { tool: string; sessionID?: string; cwd?: string }, output: { args?: Record<string, unknown> }): string | undefined {
  const sessionID = input.sessionID ?? "";
  const directory = input.cwd ?? process.cwd();
  const holder = hostSessionOf(directory);
  if (holder === "" || sessionID === "" || sessionBelongsToPlan(sessionID, holder)) return undefined;
  return writesTheWorktree(input.tool, output.args ?? {}) ? foreignPlanMessage(holder) : undefined;
}

function writesTheWorktree(tool: string, args: Record<string, unknown>): boolean {
  if (WRITING_TOOLS.test(tool)) return true;
  if (tool !== "shell") return false;
  const command = typeof args["command"] === "string" ? args["command"] : typeof args["script"] === "string" ? args["script"] : "";
  return command.split(/[;&|\n]+/u).some(segmentWrites);
}

function segmentWrites(segment: string): boolean {
  const tokens = segment.trim().split(/\s+/u).map((token) => token.replace(/^["']+|["']+$/gu, ""));
  const osoState = tokens.findIndex((token) => /(?:^|\/)oso-state\}?$|^\$\{?OSO_STATE_BIN/u.test(token));
  if (osoState !== -1) return WRITING_OSO_STATE_VERBS.has(verbAfter(tokens, osoState, new Set(["--session", "--repo"])) ?? "");
  const git = tokens.findIndex((token) => token === "git" || token.endsWith("/git"));
  if (git !== -1) return WRITING_GIT_VERBS.has(verbAfter(tokens, git, GIT_OPTIONS_WITH_A_VALUE) ?? "");
  return false;
}

function verbAfter(tokens: readonly string[], at: number, optionsWithAValue: ReadonlySet<string>): string | undefined {
  for (let index = at + 1; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (optionsWithAValue.has(token)) index += 1;
    else if (!token.startsWith("-")) return token;
  }
  return undefined;
}
