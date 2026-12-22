// core/src/bin/gate.ts
import { readFileSync as readFileSync5 } from "node:fs";

// core/src/hosts/hook-run.ts
var GATE_ERROR_EXIT = 2;
var NOTHING_TO_SAY = "{}";
var UNSPOKEN = { exit: 0, stdout: "", stderr: "" };
function spoken(stdout) {
  return { exit: 0, stdout: `${stdout}
`, stderr: "" };
}
function gateErrorText(subject) {
  return `oso-code: ${subject} failed unexpectedly and blocked this call instead of opening the gate. No remedy is known for this failure.
`;
}

// core/src/hosts/pretooluse.ts
var HOOK_EVENT = "PreToolUse";
function preToolUseRun(verdict) {
  switch (verdict.kind) {
    case "allow":
      return UNSPOKEN;
    case "deny":
      return spoken(denyEnvelope(verdict.message));
    case "gateError":
      return { exit: GATE_ERROR_EXIT, stdout: "", stderr: gateErrorText(verdict.subject) };
  }
}
function noticeRun(notice) {
  return spoken(JSON.stringify({ systemMessage: notice }));
}
function denyEnvelope(reason) {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: HOOK_EVENT,
      permissionDecision: "deny",
      permissionDecisionReason: reason
    }
  });
}

// core/src/hosts/sessionend.ts
function sessionEndRun(verdict) {
  switch (verdict.kind) {
    case "noVerdict":
      return UNSPOKEN;
    case "gateError":
      return { exit: GATE_ERROR_EXIT, stdout: "", stderr: gateErrorText(verdict.subject) };
  }
}

// core/src/hosts/sessionstart.ts
var HOOK_EVENT2 = "SessionStart";
function sessionStartRun(verdict) {
  switch (verdict.kind) {
    case "allow":
      return UNSPOKEN;
    case "context":
      return spoken(contextEnvelope(verdict.additionalContext));
    case "gateError":
      return { exit: GATE_ERROR_EXIT, stdout: "", stderr: gateErrorText(verdict.subject) };
  }
}
function contextEnvelope(additionalContext) {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: HOOK_EVENT2,
      additionalContext
    }
  });
}

// core/src/hosts/stop.ts
function stopRun(verdict, escalated) {
  switch (verdict.kind) {
    case "allow":
      return spoken(NOTHING_TO_SAY);
    case "push":
      return spoken(JSON.stringify({ shouldContinue: true, decision: "block", reason: verdict.reason }));
    case "deny":
      return spoken(escalated ? endedEnvelope(verdict.message) : blockEnvelope(verdict.message));
  }
}
function blockEnvelope(reason) {
  return JSON.stringify({ decision: "block", reason });
}
function endedEnvelope(reason) {
  return JSON.stringify({ continue: false, stopReason: reason, systemMessage: reason });
}

// core/src/routes/routes.ts
var BUNDLE_DIRECTORY = "dist";
var GATE_BUNDLE = "gate.js";
var PRECOMMIT_BUNDLE = "precommit.js";
var OPENCODE_PLUGIN_BUNDLE = "opencode/dist/oso-code.js";
var PLUGIN_BUNDLE_DIRECTORY = `plugin/${BUNDLE_DIRECTORY}`;
var PLUGIN_BINARY_DIRECTORY = "plugin/bin";
var BOOTSTRAP_DIRECTORY = "bootstrap";
var PLUGIN_STATE_BUNDLE = `${PLUGIN_BUNDLE_DIRECTORY}/oso-state.js`;
var PLUGIN_STATE_EXECUTABLE = `${PLUGIN_BINARY_DIRECTORY}/oso-state`;
var BOOTSTRAP_BUNDLE = `${BOOTSTRAP_DIRECTORY}/oso.js`;
var GENERATED_BUNDLES = [
  PLUGIN_STATE_BUNDLE,
  `${PLUGIN_BUNDLE_DIRECTORY}/${GATE_BUNDLE}`,
  `${PLUGIN_BUNDLE_DIRECTORY}/${PRECOMMIT_BUNDLE}`,
  PLUGIN_STATE_EXECUTABLE,
  BOOTSTRAP_BUNDLE,
  OPENCODE_PLUGIN_BUNDLE
];
var PRE_TOOL_USE_ROUTE = "pretooluse";
var GATE_ROWS = [
  {
    gate: "commit",
    event: "PreToolUse",
    script: "block-commit-until-green.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "execute.before" }
  },
  {
    gate: "edits",
    event: "PreToolUse",
    script: "block-edits-without-slice.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "execute.before" }
  },
  {
    gate: "unknown",
    event: "PreToolUse",
    script: "block-unknown-tool.sh",
    wiring: { claude: "none", opencode: "wired" },
    mechanism: { claude: "none", opencode: "execute.before" }
  },
  {
    gate: "autocontinue",
    event: "Stop",
    script: "auto-continue.sh",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "experimental.idle" }
  },
  {
    gate: "statebin",
    event: "SessionStart",
    script: "persist-state-bin.sh",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "create.before" }
  },
  {
    gate: "stale",
    event: "SessionStart",
    script: "warn-stale-state.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "context" }
  },
  {
    gate: "version",
    event: "SessionStart",
    script: "warn-stale-version.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "context" }
  },
  {
    gate: "teardown",
    event: "SessionEnd",
    script: "cleanup-state.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "cleanup" }
  },
  {
    gate: "proddeploy",
    event: "PreToolUse",
    script: "block-prod-deploy.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "execute.before" }
  },
  {
    gate: "wakeup",
    event: "PreToolUse",
    script: "block-timed-wait",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "none" }
  },
  {
    gate: "agentmodel",
    event: "PreToolUse",
    script: "require-agent-model",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "none" }
  },
  {
    gate: "reanchor",
    event: "SessionStart",
    script: "reanchor-after-compact.sh",
    wiring: { claude: "wired", opencode: "wired" },
    mechanism: { claude: "subprocess", opencode: "compaction" }
  },
  {
    gate: "subagentstart",
    event: "SubagentStart",
    script: "in-flight-start",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "event" }
  },
  {
    gate: "subagentstop",
    event: "SubagentStop",
    script: "in-flight-stop",
    wiring: { claude: "wired", opencode: "none" },
    mechanism: { claude: "subprocess", opencode: "event" }
  }
];
var TOOL_ROWS = [
  { gate: "commit", names: { claude: "Bash", opencode: "shell" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "Edit", opencode: "edit" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "MultiEdit", opencode: "none" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "Write", opencode: "write" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "NotebookEdit", opencode: "none" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "mcp__fallow__fix_apply", opencode: "fallow_fix_apply" }, capability: "write", mandated: "no" },
  { gate: "edits", names: { claude: "none", opencode: "patch" }, capability: "write", mandated: "no" },
  { gate: "proddeploy", names: { claude: "Bash", opencode: "shell" }, capability: "write", mandated: "no" },
  { gate: "wakeup", names: { claude: "ScheduleWakeup", opencode: "none" }, capability: "write", mandated: "no" },
  { gate: "wakeup", names: { claude: "CronCreate", opencode: "none" }, capability: "write", mandated: "no" },
  { gate: "agentmodel", names: { claude: "Agent", opencode: "none" }, capability: "role", mandated: "no" },
  { gate: "agentmodel", names: { claude: "Task", opencode: "none" }, capability: "role", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "shell" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "patch" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "subagent" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_search" }, capability: "read", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_get_observation" }, capability: "read", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_save" }, capability: "write", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_update" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_context" }, capability: "read", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_session_summary" }, capability: "write", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_current_project" }, capability: "read", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_save_prompt" }, capability: "write", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "engram_mem_judge" }, capability: "write", mandated: "yes" },
  { gate: "unknown", names: { claude: "none", opencode: "context7_resolve-library-id" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "context7_query-docs" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "fallow_find_dupes" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "fallow_get_cleanup_candidates" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "fallow_audit" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "fallow_fix_apply" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "edit" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "write" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "read" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "grep" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "glob" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "skill" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "todowrite" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "webfetch" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "websearch" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "question" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "oso_plan_approve" }, capability: "read", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "oso_plan_cancel" }, capability: "write", mandated: "no" }
];
function gateRow(gate) {
  const found = GATE_ROWS.find((row) => row.gate === gate);
  if (found === void 0) throw new Error(`no route row names the gate ${gate}`);
  return found;
}
var PRE_TOOL_USE_EVENT = "PreToolUse";
var UNKNOWN_TOOL_MATCHER = ".*";
var CLAUDE_EXACT_TOOL_LIST = /^[A-Za-z0-9_|]+$/;
var SHAPED_TOOL_NAMES = {
  proddeploy: { claude: "mcp__.*deploy.*", opencode: ".*deploy.*" },
  edits: { claude: "none", opencode: ".*fix_apply" }
};
function gatesWiredFor(host, event) {
  return GATE_ROWS.filter((row) => row.event === event && row.wiring[host] === "wired");
}
function claudePreToolUseGatesFor(toolName) {
  return gatesWiredFor("claude", PRE_TOOL_USE_EVENT).filter((row) => new RegExp(claudeMatcherPattern(matcherFor("claude", row))).test(toolName)).map((row) => row.gate);
}
function claudeMatcherPattern(matcher) {
  return CLAUDE_EXACT_TOOL_LIST.test(matcher) ? wholeToolName(matcher) : matcher;
}
function wholeToolName(alternatives) {
  return `^(?:${alternatives})$`;
}
function matcherFor(host, row) {
  if (row.gate === "unknown") return UNKNOWN_TOOL_MATCHER;
  const named2 = toolNamesFor(host, row.gate);
  const shaped = SHAPED_TOOL_NAMES[row.gate]?.[host] ?? "none";
  return (shaped === "none" ? named2 : [...named2, shaped]).join("|");
}
function toolNamesFor(host, gate) {
  const named2 = [];
  for (const row of TOOL_ROWS) {
    const name = row.names[host];
    if (row.gate !== gate || name === "none" || named2.includes(name)) continue;
    named2.push(name);
  }
  return named2;
}

// core/src/state/progress.ts
import path3 from "node:path";

// core/src/state/known-keys.ts
var GATE_STATE_KEYS = ["mode", "active_slice", "verify_green", "execution"];
var RESUME_HOLD_KEY = "resume_hold";
var STARTED_SLICES_KEY = "started_slices";
var CLOSED_SLICES_KEY = "closed_slices";
var ANNOUNCED_STEP_KEY = "announced_step";
var CLOSING_SLICE = "close";
var DELTA_CANDIDATE_KEY = "plan_delta_candidate";
var SETTABLE_STATE_KEYS = [...GATE_STATE_KEYS, "repo_path", "auto", "auto_change", "auto_wait", "roadmap"];
var RETIRED_MODES = /* @__PURE__ */ new Set(["quick", "debug"]);
var KEYS_CLOSE_REMOVES = [...GATE_STATE_KEYS, "auto_wait", "worktree", "settings_id", CLOSED_SLICES_KEY, STARTED_SLICES_KEY, ANNOUNCED_STEP_KEY, RESUME_HOLD_KEY, "checkpoint_tree", "checkpoint_index", "host_session", "adopted_from", "owner_ended", DELTA_CANDIDATE_KEY];
var settableKeys = new Set(SETTABLE_STATE_KEYS);
var gateKeys = new Set(GATE_STATE_KEYS);

// core/src/state/plan.ts
import { chmodSync, existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, realpathSync as realpathSync2, renameSync as renameSync2, rmSync as rmSync2 } from "node:fs";
import path2 from "node:path";

// core/src/state/decided.ts
var HEADER_CELLS = ["Id", "Decided", "Destination"];
var DECIDED_HEADER = `| ${HEADER_CELLS.join(" | ")} |`;
var ROW_ID = /^R[1-9]\d*$/u;
function isDecidedRowId(value) {
  return ROW_ID.test(value);
}
function withoutFencedLines(document) {
  const lines = document.split("\n");
  const visible = [];
  for (let at = 0; at < lines.length; at += 1) {
    const closing = closingFenceOf(lines, at);
    visible.push(...closing === void 0 ? [lines[at]] : lines.slice(at, closing + 1).map(() => ""));
    at = closing ?? at;
  }
  return visible.join("\n");
}
var FENCE = /^[\s>]*(?:[-*+]\s+)?(`{3,}|~{3,})(.*)$/u;
function closingFenceOf(lines, openingAt) {
  const [, opening, info = ""] = FENCE.exec(lines[openingAt]) ?? [];
  if (opening === void 0 || opening.startsWith("`") && info.includes("`")) return void 0;
  const closingAt = lines.findIndex((line, at) => {
    const [, marker, rest = ""] = at > openingAt ? FENCE.exec(line) ?? [] : [];
    return marker !== void 0 && marker.startsWith(opening) && rest.trim() === "";
  });
  return closingAt === -1 ? void 0 : closingAt;
}

// core/src/state/backticked-commands.ts
var COMMAND_SEPARATORS = /^[\s;,]*$/u;
function leavesABacktickOpen(text) {
  return text.split("`").length % 2 === 0;
}
function backtickedCommandsOf(text, line, end = "") {
  if (leavesABacktickOpen(text)) return { kind: "missing", reason: `its ${line} line leaves a backtick unclosed` };
  const parts = text.split("`");
  const prose = parts.filter((_, index) => index % 2 === 0).find((part) => !COMMAND_SEPARATORS.test(part));
  if (prose !== void 0) {
    return { kind: "missing", reason: `its ${line} line has text outside backticks${end} (${prose.trim()}); every command goes in backticks, separated by ; or ,` };
  }
  const commands = parts.filter((_, index) => index % 2 === 1).map((command) => command.trim());
  if (commands.some((command) => command === "")) return { kind: "missing", reason: `its ${line} line names an empty command` };
  if (commands.length === 0) return { kind: "missing", reason: `its ${line} line names no command in backticks${end}` };
  return { kind: "commands", commands };
}

// core/src/state/full-bar.ts
var LABELLED_LINE = /^[\s>*_-]*(Full bar|Close-only)(?:\s*\(([^)]*)\))?\s*[*_]*\s*:[*_]*\s*(.*)$/u;
var CLOSING_PERIOD = /\.\s*$/u;
var BLOCK_START = /^\s*(?:$|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~)/u;
var BLOCK_MARKERS = /^(?:\s|>|[-*+]\s|\d+[.)]\s)*/u;
var OPENS_WITH_A_COMMAND = /^`(?!``)/u;
var TRAILING_SEPARATOR = /[;,]\s*$/u;
var PLANNING_REPOSITORY = ".";
function readFullBars(sections) {
  return readCommandLines(sections, "Full bar", (text) => backtickedCommandsOf(text, "Full bar"));
}
function readCommandLines(sections, label, commandsOf) {
  const read = /* @__PURE__ */ new Map();
  const refusals = [];
  for (const section of sections) {
    const named2 = /* @__PURE__ */ new Set();
    const lines = section.split("\n");
    for (const [index, line] of lines.entries()) {
      const match = LABELLED_LINE.exec(line);
      if (match === null || match[1] !== label) continue;
      const repository = (match[2] ?? "").replaceAll("`", "").trim() || PLANNING_REPOSITORY;
      const place = placeNamed(repository);
      if (named2.has(repository)) refusals.push(`the plan has more than one ${label} line for ${place}`);
      named2.add(repository);
      const { text, next } = entryAt(match[3] ?? "", lines.slice(index + 1));
      const found = commandsOf(text.replace(CLOSING_PERIOD, ""));
      if (TRAILING_SEPARATOR.test(text) || OPENS_WITH_A_COMMAND.test(next)) {
        refusals.push(`the plan cannot close ${place}: its ${label} line goes on in another block; write every command in the same line, or, if that block is not part of it, start it with a word`);
      } else if (found.kind === "missing") refusals.push(`the plan cannot close ${place}: ${found.reason}`);
      else read.set(repository, { repository, commands: found.commands });
    }
  }
  return { lines: [...read.values()], refusals };
}
function placeNamed(repository) {
  return repository === PLANNING_REPOSITORY ? "the planning repository" : repository;
}
function entryAt(first, following) {
  const end = following.findIndex((line) => BLOCK_START.test(line) || LABELLED_LINE.test(line));
  const wrapped = end === -1 ? following : following.slice(0, end);
  const next = following.slice(wrapped.length).map((line) => line.replace(BLOCK_MARKERS, "")).find((line) => line !== "") ?? "";
  return { text: [first, ...wrapped.map((line) => line.trim())].join(" "), next };
}

// core/src/state/store.ts
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  accessSync,
  appendFileSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
var LockTimeoutError = class extends Error {
  sessionId;
  constructor(sessionId) {
    super(`could not acquire lock for session ${sessionId}`);
    this.name = "LockTimeoutError";
    this.sessionId = sessionId;
  }
};
var JournalAppendError = class extends Error {
  journalFile;
  constructor(journalFile, options) {
    super(`cannot append the milestone to ${journalFile}`, options);
    this.name = "JournalAppendError";
    this.journalFile = journalFile;
  }
};
var StateFileUnreadableError = class extends Error {
  stateFile;
  constructor(stateFile, cause) {
    super(`cannot read state at ${stateFile}: ${cause}`);
    this.name = "StateFileUnreadableError";
    this.stateFile = stateFile;
  }
};
var CHANGE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
var NAME_TOKEN_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;
var TOKEN_MAX_LENGTH = 128;
var LOCK_STALE_SECONDS = 30;
var LOCK_MAX_TRIES = 200;
var LOCK_RETRY_MS = 50;
var EVENTS_SCHEMA_VERSION = 2;
var COMMAND_HEAD_BYTES = 120;
function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}
function stateRootDirectory() {
  const configured = process.env["OSO_STATE_DIR"];
  if (configured !== void 0 && configured !== "") return configured;
  return path.join(homeDirectory(), ".local", "state", "oso-code");
}
function repositoryIdentityFor(cwd) {
  const directory = cwd.replace(/\r$/, "");
  return gitLocation(directory)?.gitDir || directory;
}
function repositorySettingsIdentityFor(cwd) {
  const directory = cwd.replace(/\r$/, "");
  return gitLocation(directory)?.commonDir || directory;
}
function repositorySettingsIdFor(cwd) {
  return sha256Hex(repositorySettingsIdentityFor(cwd));
}
var NO_CLAIM = { worktree: "", settingsId: "" };
var claimOfStateFile = /* @__PURE__ */ new Map();
function stateFileOfIdentity(identity) {
  return path.join(stateRootDirectory(), `${sha256Hex(identity)}.state`);
}
function stateFileFor(cwd) {
  const directory = cwd.replace(/\r$/, "");
  const location = gitLocation(directory);
  const own = stateFileOfIdentity(repositoryIdentityFor(directory));
  if (location === void 0) return own;
  const settingsId = sha256Hex(location.commonDir);
  const linked = location.gitDir !== location.commonDir;
  const shared = linked || existsSync(path.join(location.commonDir, "worktrees"));
  const claim = shared ? { worktree: location.topLevel, settingsId } : NO_CLAIM;
  claimOfStateFile.set(own, claim);
  if (!linked || existsSync(own)) return own;
  const inherited = stateFileOfIdentity(location.commonDir);
  if (!holdsUnclaimedOrOwnActivePlan(inherited, location.topLevel)) return own;
  claimOfStateFile.set(inherited, claim);
  return inherited;
}
function holdsUnclaimedOrOwnActivePlan(stateFile, worktree) {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content)) return false;
  const claimed = stateValue(read.content, "worktree");
  return claimed === "" || claimed === worktree;
}
function repositoryIdFor(stateFile) {
  return path.basename(stateFile, ".state");
}
function journalFileFor(cwd) {
  return journalFileOf(stateFileFor(cwd));
}
function journalFileOf(stateFile) {
  const autoChange = readValue(stateFile, "auto_change") ?? "";
  const change = slugOrUndefined(autoChange) ?? "run";
  return path.join(runsDirectoryOf(stateFile), `${change}.log`);
}
function slugOrUndefined(candidate) {
  return typeof candidate === "string" && CHANGE_SLUG_PATTERN.test(candidate) ? candidate : void 0;
}
var LIVE_AUTO_VALUES = ["running", "parked"];
function isLiveAuto(content) {
  return isLiveAutoValue(stateValue(content, "auto"));
}
function isLiveAutoValue(auto) {
  return LIVE_AUTO_VALUES.includes(auto);
}
function runningRunRepositoryOf(sessionId) {
  for (const stateFile of stateFilesOfSession(sessionId)) {
    const read = readStateFile(stateFile);
    if (read.kind !== "ok" || stateValue(read.content, "auto") !== "running") continue;
    const repository = stateValue(read.content, "repo_path");
    if (repository !== "" && isDirectory(repository)) return repository;
  }
  return void 0;
}
function stateFilesOfSession(sessionId) {
  if (sessionId === "") return [];
  return stateFilesWhere((content) => stateValue(content, "session") === sessionId);
}
function stateFilesSeenFrom(cwd, sessionId) {
  return isInsideGitRepository(cwd) ? [stateFileFor(cwd)] : stateFilesOfSession(sessionId);
}
function stateFilesWhere(holds) {
  return entriesOfDirectory(stateRootDirectory()).filter((name) => name.endsWith(".state")).map((name) => path.join(stateRootDirectory(), name)).filter((stateFile) => {
    const read = readStateFile(stateFile);
    return read.kind === "ok" && holds(read.content);
  });
}
function liveAutoMarkerOf(stateFile) {
  return path.join(runsDirectoryOf(stateFile), "live-auto");
}
function syncLiveAutoMarker(stateFile, content) {
  if (isLiveAuto(content)) {
    const marker = serializeStateLines(["auto", "auto_change"].map((key) => ({ key, value: stateValue(content, key) })));
    withOwnerOnlyUmask(
      () => writeFileAtomically(runsDirectoryOf(stateFile), liveAutoMarkerOf(stateFile), marker, ".live-auto.")
    );
  } else if (stateValue(content, "auto") === "done") {
    clearLiveAutoMarker(stateFile);
  }
}
function clearLiveAutoMarker(stateFile) {
  rmSync(liveAutoMarkerOf(stateFile), { force: true });
}
function liveAutoRunWithoutState(stateFile) {
  if (readStateFile(stateFile).kind !== "absent") return void 0;
  const marker = readFileIfPresent(liveAutoMarkerOf(stateFile), "skip");
  if (marker === void 0) return void 0;
  return { auto: stateValue(marker, "auto"), change: stateValue(marker, "auto_change") };
}
function runsRootDirectory() {
  return path.join(stateRootDirectory(), "runs");
}
function parkedRootDirectory() {
  return path.join(stateRootDirectory(), "parked");
}
function parkedStatesDirectoryOf(sessionId) {
  return path.join(parkedRootDirectory(), sessionId);
}
function parkState(stateFile, sessionId) {
  const parked = parkedStatesDirectoryOf(sessionId);
  mkdirSync(parked, { recursive: true, mode: 448 });
  renameSync(stateFile, path.join(parked, path.basename(stateFile)));
}
function restoreParkedStates(sessionId) {
  const parked = parkedStatesDirectoryOf(sessionId);
  const restored = [];
  for (const name of entriesOfDirectory(parked)) {
    const live = path.join(stateRootDirectory(), name);
    if (existsSync(live)) continue;
    renameSync(path.join(parked, name), live);
    restored.push(live);
  }
  if (entriesOfDirectory(parked).length === 0) rmSync(parked, { recursive: true, force: true });
  return restored;
}
function adoptedFromOf(content) {
  return stateValue(content, "adopted_from").split(",").filter((session) => session !== "");
}
function runsDirectoryOf(stateFile) {
  return path.join(runsRootDirectory(), repositoryIdFor(stateFile));
}
function sessionRunDirectoryOf(repository, sessionId) {
  return path.join(runsRootDirectory(), repository, sessionId);
}
function inFlightRegistryOf(stateFile, sessionId) {
  return sessionRunEntryOf(stateFile, sessionId, "in-flight");
}
function completedAgentsLogOf(stateFile, sessionId) {
  return sessionRunEntryOf(stateFile, sessionId, "completed-agents.log");
}
function watchPidFileOf(stateFile, sessionId) {
  return sessionRunEntryOf(stateFile, sessionId, "watch.pid");
}
function sessionRunEntryOf(stateFile, sessionId, entry) {
  return path.join(sessionRunDirectoryOf(repositoryIdFor(stateFile), sessionId), entry);
}
function denyPatternsFileOf(settingsId) {
  return path.join(stateRootDirectory(), "deploy-deny", `${settingsId}.patterns`);
}
function denyPatternsFileFor(stateFile) {
  return denyPatternsFileOf(readValue(stateFile, "settings_id") ?? repositoryIdFor(stateFile));
}
function denyPatternsFileIn(cwd) {
  return denyPatternsFileOf(repositorySettingsIdFor(cwd));
}
var MODEL_TOKEN_SHAPE = `1 to ${TOKEN_MAX_LENGTH} characters of letters, digits and / : . - _ @`;
function isNameToken(value) {
  return value.length >= 1 && value.length <= TOKEN_MAX_LENGTH && NAME_TOKEN_PATTERN.test(value);
}
function stateRecords(content, key) {
  const prefix = `${key}=`;
  return content.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
}
function stateValue(content, key) {
  return stateRecords(content, key).join("\n");
}
function stateSays(content, key, value) {
  return stateRecords(content, key).includes(value);
}
var NO_CHECKPOINT = "no-checkpoint";
function resumeHoldRefusal(stateFile) {
  const reason = stateValue(readFileIfPresent(stateFile, "skip") ?? "", RESUME_HOLD_KEY);
  if (reason === "") return void 0;
  const why = reason === NO_CHECKPOINT ? "this plan was picked up with uncommitted changes and no record of what the agent last left" : "the files differ from what this session last left";
  return `${why}; review them (git status, git diff HEAD), decide with the operator, then run oso-state accept-changes`;
}
function holdsMode(content) {
  return stateRecords(content, "mode").length > 0;
}
function foreignOwner(content, sessionId) {
  const owner = stateValue(content, "session");
  return owner === "" || owner === sessionId ? void 0 : owner;
}
function displacingSession(stateContent, session) {
  if (!adoptedFromOf(stateContent).includes(session)) return void 0;
  return foreignOwner(stateContent, session);
}
function readValue(stateFile, key) {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === void 0 || stateRecords(content, key).length === 0) return void 0;
  return stateValue(content, key);
}
function readStateFile(stateFile) {
  try {
    if (!statSync(stateFile).isFile()) return { kind: "unreadable", cause: `not a regular file: ${stateFile}` };
    return { kind: "ok", content: readFileSync(stateFile, "utf8") };
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") return { kind: "absent" };
    return { kind: "unreadable", cause: causeOf(error) };
  }
}
function readFileIfPresent(file, whenUnreadable = "throw") {
  const read = readStateFile(file);
  if (read.kind === "unreadable" && whenUnreadable === "throw") throw new StateFileUnreadableError(file, read.cause);
  return read.kind === "ok" ? read.content : void 0;
}
function readJsonLines(file, whenUnreadable = "throw") {
  return (readFileIfPresent(file, whenUnreadable) ?? "").split("\n").filter((line) => line !== "").flatMap((line) => jsonObjectOf(line) ?? []);
}
function jsonObjectOf(text) {
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : void 0;
  } catch {
    return void 0;
  }
}
var RETIRED_STATE_KEYS = ["green_slice"];
function writeStatePairs(stateFile, pairs, ownerSession, removedKeys = []) {
  const directory = path.dirname(stateFile);
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  const existing = read.kind === "ok" ? read.content : "";
  const staleKeys = [...removedKeys, ...RETIRED_STATE_KEYS];
  let lines = parseStateLines(existing).filter((line) => !staleKeys.includes(line.key));
  const claim = claimOfStateFile.get(stateFile);
  if (claim !== void 0) {
    if (claim.worktree !== "" && !lines.some((line) => line.key === "worktree")) lines.push({ key: "worktree", value: claim.worktree });
    if (claim.settingsId !== "" && !lines.some((line) => line.key === "settings_id")) lines.push({ key: "settings_id", value: claim.settingsId });
  }
  for (const pair of [...pairs, ...runClockPairs(existing, pairs, ownerSession), `session=${ownerSession}`]) {
    const [key, value] = splitPair(pair);
    lines = lines.filter((line) => line.key !== key);
    lines.push({ key, value });
  }
  const content = serializeStateLines(lines);
  renameSync(createTempFile(directory, content), stateFile);
  return content;
}
function runClockPairs(existing, pairs, ownerSession) {
  const written = new Map(pairs.map(splitPair));
  const now = isoTimestamp();
  const clock = [];
  const liveRun = isLiveAuto(existing) || isLiveAutoValue(written.get("auto") ?? "");
  if (liveRun && stateValue(existing, "session") !== ownerSession) clock.push(`session_started=${now}`);
  if (written.get("auto") === "running" && runStartsAfresh(existing, written)) clock.push(`run_started=${now}`);
  return clock;
}
function runStartsAfresh(existing, written) {
  const priorChange = stateValue(existing, "auto_change");
  const sameRun = stateValue(existing, "run_started") !== "" && isLiveAuto(existing);
  return !sameRun || written.has("auto_change") && written.get("auto_change") !== priorChange;
}
function runClockLine(content, thisSessionStarted) {
  const recorded = (key) => stateValue(content, key) || "unrecorded";
  const sessionStarted = thisSessionStarted ?? recorded("session_started");
  return `The clock: run started ${recorded("run_started")}, session started ${sessionStarted}, now ${isoTimestamp()}.`;
}
function isDirectory(target) {
  const stats = statOrUndefined(target);
  return stats !== void 0 && stats.isDirectory();
}
function entriesOfDirectory(directory) {
  try {
    return readdirSync(directory).sort();
  } catch (error) {
    if (isErrnoException(error) && (error.code === "ENOENT" || error.code === "ENOTDIR")) return [];
    throw error;
  }
}
function isRegularNonSymlinkFile(target) {
  const stats = lstatOrUndefined(target);
  return stats !== void 0 && stats.isFile();
}
function isReadableRegularFile(target) {
  if (!isRegularNonSymlinkFile(target)) return false;
  try {
    accessSync(target, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}
function isExecutableRegularFile(target) {
  if (!isRegularNonSymlinkFile(target)) return false;
  try {
    accessSync(target, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function isPrivateRegularFile(target) {
  if (process.platform === "win32") return isReadableRegularFile(target);
  if (!isReadableRegularFile(target)) return false;
  return (statSync(target).mode & 511) === 384;
}
function secondsSinceModified(target) {
  const stats = statOrUndefined(target);
  if (stats === void 0) return void 0;
  return (Date.now() - stats.mtimeMs) / 1e3;
}
function writeFileAtomically(directory, finalPath, content, tempPrefix) {
  mkdirSync(directory, { recursive: true });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = path.join(directory, `${tempPrefix}${randomBytes(3).toString("hex")}`);
    try {
      writeFileSync(candidate, content, { flag: "wx", mode: 384 });
    } catch (error) {
      if (isErrnoException(error) && error.code === "EEXIST") continue;
      throw error;
    }
    renameSync(candidate, finalPath);
    return;
  }
  throw new Error(`could not create a temp file under ${directory}`);
}
function withLock(stateFile, sessionId, run2) {
  const release = acquireLock(stateFile, sessionId);
  try {
    return run2();
  } finally {
    release();
  }
}
function appendJournal(journalFile, text) {
  try {
    const line = `${isoTimestamp()} ${text}
`;
    withOwnerOnlyUmask(() => {
      mkdirSync(path.dirname(journalFile), { recursive: true });
      appendFileSync(journalFile, line);
    });
  } catch (error) {
    throw new JournalAppendError(journalFile, { cause: error });
  }
}
function eventsLogFile() {
  return path.join(stateRootDirectory(), "events.jsonl");
}
function logEvent(entry) {
  const line = serializeEvent(entry);
  const eventsLog = eventsLogFile();
  try {
    mkdirSync(path.dirname(eventsLog), { recursive: true });
    withOwnerOnlyUmask(() => appendFileSync(eventsLog, `${line}
`));
    return true;
  } catch {
    process.stderr.write(`${line}
`);
    return false;
  }
}
function homeDirectoryFrom(platform, environment) {
  if (platform === "win32") {
    const profile = environment["USERPROFILE"] ?? homedir();
    if (profile === "") throw new Error("USERPROFILE is not set");
    return profile;
  }
  const home = environment["HOME"];
  if (home === void 0 || home === "") throw new Error("HOME is not set");
  return home;
}
function claudeConfigDirFrom(homeDirectory2, environment) {
  return configuredClaudeConfigDir(environment) ?? path.join(homeDirectory2, ".claude");
}
function configuredClaudeConfigDir(environment) {
  const configured = environment["CLAUDE_CONFIG_DIR"];
  return configured === void 0 || configured === "" ? void 0 : configured;
}
function homeDirectory() {
  return homeDirectoryFrom(process.platform, process.env);
}
function gitTopLevelOf(directory) {
  try {
    const top = execFileSync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return top === "" ? void 0 : realpathSync(top);
  } catch {
    return void 0;
  }
}
function isInsideGitRepository(directory) {
  return gitLocation(directory) !== void 0;
}
var locationOfDirectory = /* @__PURE__ */ new Map();
function gitLocation(cwd) {
  const known = locationOfDirectory.get(cwd);
  if (known !== void 0) return known;
  const found = spawnedGitLocation(cwd);
  if (found !== void 0) locationOfDirectory.set(cwd, found);
  return found;
}
function spawnedGitLocation(cwd) {
  const lines = gitRevParseLines(cwd, ["--git-dir", "--git-common-dir", "--show-toplevel"]) ?? gitRevParseLines(cwd, ["--git-dir", "--git-common-dir"]);
  const [gitDir = "", commonDir = "", topLevel = ""] = lines ?? [];
  if (gitDir === "" || commonDir === "") return void 0;
  return { gitDir: canonicalPathOf(gitDir), commonDir: canonicalPathOf(commonDir), topLevel: topLevel === "" ? "" : canonicalPathOf(topLevel) };
}
function gitRevParseLines(cwd, questions) {
  try {
    const output = execFileSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", ...questions], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return output.replace(/\n+$/, "").split("\n");
  } catch {
    return void 0;
  }
}
function canonicalPathOf(target) {
  try {
    return realpathSync.native(target);
  } catch {
    return target;
  }
}
function causeOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function parseStateLines(content) {
  return content.split("\n").filter((line) => line !== "").map((line) => {
    const [key, value] = splitPair(line);
    return { key, value };
  });
}
function serializeStateLines(lines) {
  if (lines.length === 0) return "";
  return `${lines.map((line) => `${line.key}=${line.value}`).join("\n")}
`;
}
function splitPair(pair) {
  const eq = pair.indexOf("=");
  return eq === -1 ? [pair, ""] : [pair.slice(0, eq), pair.slice(eq + 1)];
}
function createTempFile(directory, content) {
  mkdirSync(directory, { recursive: true });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = path.join(directory, `.tmp.${randomBytes(4).toString("hex")}`);
    try {
      writeFileSync(candidate, content, { flag: "wx", mode: 384 });
      return candidate;
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EEXIST") throw error;
    }
  }
  throw new Error(`could not create a temp file under ${directory}`);
}
function acquireLock(stateFile, sessionId) {
  const lockDir = `${stateFile}.lock`;
  let tries = 0;
  let reclaimed = false;
  for (; ; ) {
    try {
      mkdirSync(lockDir);
      return () => rmSync(lockDir, { recursive: true, force: true });
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EEXIST") throw error;
    }
    if (!reclaimed && lockIsStale(lockDir)) {
      rmSync(lockDir, { recursive: true, force: true });
      reclaimed = true;
      continue;
    }
    tries += 1;
    if (tries > LOCK_MAX_TRIES) throw new LockTimeoutError(sessionId);
    sleepSync(LOCK_RETRY_MS);
  }
}
function lockIsStale(lockDir) {
  const stats = statSync(lockDir, { throwIfNoEntry: false });
  if (stats === void 0) return false;
  const heldForSeconds = (Date.now() - stats.mtimeMs) / 1e3;
  return heldForSeconds >= LOCK_STALE_SECONDS;
}
function sleepSync(milliseconds) {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}
function withOwnerOnlyUmask(run2) {
  const previous = process.umask(63);
  try {
    return run2();
  } finally {
    process.umask(previous);
  }
}
function isoTimestamp() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
}
function lstatOrUndefined(target) {
  try {
    return lstatSync(target);
  } catch {
    return void 0;
  }
}
function statOrUndefined(target) {
  try {
    return statSync(target);
  } catch {
    return void 0;
  }
}
function serializeEvent(entry) {
  const client = path.basename(process.env["CLAUDE_CODE_EXECPATH"] ?? "");
  const fields = [
    `"ts":"${jsonEscape(isoTimestamp())}"`,
    `"event":"${jsonEscape(entry.event)}"`,
    `"command":"${jsonEscape(commandHead(entry.command ?? ""))}"`,
    `"session":"${jsonEscape(entry.session)}"`,
    `"client":"${jsonEscape(client)}"`,
    `"schema":${EVENTS_SCHEMA_VERSION}`
  ];
  if (entry.gate !== void 0 && entry.gate !== "") fields.push(`"gate":"${jsonEscape(entry.gate)}"`);
  if (entry.hookEvent !== void 0 && entry.hookEvent !== "") fields.push(`"hook_event":"${jsonEscape(entry.hookEvent)}"`);
  return `{${fields.join(",")}}`;
}
function jsonEscape(value) {
  let out = "";
  for (const character of value) {
    out += escapedJsonCharacter(character);
  }
  return out;
}
function escapedJsonCharacter(character) {
  switch (character) {
    case "\\":
      return "\\\\";
    case '"':
      return '\\"';
    case "\n":
      return "\\n";
    case "	":
      return "\\t";
    case "\r":
      return "\\r";
    case "\b":
      return "\\b";
    case "\f":
      return "\\f";
    default: {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 1 && codePoint <= 31 ? `\\u${codePoint.toString(16).padStart(4, "0")}` : character;
    }
  }
}
function commandHead(command) {
  const buffer = Buffer.from(command, "utf8");
  if (buffer.length <= COMMAND_HEAD_BYTES) return command;
  const boundaryByte = buffer[COMMAND_HEAD_BYTES];
  let end = COMMAND_HEAD_BYTES;
  if (boundaryByte !== void 0 && (boundaryByte & 192) === 128) {
    while (end > 0 && ((buffer[end - 1] ?? 0) & 192) === 128) end -= 1;
    if (end > 0) end -= 1;
  }
  return buffer.subarray(0, end).toString("utf8");
}
function isErrnoException(error) {
  return error instanceof Error && "code" in error;
}

// core/src/state/slice-ledger.ts
var LIST_SEPARATOR = ",";
var SHA_SEPARATOR = "@";
var SLICE_LEDGER_KEYS = [STARTED_SLICES_KEY, CLOSED_SLICES_KEY];
function listOf(stateFile, key) {
  return (readValue(stateFile, key) ?? "").split(LIST_SEPARATOR).filter((entry) => entry !== "");
}
function closedSlicesOf(stateFile) {
  return listOf(stateFile, CLOSED_SLICES_KEY).map((entry) => {
    const at = entry.indexOf(SHA_SEPARATOR);
    return at === -1 ? { slice: entry, sha: "" } : { slice: entry.slice(0, at), sha: entry.slice(at + 1) };
  });
}

// core/src/state/verify-line.ts
var FAILING_CHECK = /failing-check:/iu;
var VERIFY_EXCEPTION = "Verify-exception:";
function verifyCommandsOf(field) {
  if (leavesABacktickOpen(field)) return { kind: "missing", reason: "its Verify line leaves a backtick unclosed" };
  const parts = field.split("`");
  const delimiter = parts.findIndex((part, index) => index % 2 === 0 && FAILING_CHECK.test(part));
  if (delimiter === -1) return { kind: "missing", reason: "its Verify line names no failing-check: outside its commands" };
  const before = parts.slice(0, delimiter + 1).map((part, index) => index === delimiter ? part.split(FAILING_CHECK)[0] ?? "" : part);
  if (before.some((part, index) => index % 2 === 0 && part.includes(VERIFY_EXCEPTION))) {
    return { kind: "missing", reason: "its Verify line mixes commands with a Verify-exception" };
  }
  return backtickedCommandsOf(before.join("`"), "Verify", " before failing-check:");
}

// core/src/state/plan.ts
var PlanFailure = class extends Error {
};
var PLAN_DIGEST_PATTERN = /^[0-9a-f]{64}$/;
function isValidPlanDigest(value) {
  return PLAN_DIGEST_PATTERN.test(value);
}
function planPaths(stateFile, digest) {
  const root = path2.join(stateRootDirectory(), "plans");
  const dir = path2.join(root, repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path2.join(dir, `presented-${digest}.md`),
    approvedFile: path2.join(dir, `approved-${digest}.md`),
    currentFile: path2.join(dir, "current.md"),
    currentDigestFile: path2.join(dir, "current.sha256"),
    cancelledFile: path2.join(dir, `cancelled-${digest}`)
  };
}
function heldPlanOf(cwd) {
  return heldPlanIn(stateFileFor(cwd));
}
function heldPlanIn(stateFile) {
  const approval = readValue(stateFile, "plan_approval");
  if (approval === void 0 || approval === "cancelled") return { kind: "none" };
  if (approval !== "pending" && approval !== "approved") {
    throw new PlanFailure(`the held plan has an unknown approval state: ${approval}`);
  }
  const digest = readValue(stateFile, "plan_approval_digest") ?? "";
  if (!isValidPlanDigest(digest)) throw new PlanFailure("the plan has no valid digest");
  const paths = planPaths(stateFile, digest);
  const snapshotFile = approval === "approved" ? paths.approvedFile : paths.presentedFile;
  if (readValue(stateFile, "plan_snapshot_file") !== snapshotFile) {
    throw new PlanFailure("plan state does not name its expected immutable snapshot");
  }
  if (readValue(stateFile, "plan_current_file") !== paths.currentFile) {
    throw new PlanFailure("plan state does not name its operational plan");
  }
  return {
    kind: "held",
    approval,
    digest,
    document: privatePlanText(snapshotFile, "the immutable snapshot"),
    current: privatePlanText(paths.currentFile, "current plan"),
    currentDigest: readValue(stateFile, "plan_current_digest"),
    identity: readValue(stateFile, "plan_child_digest") ?? digest,
    root: readValue(stateFile, "plan_root")
  };
}
function sliceRepositoryOf(root, sliceText, here) {
  if (root === void 0) {
    const named3 = repoFieldOf(sliceText) || ".";
    return named3 === "." ? { kind: "here" } : { kind: "unresolved", reason: `it names Repo ${named3}, but the plan records no planning root; publish it again` };
  }
  const named2 = namedRepositoryOf(root, sliceText);
  if (named2.kind === "unresolved") return named2;
  return named2.repository === here ? { kind: "here" } : { kind: "elsewhere", repository: named2.repository };
}
function namedRepositoryOf(root, sliceText) {
  return repositoryNamedBy(root, repoFieldOf(sliceText));
}
function repositoryNamedBy(root, field) {
  const planning = gitTopLevelOf(root);
  if (planning === void 0) {
    if (field === "") return { kind: "unresolved", reason: `it names no Repo, which every slice planned in ${root} must name, since that folder is no git repository` };
    if (leavesTheFolder(root, field)) return { kind: "unresolved", reason: `its Repo ${field} leaves the planning folder ${root}` };
  }
  const base = planning ?? root;
  const named2 = field || ".";
  const repository = gitTopLevelOf(path2.resolve(base, named2));
  if (repository === void 0) return { kind: "unresolved", reason: `its Repo ${named2} is no git repository under ${base}` };
  return { kind: "resolved", repository };
}
function divergentRepositoryOf(held, here) {
  if (held.root === void 0) return void 0;
  const mine = readValue(stateFileFor(here), "plan_current_digest");
  for (const { text } of sliceBlocksIn(held.current)) {
    const named2 = namedRepositoryOf(held.root, text);
    if (named2.kind !== "resolved" || named2.repository === here) continue;
    const theirs = readValue(stateFileFor(named2.repository), "plan_current_digest");
    if (theirs !== void 0 && theirs !== mine) return named2.repository;
  }
  return void 0;
}
function repoFieldOf(sliceText) {
  return sliceFieldOf(sliceText, "Repo")?.replace(/`/gu, "").trim() ?? "";
}
function childRepoFieldsIn(document) {
  return [...document.matchAll(CHILD_REPO_LINE)].flatMap(
    ([, value]) => (value ?? "").replace(/`/gu, "").split(",").map((name) => name.trim()).filter((name) => name !== "")
  );
}
function leavesTheFolder(folder, named2) {
  if (path2.isAbsolute(named2)) return true;
  const relative = path2.relative(folder, path2.resolve(folder, named2));
  return relative === ".." || relative.startsWith(`..${path2.sep}`) || path2.isAbsolute(relative);
}
function fullBarOf(held, cwd) {
  if (held.kind === "none") return { kind: "absent", reason: "no plan is held" };
  const { lines: bars, refusals } = fullBarReadingOf(held.current);
  if (refusals.length > 0) return { kind: "absent", reason: refusals.join("; ") };
  const here = gitTopLevelOf(cwd);
  const root = held.root ?? here;
  const bar = root === void 0 ? void 0 : bars.find(({ repository }) => resolvesTo(repositoryNamedBy(root, repository), here));
  return bar === void 0 ? { kind: "absent", reason: "the plan has no Full bar line for this repository" } : { kind: "commands", commands: bar.commands };
}
function resolvesTo(named2, repository) {
  return named2.kind === "resolved" && named2.repository === repository;
}
function fullBarReadingOf(document) {
  return readFullBars(sectionsOf(document));
}
function workedRepositoriesOf(document, root) {
  const repositories = /* @__PURE__ */ new Set();
  const slices = sliceBlocksIn(document);
  for (const { label, text } of slices) {
    const named2 = namedRepositoryOf(root, text);
    if (named2.kind === "unresolved") throw new PlanFailure(`slice ${label}: ${named2.reason}`);
    repositories.add(named2.repository);
  }
  if (slices.length === 0) {
    for (const field of childRepoFieldsIn(document)) {
      const named2 = repositoryNamedBy(root, field);
      if (named2.kind === "unresolved") throw new PlanFailure(`a child's ${named2.reason.replace(/^its /u, "")}`);
      repositories.add(named2.repository);
    }
  }
  return [...repositories];
}
function privatePlanText(file, label) {
  if (!isPrivateRegularFile(file)) throw new PlanFailure(`${label} is missing or unsafe: ${file}`);
  return readFileSync2(file, "utf8");
}
var EXECUTION_AMENDMENT_HEADING = "Execution amendment";
var PLAN_MODE_FEEDBACK_HEADING = "Plan Mode feedback";
var AMENDMENT_SECTION_START = new RegExp(`^(?=## (?:${EXECUTION_AMENDMENT_HEADING}|${PLAN_MODE_FEEDBACK_HEADING}) \u2014 \\S+$)`, "mu");
var THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES = "Depends-on";
var MARKDOWN_LIST_OR_HEADING = /^[\s>]*(?:#{1,6}\s+)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/;
var MARKDOWN_EMPHASIS = /^[*_]{1,3}/;
var SLICE_LABEL = /^(S\d+|Slice\s+\d+)(?:\s+[A-Z]{2,})*(?:\s*\([^)]*\))?\s*[—–:-]/;
var MARKDOWN_HEADING = /^[\s>]*(#{1,6})\s+/;
var FIRST_PLAN_KEYS_TO_DROP = [...SLICE_LEDGER_KEYS, ANNOUNCED_STEP_KEY];
function sectionsOf(document) {
  return withoutFencedLines(document).split(AMENDMENT_SECTION_START);
}
function plannedStepsIn(document) {
  const titles = /* @__PURE__ */ new Map();
  for (const { label, text } of sliceBlocksIn(document)) {
    const slice = label.replace(/^\D+/u, "S");
    titles.set(slice, sliceTitleIn(text) || (titles.get(slice) ?? ""));
  }
  return [...titles].map(([slice, title]) => ({ slice, title }));
}
function sliceTitleIn(sliceText) {
  const [header = ""] = sliceText.split("\n");
  return undecorated(header).replace(SLICE_LABEL, "").replaceAll("`", "").replace(/[*_.\s]+$/u, "").trim();
}
function sliceBlocksIn(document) {
  const opened = [];
  let current;
  let currentHeadingLevel;
  for (const line of document.split("\n")) {
    const label = sliceLabelOpening(line);
    if (label !== void 0) {
      const headingLevel2 = headingLevelOf(line);
      current = {
        label,
        boundaryLevel: headingLevel2 ?? currentHeadingLevel ?? 6,
        lines: [line]
      };
      opened.push(current);
      if (headingLevel2 !== void 0) currentHeadingLevel = headingLevel2;
      continue;
    }
    const headingLevel = headingLevelOf(line);
    if (current !== void 0 && headingLevel !== void 0 && headingLevel <= current.boundaryLevel) current = void 0;
    current?.lines.push(line);
    if (headingLevel !== void 0) currentHeadingLevel = headingLevel;
  }
  return opened.map(({ label, lines }) => ({ label, text: lines.join("\n") })).filter(({ text }) => text.includes(THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES));
}
function headingLevelOf(line) {
  const heading = MARKDOWN_HEADING.exec(line);
  return heading === null ? void 0 : heading[1]?.length;
}
function sliceLabelOpening(line) {
  return SLICE_LABEL.exec(undecorated(line))?.[1];
}
function undecorated(line) {
  return line.replace(MARKDOWN_LIST_OR_HEADING, "").replace(MARKDOWN_EMPHASIS, "");
}
function approvedSliceText(document, slice) {
  return sliceBlocksIn(document).filter(({ label }) => namesTheSameSlice(label, slice)).at(-1)?.text;
}
var CHILD_REPO_LINE = /^[\s>*_-]*Repo\**\s*:\**\s*(.+)$/gmu;
var SLICE_FIELD = /^[\s>*_-]*(Goal|Files|Verify|Depends-on|Risk|Repo)\s*:/u;
function sliceFieldCountOf(sliceText, name) {
  return sliceText.split("\n").filter((line) => SLICE_FIELD.exec(line)?.[1] === name).length;
}
function sliceFieldOf(sliceText, name) {
  const lines = [];
  let inside = false;
  for (const line of sliceText.split("\n")) {
    const field = SLICE_FIELD.exec(line)?.[1];
    if (field !== void 0) inside = field === name;
    if (inside) lines.push(line.trim());
  }
  if (lines.length === 0) return void 0;
  return lines.join(" ").replace(/^[^:]*:/u, "").trim();
}
function namesTheSameSlice(label, slice) {
  if (label === slice) return true;
  if (isDecidedRowId(label)) return false;
  const number = /\d+$/.exec(label)?.[0];
  return number !== void 0 && (slice === number || slice === `S${number}`);
}

// core/src/state/progress.ts
function takeStepNotice(sessionId, hostSession = "") {
  const stateFiles = stateFilesOfSession(sessionId);
  if (stateFiles.some((stateFile) => readValue(stateFile, "auto") === "running")) return void 0;
  for (const stateFile of stateFiles) {
    if (isHeldByAnother(stateFile, hostSession) || unannouncedStepIn(stateFile, sessionId) === void 0) continue;
    const notice = withLock(stateFile, sessionId, () => announce(stateFile, sessionId));
    if (notice !== void 0) return notice;
  }
  return void 0;
}
function isHeldByAnother(stateFile, hostSession) {
  const holder = readValue(stateFile, "host_session") ?? "";
  return holder !== "" && hostSession !== "" && holder !== hostSession;
}
function announce(stateFile, sessionId) {
  const slice = unannouncedStepIn(stateFile, sessionId);
  if (slice === void 0) return void 0;
  const notice = noticeOf(slice, stateFile);
  if (notice !== void 0) writeStatePairs(stateFile, [`${ANNOUNCED_STEP_KEY}=${slice}@${Date.now()}`], sessionId);
  return notice;
}
function unannouncedStepIn(stateFile, sessionId) {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !ownsAPlan(read.content, sessionId)) return void 0;
  const slice = stateValue(read.content, "active_slice");
  return slice === "" || slice === "none" || slice === announcementIn(stateFile).slice ? void 0 : slice;
}
function announcementIn(stateFile) {
  const [slice = "", at = "0"] = (readValue(stateFile, ANNOUNCED_STEP_KEY) ?? "").split("@");
  return { slice, at: Number(at) };
}
function ownsAPlan(content, sessionId) {
  return stateSays(content, "mode", "plan") && stateValue(content, "session") === sessionId;
}
function noticeOf(slice, stateFile) {
  const held = heldPlanIn(stateFile);
  if (held.kind === "none" || held.approval !== "approved") return void 0;
  const steps = plannedStepsIn(held.current);
  const repositories = held.root === void 0 ? [] : workedRepositoriesOf(held.current, held.root);
  const stateFiles = repositories.length > 1 ? repositories.map((repository) => stateFileFor(repository)) : [stateFile];
  const closed = stateFiles.flatMap((file) => closedSlicesOf(file).map((entry) => entry.slice));
  if (slice === CLOSING_SLICE) {
    const reviewed = repositories.length > 1 ? repositories[stateFiles.indexOf(stateFile)] : void 0;
    return reviewed === void 0 ? finalReviewNotice(steps, closed) : `Empieza la revisi\xF3n final de ${path3.basename(reviewed)}.`;
  }
  const position = positionOf(steps, slice);
  const step = steps[position];
  if (step === void 0) return void 0;
  const announced = stateFiles.map(announcementIn).reduce((latest, one) => one.at > latest.at ? one : latest).slice;
  const before = positionOf(steps, announced);
  const finished = before !== -1 && closed.some((entry) => namesTheSameSlice(entry, announced)) ? `Paso ${before + 1} listo. ` : "";
  return `${finished}Paso ${position + 1} de ${steps.length}${step.title === "" ? "" : `: ${step.title}`}`;
}
function finalReviewNotice(steps, closed) {
  const everyStepClosed = steps.length > 0 && steps.every((step) => closed.some((entry) => namesTheSameSlice(step.slice, entry)));
  if (!everyStepClosed) return "Empieza la revisi\xF3n final.";
  return `${steps.length === 1 ? "El \xFAnico paso est\xE1 listo" : `Los ${steps.length} pasos est\xE1n listos`}. Empieza la revisi\xF3n final.`;
}
function positionOf(steps, slice) {
  return steps.findIndex((step) => namesTheSameSlice(step.slice, slice));
}

// core/src/hosts/background-tasks.ts
var NO_BACKGROUND_TASKS = { kind: "absent" };
var UNRECOGNIZED = { kind: "unrecognized" };
function backgroundTasksIn(document) {
  if (!isRecord(document) || !("background_tasks" in document)) return NO_BACKGROUND_TASKS;
  const named2 = document["background_tasks"];
  if (Array.isArray(named2)) return taskArray(named2);
  if (isRecord(named2)) return activeAndCompleted(named2);
  return UNRECOGNIZED;
}
function taskArray(entries) {
  const tasks = entries.flatMap((entry) => backgroundTask(entry) ?? []);
  if (tasks.length !== entries.length) return UNRECOGNIZED;
  return { kind: "array", tasks };
}
function backgroundTask(entry) {
  if (!isRecord(entry) || typeof entry["id"] !== "string") return void 0;
  return {
    id: entry["id"],
    type: textOf(entry["type"]),
    agentType: textOf(entry["agent_type"])
  };
}
function activeAndCompleted(named2) {
  const active = named2["active"];
  const completed = named2["completed"] ?? [];
  if (!isIdList(active) || !isIdList(completed)) return UNRECOGNIZED;
  return { kind: "object", active, completed };
}
function isIdList(value) {
  return Array.isArray(value) && value.every((id) => typeof id === "string");
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function textOf(value) {
  return typeof value === "string" ? value : "";
}

// core/src/hosts/envelope.ts
var ALLOWED = {
  verdict: { kind: "allow" },
  events: []
};
var NO_VERDICT = {
  verdict: { kind: "noVerdict" },
  events: []
};
var JSON_SPACE = "[\\t\\n\\v\\f\\r ]";
var STOP_HOOK_ACTIVE = new RegExp(`"stop_hook_active"${JSON_SPACE}*:${JSON_SPACE}*true`);
function readEnvelope(hookText, caller) {
  const payload = asCommandSubstitutionCaptures(hookText);
  const parsed = parsedPayload(payload);
  return {
    caller,
    payloadRead: parsed.kind,
    sessionId: jsonField(payload, "session_id"),
    hookEventName: jsonField(payload, "hook_event_name"),
    cwd: jsonField(payload, "cwd"),
    toolName: jsonField(payload, "tool_name"),
    filePath: jsonField(payload, "file_path"),
    patchText: jsonField(payload, "patchText"),
    commandLine: jsonField(payload, "command"),
    source: jsonField(payload, "source"),
    agentId: jsonField(payload, "agent_id"),
    agentType: jsonField(payload, "agent_type"),
    subagentType: toolInputField(parsed, "subagent_type"),
    subagentModel: toolInputField(parsed, "model"),
    permissionMode: jsonField(payload, "permission_mode"),
    transcriptPath: jsonField(payload, "transcript_path"),
    turnId: jsonField(payload, "turn_id"),
    lastAssistantMessage: jsonField(payload, "last_assistant_message"),
    escapedLastAssistantMessage: escapedField(payload, "last_assistant_message"),
    prompt: jsonField(payload, "prompt"),
    escapedPrompt: escapedField(payload, "prompt"),
    stopHookActive: STOP_HOOK_ACTIVE.test(payload),
    backgroundTasks: parsed.kind === "json" ? backgroundTasksIn(parsed.document) : NO_BACKGROUND_TASKS
  };
}
function jsonField(hookText, field) {
  const payload = asCommandSubstitutionCaptures(hookText);
  return asHookFieldValue(theFirstStringNamed(payload, field));
}
function theFirstStringNamed(payload, field) {
  const payloadRead = parsedPayload(payload);
  if (payloadRead.kind === "unparseable") return unescapedJson(escapedField(payload, field));
  return firstStringNamedWithin(payloadRead.document, field) ?? "";
}
function toolInputField(payloadRead, field) {
  if (payloadRead.kind === "unparseable") return "";
  const named2 = ownFieldOf(ownFieldOf(payloadRead.document, "tool_input"), field);
  return typeof named2 === "string" ? asHookFieldValue(named2) : "";
}
function ownFieldOf(node, field) {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return void 0;
  return Object.hasOwn(node, field) ? node[field] : void 0;
}
function parsedPayload(payload) {
  try {
    return { kind: "json", document: JSON.parse(payload) };
  } catch {
    return { kind: "unparseable" };
  }
}
function firstStringNamedWithin(document, field) {
  const unvisited = [document];
  while (unvisited.length > 0) {
    const node = unvisited.pop();
    if (node === null || typeof node !== "object") continue;
    const named2 = Array.isArray(node) ? void 0 : node[field];
    if (typeof named2 === "string") return named2;
    for (const child of Object.values(node).reverse()) unvisited.push(child);
  }
  return void 0;
}
function asHookFieldValue(value) {
  return asCommandSubstitutionCaptures(withoutCarriageReturns(asCommandSubstitutionCaptures(value)));
}
function asCommandSubstitutionCaptures(text) {
  return text.replaceAll("\0", "").replace(/\n+$/, "");
}
function escapedField(hookText, field) {
  const pattern = new RegExp(`"${field}"${JSON_SPACE}*:${JSON_SPACE}*"((?:[^"\\\\]|\\\\[\\s\\S])*)"`);
  return pattern.exec(asCommandSubstitutionCaptures(hookText))?.[1] ?? "";
}
var NAMED_ESCAPES = {
  n: "\n",
  t: "	",
  r: "\r",
  b: "\b",
  f: "\f"
};
function unescapedJson(escaped) {
  let decoded = "";
  let rest = escaped;
  while (rest !== "") {
    const backslash = rest.indexOf("\\");
    if (backslash === -1) return decoded + rest;
    decoded += rest.slice(0, backslash);
    const escape = rest.slice(backslash + 1, backslash + 2);
    decoded += NAMED_ESCAPES[escape] ?? escape;
    rest = rest.slice(backslash + 2);
  }
  return decoded;
}
function withoutCarriageReturns(value) {
  let settled = value;
  for (; ; ) {
    const collapsed = settled.replaceAll("\r\n", "\n");
    if (collapsed === settled) return settled.replace(/\r$/, "");
    settled = collapsed;
  }
}

// core/src/prose/routes.ts
var EXPLORER_AGENT = "oso-explorer";
var APPLIER_AGENT_BY_TIER = {
  light: "oso-applier-light",
  default: "oso-applier",
  strong: "oso-applier-strong"
};
var APPLIER_ROLE = {
  id: APPLIER_AGENT_BY_TIER.default,
  claude: { description: "Implements exactly one oso-code assignment \u2014 a plan slice, a debt cleanup, or judge findings. Launched by the /plan and /roadmap orchestrators \u2014 not for direct use.", model: "sonnet", tools: ["Read", "Edit", "Write", "NotebookEdit", "Glob", "Grep", "Bash", "mcp__plugin_oso-code_context7__resolve-library-id", "mcp__plugin_oso-code_context7__query-docs"] },
  opencode: { description: "Implements exactly one oso-code assignment: a plan slice, debt cleanup, or accepted judge findings. Launched by the plan and roadmap orchestrators; not for direct use.", denies: ["subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["context7"] }
};
var APPLIER_TIER_VARIANTS = ["light", "strong"].map((tier) => ({
  id: APPLIER_AGENT_BY_TIER[tier],
  sharesBodyOf: APPLIER_ROLE.id,
  claude: null,
  opencode: { ...APPLIER_ROLE.opencode, description: `The ${APPLIER_ROLE.id} on the ${tier} tier's model; not for direct use.` }
}));
var AGENT_ROLES = [
  APPLIER_ROLE,
  ...APPLIER_TIER_VARIANTS,
  {
    id: EXPLORER_AGENT,
    claude: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer. Launched by the oso-code orchestrators; never edits.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer; never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: "oso-debt-sweep",
    claude: null,
    opencode: { description: "Fresh-context judge for the debt-sweep skill: judges code debt and frozen-ledger conformance separately and never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["fallow"] }
  },
  {
    id: "oso-doubt-pass",
    claude: null,
    opencode: { description: "Fresh-context judge for the doubt-pass skill: attacks a candidate ledger using only intent, surface map, and bare decisions, and never edits.", denies: ["glob", "grep", "edit", "shell", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: "oso-security-reviewer",
    claude: null,
    opencode: { description: "Fresh-context judge for the security-pass skill: reviews the supplied change surface as a judge and never edits, commits, or asks back.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  }
];

// core/src/verdict/launch.ts
import path5 from "node:path";

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync3 } from "node:fs";
import path4 from "node:path";
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var MARKER_KINDS = ["arm", ...SLICE_MARKS];
var RETIRED_ENTRY_KINDS = ["risk-high", "batch-blocked", "verify-recheck-pass", "recheck-pass"];
function verdictsFileFor(stateFile) {
  return path4.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
}
function readVerdicts(verdictsFile) {
  const readings = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "").map(logEntryOf);
  const entries = readings.flatMap((entry) => entry === void 0 || entry === RETIRED ? [] : [entry]);
  return { entries, skippedLines: readings.filter((entry) => entry === void 0).length };
}
function isMarkerOf(kind, entry) {
  return entry.kind === kind;
}
function armingsOf(entries) {
  const everyArming = [];
  const armMarkers = [];
  const newestArmingOfSlice = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    if (isMarkerOf("arm", entry)) {
      const arming = [];
      everyArming.push(arming);
      armMarkers.push(entry);
      newestArmingOfSlice.set(entry.slice, arming);
      continue;
    }
    newestArmingOfSlice.get(entry.slice)?.push(entry);
  }
  return { everyArming, armMarkers, newestArmingOfSlice };
}
function appendJsonLine(jsonlFile, session, lineOf) {
  try {
    const line = `${JSON.stringify(lineOf())}
`;
    withOwnerOnlyUmask(() => {
      mkdirSync3(path4.dirname(jsonlFile), { recursive: true });
      appendFileSync2(jsonlFile, line);
    });
    return true;
  } catch (error) {
    logEvent({ event: TELEMETRY_WRITE_FAILED, session, command: causeOf(error) });
    return false;
  }
}
var RETIRED = "retired";
function logEntryOf(line) {
  const parsed = jsonObjectOf(line);
  if (parsed === void 0) return void 0;
  if (RETIRED_ENTRY_KINDS.includes(parsed["kind"]) || !("kind" in parsed)) return RETIRED;
  return markerOf(parsed);
}
function markerOf(fields) {
  const { slice, session, change, time } = fields;
  const kind = MARKER_KINDS.find((value) => value === fields["kind"]);
  if (kind === void 0 || !isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  return { kind, slice, session, change, time };
}
function isText(value) {
  return typeof value === "string";
}
function isTextOrNull(value) {
  return value === null || typeof value === "string";
}

// core/src/verdict/launch.ts
var LAUNCH_RISKS = ["low", "high", "none"];
var LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"];
var LAUNCH_ROUTES = ["inline", "fresh", "continued"];
var DEFAULT_LAUNCH_ROUTE = "fresh";
var APPLIER_OUTCOMES = ["done", "blocked", "empty"];
function launchesFileFor(stateFile) {
  return path5.join(runsDirectoryOf(stateFile), "launches.jsonl");
}
var ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function isSliceId(value) {
  return ID_SHAPE.test(value);
}
function isChildId(value) {
  return isSliceId(value);
}
function launchPathOf(route, child) {
  const knownRoute = LAUNCH_ROUTES.find((value) => value === route);
  if (knownRoute === void 0 || child !== void 0 && !isChildId(child)) return void 0;
  if (knownRoute === "continued") return child === void 0 ? void 0 : { route: knownRoute, child };
  return { route: knownRoute, child: child ?? null };
}
function readLaunchLog(launchesFile) {
  return readJsonLines(launchesFile).flatMap((fields) => launchOf(fields) ?? applierDoneOf(fields) ?? []);
}
function launchOf(fields) {
  const { kind, slice, model, effort, risk, change, session, route, child, time } = fields;
  if (kind !== "launch" || typeof slice !== "string" || typeof model !== "string" || typeof time !== "string") return void 0;
  if (change !== null && typeof change !== "string") return void 0;
  const knownEffort = LAUNCH_EFFORTS.find((value) => value === effort);
  const knownRisk = LAUNCH_RISKS.find((value) => value === risk);
  const launchPath = launchPathOf(
    typeof route === "string" ? route : DEFAULT_LAUNCH_ROUTE,
    typeof child === "string" ? child : void 0
  );
  if (knownEffort === void 0 || knownRisk === void 0 || launchPath === void 0) return void 0;
  const recordedSession = typeof session === "string" ? session : null;
  return { kind, slice, model, effort: knownEffort, risk: knownRisk, change, session: recordedSession, ...launchPath, time };
}
function applierDoneOf(fields) {
  const { kind, slice, child, outcome, change, session, time } = fields;
  if (kind !== "applier-done" || typeof slice !== "string" || typeof child !== "string" || typeof time !== "string") return void 0;
  if (change !== null && typeof change !== "string") return void 0;
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === void 0) return void 0;
  return { kind, slice, child, outcome: knownOutcome, change, session: typeof session === "string" ? session : null, time };
}
function newestArmTimeOf(entries, slice) {
  return armingsOf(entries).armMarkers.filter((marker) => marker.slice === slice).at(-1)?.time ?? null;
}
function launchWindowStartOf(entries, activeSlice) {
  const armedAt = activeSlice === null ? null : newestArmTimeOf(entries, activeSlice);
  return armedAt === null ? Number.POSITIVE_INFINITY : Date.parse(armedAt);
}
function openLaunches(log, sinceTime) {
  const open = [];
  for (const entry of log) {
    if (entry.kind === "launch") {
      if (entry.route !== "inline" && Date.parse(entry.time) >= sinceTime) open.push(entry);
      continue;
    }
    const closed = launchClosedBy(open, entry);
    if (closed !== void 0) open.splice(open.indexOf(closed), 1);
  }
  return open;
}
function launchClosedBy(open, read) {
  const readable = open.filter(
    (launch) => launch.slice === read.slice && (launch.change === null || read.change === null || launch.change === read.change)
  );
  const ownChild = readable.filter((launch) => launch.child === read.child).at(-1);
  return ownChild ?? readable.filter((launch) => launch.child === null).at(-1);
}

// core/src/verdict/strong-launch.ts
import path6 from "node:path";
var STRONG_MODEL_TOKEN = /(?:^|[^a-z])(opus|fable)(?:[^a-z]|$)/i;
var FORK_AGENT = "fork";
function strongModelClassOf(model) {
  const token = STRONG_MODEL_TOKEN.exec(model)?.[1]?.toLowerCase();
  return token === "opus" || token === "fable" ? token : void 0;
}
function strongClassOfReason(model) {
  return model === FORK_AGENT ? FORK_AGENT : strongModelClassOf(model);
}
function strongLaunchesFileFor(stateFile) {
  return path6.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
}
function consumeStrongLaunchReason(file, session, strongClass) {
  const unused = unusedReasonsIn(readJsonLines(file).flatMap((fields) => strongLaunchRecordOf(fields) ?? []));
  const reason = unused.find((open) => open.session === session && strongClassOfReason(open.model) === strongClass);
  if (reason === void 0) return false;
  const used = () => ({ kind: "used", session, model: reason.model, reason: reason.reason, time: isoTimestamp() });
  if (!appendJsonLine(file, session, used)) {
    throw new Error(`the strong-launch reason "${reason.reason}" could not be marked used in ${file}`);
  }
  return true;
}
function unusedReasonsIn(records) {
  const unused = [];
  for (const record of records) {
    if (record.kind === "reason") {
      unused.push(record);
      continue;
    }
    const used = unused.findIndex(
      (open) => open.session === record.session && open.model === record.model && open.reason === record.reason
    );
    if (used !== -1) unused.splice(used, 1);
  }
  return unused;
}
function strongLaunchRecordOf(fields) {
  const { kind, session, model, reason, time } = fields;
  if (kind !== "reason" && kind !== "used") return void 0;
  if (typeof session !== "string" || typeof model !== "string" || typeof reason !== "string" || typeof time !== "string") return void 0;
  return { kind, session, model, reason, time };
}

// core/src/gates/preflight.ts
import { existsSync as existsSync3 } from "node:fs";
import path7 from "node:path";
import { fileURLToPath } from "node:url";
var RUN_ARMED = "running";
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}
function hookSessionId(envelope) {
  const named2 = envelope.caller.agentSession;
  return sanitizeSession(named2 !== "" ? named2 : envelope.sessionId);
}
function payloadUnparseable() {
  return { verdict: { kind: "allow" }, events: [{ event: "payload-unparseable", session: "" }] };
}
function ownRunState(stateFile, sessionId) {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok") return void 0;
  return stateValue(read.content, "session") === sessionId ? read.content : void 0;
}
function readArmedState(stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "absent") return { kind: "absent" };
  if (read.kind === "unreadable") return { kind: "unusable" };
  return { kind: "readable", content: read.content };
}
function sessionStateFor(gate, envelope, cwd = envelope.cwd) {
  const session = hookSessionId(envelope);
  if (session === "") return { kind: "settled", outcome: payloadUnparseable() };
  return sessionStateOf(gate, session, stateFileFor(cwd));
}
function strictestOverSessionStates(gate, envelope, judge) {
  let lenient;
  for (const state of sessionStatesFor(gate, envelope)) {
    const outcome = judge(state);
    if (outcome.verdict.kind === "deny") return outcome;
    lenient ??= outcome;
  }
  return lenient ?? ALLOWED;
}
function sessionStatesFor(gate, envelope) {
  const session = hookSessionId(envelope);
  if (session === "") return [{ kind: "settled", outcome: payloadUnparseable() }];
  return stateFilesSeenFrom(envelope.cwd, session).map((stateFile) => sessionStateOf(gate, session, stateFile));
}
function sessionStateOf(gate, session, stateFile) {
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return { kind: "settled", outcome: ALLOWED, absentStateFile: stateFile };
  if (state.kind === "unusable") return { kind: "settled", outcome: deniedForUnusableState(gate, stateFile, session) };
  return { kind: "readable", session, stateFile, content: state.content };
}
function displacedMessage(owner) {
  return `oso-code: session ${owner} took over this worktree's plan, so this session no longer writes in it. Work from a worktree of its own (git worktree add) or ask the operator to adopt the plan back.`;
}
function armedFlowOwnedBy(stateContent, session) {
  return holdsMode(stateContent) && foreignOwner(stateContent, session) === void 0;
}
function osoStateRemedy(session, verbAndArguments) {
  return `oso-state --session ${session} ${verbAndArguments}`;
}
function denied(denial) {
  const route = gateRow(denial.gate);
  return {
    verdict: { kind: "deny", message: denial.message },
    events: [
      {
        event: denial.event,
        session: denial.session,
        command: denial.detail ?? "",
        gate: route.script,
        hookEvent: route.event
      }
    ]
  };
}
function unusableStateMessage(stateFile, session) {
  return `oso-code: this session is armed but its state file (${stateFile}) cannot be read, so the gate cannot tell whether this call is safe. Remove or repair it (${osoStateRemedy(session, "clear")}), then retry.`;
}
function deniedForUnusableState(gate, stateFile, session) {
  return denied({
    gate,
    message: unusableStateMessage(stateFile, session),
    event: "state-unreadable",
    session
  });
}
function deniedForMissingLiveAuto(gate, stateFile, session, detail) {
  const run2 = liveAutoRunWithoutState(stateFile);
  if (run2 === void 0) return void 0;
  return denied({
    gate,
    message: `${liveRunStateGone("this call cannot be judged")} Re-anchor from the run journal and re-arm the state (${liveRunRearmRemedy(session, run2)}), then retry.`,
    event: "state-missing-live-auto",
    session,
    detail
  });
}
function liveRunStateGone(consequence) {
  return `oso-code: an unattended run of this repository is still live in its journal, but its state is gone, so ${consequence}.`;
}
function liveRunRearmRemedy(session, run2) {
  const change = run2.change === "" ? "<change>" : run2.change;
  return osoStateRemedy(session, `set mode=plan auto=${run2.auto} auto_change=${change}`);
}
function allowedWithResidueCounted(session, command) {
  return { verdict: { kind: "allow" }, events: [{ event: "residue-allowed", session, command }] };
}
function pluginRootDirectory() {
  const configured = process.env["CLAUDE_PLUGIN_ROOT"];
  if (configured !== void 0 && configured !== "") return configured;
  return pluginRootAbove(path7.dirname(fileURLToPath(import.meta.url)));
}
var PLUGIN_ROOT_WRAPPERS = [[], ["plugin"]];
var HOOKS_MANIFEST_LOCATIONS = [["hooks.json"], ["hooks", "hooks.json"]];
var HOOKS_MANIFEST_FINGERPRINT = `/${GATE_BUNDLE}`;
function pluginRootAbove(moduleDirectory) {
  let candidate = moduleDirectory;
  while (true) {
    for (const wrapper of PLUGIN_ROOT_WRAPPERS) {
      const root = path7.join(candidate, ...wrapper);
      if (existsSync3(path7.join(root, "bin", "oso-state")) && isVerifiedOsoCodeRoot(root)) return root;
    }
    const parent = path7.dirname(candidate);
    if (parent === candidate) {
      throw new Error(
        `no ancestor of ${moduleDirectory} carries a verified oso-code bin/oso-state, directly or one level under plugin/, to anchor the plugin root on`
      );
    }
    candidate = parent;
  }
}
function isVerifiedOsoCodeRoot(root) {
  return HOOKS_MANIFEST_LOCATIONS.some((segments) => hooksManifestFingerprinted(path7.join(root, ...segments)));
}
function hooksManifestFingerprinted(manifestFile) {
  return readFileIfPresent(manifestFile, "skip")?.includes(HOOKS_MANIFEST_FINGERPRINT) ?? false;
}
var PATCH_TARGET_MARKER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;
function writeTargetsOf({ toolName, filePath, patchText }) {
  if (toolName === "edit" || toolName === "write") return filePath === "" ? [] : [filePath];
  if (toolName === "patch") return [...patchText.matchAll(PATCH_TARGET_MARKER)].map((marker) => (marker[1] ?? "").trim());
  return [];
}
function repositoryDirectoryOfFile(cwd, file) {
  if (file === "") return cwd;
  let directory = path7.dirname(path7.resolve(cwd, file));
  while (!existsSync3(directory)) {
    const parent = path7.dirname(directory);
    if (parent === directory) return cwd;
    directory = parent;
  }
  return isInsideGitRepository(directory) ? directory : cwd;
}

// core/src/gates/agent-model.ts
var AGENT_MODEL_GATE = {
  gate: "agentmodel",
  errorSubject: "the agent-model gate",
  judge: judgeAgentLaunch
};
function judgeAgentLaunch({ envelope }) {
  if (envelope.agentId !== "") return ALLOWED;
  return strictestOverSessionStates("agentmodel", envelope, (state) => judgeLaunchUnder(envelope, state));
}
function judgeLaunchUnder(envelope, state) {
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  const { subagentType, subagentModel } = envelope;
  if (subagentModel === "") return refused(envelope, session, theModelIsUnnamed(envelope.toolName, session));
  const strongClass = strongModelClassOf(subagentModel) ?? (subagentType === FORK_AGENT ? FORK_AGENT : void 0);
  if (strongClass === void 0) return ALLOWED;
  if (isJustified({ stateFile, activeSlice: activeSliceOf(content), session, subagentType, strongClass })) return ALLOWED;
  return refused(envelope, session, theStrongLaunchIsUnjustified(envelope, session, strongClass));
}
function activeSliceOf(content) {
  const slice = stateValue(content, "active_slice");
  return slice === "" || slice === "none" ? null : slice;
}
function isJustified(launch) {
  return hasOpenStrongApplierLaunch(launch) || consumeStrongLaunchReason(strongLaunchesFileFor(launch.stateFile), launch.session, launch.strongClass);
}
function hasOpenStrongApplierLaunch(launch) {
  if (!isApplierAgent(launch.subagentType)) return false;
  const entries = readVerdicts(verdictsFileFor(launch.stateFile)).entries;
  const log = readLaunchLog(launchesFileFor(launch.stateFile));
  return openLaunches(log, launchWindowStartOf(entries, launch.activeSlice)).some(
    (open) => open.session === launch.session && strongModelClassOf(open.model) === launch.strongClass
  );
}
var APPLIER_AGENTS = Object.values(APPLIER_AGENT_BY_TIER);
function isApplierAgent(subagentType) {
  return APPLIER_AGENTS.some((agent) => subagentType === agent || subagentType.endsWith(`:${agent}`));
}
function refused(envelope, session, message) {
  return denied({
    gate: "agentmodel",
    message,
    event: "agent-model-denied",
    session,
    detail: [envelope.toolName, envelope.subagentType, envelope.subagentModel].filter((part) => part !== "").join(" ")
  });
}
var LIGHTER_RELAUNCH = "Relaunch naming model: sonnet for volume work, haiku for point lookups, and subagent_type oso-code:oso-explorer for read-only mapping.";
function theModelIsUnnamed(toolName, session) {
  return `oso-code: an oso flow is armed in this session, so a ${toolName} launch from the main thread must name its model, and this one names none. ${LIGHTER_RELAUNCH} An opus or fable launch, or a fork, also needs its justification registered first: ${osoStateRemedy(session, "applier-launch <slice> opus <effort> <risk>")} for a strong applier, or ${osoStateRemedy(session, "strong-launch <model> <reason>")} for one launch.`;
}
function theStrongLaunchIsUnjustified(envelope, session, strongClass) {
  const reasonRemedy = `${osoStateRemedy(session, `strong-launch ${strongClass} <reason>`)} for this one launch`;
  if (strongClass === FORK_AGENT) {
    return `oso-code: an oso flow is armed in this session, so a ${envelope.toolName} fork from the main thread, which inherits the session model, needs a justification, and no unused strong-launch reason names a fork. ${LIGHTER_RELAUNCH} Or register the reason first: ${reasonRemedy}.`;
  }
  return `oso-code: an oso flow is armed in this session, so a ${envelope.toolName} launch on ${envelope.subagentModel} from the main thread needs a justification, and none is registered: no open applier launch of this session's armed slice runs on ${strongClass}, and no unused strong-launch reason names it. ${LIGHTER_RELAUNCH} Or register the justification first: ${osoStateRemedy(session, `applier-launch <slice> ${strongClass} <effort> <risk>`)} for a strong applier, or ${reasonRemedy}.`;
}

// core/src/gates/autocontinue.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { closeSync as closeSync2, existsSync as existsSync5, fstatSync, mkdirSync as mkdirSync5, openSync as openSync2, readSync, writeFileSync as writeFileSync2 } from "node:fs";
import path13 from "node:path";

// core/src/install/report.ts
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

// core/src/state/in-flight-registry.ts
import { appendFileSync as appendFileSync3, closeSync, constants as constants2, mkdirSync as mkdirSync4, openSync, rmSync as rmSync3, writeSync } from "node:fs";
import path8 from "node:path";
var MARK_SET = "true";
var APPEND_WITHOUT_CREATING = constants2.O_WRONLY | constants2.O_APPEND;
function readRegistry(registry) {
  const readings = entriesOfDirectory(registry).filter(isNameToken).map((agentId) => entryReading(registry, agentId));
  return {
    agents: readings.flatMap((reading) => reading.kind === "registered" ? [reading.agent] : []),
    unreadable: readings.flatMap((reading) => reading.kind === "unreadable" ? [reading.entry] : [])
  };
}
function entryReading(registry, agentId) {
  const entryFile = path8.join(registry, agentId);
  const read = readStateFile(entryFile);
  if (read.kind === "absent") return { kind: "gone" };
  if (read.kind === "unreadable") return { kind: "unreadable", entry: { agentId, cause: read.cause } };
  const startedAt = stateValue(read.content, "started_at");
  if (Number.isNaN(Date.parse(startedAt))) {
    return { kind: "unreadable", entry: { agentId, cause: `no started_at timestamp in ${entryFile}` } };
  }
  const agent = {
    agentId,
    agentType: stateValue(read.content, "agent_type"),
    transcriptPath: stateValue(read.content, "transcript"),
    startedAt,
    reported: stateValue(read.content, "reported") === MARK_SET,
    endedWithoutNotice: stateValue(read.content, "ended_without_notice") === MARK_SET
  };
  return { kind: "registered", agent };
}
function registeredIdsIn(reading) {
  return [...reading.agents, ...reading.unreadable].map((entry) => entry.agentId);
}
function writeRegisteredAgent(registry, agent) {
  const record = `agent_id=${agent.agentId}
agent_type=${oneLine(agent.agentType)}
transcript=${oneLine(agent.transcriptPath)}
started_at=${agent.startedAt}
`;
  withOwnerOnlyUmask(() => writeFileAtomically(registry, path8.join(registry, agent.agentId), record, ".registering-"));
}
function markEndedWithoutNotice(registry, agentId) {
  appendMark(registry, agentId, "ended_without_notice");
}
function appendMark(registry, agentId, mark) {
  let entry;
  try {
    entry = openSync(path8.join(registry, agentId), APPEND_WITHOUT_CREATING);
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") return;
    throw error;
  }
  try {
    writeSync(entry, `${mark}=${MARK_SET}
`);
  } finally {
    closeSync(entry);
  }
}
function forgetAgent(registry, agentId) {
  rmSync3(path8.join(registry, agentId), { recursive: true, force: true });
}
function recordCompletion(completedAgentsLog, agentId) {
  withOwnerOnlyUmask(() => {
    mkdirSync4(path8.dirname(completedAgentsLog), { recursive: true });
    appendFileSync3(completedAgentsLog, `${isoTimestamp()} ${agentId}
`);
  });
}
function completedAgentCount(stateFile, sessionId) {
  const completedAgentsLog = completedAgentsLogOf(stateFile, sessionId);
  return (readFileIfPresent(completedAgentsLog) ?? "").split("\n").filter((line) => line !== "").length;
}
function oneLine(value) {
  return value.replace(/[\r\n]+/g, " ");
}

// core/src/verdict/green-receipt.ts
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync as existsSync4, mkdtempSync, rmSync as rmSync4, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path9 from "node:path";

// core/src/state/process-identity.ts
var START_TIME_FIELD_AFTER_COMMAND = 19;
function processLives(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrnoException(error) && error.code === "EPERM") return true;
    if (isErrnoException(error) && error.code === "ESRCH") return false;
    throw error;
  }
}
function processStartOf(pid) {
  const stat = readFileIfPresent(`/proc/${pid}/stat`);
  if (stat === void 0) return void 0;
  const fieldsAfterCommand = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fieldsAfterCommand[START_TIME_FIELD_AFTER_COMMAND];
}

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var WORD = /[\p{L}\p{N}]/u;
function receiptsFileFor(stateFile) {
  return path9.join(runsDirectoryOf(stateFile), "receipts.jsonl");
}
function approvedVerifyOf(sliceText) {
  const field = sliceFieldOf(sliceText, "Verify");
  if (field === void 0) return { kind: "missing", reason: "its approved block has no Verify line" };
  if (sliceFieldCountOf(sliceText, "Verify") > 1) return { kind: "missing", reason: "its approved block has more than one Verify line" };
  return field.startsWith(VERIFY_EXCEPTION) ? exceptionOf(field.slice(VERIFY_EXCEPTION.length).trim()) : verifyCommandsOf(field);
}
function exceptionOf(reason) {
  if (reason.includes("`")) return { kind: "missing", reason: "its Verify line mixes a Verify-exception with commands" };
  const stated = reason.split(FAILING_CHECK)[0] ?? "";
  return WORD.test(stated) ? { kind: "exception", reason } : { kind: "missing", reason: "its Verify-exception states no reason" };
}
function approvedSliceOf(cwd, slice) {
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved") return { refusal: "no approved plan is held" };
  const integrity = planIntegrityRefusal(held);
  if (integrity !== void 0) return { refusal: integrity };
  if (slice === CLOSING_SLICE) return approvedCloseOf(cwd, held);
  const sliceText = approvedSliceText(held.current, slice);
  if (sliceText === void 0) return { refusal: `the approved plan has no slice ${slice}` };
  const here = gitTopLevelOf(cwd);
  const divergence = divergenceRefusal(held, here);
  if (divergence !== void 0) return { refusal: divergence };
  const repository = here === void 0 ? { kind: "unresolved", reason: "git could not read this repository" } : sliceRepositoryOf(held.root, sliceText, here);
  if (repository.kind === "elsewhere") return { refusal: `slice ${slice} belongs to ${repository.repository}; arm, verify and commit it from there` };
  if (repository.kind === "unresolved") return { refusal: `slice ${slice} has no repository oso can resolve: ${repository.reason}` };
  return approvedAs(cwd, held, approvedVerifyOf(sliceText));
}
function approvedCloseOf(cwd, held) {
  const divergence = divergenceRefusal(held, gitTopLevelOf(cwd));
  if (divergence !== void 0) return { refusal: divergence };
  const bar = fullBarOf(held, cwd);
  if (bar.kind === "absent") return { refusal: `the close has no recorded bar here: ${bar.reason}; run the project's checks yourself and close on verify_green` };
  return approvedAs(cwd, held, bar);
}
function approvedAs(cwd, held, verify) {
  return { digest: held.identity, revision: readValue(stateFileFor(cwd), "plan_revision") ?? "0", verify };
}
function divergenceRefusal(held, here) {
  const divergent = here === void 0 ? void 0 : divergentRepositoryOf(held, here);
  if (divergent === void 0) return void 0;
  return `${divergent} holds another version of this plan than this repository; publish the same plan in both before verifying or committing`;
}
function planIntegrityRefusal(held) {
  if (sha256Hex(held.document) !== held.digest) return "the approved plan snapshot no longer hashes to its approved digest";
  if (held.currentDigest === void 0 || sha256Hex(held.current) !== held.currentDigest) {
    return "the operational plan changed outside an approval or an amendment; publish it again through the amendment lane";
  }
  return void 0;
}
function receiptGovernsSlice(cwd, slice) {
  if (slice === void 0) return true;
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved" || planIntegrityRefusal(held) !== void 0) return true;
  if (slice === CLOSING_SLICE) return fullBarOf(held, cwd).kind === "commands";
  return approvedSliceText(held.current, slice) !== void 0;
}
function workingTreeOf(cwd) {
  const indexPath = gitOutput(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === void 0) return void 0;
  const scratch = mkdtempSync(path9.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path9.join(scratch, "index");
    if (existsSync4(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
    const env = { ...process.env, GIT_INDEX_FILE: scratchIndex };
    if (gitOutput(cwd, ["add", "-A"], env) === void 0) return void 0;
    return gitOutput(cwd, ["write-tree"], env);
  } finally {
    rmSync4(scratch, { recursive: true, force: true });
  }
}
function copyIndexKeepingItsTime(indexPath, scratchIndex) {
  copyFileSync(indexPath, scratchIndex);
  const { atimeNs, mtimeNs } = statSync2(indexPath, { bigint: true });
  utimesSync(scratchIndex, wholeSecondsOf(atimeNs), wholeSecondsOf(mtimeNs));
}
function wholeSecondsOf(nanoseconds) {
  return Number(nanoseconds / 1000000000n);
}
function stagedTreeOf(cwd) {
  return gitOutput(cwd, ["write-tree"]);
}
function committedTreeOf(cwd) {
  return gitOutput(cwd, ["rev-parse", "HEAD^{tree}"]);
}
function gitOutput(cwd, argv, env = process.env) {
  return rawGitOutput(cwd, argv, env)?.trim();
}
function rawGitOutput(cwd, argv, env = process.env) {
  const run2 = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run2.status === 0 ? run2.stdout : void 0;
}
function newestReceiptOf(stateFile, slice, writtenHere) {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  let newest = { kind: "none" };
  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    const receipt = parsedReceipt(line);
    if (receipt === void 0) newest = newest.kind === "none" ? newest : { kind: "unreadable" };
    else if (writtenHere(receipt.session) && receipt.slice === slice) newest = { kind: "found", receipt };
  }
  return newest;
}
function parsedReceipt(line) {
  if (line.trim() === "") return void 0;
  try {
    const value = JSON.parse(line);
    return value.kind === GREEN_RECEIPT && typeof value.slice === "string" && typeof value.session === "string" ? value : void 0;
  } catch {
    return void 0;
  }
}
function withReadableCommands(receipt) {
  return { ...receipt, commands: Array.isArray(receipt.commands) ? receipt.commands.filter(isCommandRun) : [] };
}
function isCommandRun(value) {
  if (typeof value !== "object" || value === null) return false;
  const { command, exit } = value;
  return typeof command === "string" && typeof exit === "number";
}
function receiptMismatch(receipt, approved) {
  if (receipt.passed !== true || typeof receipt.tree !== "string" || receipt.tree === "") return "its newest verify did not pass";
  if (!Array.isArray(receipt.commands) || !receipt.commands.every(isCommandRun)) return "its command records are malformed";
  if (receipt.exception !== null && typeof receipt.exception !== "string") return "its Verify-exception record is malformed";
  if ("refusal" in approved) return approved.refusal;
  if (receipt.plan_digest !== approved.digest) return "it names another plan than the approved one";
  if (receipt.plan_revision !== approved.revision) return "it was recorded under an earlier version of the plan";
  const { verify } = approved;
  if (verify.kind === "missing") return `the approved slice cannot be receipted: ${verify.reason}`;
  const expected = verify.kind === "commands" ? verify.commands : [];
  const ran = receipt.commands.map(({ command }) => command);
  if (ran.length !== expected.length || ran.some((command, index) => command !== expected[index])) return "it ran other commands than the approved Verify";
  if (receipt.commands.some(({ exit }) => exit !== 0)) return "one of its commands did not exit 0";
  if ((verify.kind === "exception" ? verify.reason : null) !== receipt.exception) return "its Verify-exception differs from the approved one";
  return void 0;
}
function judgedReceiptOf(cwd, slice, newest) {
  if (newest.kind !== "found") return newest;
  const { receipt } = newest;
  const reason = receiptMismatch(receipt, approvedSliceOf(cwd, slice));
  return reason === void 0 ? { kind: "valid", tree: receipt.tree } : { kind: "invalid", receipt: withReadableCommands(receipt), reason };
}
function thinCommitRefusal(cwd, { stateFile, session, slice, tree }) {
  if (slice === void 0) return "no slice is armed; arm the slice and run oso-state verify before committing";
  const step = slice === CLOSING_SLICE ? "the close" : `slice ${slice}`;
  const held = resumeHoldRefusal(stateFile);
  if (held !== void 0) return held;
  const sessions = [session, ...adoptedFromOf(readFileIfPresent(stateFile, "skip") ?? "")];
  const newest = judgedReceiptOf(cwd, slice, newestReceiptOf(stateFile, slice, (writer) => sessions.includes(writer)));
  if (newest.kind === "none") return `${step} has no green receipt; run oso-state verify`;
  if (newest.kind === "unreadable") return `a receipt record after ${step}'s newest one is unreadable; run oso-state verify`;
  if (newest.kind === "invalid") return `${step}'s green receipt is not valid: ${newest.reason}; run oso-state verify`;
  if (tree === void 0) return "git could not read the files this commit would record";
  if (tree !== newest.tree) return `files changed after ${step}'s green receipt; run oso-state verify again on the final files`;
  return void 0;
}

// core/src/verdict/checkpoint.ts
var HELD_CHANGES_NOTICE = "oso-code: the files of this plan changed while this session was away, or no record of them exists. verify, commit and close-slice stay refused until the changes are reviewed: read git status and git diff HEAD, ask the operator whether to keep them (an unattended run parks and waits), then run oso-state accept-changes.";
var CHANGED_SINCE_CHECKPOINT = "changed-since-checkpoint";
function checkpointPairsOf(repository) {
  const working = workingTreeOf(repository);
  const index = stagedTreeOf(repository);
  if (working === void 0 || index === void 0) return void 0;
  return [`checkpoint_tree=${working}`, `checkpoint_index=${index}`];
}
function holdsAPlanOf(stateFile, session) {
  const content = readFileIfPresent(stateFile, "skip") ?? "";
  return stateValue(content, "mode") === "plan" && stateValue(content, "session") === session;
}
function takeCheckpoint(stateFile, session, repository) {
  if (!holdsAPlanOf(stateFile, session)) return;
  withLock(stateFile, session, () => {
    const content = readFileIfPresent(stateFile, "skip") ?? "";
    if (stateValue(content, "mode") !== "plan" || stateValue(content, "session") !== session) return;
    if (stateValue(content, RESUME_HOLD_KEY) !== "") return;
    const pairs = checkpointPairsOf(repository);
    if (pairs !== void 0) writeStatePairs(stateFile, pairs, session);
  });
}
function holdIfChangedSinceCheckpoint(stateFile, session, repository) {
  if (!holdsAPlanOf(stateFile, session)) return void 0;
  return withLock(stateFile, session, () => {
    const content = readFileIfPresent(stateFile, "skip") ?? "";
    if (stateValue(content, "mode") !== "plan" || stateValue(content, "session") !== session) return void 0;
    const held = stateValue(content, RESUME_HOLD_KEY);
    if (held !== "") return held;
    const working = workingTreeOf(repository);
    const index = stagedTreeOf(repository);
    if (working === void 0 || index === void 0) return void 0;
    const recorded = stateValue(content, "checkpoint_tree");
    const committed = committedTreeOf(repository);
    const unchanged = recorded === "" ? working === committed && index === committed : working === recorded && index === stateValue(content, "checkpoint_index");
    if (unchanged) return void 0;
    const reason = recorded === "" ? NO_CHECKPOINT : CHANGED_SINCE_CHECKPOINT;
    writeStatePairs(stateFile, [`${RESUME_HOLD_KEY}=${reason}`], session);
    logEvent({ event: "resume-hold", session, command: reason });
    return reason;
  });
}

// core/src/verdict/usage.ts
import path10 from "node:path";
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path10.join(runsDirectoryOf(stateFile), "usage.jsonl");
}
function roleOfAgent(agentType) {
  if (agentType.includes("oso-applier")) return "applier";
  if (agentType.includes("Explore") || agentType.includes("oso-explorer")) return "explorer";
  return "other";
}
function recordUsage(source) {
  const read = readStateFile(source.stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content) || source.transcript === "") return;
  const models = modelTokensIn(readFileIfPresent(source.transcript, "skip") ?? "");
  if (models.length === 0) return;
  const { session, scope, agent, role } = source;
  appendJsonLine(usageFileFor(source.stateFile), session, () => ({ time: isoTimestamp(), session, scope, agent, role, models }));
}
function modelTokensIn(transcript) {
  const newestById = /* @__PURE__ */ new Map();
  transcript.split("\n").forEach((line, index) => {
    const message = jsonObjectOf(line)?.["message"] ?? null;
    if (typeof message?.model !== "string" || typeof message.usage !== "object" || message.usage === null) return;
    const key = typeof message.id === "string" ? message.id : `line-${index}`;
    newestById.set(key, { model: message.model, usage: countsOf(message.usage) });
  });
  const byModel = /* @__PURE__ */ new Map();
  for (const { model, usage } of newestById.values()) byModel.set(model, sumOf(byModel.get(model) ?? NO_TOKENS, usage));
  return [...byModel].map(([model, tokens]) => ({ model, ...tokens }));
}
function countsOf(usage) {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, countOf(usage[field])]));
}
function countOf(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}
function sumOf(left, right) {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, left[field] + right[field]]));
}

// core/src/state/watch.ts
var MINUTE_MS = 6e4;
var DEFAULT_POLL_MS = 3e4;
var SILENCE_LIMIT_MS = 60 * MINUTE_MS;
var LONG_RUNNING_LIMIT_MS = 180 * MINUTE_MS;
var WATCHDOG_LIMITS = { silenceMs: SILENCE_LIMIT_MS, longRunningMs: LONG_RUNNING_LIMIT_MS };
var POSITIVE_INTEGER = /^[1-9]\d*$/;
var WATCHDOG_RECORD = /^([1-9]\d*):(\d*)$/;
var HEARTBEAT_MISSED_POLLS = 3;
function watchdogAlive(stateFile, sessionId, startOf = processStartOf) {
  const pidFile = watchPidFileOf(stateFile, sessionId);
  const watchdog = recordedWatchdog(pidFile);
  if (watchdog === void 0) return false;
  const start = startOf(watchdog.pid);
  if (start !== void 0) return start === watchdog.start;
  return processLives(watchdog.pid) && heartbeatFresh(pidFile);
}
function watchLimitsFrom(environment) {
  return {
    pollMs: testOverride(environment["OSO_WATCH_POLL_MS"]) ?? DEFAULT_POLL_MS,
    silenceMs: testOverride(environment["OSO_WATCH_SILENCE_MS"]) ?? WATCHDOG_LIMITS.silenceMs,
    longRunningMs: testOverride(environment["OSO_WATCH_LONG_MS"]) ?? WATCHDOG_LIMITS.longRunningMs
  };
}
function testOverride(value) {
  if (value === void 0 || !POSITIVE_INTEGER.test(value)) return void 0;
  return Number(value);
}
function recordedWatchdog(pidFile) {
  const recorded = WATCHDOG_RECORD.exec(stateValue(readFileIfPresent(pidFile) ?? "", "watch"));
  if (recorded === null) return void 0;
  return { pid: Number(recorded[1]), start: recorded[2] };
}
function heartbeatFresh(pidFile) {
  const silentSeconds = secondsSinceModified(pidFile);
  const toleratedSeconds = watchLimitsFrom(process.env).pollMs * HEARTBEAT_MISSED_POLLS / 1e3;
  return silentSeconds !== void 0 && silentSeconds < toleratedSeconds;
}

// core/src/gates/delegation.ts
import { rmSync as rmSync5 } from "node:fs";
import path11 from "node:path";
var COUNT_PATTERN = /^[0-9]+$/;
var MARK_SUFFIX = ".waiting";
function isCount(value) {
  return COUNT_PATTERN.test(value);
}
function removeLegacyWaitMarks(stateFile) {
  const runs = runsDirectoryOf(stateFile);
  for (const mark of entriesOfDirectory(runs).filter((name) => name.endsWith(MARK_SUFFIX))) {
    const markFile = path11.join(runs, mark);
    if (isRegularNonSymlinkFile(markFile)) rmSync5(markFile, { force: true });
  }
}

// core/src/gates/in-flight.ts
import path12 from "node:path";
var SUBAGENT_TASK = "subagent";
var SUBAGENT_STOP_EVENT = "SubagentStop";
var NOTHING_REGISTERED = { agents: [], unreadable: [] };
var SUBAGENT_START_GATE = {
  gate: "subagentstart",
  errorSubject: "the in-flight registry's subagent-start gate",
  judge: registerStartedAgent
};
var SUBAGENT_STOP_GATE = {
  gate: "subagentstop",
  errorSubject: "the in-flight registry's subagent-stop gate",
  judge: forgetStoppedAgent
};
function registerStartedAgent({ envelope }) {
  const runs = armedRunsOf(envelope);
  if (runs.length === 0) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstart");
  for (const run2 of runs) {
    writeRegisteredAgent(inFlightRegistryOf(run2.stateFile, run2.sessionId), {
      agentId: envelope.agentId,
      agentType: envelope.agentType,
      transcriptPath: derivedTranscriptPath(envelope, envelope.agentId),
      startedAt: isoTimestamp()
    });
  }
  return NO_VERDICT;
}
function forgetStoppedAgent({ envelope }) {
  recordSubagentUsage(envelope);
  const runs = armedRunsOf(envelope);
  if (runs.length === 0) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstop");
  for (const run2 of runs) {
    forgetAgent(inFlightRegistryOf(run2.stateFile, run2.sessionId), envelope.agentId);
    recordCompletion(completedAgentsLogOf(run2.stateFile, run2.sessionId), envelope.agentId);
  }
  flagEndedWithoutNotice(envelope);
  return NO_VERDICT;
}
function recordSubagentUsage(envelope) {
  const session = hookSessionId(envelope);
  if (session === "" || !isDirectory(envelope.cwd) || !isNameToken(envelope.agentId)) return;
  recordUsage({
    stateFile: stateFileFor(envelope.cwd),
    session,
    scope: "subagent",
    agent: envelope.agentId,
    role: roleOfAgent(envelope.agentType),
    transcript: agentTranscriptOf(envelope)
  });
}
function agentTranscriptOf(envelope) {
  return isNameToken(envelope.agentId) ? derivedTranscriptPath(envelope, envelope.agentId) : "";
}
function resolveInFlight(envelope) {
  const sighting = sightingOf(envelope);
  const { agents, unreadable } = sighting.registered;
  if (sighting.reported === void 0) {
    const agentIds = registeredIdsIn(sighting.registered).filter((agentId) => agentId !== sighting.stoppingAgentId);
    return { agentIds, endedWithoutNotice: [], unreadable };
  }
  return {
    agentIds: sighting.reported.map((agent) => agent.agentId),
    endedWithoutNotice: [...flaggedIn(agents), ...newlyEndedIn(sighting)],
    unreadable
  };
}
function flagEndedWithoutNotice(envelope) {
  const sighting = sightingOf(envelope);
  const { registry } = sighting;
  if (registry === void 0) return;
  for (const agentId of newlyEndedIn(sighting)) markEndedWithoutNotice(registry, agentId);
}
function adoptUnregistered(envelope) {
  const sighting = sightingOf(envelope);
  const { registry, reported } = sighting;
  if (registry === void 0 || reported === void 0) return;
  const known = registeredIdsIn(sighting.registered);
  const unregisteredAgents = reported.filter(({ agentId }) => isNameToken(agentId) && !known.includes(agentId));
  for (const agent of unregisteredAgents) {
    writeRegisteredAgent(registry, {
      ...agent,
      transcriptPath: derivedTranscriptPath(envelope, agent.agentId),
      startedAt: isoTimestamp()
    });
  }
}
function sightingOf(envelope) {
  const registry = registryOf(envelope);
  const stoppingAgentId = stoppingAgentOf(envelope);
  return {
    registry,
    registered: registry === void 0 ? NOTHING_REGISTERED : readRegistry(registry),
    reported: reportedInFlight(envelope.backgroundTasks)?.filter((agent) => agent.agentId !== stoppingAgentId),
    stoppingAgentId
  };
}
function newlyEndedIn({ registered, reported, stoppingAgentId }) {
  if (reported === void 0) return [];
  const stillReported = (agentId) => reported.some((agent) => agent.agentId === agentId);
  return registered.agents.filter((agent) => !agent.endedWithoutNotice && agent.agentId !== stoppingAgentId && !stillReported(agent.agentId)).map((agent) => agent.agentId);
}
function stoppingAgentOf(envelope) {
  return envelope.hookEventName === SUBAGENT_STOP_EVENT ? envelope.agentId : void 0;
}
function reportedInFlight(backgroundTasks) {
  switch (backgroundTasks.kind) {
    case "array":
      return backgroundTasks.tasks.filter((task) => task.type === SUBAGENT_TASK).map((task) => ({ agentId: task.id, agentType: task.agentType }));
    case "object":
      return backgroundTasks.active.map((agentId) => ({ agentId, agentType: "" }));
    case "absent":
    case "unrecognized":
      return void 0;
  }
}
function flaggedIn(registered) {
  return registered.filter((agent) => agent.endedWithoutNotice).map((agent) => agent.agentId);
}
function registryOf(envelope) {
  const run2 = armedRunsOf(envelope)[0] ?? sessionRunsOf(envelope)[0];
  return run2 === void 0 ? void 0 : inFlightRegistryOf(run2.stateFile, run2.sessionId);
}
function armedRunsOf(envelope) {
  return sessionRunsOf(envelope).filter((run2) => {
    const content = ownRunState(run2.stateFile, run2.sessionId);
    return content !== void 0 && stateValue(content, "auto") === RUN_ARMED;
  });
}
function sessionRunsOf(envelope) {
  const sessionId = hookSessionId(envelope);
  if (sessionId === "" || !isDirectory(envelope.cwd)) return [];
  return stateFilesSeenFrom(envelope.cwd, sessionId).map((stateFile) => ({ sessionId, stateFile }));
}
function derivedTranscriptPath(envelope, agentId) {
  const sessionId = sanitizeSession(envelope.sessionId);
  if (envelope.transcriptPath === "" || sessionId === "") return "";
  return path12.join(path12.dirname(envelope.transcriptPath), sessionId, "subagents", `agent-${agentId}.jsonl`);
}
function unregistered(envelope, gate) {
  const route = gateRow(gate);
  return {
    verdict: { kind: "noVerdict" },
    events: [
      {
        event: "in-flight-unregistered",
        session: hookSessionId(envelope),
        command: envelope.agentId,
        gate: route.script,
        hookEvent: route.event
      }
    ]
  };
}

// core/src/gates/autocontinue.ts
var PUSHES_WITHOUT_PROGRESS_CAP = 3;
var RUN_HELD_EVENT = "auto-continue-held";
var AUTO_TEXT_TURN_EVENT = "auto-text-turn";
var AUTO_TEXT_TURN_UNREADABLE_EVENT = "auto-text-turn-unreadable";
var TRANSCRIPT_TAIL_BYTES = 262144;
var OWNER_ONLY_FILE = 384;
var OWNER_ONLY_DIRECTORY = 448;
var RE_ANCHOR_THE_RUN = "oso-code: this run is unattended and still in flight, and this turn ended without parking or closing it. Continue it: re-read the position from the change's oso/index NEXT: line and from active_slice in oso-state, append every milestone to the run journal with oso-state journal, and park the run per the flow's own rules if a decision needs the operator.";
var NOTIFICATION_RESUMED_HOST = {
  order: `${RE_ANCHOR_THE_RUN} If a delegation is still in flight, do NOT relaunch it \u2014 its completion notification is what resumes the run, so wait for that instead.`,
  delegationsReturnInTurn: false
};
var DELEGATIONS_RETURN_IN_TURN_HOST = {
  order: `${RE_ANCHOR_THE_RUN} A delegation on this host returns inside the turn that launched it, so a turn that has ended left none in flight, or the rail released it by session id: read the report the launch itself returned rather than waiting for a notification this host never sends.`,
  delegationsReturnInTurn: true
};
var CONTINUATION_HOSTS = {
  claude: NOTIFICATION_RESUMED_HOST,
  opencode: DELEGATIONS_RETURN_IN_TURN_HOST
};
function continuationHostOf(host) {
  return CONTINUATION_HOSTS[host];
}
var CAP_MILESTONE = `auto-continue: cap reached after ${PUSHES_WITHOUT_PROGRESS_CAP} pushes without progress \u2014 allowing the stop`;
var AUTOCONTINUE_GATE = {
  gate: "autocontinue",
  errorSubject: "the unattended-run continuation gate",
  judge: judgeAndRecordUsage
};
var PROGRESSED = { kind: "progressed" };
var UNCHANGED = { kind: "unchanged" };
function judgeAndRecordUsage(request) {
  const outcome = judgeAutocontinue(request);
  recordOrchestratorUsage(request.envelope);
  checkpointOwnedPlan(request.envelope);
  return outcome;
}
function checkpointOwnedPlan(envelope) {
  const session = hookSessionId(envelope);
  if (session === "" || !isDirectory(envelope.cwd)) return;
  const repository = runDirectoryOf(envelope.cwd, session);
  takeCheckpoint(stateFileFor(repository), session, repository);
}
function recordOrchestratorUsage(envelope) {
  const session = hookSessionId(envelope);
  if (session === "" || !isDirectory(envelope.cwd)) return;
  recordUsage({
    stateFile: stateFileFor(envelope.cwd),
    session,
    scope: "session",
    agent: "",
    role: "orchestrator",
    transcript: envelope.transcriptPath
  });
}
function judgeAutocontinue({ envelope }) {
  const host = continuationHostOf(envelope.caller.host);
  const sessionId = hookSessionId(envelope);
  if (sessionId === "") return ALLOWED;
  if (!isDirectory(envelope.cwd)) return ALLOWED;
  const projectDir = runDirectoryOf(envelope.cwd, sessionId);
  const content = ownRunState(stateFileFor(projectDir), sessionId);
  if (content === void 0) return ALLOWED;
  const stop = { envelope, sessionId, projectDir, content };
  const order = isLiveAuto(content) ? `${runClockLine(content)}
${host.order}` : host.order;
  const outcome = host.delegationsReturnInTurn ? continueInTurnRun(stop, order) : continueNotifiedRun(stop, order);
  const turn = textTurnEvent(stop);
  return turn === void 0 ? outcome : { ...outcome, events: [turn, ...outcome.events] };
}
function runDirectoryOf(cwd, sessionId) {
  const here = ownRunState(stateFileFor(cwd), sessionId);
  if (here !== void 0 && stateValue(here, "auto") === "running") return cwd;
  return runningRunRepositoryOf(sessionId) ?? cwd;
}
function textTurnEvent(stop) {
  if (!isLiveAuto(stop.content)) return void 0;
  const { transcriptPath, lastAssistantMessage } = stop.envelope;
  const reading = transcriptPath === "" ? { kind: "read", text: lastAssistantMessage } : lastAssistantTextOf(transcriptPath);
  const route = gateRow("autocontinue");
  if (reading.kind === "unreadable") {
    return { event: AUTO_TEXT_TURN_UNREADABLE_EVENT, session: stop.sessionId, command: reading.cause, gate: route.script, hookEvent: route.event };
  }
  const words = reading.text.split(/\s+/).filter((word) => word !== "").length;
  if (words === 0) return void 0;
  return { event: AUTO_TEXT_TURN_EVENT, session: stop.sessionId, command: `words=${words}`, gate: route.script, hookEvent: route.event };
}
function lastAssistantTextOf(transcriptPath) {
  const tail = transcriptTailOf(transcriptPath);
  if (tail.kind === "unreadable") return tail;
  const messages = tail.text.split("\n").flatMap(assistantMessageIn);
  const last = messages.at(-1);
  if (last === void 0) return { kind: "read", text: "" };
  const parts = messages.filter((message) => last.id === "" ? message === last : message.id === last.id);
  return { kind: "read", text: parts.flatMap(textBlocksOf).join("\n") };
}
function assistantMessageIn(line) {
  const record = jsonObjectOf(line);
  const message = record?.["message"];
  if (record?.["type"] !== "assistant" || message === void 0 || message === null) return [];
  const content = Array.isArray(message.content) ? message.content : [];
  return [{ id: typeof message.id === "string" ? message.id : "", content }];
}
function textBlocksOf(message) {
  return message.content.flatMap((block) => {
    const candidate = block;
    return candidate?.type === "text" && typeof candidate.text === "string" ? [candidate.text] : [];
  });
}
function transcriptTailOf(file) {
  if (!existsSync5(file)) return { kind: "read", text: "" };
  let descriptor;
  try {
    descriptor = openSync2(file, "r");
    const stats = fstatSync(descriptor);
    if (stats.isDirectory()) return { kind: "unreadable", cause: `${file}: EISDIR: the transcript is a directory` };
    const { size } = stats;
    const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    readSync(descriptor, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    return { kind: "read", text: start === 0 ? text : text.slice(text.indexOf("\n") + 1) };
  } catch (error) {
    return { kind: "unreadable", cause: `${file}: ${messageOf(error)}` };
  } finally {
    if (descriptor !== void 0) closeSync2(descriptor);
  }
}
function continueInTurnRun(stop, order) {
  if (stateValue(stop.content, "auto") !== RUN_ARMED) return ALLOWED;
  const childrenInFlight = activeIn(stop.envelope.backgroundTasks);
  if (childrenInFlight.length > 0) {
    const observed = `children_in_flight=${childrenInFlight.join(",")}`;
    return allowedWith(gateEvent(RUN_HELD_EVENT, stop.sessionId, observed));
  }
  return pushedWithRunProgress(stop, { order, pushedEvent: "auto-continued", observed: "" });
}
function continueNotifiedRun(stop, order) {
  if (stateValue(stop.content, "auto") !== RUN_ARMED) return ALLOWED;
  const reading = readDelegations(stop);
  if (reading.kind === "unreadable") return degraded(stop.sessionId, reading.cause);
  const continued = continuedPastDelegations(stop, order, reading);
  const unreadableEntries = reading.resolution.unreadable.map(
    (entry) => gateEvent("auto-continue-registry-unreadable", stop.sessionId, `${entry.agentId}: ${entry.cause}`)
  );
  return { ...continued, events: [...unreadableEntries, ...continued.events] };
}
function continuedPastDelegations(stop, order, { resolution, watchdogLive }) {
  const observed = observedDelegations(stop.envelope.backgroundTasks, resolution);
  if (!needsWatchdog(resolution)) {
    return pushedWithRunProgress(stop, { order, pushedEvent: "auto-continued", observed });
  }
  if (watchdogLive) return allowedWith(gateEvent(RUN_HELD_EVENT, stop.sessionId, observed));
  if (stop.envelope.stopHookActive) {
    return allowedWith(gateEvent("auto-continue-watch-unstarted", stop.sessionId, observed));
  }
  return pushedWithRunProgress(stop, {
    order: START_THE_WATCH_ORDER,
    pushedEvent: "auto-continue-watch-requested",
    observed
  });
}
function pushedWithRunProgress(stop, push) {
  const heads = branchHeadsOf(stop.projectDir);
  const pushed = pushedOrDegraded(stop, heads, push);
  if (heads.kind === "read") return pushed;
  const unreadHeads = gateEvent("auto-continue-heads-unreadable", stop.sessionId, heads.cause);
  return { ...pushed, events: [unreadHeads, ...pushed.events] };
}
function pushedOrDegraded(stop, heads, push) {
  try {
    return pushUnlessCapped({
      position: positionOf2(stop),
      progress: runProgress(snapshotOf(stop, heads)),
      turnAlreadyContinued: stop.envelope.stopHookActive,
      ...push
    });
  } catch (cause) {
    if (cause instanceof StateFileUnreadableError) return degraded(stop.sessionId, causeOf(cause));
    throw cause;
  }
}
function readDelegations(stop) {
  try {
    adoptUnregistered(stop.envelope);
    flagEndedWithoutNotice(stop.envelope);
    const resolution = resolveInFlight(stop.envelope);
    const watchdogLive = needsWatchdog(resolution) && watchdogAlive(stateFileFor(stop.projectDir), stop.sessionId);
    return { kind: "read", resolution, watchdogLive };
  } catch (cause) {
    return { kind: "unreadable", cause: causeOf(cause) };
  }
}
function needsWatchdog(resolution) {
  const { agentIds, endedWithoutNotice, unreadable } = resolution;
  return agentIds.length > 0 || endedWithoutNotice.length > 0 || unreadable.length > 0;
}
function observedDelegations(backgroundTasks, resolution) {
  const unfiltered = backgroundTasks.kind === "object" ? " subagent_filter=none" : "";
  const inFlight = `background_tasks=${backgroundTasks.kind}${unfiltered} in_flight=${resolution.agentIds.length}`;
  const ended = resolution.endedWithoutNotice.length;
  return ended === 0 ? inFlight : `${inFlight} ended_without_notice=${ended}`;
}
var START_THE_WATCH = '"${OSO_STATE_BIN:-oso-state}" --session "${CLAUDE_CODE_SESSION_ID}" watch';
var START_THE_WATCH_ORDER = `oso-code: this unattended run ended its turn with delegations still in flight or ended without notice, and no watchdog running for this session. Start one as a BACKGROUND Bash task (run_in_background: true): ${START_THE_WATCH} \u2014 then end the turn. The watch's exit wakes the run: it exits when every delegation has ended, or when one is stuck, long-running, unreadable or ended without notice, naming it. Do NOT relaunch a delegation still in flight.`;
var FLOW_KEYS = ["active_slice", "verify_green", "auto"];
function snapshotOf(stop, heads) {
  return {
    heads: heads.kind === "read" ? heads.digest : "",
    flow: flowRecordsIn(stop.content),
    completedAgents: String(completedAgentCount(stateFileFor(stop.projectDir), stop.sessionId)),
    completed: completedIn(stop.envelope.backgroundTasks).filter(isNameToken)
  };
}
function snapshotIn(tally) {
  return {
    heads: stateValue(tally, "heads"),
    flow: flowRecordsIn(tally),
    completedAgents: stateValue(tally, "completed_agents"),
    completed: stateRecords(tally, "completed")
  };
}
function runProgress(current) {
  return {
    since: (tally) => progressedBetween(snapshotIn(tally), current) ? PROGRESSED : UNCHANGED,
    recorded: () => serializedSnapshot(current)
  };
}
function progressedBetween(previous, current) {
  return headsMoved(previous.heads, current.heads) || previous.flow.join("\n") !== current.flow.join("\n") || isCount(previous.completedAgents) && Number(current.completedAgents) > Number(previous.completedAgents) || current.completed.some((agentId) => !previous.completed.includes(agentId));
}
function headsMoved(previous, current) {
  return previous !== "" && current !== "" && previous !== current;
}
function serializedSnapshot(snapshot) {
  return [
    `heads=${snapshot.heads}`,
    ...snapshot.flow,
    `completed_agents=${snapshot.completedAgents}`,
    ...snapshot.completed.map((agentId) => `completed=${agentId}`)
  ].map((line) => `${line}
`).join("");
}
function flowRecordsIn(content) {
  return FLOW_KEYS.flatMap((key) => stateRecords(content, key).map((value) => `${key}=${value}`));
}
function completedIn(backgroundTasks) {
  return backgroundTasks.kind === "object" ? backgroundTasks.completed : [];
}
function activeIn(backgroundTasks) {
  return backgroundTasks.kind === "object" ? backgroundTasks.active : [];
}
function branchHeadsOf(projectDir) {
  const listed = spawnSync2("git", ["-C", projectDir, "for-each-ref", "refs/heads"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  if (listed.error !== void 0) {
    return { kind: "unreadable", cause: `git for-each-ref refs/heads could not run: ${causeOf(listed.error)}` };
  }
  if (listed.status !== 0) {
    const exit = listed.status ?? listed.signal;
    return { kind: "unreadable", cause: `git for-each-ref refs/heads exited ${exit}: ${listed.stderr.trim()}` };
  }
  return { kind: "read", digest: sha256Hex(listed.stdout) };
}
function pushUnlessCapped(request) {
  const { position, progress } = request;
  const counted = pushesWithoutProgress(position, progress, request.turnAlreadyContinued);
  if (typeof counted !== "number") return counted;
  if (counted > PUSHES_WITHOUT_PROGRESS_CAP) {
    const announced = counted === PUSHES_WITHOUT_PROGRESS_CAP + 1 ? announceCap(position) : [];
    const failure2 = rememberTally(position, counted, progress);
    const trailing = failure2 === void 0 ? [] : [degradedEvent(position.sessionId, failure2)];
    return { verdict: { kind: "allow" }, events: [...announced, ...trailing] };
  }
  const failure = rememberTally(position, counted, progress);
  if (failure !== void 0) return degraded(position.sessionId, failure);
  return {
    verdict: { kind: "push", reason: request.order },
    events: [gateEvent(request.pushedEvent, position.sessionId, request.observed)]
  };
}
function pushesWithoutProgress(position, progress, turnAlreadyContinued) {
  const started = turnAlreadyContinued ? 1 : 0;
  const read = readStateFile(position.tallyFile);
  if (read.kind === "absent") return started + 1;
  if (read.kind !== "ok") return degraded(position.sessionId, "the push tally is not a readable file");
  const remembered = stateValue(read.content, "pushes");
  if (!isCount(remembered)) {
    return degraded(position.sessionId, `the push tally holds no count of pushes: ${remembered}`);
  }
  const reading = progress.since(read.content);
  if (reading.kind === "unreadable") return degraded(position.sessionId, reading.cause);
  return (reading.kind === "progressed" ? 0 : Number(remembered)) + 1;
}
function announceCap(position) {
  try {
    appendJournal(position.journalFile, CAP_MILESTONE);
    return [];
  } catch (cause) {
    return [gateEvent("auto-continue-unjournaled", position.sessionId, causeOf(cause))];
  }
}
function rememberTally(position, pushes, progress) {
  try {
    mkdirSync5(path13.dirname(position.tallyFile), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
    writeFileSync2(position.tallyFile, `pushes=${pushes}
${progress.recorded()}`, { mode: OWNER_ONLY_FILE });
    return void 0;
  } catch (cause) {
    return causeOf(cause);
  }
}
function positionOf2(stop) {
  const journalFile = journalFileFor(stop.projectDir);
  return {
    projectDir: stop.projectDir,
    sessionId: stop.sessionId,
    journalFile,
    tallyFile: tallyFileFor(journalFile)
  };
}
function allowedWith(event) {
  return { verdict: { kind: "allow" }, events: [event] };
}
function degraded(sessionId, cause) {
  return allowedWith(degradedEvent(sessionId, cause));
}
function degradedEvent(sessionId, cause) {
  return gateEvent("auto-continue-degraded", sessionId, cause);
}
function gateEvent(event, session, detail) {
  const route = gateRow("autocontinue");
  return { event, session, command: detail, gate: route.script, hookEvent: route.event };
}
function tallyFileFor(journalFile) {
  return path13.join(path13.dirname(journalFile), `${path13.basename(journalFile, ".log")}.pushes`);
}

// core/src/gates/commit.ts
import { existsSync as existsSync6 } from "node:fs";

// core/src/gates/thin-commit-line.ts
import { realpathSync as realpathSync3 } from "node:fs";
import path14 from "node:path";

// core/src/shell/lexed-word.ts
var UNREAD_PAYLOAD_MARKER = "!unread-payload";
var BACKSLASH_OR_DOLLAR = /[\\$]/;
function basenameOf(word) {
  const lastSlash = word.lastIndexOf("/");
  return lastSlash === -1 ? word : word.slice(lastSlash + 1);
}
function holdsABackslashOrADollar(text) {
  return BACKSLASH_OR_DOLLAR.test(text);
}

// core/src/shell/lexed-command.ts
var GIT_VERB_UNRESOLVED = "?";
var PACKAGE_RUNNERS = /* @__PURE__ */ new Set([
  "npx",
  "npm",
  "pnpm",
  "pnpx",
  "yarn",
  "bun",
  "bunx",
  "deno"
]);
var GIT_COMMAND_WORDS = /* @__PURE__ */ new Set(["git", "git.exe"]);
var SUBJECT_READING_INTERPRETERS = /* @__PURE__ */ new Set(["python", "node", "perl", "ruby", "php"]);
var INTERPRETER_CODE_FLAG = /^-[A-Za-z]*[ce]/;
var GIT_OPTIONS_TAKING_A_VALUE = /* @__PURE__ */ new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--config-env",
  "--attr-source"
]);
var GIT_OPTIONS_PRINTING_AND_EXITING = /* @__PURE__ */ new Set([
  "-h",
  "--help",
  "-v",
  "--version",
  "--exec-path",
  "--html-path",
  "--man-path",
  "--info-path"
]);
var GIT_OPTIONS_STANDING_ALONE = /* @__PURE__ */ new Set([
  "-p",
  "-P",
  "--paginate",
  "--no-pager",
  "--bare",
  "--no-replace-objects",
  "--no-lazy-fetch",
  "--no-optional-locks",
  "--no-advice",
  "--literal-pathspecs",
  "--glob-pathspecs",
  "--noglob-pathspecs",
  "--icase-pathspecs"
]);
function isGitCall(command) {
  const commandWord = command.tokens[0];
  return commandWord !== void 0 && GIT_COMMAND_WORDS.has(basenameOf(commandWord));
}
function gitVerb(command) {
  return gitVerbAt(command).verb;
}
function gitVerbAt(command) {
  for (let at = 1; at < command.tokens.length; at += 1) {
    const argument = command.tokens[at];
    if (argument.startsWith("--") && argument.includes("=")) continue;
    if (!argument.startsWith("-")) return { verb: argument, at };
    if (GIT_OPTIONS_PRINTING_AND_EXITING.has(argument)) return { verb: "", at };
    if (GIT_OPTIONS_TAKING_A_VALUE.has(argument)) at += 1;
    else if (!GIT_OPTIONS_STANDING_ALONE.has(argument)) return { verb: GIT_VERB_UNRESOLVED, at };
  }
  return { verb: "", at: command.tokens.length };
}
function isFedByXargs(command) {
  return command.stdin.includes(UNREAD_PAYLOAD_MARKER);
}
function runsCodeFedByXargs(command) {
  const [commandWord, ...commandArguments] = command.tokens;
  if (commandWord === void 0 || !isFedByXargs(command)) return false;
  if (PACKAGE_RUNNERS.has(basenameOf(commandWord))) return true;
  return isSubjectReadingInterpreter(commandWord) && !namesAFixedScript(commandArguments);
}
function isResidueCall(command, subjects) {
  const commandWord = command.tokens[0];
  if (commandWord === void 0) return false;
  if (commandWord.includes("$")) return true;
  if (isGitCall(command)) {
    const verb = gitVerb(command);
    return verb === GIT_VERB_UNRESOLVED || verb.includes("$");
  }
  return isInterpreterHandedASubject(command, subjects);
}
function runsAReplaceStringAsCode(command, replaceString) {
  const [commandWord, ...commandArguments] = command.tokens;
  if (commandWord === void 0) return false;
  if (commandWord.includes(replaceString)) return true;
  if (isGitCall(command)) return gitVerb(command).includes(replaceString);
  if (PACKAGE_RUNNERS.has(basenameOf(commandWord))) {
    return commandArguments.some((argument) => argument.includes(replaceString));
  }
  if (!isSubjectReadingInterpreter(commandWord)) return false;
  return commandArguments.some(
    (argument, index) => argument.includes(replaceString) && holdsInterpreterCode(argument, commandArguments[index - 1])
  );
}
function isInterpreterHandedASubject(command, subjects) {
  if (!isSubjectReadingInterpreter(command.tokens[0])) return false;
  if (command.tokens.slice(1).some((argument) => mentionsASubject(argument, subjects))) return true;
  return mentionsASubject(command.stdin, subjects);
}
function isSubjectReadingInterpreter(commandWord) {
  return SUBJECT_READING_INTERPRETERS.has(basenameOf(commandWord).replace(/[0-9][\s\S]*$/, ""));
}
function namesAFixedScript(interpreterArguments) {
  return interpreterArguments.some(
    (argument, index) => !argument.startsWith("-") && !(interpreterArguments[index - 1]?.startsWith("-") ?? false)
  );
}
function holdsInterpreterCode(argument, previousArgument) {
  return INTERPRETER_CODE_FLAG.test(argument) || INTERPRETER_CODE_FLAG.test(previousArgument ?? "");
}
function mentionsASubject(text, subjects) {
  return subjects.some((subject) => text.includes(subject));
}

// core/src/gates/thin-commit-line.ts
var GIT_OPTIONS_KEEPING_THE_CHECKOUT = /* @__PURE__ */ new Set([
  "-p",
  "-P",
  "--paginate",
  "--no-pager",
  "--no-optional-locks",
  "--no-advice",
  "--literal-pathspecs",
  "--glob-pathspecs",
  "--noglob-pathspecs",
  "--icase-pathspecs"
]);
var SHORT_FLAGS = /* @__PURE__ */ new Set(["a", "s", "q", "v", "e", "i", "o"]);
var SHORT_FLAGS_TAKING_A_VALUE = /* @__PURE__ */ new Set(["m", "F", "t", "c", "C"]);
var SHORT_FLAGS_WITH_AN_ATTACHED_VALUE = /* @__PURE__ */ new Set(["S", "u"]);
var LONG_FLAGS = /* @__PURE__ */ new Set([
  "all",
  "signoff",
  "no-signoff",
  "quiet",
  "verbose",
  "edit",
  "no-edit",
  "amend",
  "allow-empty",
  "allow-empty-message",
  "no-gpg-sign",
  "reset-author",
  "only",
  "include",
  "status",
  "no-status",
  "no-post-rewrite",
  "pathspec-file-nul"
]);
var LONG_FLAGS_TAKING_A_VALUE = /* @__PURE__ */ new Set([
  "message",
  "file",
  "author",
  "date",
  "template",
  "cleanup",
  "trailer",
  "fixup",
  "squash",
  "reuse-message",
  "reedit-message",
  "pathspec-from-file"
]);
var LONG_FLAGS_WITH_AN_OPTIONAL_ATTACHED_VALUE = /* @__PURE__ */ new Set(["gpg-sign", "untracked-files"]);
var KEEP_IT_PLAIN = "a thin-execution commit is a plain git commit in the slice's own checkout, so its pre-commit hook runs: no git option before commit but -C <the slice's repository>, no --no-verify or -n, no abbreviated option and no plumbing verb";
function thinCommitLineRefusal(command) {
  const { verb, at } = gitVerbAt(command);
  if (verb !== "commit") return `${KEEP_IT_PLAIN}; it refused git ${verb === "" ? "fed by xargs" : verb}`;
  const outsideTheVerb = optionsBeforeTheVerb(command.tokens.slice(1, at)).find((token) => !GIT_OPTIONS_KEEPING_THE_CHECKOUT.has(token));
  if (outsideTheVerb !== void 0) return `${KEEP_IT_PLAIN}; it refused ${outsideTheVerb}`;
  const refused2 = refusedCommitOption(command.tokens.slice(at + 1));
  return refused2 === void 0 ? void 0 : `${KEEP_IT_PLAIN}; it refused ${refused2}`;
}
function optionsBeforeTheVerb(tokens) {
  return tokens[0] === "-C" && tokens[1] !== void 0 ? tokens.slice(2) : tokens;
}
var REPOSITORY_OPTIONS = ["--git-dir", "--work-tree"];
var ASSIGNED_REPOSITORY_VARIABLE = /^GIT_(DIR|WORK_TREE)=/;
var SPELLED_THROUGH_AN_EXPANSION = /[$`]/;
function commitDirectoriesOf(command, cwd, assignments = []) {
  const { at } = gitVerbAt(command);
  const options = command.tokens.slice(1, at);
  let directory = physicalPathOf(cwd);
  const named2 = [];
  for (let position = 0; position < options.length; position += 1) {
    const token = options[position];
    if (token === "-C") {
      directory = physicalPathOf(path14.resolve(directory, options[position + 1] ?? ""));
      position += 1;
      continue;
    }
    const option = REPOSITORY_OPTIONS.find((name) => token === name || token.startsWith(`${name}=`));
    if (option === void 0) continue;
    named2.push(token === option ? options[position += 1] ?? "" : token.slice(option.length + 1));
  }
  named2.push(...assignments.filter((assignment) => ASSIGNED_REPOSITORY_VARIABLE.test(assignment)).map((assignment) => assignment.slice(assignment.indexOf("=") + 1)));
  return [directory, ...named2.map((value) => SPELLED_THROUGH_AN_EXPANSION.test(value) ? void 0 : physicalPathOf(path14.resolve(directory, value)))];
}
function physicalPathOf(target) {
  try {
    return realpathSync3.native(target);
  } catch {
    return target;
  }
}
function refusedCommitOption(argv) {
  for (let position = 0; position < argv.length; position += 1) {
    const token = argv[position];
    if (token === "--") return void 0;
    if (!token.startsWith("-") || token === "-") continue;
    const consumed = token.startsWith("--") ? longOptionWidth(token) : shortClusterWidth(token);
    if (consumed === void 0) return token;
    position += consumed;
  }
  return void 0;
}
function longOptionWidth(token) {
  const equals = token.indexOf("=");
  const name = token.slice(2, equals === -1 ? void 0 : equals);
  if (LONG_FLAGS.has(name)) return equals === -1 ? 0 : void 0;
  if (LONG_FLAGS_TAKING_A_VALUE.has(name)) return equals === -1 ? 1 : 0;
  if (LONG_FLAGS_WITH_AN_OPTIONAL_ATTACHED_VALUE.has(name)) return 0;
  return void 0;
}
function shortClusterWidth(token) {
  for (let index = 1; index < token.length; index += 1) {
    const flag = token[index];
    if (SHORT_FLAGS_TAKING_A_VALUE.has(flag)) return index === token.length - 1 ? 1 : 0;
    if (SHORT_FLAGS_WITH_AN_ATTACHED_VALUE.has(flag)) return 0;
    if (!SHORT_FLAGS.has(flag)) return void 0;
  }
  return 0;
}

// core/src/shell/prefix-words.ts
var COPROCESS_WORD = "coproc";
var ENV_WORD = "env";
var PREFIX_WORDS = /* @__PURE__ */ new Set([
  ENV_WORD,
  "command",
  "builtin",
  "exec",
  "nice",
  "nohup",
  "time",
  "timeout",
  "stdbuf",
  "sudo",
  "doas",
  "setsid",
  "xargs",
  "flock",
  "ionice",
  "chrt",
  "taskset",
  "unbuffer",
  "then",
  "else",
  "elif",
  "do",
  "done",
  "fi",
  "in",
  "until",
  "while",
  "if",
  "for",
  "case",
  "esac",
  "select",
  "function",
  "!",
  COPROCESS_WORD
]);
var ASSIGNMENT = /^[A-Za-z_][\s\S]*=/;
var NUMBER = /^[0-9]+$/;
function isCommandPrefixWord(word) {
  if (isAssignment(word)) return true;
  if (word.startsWith("-")) return true;
  if (NUMBER.test(word)) return true;
  return PREFIX_WORDS.has(basenameOf(word));
}
function isAssignment(word) {
  return ASSIGNMENT.test(word);
}
var COMMAND_OPTIONS = {
  takingAValue: [],
  takingAnAttachedValueOnly: [],
  standingAlone: ["-p", "-v", "-V"],
  splitsFlagBundles: false
};
var COMMAND_LOOKUP_OPTIONS = /* @__PURE__ */ new Set(["-v", "-V"]);
var XARGS_OPTIONS = {
  takingAValue: [
    "-a",
    "-d",
    "-E",
    "-I",
    "-L",
    "-n",
    "-P",
    "-s",
    "--arg-file",
    "--delimiter",
    "--max-args",
    "--max-procs",
    "--max-chars"
  ],
  takingAnAttachedValueOnly: ["-i", "-e", "-l"],
  standingAlone: ["-0", "-o", "-p", "-r", "-t", "-x"],
  splitsFlagBundles: false
};
var XARGS_REPLACE_OPTION = "-I";
var XARGS_DEFAULTED_REPLACE_OPTION = "-i";
var XARGS_DEFAULT_REPLACE_STRING = "{}";
var XARGS_FLAG_DEFINING_A_REPLACE_STRING = /^-[^-]*[iI]/;
var ENV_SPLIT_STRING_LONG_OPTION = "--split-string";
var ENV_SPLIT_STRING_OPTIONS = ["-S", ENV_SPLIT_STRING_LONG_OPTION];
var ENV_CHDIR_OPTIONS = ["-C", "--chdir"];
var ENV_OPTIONS = {
  takingAValue: ["-u", ...ENV_SPLIT_STRING_OPTIONS, ...ENV_CHDIR_OPTIONS],
  takingAnAttachedValueOnly: [],
  standingAlone: ["-i", "-0", "-v", "-"],
  splitsFlagBundles: true
};
var ENV_SPLIT_STRING_IN_A_FLAG_BUNDLE = /^-[^-]*S/;
var LONG_OPTION = /^--[^=]/;
var TIMEOUT_SHAPE = {
  options: {
    takingAValue: ["-s", "-k", "--signal", "--kill-after"],
    takingAnAttachedValueOnly: [],
    standingAlone: ["--preserve-status", "--foreground", "-v", "--verbose"],
    splitsFlagBundles: false
  },
  operandGrammar: /^[0-9]+(\.[0-9]+)?[smhd]?$/
};
var FLOCK_COMMAND_OPTIONS = {
  takingAValue: ["-c", "--command"],
  takingAnAttachedValueOnly: [],
  standingAlone: [],
  splitsFlagBundles: false
};
var FLOCK_SHAPE = {
  options: {
    takingAValue: [
      "-E",
      "-w",
      "--wait",
      "--timeout",
      "--conflict-exit-code",
      ...FLOCK_COMMAND_OPTIONS.takingAValue
    ],
    takingAnAttachedValueOnly: [],
    standingAlone: [
      "-s",
      "-x",
      "-u",
      "-n",
      "-o",
      "--shared",
      "--exclusive",
      "--unlock",
      "--nonblock",
      "--close",
      "--verbose"
    ],
    splitsFlagBundles: true
  },
  operandGrammar: /^[\s\S]+$/
};
var TASKSET_SHAPE = {
  options: {
    takingAValue: [],
    takingAnAttachedValueOnly: [],
    standingAlone: ["-a", "-c"],
    splitsFlagBundles: false
  },
  operandGrammar: /^((0[xX])?[0-9A-Fa-f]+|[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*)$/
};
var A_SHAPE_IT_DOES_NOT_KNOW = { kind: "shapeItDoesNotKnow" };
var AN_OPERAND_OUTSIDE_ITS_GRAMMAR = { kind: "operandOutsideItsGrammar" };
var A_REPLACE_STRING_IT_DOES_NOT_KNOW = { kind: "replaceStringItDoesNotKnow" };
var A_LOOKUP_RUNNING_NOTHING = { kind: "standsAsTheCommand", payload: "" };
var KEYED_PREFIX_READERS = /* @__PURE__ */ new Map([
  ["command", readCommandOptions],
  ["xargs", readXargsOptions],
  [ENV_WORD, readEnvOptions],
  ["timeout", (words, from) => readThroughOperand(TIMEOUT_SHAPE, words, from)],
  ["flock", readFlockOptions],
  ["taskset", (words, from) => readThroughOperand(TASKSET_SHAPE, words, from)]
]);
function prefixCutOf(words, spelledWithABackslashOrADollar) {
  let at = 0;
  let endsOnAnUnresolvedOption = false;
  let prefixReadByFallback;
  let mayRunEnvsSplitString = false;
  let aPrefixLeftItUnread = false;
  let replaceString;
  let payload = "";
  while (at < words.length) {
    const word = words[at];
    if (replaceString !== void 0 && word.includes(replaceString)) break;
    const reading = keyedPrefixReading(word, words, at + 1, spelledWithABackslashOrADollar);
    if (reading.kind === "standsAsTheCommand" || reading.kind === "splitStringInEnvsOwnGrammar") {
      payload = reading.payload;
      if (reading.kind === "splitStringInEnvsOwnGrammar") aPrefixLeftItUnread = true;
      break;
    }
    if (reading.kind === "read") {
      at = reading.next;
      replaceString = reading.replaceString ?? replaceString;
      endsOnAnUnresolvedOption = false;
      prefixReadByFallback = void 0;
      continue;
    }
    if (readingLeavesItUnread(reading)) aPrefixLeftItUnread = true;
    if (!isCommandPrefixWord(word)) break;
    const aKeyedPrefixFellBack = KEYED_PREFIX_READERS.has(prefixReadByFallback ?? "");
    const anOptionMayHoldTheNumber = endsOnAnUnresolvedOption && aKeyedPrefixFellBack && NUMBER.test(word);
    endsOnAnUnresolvedOption = word.startsWith("-") || anOptionMayHoldTheNumber;
    if (prefixReadByFallback === ENV_WORD && mayBeEnvsSplitString(word)) mayRunEnvsSplitString = true;
    if (PREFIX_WORDS.has(basenameOf(word))) prefixReadByFallback = basenameOf(word);
    at += 1;
  }
  const leavesTheCommandUnread = endsOnAnUnresolvedOption || aPrefixLeftItUnread || mayRunEnvsSplitString;
  return { length: at, leavesTheCommandUnread, replaceString, payload };
}
function mayBeEnvsSplitString(word) {
  if (ENV_SPLIT_STRING_IN_A_FLAG_BUNDLE.test(word)) return true;
  const { name } = spelledOption(word);
  return LONG_OPTION.test(name) && ENV_SPLIT_STRING_LONG_OPTION.startsWith(name);
}
function readingLeavesItUnread(reading) {
  return reading.kind === "operandOutsideItsGrammar" || reading.kind === "replaceStringItDoesNotKnow";
}
function keyedPrefixReading(word, words, from, spelledWithABackslashOrADollar) {
  if (isAssignment(word)) return A_SHAPE_IT_DOES_NOT_KNOW;
  const reader = KEYED_PREFIX_READERS.get(basenameOf(word));
  return reader === void 0 ? A_SHAPE_IT_DOES_NOT_KNOW : reader(words, from, spelledWithABackslashOrADollar);
}
function readCommandOptions(words, from) {
  const read = optionsRead(COMMAND_OPTIONS, words, from);
  if (read === void 0) return A_SHAPE_IT_DOES_NOT_KNOW;
  if (read.options.some(({ option }) => COMMAND_LOOKUP_OPTIONS.has(option))) return A_LOOKUP_RUNNING_NOTHING;
  return { kind: "read", next: read.next, replaceString: void 0 };
}
function readXargsOptions(words, from) {
  const read = optionsRead(XARGS_OPTIONS, words, from);
  if (read !== void 0) return { kind: "read", next: read.next, replaceString: replaceStringOf(read.options) };
  return definesAReplaceString(words, from) ? A_REPLACE_STRING_IT_DOES_NOT_KNOW : A_SHAPE_IT_DOES_NOT_KNOW;
}
function definesAReplaceString(words, from) {
  const followingWords = words.slice(from);
  const firstOperand = followingWords.findIndex((word) => !word.startsWith("-"));
  const optionWords = firstOperand === -1 ? followingWords : followingWords.slice(0, firstOperand);
  return optionWords.some((word) => XARGS_FLAG_DEFINING_A_REPLACE_STRING.test(word));
}
function replaceStringOf(options) {
  const replacing = options.filter(({ option }) => option === XARGS_REPLACE_OPTION || option === XARGS_DEFAULTED_REPLACE_OPTION).at(-1);
  if (replacing === void 0) return void 0;
  const defaulted = replacing.option === XARGS_DEFAULTED_REPLACE_OPTION && replacing.value === "";
  return defaulted ? XARGS_DEFAULT_REPLACE_STRING : replacing.value;
}
function envDirectoriesOf(prefixWords) {
  const directories = [];
  for (const [at, word] of prefixWords.entries()) {
    if (basenameOf(word) !== ENV_WORD) continue;
    const read = optionsRead(ENV_OPTIONS, prefixWords, at + 1);
    if (read === void 0) return "unread";
    const chdir = read.options.filter(({ option }) => ENV_CHDIR_OPTIONS.includes(option)).at(-1);
    if (chdir !== void 0) directories.push(chdir.value);
  }
  return directories;
}
function readEnvOptions(words, from, spelledWithABackslashOrADollar) {
  const read = optionsRead(ENV_OPTIONS, words, from);
  if (read === void 0) return A_SHAPE_IT_DOES_NOT_KNOW;
  const splitStrings = read.options.filter(({ option }) => ENV_SPLIT_STRING_OPTIONS.includes(option));
  const splitString = splitStrings[0];
  if (splitString === void 0) return { kind: "read", next: read.next, replaceString: void 0 };
  const inEnvsOwnGrammar = splitStrings.some(
    ({ value, valueAt }) => holdsABackslashOrADollar(value) || (spelledWithABackslashOrADollar[valueAt] ?? false)
  );
  const payload = [splitString.value, ...words.slice(read.next).map(asOneShellWord)].join(" ");
  if (inEnvsOwnGrammar) return { kind: "splitStringInEnvsOwnGrammar", payload };
  return { kind: "standsAsTheCommand", payload };
}
function asOneShellWord(word) {
  return `'${word.replaceAll("'", "'\\''")}'`;
}
function readFlockOptions(words, from) {
  const leadingCommand = optionsRead(FLOCK_SHAPE.options, words, from)?.options.find(isAFlockCommandOption);
  if (leadingCommand !== void 0) return { kind: "standsAsTheCommand", payload: leadingCommand.value };
  const reading = readThroughOperand(FLOCK_SHAPE, words, from);
  if (reading.kind !== "read" || !(words[reading.next] ?? "").startsWith("-")) return reading;
  const trailingCommand = optionAt(FLOCK_COMMAND_OPTIONS, words, reading.next)?.options.find(isAFlockCommandOption);
  return trailingCommand === void 0 ? reading : { kind: "standsAsTheCommand", payload: trailingCommand.value };
}
function isAFlockCommandOption({ option }) {
  return FLOCK_COMMAND_OPTIONS.takingAValue.includes(option);
}
function readThroughOperand(shape, words, from) {
  const read = optionsRead(shape.options, words, from);
  if (read === void 0) return A_SHAPE_IT_DOES_NOT_KNOW;
  const operand = words[read.next];
  if (operand === void 0) return { kind: "read", next: read.next, replaceString: void 0 };
  if (!shape.operandGrammar.test(operand)) return AN_OPERAND_OUTSIDE_ITS_GRAMMAR;
  return { kind: "read", next: read.next + 1, replaceString: void 0 };
}
function optionsRead(table, words, from) {
  const options = [];
  let at = from;
  while ((words[at] ?? "").startsWith("-")) {
    const option = optionAt(table, words, at);
    if (option === void 0) return void 0;
    options.push(...option.options);
    at = option.next;
  }
  return { next: at, options };
}
function optionAt(table, words, at) {
  return optionsSpelledAt(table, words, at, words[at]);
}
function optionsSpelledAt(table, words, at, spelling) {
  const { name, attached } = spelledOption(spelling);
  if (table.standingAlone.includes(name)) return flagsSpelledAt(table, words, at, { name, attached });
  if (table.takingAnAttachedValueOnly.includes(name)) {
    return { next: at + 1, options: [{ option: name, value: attached ?? "", valueAt: at }] };
  }
  if (!table.takingAValue.includes(name)) return void 0;
  if (attached !== void 0) return { next: at + 1, options: [{ option: name, value: attached, valueAt: at }] };
  const separate = words[at + 1];
  if (separate === void 0) return void 0;
  return { next: at + 2, options: [{ option: name, value: separate, valueAt: at + 1 }] };
}
function flagsSpelledAt(table, words, at, { name, attached }) {
  const flag = { option: name, value: "", valueAt: at };
  if (attached === void 0) return { next: at + 1, options: [flag] };
  if (!table.splitsFlagBundles || name.startsWith("--")) return void 0;
  const bundled = optionsSpelledAt(table, words, at, `-${attached}`);
  return bundled === void 0 ? void 0 : { next: bundled.next, options: [flag, ...bundled.options] };
}
function spelledOption(word) {
  if (!word.startsWith("--")) {
    return { name: word.slice(0, 2), attached: word.length > 2 ? word.slice(2) : void 0 };
  }
  const equals = word.indexOf("=");
  if (equals === -1) return { name: word, attached: void 0 };
  return { name: word.slice(0, equals), attached: word.slice(equals + 1) };
}

// core/src/shell/lexer.ts
var MAX_LEXED_INPUT_BYTES = 32768;
var MAX_PAYLOAD_DEPTH = 3;
var SPECIAL_CHARACTERS = "'\"\\$`#;&|(){}<> 	\n";
var QUOTED_SPECIAL_CHARACTERS = '"\\$`';
var WORD_DELIMITERS = " 	\n;&|()<>";
var ARITHMETIC_OPENING = "((";
var ARITHMETIC_EXPRESSION_CHARACTER = /^[0-9 \t+\-*/%<>=!&|^~?:,.]$/;
var DESCRIPTOR_NUMBER = /^[0-9]+$/;
var DESCRIPTOR_VARIABLE = /^\{[A-Za-z_][A-Za-z0-9_]*\}$/;
var UNREAD_PAYLOAD = { kind: "unreadPayload" };
var COPROCESS_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
var SHELL_INTERPRETERS = /* @__PURE__ */ new Set(["bash", "sh", "dash", "zsh", "ksh"]);
var COMMAND_FLAG_READERS = /* @__PURE__ */ new Set([...SHELL_INTERPRETERS, "script"]);
var SHELL_COMMAND_FLAG = "c";
var CALLBACK_FLAG = "C";
var CALLBACK_FLAG_READERS = /* @__PURE__ */ new Set(["mapfile", "readarray", "compgen", "complete"]);
var TMUX_SUBCOMMANDS_RUNNING_A_COMMAND = /* @__PURE__ */ new Set([
  "new-session",
  "new",
  "new-window",
  "neww",
  "split-window",
  "splitw",
  "respawn-pane",
  "respawnp",
  "respawn-window",
  "respawnw",
  "run-shell",
  "run"
]);
var SOURCING_BUILTINS = /* @__PURE__ */ new Set(["source", "."]);
var EVAL_WORD = "eval";
var REMOTE_SHELL_WORD = "ssh";
var TERMINAL_MULTIPLEXER_WORD = "tmux";
var TRAP_WORD = "trap";
var TRAP_ARGUMENTS_LEAVING_NO_ACTION = /* @__PURE__ */ new Set(["-l", "-p", "-"]);
var END_OF_OPTIONS = "--";
var ALIAS_WORD = "alias";
var HISTORY_REPLAYING_WORD = "fc";
var ALIAS_DEFINITION = /^[^-=][^=]*=/;
var ASSIGNMENT_NAMING_A_FILE_THE_SHELL_SOURCES = /^BASH_ENV=/;
var RUNNER_CALL_IN_A_FLAG_BUNDLE = /^-[^-c=][^=]*c/;
var RUNNER_PACKAGE_OPTIONS = /* @__PURE__ */ new Set(["-p", "--package"]);
var SHELL_WORDS_THIS_LEXER_READS = /* @__PURE__ */ new Set([
  ...PREFIX_WORDS,
  ...COMMAND_FLAG_READERS,
  ...CALLBACK_FLAG_READERS,
  ...SOURCING_BUILTINS,
  EVAL_WORD,
  REMOTE_SHELL_WORD,
  TERMINAL_MULTIPLEXER_WORD,
  TRAP_WORD,
  ALIAS_WORD,
  HISTORY_REPLAYING_WORD,
  "{",
  "}"
]);
function lexShellCommands(commandLine) {
  return new CommandLineLexer(commandLine, 0, false, false).lex().filter(isLexRecord);
}
function lexShellStructure(commandLine) {
  return new CommandLineLexer(commandLine, 0, false, true).lex();
}
function isLexRecord(record) {
  return record.kind === "commandWord" || record.kind === "argument" || record.kind === "stdinText" || record.kind === "unreadPayload";
}
function isShellInterpreter(word) {
  return SHELL_INTERPRETERS.has(basenameOf(word));
}
function readsACommandFlag(word) {
  return COMMAND_FLAG_READERS.has(basenameOf(word));
}
function readsACallbackFlag(word) {
  return CALLBACK_FLAG_READERS.has(basenameOf(word));
}
function definesAnAlias(word) {
  return ALIAS_DEFINITION.test(word);
}
function namesAFileTheShellSources(assignment) {
  return ASSIGNMENT_NAMING_A_FILE_THE_SHELL_SOURCES.test(assignment);
}
function lengthWithoutACoprocessName(words) {
  const trailing = words.at(-1);
  if (trailing === void 0 || words.at(-2) !== COPROCESS_WORD) return words.length;
  return COPROCESS_NAME.test(trailing) ? words.length - 1 : words.length;
}
function completesItsWordsFromStdin(word) {
  return basenameOf(word) === "xargs";
}
function handsStdinAProgramToRun(prefixWords) {
  const xargsAt = prefixWords.findIndex(completesItsWordsFromStdin);
  return xargsAt !== -1 && prefixWords.slice(xargsAt + 1).some((word) => PREFIX_WORDS.has(basenameOf(word)));
}
function recordCarries(record, text) {
  if (record.kind === "commandWord" || record.kind === "argument") return record.word.includes(text);
  return record.kind === "stdinText" && record.text.includes(text);
}
function namesADescriptor(word) {
  return DESCRIPTOR_NUMBER.test(word) || DESCRIPTOR_VARIABLE.test(word);
}
function isSourcingBuiltin(word) {
  return SOURCING_BUILTINS.has(word);
}
function withSpacesForNewlines(text) {
  return text.replaceAll("\n", " ");
}
function leadingRunWithout(text, stoppers) {
  let length = 0;
  while (length < text.length && !stoppers.includes(text[length])) length += 1;
  return text.slice(0, length);
}
function arithmeticExpansionLength(text) {
  if (!text.startsWith(ARITHMETIC_OPENING)) return void 0;
  let nesting = 0;
  for (let at = ARITHMETIC_OPENING.length; at < text.length; at += 1) {
    const character = text[at];
    if (character === "(") {
      nesting += 1;
    } else if (character === ")" && nesting > 0) {
      nesting -= 1;
    } else if (character === ")") {
      return text[at + 1] === ")" ? at + 2 : void 0;
    } else if (!ARITHMETIC_EXPRESSION_CHARACTER.test(character)) {
      return void 0;
    }
  }
  return void 0;
}
var ANSI_C_NAMED_ESCAPES = {
  a: "\x07",
  b: "\b",
  e: "\x1B",
  E: "\x1B",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "	",
  v: "\v",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "?": "?"
};
var ANSI_C_HEX_ESCAPE_WIDTHS = { x: 2, u: 4, U: 8 };
var OCTAL_ESCAPE_WIDTH = 3;
var OCTAL_DIGIT = /^[0-7]$/;
var HEX_DIGIT = /^[0-9A-Fa-f]$/;
var OCTAL_ESCAPE_MASK = 255;
var CONTROL_ESCAPE_MASK = 31;
var DELETE_CODE_POINT = 127;
var HIGHEST_CODE_POINT = 1114111;
var STRING_TERMINATOR = "\0";
function ansiCQuoted(body) {
  const decoded = ansiCDecoded(body);
  const terminator = decoded.text.indexOf(STRING_TERMINATOR);
  return terminator === -1 ? decoded : { text: decoded.text.slice(0, terminator), length: decoded.length };
}
function ansiCDecoded(body) {
  let text = "";
  let at = 0;
  while (at < body.length) {
    const character = body[at];
    if (character === "'") return { text, length: at + 1 };
    if (character !== "\\") {
      text += character;
      at += 1;
      continue;
    }
    const escape = ansiCEscapeAt(body, at + 1);
    text += escape.text;
    at += 1 + escape.length;
  }
  return { text, length: at };
}
function ansiCEscapeAt(body, at) {
  const marker = body[at];
  if (marker === void 0) return { text: "\\", length: 0 };
  const named2 = ANSI_C_NAMED_ESCAPES[marker];
  if (named2 !== void 0) return { text: named2, length: 1 };
  if (OCTAL_DIGIT.test(marker)) return octalEscape(body.slice(at));
  const decoded = markedEscape(marker, body.slice(at + 1));
  if (decoded === void 0) return { text: `\\${marker}`, length: 1 };
  return { text: decoded.text, length: 1 + decoded.length };
}
function markedEscape(marker, rest) {
  if (marker === "c") return controlEscape(rest);
  const hexWidth = ANSI_C_HEX_ESCAPE_WIDTHS[marker];
  return hexWidth === void 0 ? void 0 : hexEscape(rest, hexWidth);
}
function octalEscape(digitsAndRest) {
  const digits = leadingRunOf(digitsAndRest, OCTAL_DIGIT, OCTAL_ESCAPE_WIDTH);
  return { text: String.fromCharCode(parseInt(digits, 8) & OCTAL_ESCAPE_MASK), length: digits.length };
}
function hexEscape(rest, width) {
  const digits = leadingRunOf(rest, HEX_DIGIT, width);
  if (digits === "") return void 0;
  const code = parseInt(digits, 16);
  if (code > HIGHEST_CODE_POINT) return void 0;
  return { text: String.fromCodePoint(code), length: digits.length };
}
function controlEscape(rest) {
  if (rest === "") return void 0;
  const spelledAsAnEscape = rest.startsWith("\\\\");
  const controlled = spelledAsAnEscape ? "\\" : rest[0];
  const length = spelledAsAnEscape ? 2 : 1;
  if (controlled === "?") return { text: String.fromCharCode(DELETE_CODE_POINT), length };
  return { text: String.fromCharCode(controlled.toUpperCase().charCodeAt(0) & CONTROL_ESCAPE_MASK), length };
}
function leadingRunOf(text, digit, width) {
  let length = 0;
  while (length < width && length < text.length && digit.test(text[length])) length += 1;
  return text.slice(0, length);
}
var NO_RUNNER_CALL = { kind: "payload", payload: "" };
var A_RUNNER_CALL_PAST_READING = { kind: "pastReading" };
var NPM_CALL_OPTIONS = /* @__PURE__ */ new Set(["-c", "--c", "--call"]);
var PNPM_SHELL_MODE_OPTIONS = /* @__PURE__ */ new Set(["-c", "--shell-mode"]);
var YARN_EXEC_OPTIONS = /* @__PURE__ */ new Set();
var RUNNERS_CALLING_A_COMMAND = /* @__PURE__ */ new Map([
  ["npx", callOptionValueOf],
  ["pnpx", shellModeStringOf]
]);
var RUNNER_SUBCOMMANDS_CALLING_A_COMMAND = /* @__PURE__ */ new Map([
  ["npm", { names: /* @__PURE__ */ new Set(["exec", "x"]), callOptions: NPM_CALL_OPTIONS, callOf: callOptionValueOf }],
  ["pnpm", { names: /* @__PURE__ */ new Set(["exec", "dlx"]), callOptions: PNPM_SHELL_MODE_OPTIONS, callOf: shellModeStringOf }],
  ["yarn", { names: /* @__PURE__ */ new Set(["exec"]), callOptions: YARN_EXEC_OPTIONS, callOf: shellStringOf }]
]);
function runnerCallOf(words) {
  const runner = basenameOf(words[0] ?? "");
  const runnerArguments = words.slice(1);
  const directCall = RUNNERS_CALLING_A_COMMAND.get(runner);
  if (directCall !== void 0) return directCall(runnerArguments);
  const subcommand = RUNNER_SUBCOMMANDS_CALLING_A_COMMAND.get(runner);
  if (subcommand === void 0) return NO_RUNNER_CALL;
  const placed = placedSubcommand(runnerArguments, subcommand.names);
  if (placed.kind !== "subcommand") return placed;
  const leadingCalls = placed.leadingOptions.filter((option) => spellsACallOption(option, subcommand.callOptions));
  return subcommand.callOf([...leadingCalls, ...placed.execArguments]);
}
function placedSubcommand(runnerArguments, names) {
  const first = operandIndexFrom(runnerArguments, 0);
  if (first === -1) return NO_RUNNER_CALL;
  const second = operandIndexFrom(runnerArguments, first + 1);
  const firstMayBeAnOptionValue = first > 0 && second !== -1 && names.has(runnerArguments[second]);
  if (firstMayBeAnOptionValue) return A_RUNNER_CALL_PAST_READING;
  if (!names.has(runnerArguments[first])) return NO_RUNNER_CALL;
  return {
    kind: "subcommand",
    leadingOptions: runnerArguments.slice(0, first),
    execArguments: runnerArguments.slice(first + 1)
  };
}
function spellsACallOption(option, callOptions) {
  if (RUNNER_CALL_IN_A_FLAG_BUNDLE.test(option)) return true;
  return callOptions.has(runnerSpelledOption(option).name);
}
function operandIndexFrom(words, from) {
  return words.findIndex((word, at) => at >= from && !word.startsWith("-"));
}
function callOptionValueOf(options) {
  const call = leadingCallOption(options, NPM_CALL_OPTIONS);
  if (call.kind !== "callOption") return call;
  const valueAt = call.attached === void 0 ? call.at + 1 : call.at;
  const value = call.attached ?? options[valueAt] ?? "";
  const anotherCallFollows = options.slice(valueAt + 1).some((option) => spellsACallOption(option, NPM_CALL_OPTIONS));
  if (value.startsWith("-") || anotherCallFollows) return A_RUNNER_CALL_PAST_READING;
  return { kind: "payload", payload: value };
}
function shellModeStringOf(options) {
  const call = leadingCallOption(options, PNPM_SHELL_MODE_OPTIONS);
  if (call.kind !== "callOption") return call;
  return shellStringOf(options.slice(call.at + 1));
}
function shellStringOf(shellWords) {
  if (shellWords[0]?.startsWith("-")) return A_RUNNER_CALL_PAST_READING;
  return { kind: "payload", payload: shellWords.join(" ") };
}
function leadingCallOption(options, callOptions) {
  let anOptionMayHoldTheNextWord = false;
  let aWordWasReadAsAnOptionValue = false;
  for (let at = 0; at < options.length; at += 1) {
    const option = options[at];
    if (option === END_OF_OPTIONS) return NO_RUNNER_CALL;
    if (!option.startsWith("-")) {
      if (!anOptionMayHoldTheNextWord) return NO_RUNNER_CALL;
      anOptionMayHoldTheNextWord = false;
      aWordWasReadAsAnOptionValue = true;
      continue;
    }
    if (RUNNER_CALL_IN_A_FLAG_BUNDLE.test(option)) return A_RUNNER_CALL_PAST_READING;
    const { name, attached } = runnerSpelledOption(option);
    if (callOptions.has(name)) {
      return aWordWasReadAsAnOptionValue ? A_RUNNER_CALL_PAST_READING : { kind: "callOption", at, attached };
    }
    const takesThePackage = RUNNER_PACKAGE_OPTIONS.has(name) && attached === void 0;
    if (takesThePackage) at += 1;
    anOptionMayHoldTheNextWord = !takesThePackage && attached === void 0;
  }
  return NO_RUNNER_CALL;
}
function runnerSpelledOption(option) {
  const spelled = spelledOption(option);
  if (option.startsWith("--") || !spelled.attached?.startsWith("=")) return spelled;
  return { name: spelled.name, attached: spelled.attached.slice(1) };
}
function splitAtTheFirstOperand(words) {
  const at = words.findIndex((word) => !word.startsWith("-"));
  if (at === -1) return void 0;
  return { operand: words[at], rest: words.slice(at + 1), behindAnOption: at > 0 };
}
var CommandLineLexer = class _CommandLineLexer {
  rest;
  depth;
  wordsInheritABackslashOrADollar;
  readsStructure;
  token = "";
  tokenOpen = false;
  tokenHoldsAQuote = false;
  tokenSpelledWithABackslashOrADollar = false;
  redirectTargetPending = false;
  herestringPending = false;
  pendingHeredocs = [];
  nested = [];
  unreadStdin = "";
  commandTokens = [];
  commandTokensSpelledWithABackslashOrADollar = [];
  assignments = [];
  strippedPrefixWords = [];
  leadingPrefixWords = 0;
  replaceString;
  records = [];
  constructor(commandLine, depth, wordsInheritABackslashOrADollar, readsStructure) {
    this.rest = `${commandLine}
`;
    this.depth = depth;
    this.wordsInheritABackslashOrADollar = wordsInheritABackslashOrADollar;
    this.readsStructure = readsStructure;
  }
  lex() {
    if (Buffer.byteLength(this.rest, "utf8") > MAX_LEXED_INPUT_BYTES) return [UNREAD_PAYLOAD];
    while (this.rest !== "") this.takeNext();
    this.endToken();
    this.takeHeredocBodies();
    this.endCommand();
    return this.records;
  }
  takeNext() {
    const ordinary = leadingRunWithout(this.rest, SPECIAL_CHARACTERS);
    if (ordinary !== "") {
      this.token += ordinary;
      this.tokenOpen = true;
      this.rest = this.rest.slice(ordinary.length);
      return;
    }
    const character = this.rest.slice(0, 1);
    this.rest = this.rest.slice(1);
    this.takeSpecial(character);
  }
  takeSpecial(character) {
    this.noteTheSpelling(character);
    switch (character) {
      case "'":
        this.tokenOpen = true;
        this.tokenHoldsAQuote = true;
        this.takeSingleQuoted();
        return;
      case '"':
        this.tokenOpen = true;
        this.tokenHoldsAQuote = true;
        this.takeDoubleQuoted();
        return;
      case "\\":
        this.tokenHoldsAQuote = true;
        this.takeEscape();
        return;
      case "$":
        this.tokenOpen = true;
        this.takeDollar();
        return;
      case "{":
      case "}":
        this.takeBrace(character);
        return;
      case "`":
        this.tokenOpen = true;
        this.takeBacktick();
        return;
      case "#":
        if (this.tokenOpen) this.token += "#";
        else this.dropComment();
        return;
      case " ":
      case "	":
        this.endToken();
        return;
      case ">":
        this.dropTheRedirectedDescriptor();
        this.endToken();
        this.takeRedirect();
        return;
      case "<":
        this.takeInputRedirect();
        return;
      case "&":
        if (this.rest.startsWith(">")) {
          this.endToken();
          this.takeRedirect();
        } else {
          this.endCommandAt("&");
        }
        return;
      case "\n":
        this.endToken();
        this.takeHeredocBodies();
        this.endCommandAt("\n");
        return;
      default:
        this.endCommandAt(character);
    }
  }
  endCommandAt(separator) {
    this.endCommand();
    if (this.readsStructure) this.records.push({ kind: "separator", text: separator });
  }
  noteTheSpelling(source) {
    if (holdsABackslashOrADollar(source)) this.tokenSpelledWithABackslashOrADollar = true;
  }
  takeBrace(brace) {
    if (this.braceStandsAsAReservedWord()) {
      this.endCommand();
      return;
    }
    this.token += brace;
    this.tokenOpen = true;
  }
  braceStandsAsAReservedWord() {
    if (this.tokenOpen || this.rest === "") return false;
    if (this.leadingPrefixWords < lengthWithoutACoprocessName(this.commandTokens)) return false;
    return WORD_DELIMITERS.includes(this.rest.slice(0, 1));
  }
  endToken() {
    if (this.tokenOpen && this.redirectTargetPending) {
      this.redirectTargetPending = false;
    } else if (this.tokenOpen) {
      this.pushCommandToken(this.token, this.tokenSpelledWithABackslashOrADollar);
      if (this.herestringPending) {
        this.herestringPending = false;
        this.deferCommandPayload(this.token);
      }
    }
    this.token = "";
    this.tokenOpen = false;
    this.tokenHoldsAQuote = false;
    this.tokenSpelledWithABackslashOrADollar = false;
  }
  dropTheRedirectedDescriptor() {
    if (this.redirectTargetPending || this.tokenHoldsAQuote || !namesADescriptor(this.token)) return;
    this.token = "";
    this.tokenOpen = false;
  }
  pushCommandToken(word, spelledWithABackslashOrADollar) {
    if (this.leadingPrefixWords === this.commandTokens.length && isCommandPrefixWord(word)) {
      this.leadingPrefixWords += 1;
    }
    this.commandTokens.push(word);
    this.commandTokensSpelledWithABackslashOrADollar.push(
      spelledWithABackslashOrADollar || this.wordsInheritABackslashOrADollar
    );
  }
  endCommand() {
    this.endToken();
    this.stripCommandPrefixes();
    this.deferPayloadCommands();
    this.markAReplaceStringRunAsCode();
    this.emitCommand();
    this.commandTokens = [];
    this.commandTokensSpelledWithABackslashOrADollar = [];
    this.assignments = [];
    this.strippedPrefixWords = [];
    this.leadingPrefixWords = 0;
    this.replaceString = void 0;
    this.nested = [];
    this.unreadStdin = "";
    this.redirectTargetPending = false;
  }
  stripCommandPrefixes() {
    if (this.leadingPrefixWords === 0) return;
    this.leadingPrefixWords = 0;
    const cut = prefixCutOf(this.commandTokens, this.commandTokensSpelledWithABackslashOrADollar);
    const prefixWords = this.commandTokens.slice(0, cut.length);
    this.commandTokens = this.commandTokens.slice(cut.length);
    this.commandTokensSpelledWithABackslashOrADollar = this.commandTokensSpelledWithABackslashOrADollar.slice(cut.length);
    this.replaceString = cut.replaceString;
    this.assignments.push(...prefixWords.filter(isAssignment));
    this.strippedPrefixWords = prefixWords;
    for (const prefixWord of prefixWords) if (namesAFileTheShellSources(prefixWord)) this.markUnread();
    if (this.commandTokens.length === 0) {
      if (cut.leavesTheCommandUnread || handsStdinAProgramToRun(prefixWords)) this.markUnread();
      return;
    }
    if (cut.leavesTheCommandUnread) this.markUnread();
    this.deferCommandPayload(cut.payload);
    if (prefixWords.some(completesItsWordsFromStdin)) this.unreadStdin += UNREAD_PAYLOAD_MARKER;
  }
  markAReplaceStringRunAsCode() {
    const replaceString = this.replaceString;
    if (replaceString === void 0) return;
    const command = { tokens: this.commandTokens, stdin: this.unreadStdin };
    const inNestedPayload = this.nested.some((record) => recordCarries(record, replaceString));
    if (inNestedPayload || runsAReplaceStringAsCode(command, replaceString)) this.markUnread();
  }
  deferPayloadCommands() {
    const leading = this.commandTokens[0];
    if (leading === void 0) return;
    if (isSourcingBuiltin(leading)) {
      this.markUnread();
      return;
    }
    const wrapper = basenameOf(leading);
    if (wrapper === EVAL_WORD) {
      this.deferCommandPayload(this.commandTokens.slice(1).join(" "));
      return;
    }
    if (wrapper === REMOTE_SHELL_WORD) {
      this.deferRemoteShellPayload();
      return;
    }
    if (wrapper === TERMINAL_MULTIPLEXER_WORD) {
      this.deferTmuxPayload();
      return;
    }
    if (wrapper === TRAP_WORD) {
      this.deferTrapAction();
      return;
    }
    if (wrapper === ALIAS_WORD) {
      if (this.commandTokens.slice(1).some(definesAnAlias)) this.markUnread();
      return;
    }
    if (wrapper === HISTORY_REPLAYING_WORD) {
      this.markUnread();
      return;
    }
    if (readsACallbackFlag(leading)) {
      this.deferOptionValueAsACommand(CALLBACK_FLAG);
      return;
    }
    if (readsACommandFlag(leading)) {
      this.deferInterpreterPayload();
      return;
    }
    this.deferRunnerCall();
  }
  deferTrapAction() {
    let optionsEnded = false;
    for (const argument of this.commandTokens.slice(1)) {
      if (optionsEnded || !argument.startsWith("-")) {
        this.deferCommandPayload(argument);
        return;
      }
      if (TRAP_ARGUMENTS_LEAVING_NO_ACTION.has(argument)) return;
      if (argument !== END_OF_OPTIONS) {
        this.markUnread();
        return;
      }
      optionsEnded = true;
    }
  }
  deferRemoteShellPayload() {
    const host = splitAtTheFirstOperand(this.commandTokens.slice(1));
    if (host === void 0) return;
    this.deferOperandPayload(host.rest, host.behindAnOption);
  }
  deferTmuxPayload() {
    const subcommand = splitAtTheFirstOperand(this.commandTokens.slice(1));
    if (subcommand === void 0) return;
    if (!TMUX_SUBCOMMANDS_RUNNING_A_COMMAND.has(subcommand.operand)) {
      if (subcommand.behindAnOption) this.markUnread();
      return;
    }
    this.deferOperandPayload(subcommand.rest, false);
  }
  deferOperandPayload(words, selectorUnresolved) {
    const payload = splitAtTheFirstOperand(words);
    if (payload === void 0) return;
    if (selectorUnresolved || payload.behindAnOption) this.markUnread();
    this.deferCommandPayload([payload.operand, ...payload.rest].join(" "));
  }
  deferInterpreterPayload() {
    this.deferOptionValueAsACommand(SHELL_COMMAND_FLAG);
    if (this.nested.length === 0) this.markUnread();
  }
  deferOptionValueAsACommand(commandFlag) {
    let commandFlagSeen = false;
    let valuePosition = false;
    for (const argument of this.commandTokens.slice(1)) {
      if (argument.startsWith("--")) {
        valuePosition = true;
      } else if (argument === `-${commandFlag}`) {
        commandFlagSeen = true;
        valuePosition = false;
      } else if (argument.startsWith("-") && argument.slice(1).includes(commandFlag)) {
        commandFlagSeen = true;
        valuePosition = true;
      } else if (argument.startsWith("-")) {
        valuePosition = true;
      } else if (commandFlagSeen) {
        if (valuePosition) this.markUnread();
        this.deferCommandPayload(argument);
        return;
      }
    }
  }
  deferRunnerCall() {
    const call = runnerCallOf(this.commandTokens);
    if (call.kind === "pastReading") this.markUnread();
    else this.deferCommandPayload(call.payload);
  }
  deferCommandPayload(payload) {
    this.lexNestedCommands(payload, this.commandTokensSpelledWithABackslashOrADollar.includes(true));
  }
  deferNestedCommands(sourceText) {
    this.lexNestedCommands(sourceText, this.wordsInheritABackslashOrADollar);
  }
  lexNestedCommands(payload, wordsInheritABackslashOrADollar) {
    if (payload === "") return;
    if (this.depth >= MAX_PAYLOAD_DEPTH) {
      this.markUnread();
      return;
    }
    this.nested.push(...new _CommandLineLexer(payload, this.depth + 1, wordsInheritABackslashOrADollar, this.readsStructure).lex());
  }
  markUnread() {
    this.nested.push(UNREAD_PAYLOAD);
  }
  emitCommand() {
    if (this.readsStructure && this.commandTokens.length > 0 && this.strippedPrefixWords.length > 0) {
      this.records.push({ kind: "prefixWords", words: this.strippedPrefixWords });
    }
    this.commandTokens.forEach((word, index) => {
      this.records.push(
        index === 0 ? { kind: "commandWord", word: withSpacesForNewlines(word), assignments: this.assignments } : { kind: "argument", word: withSpacesForNewlines(word) }
      );
    });
    if (this.unreadStdin !== "") {
      this.records.push({ kind: "stdinText", text: withSpacesForNewlines(this.unreadStdin) });
    }
    if (this.readsStructure && this.nested.length > 0) this.records.push({ kind: "nestedStart" }, ...this.nested, { kind: "nestedEnd" });
    else this.records.push(...this.nested);
  }
  takeEscape() {
    if (this.rest.startsWith("\n")) {
      this.rest = this.rest.slice(1);
      return;
    }
    this.token += this.rest.slice(0, 1);
    this.tokenOpen = true;
    this.rest = this.rest.slice(1);
  }
  takeSingleQuoted() {
    const span = this.spanBefore("'");
    this.noteTheSpelling(span);
    this.token += span;
    this.rest = this.rest.slice(span.length + 1);
  }
  takeDoubleQuoted() {
    while (this.rest !== "") {
      const ordinary = leadingRunWithout(this.rest, QUOTED_SPECIAL_CHARACTERS);
      if (ordinary !== "") {
        this.token += ordinary;
        this.rest = this.rest.slice(ordinary.length);
        continue;
      }
      const character = this.rest.slice(0, 1);
      this.rest = this.rest.slice(1);
      this.noteTheSpelling(character);
      if (character === '"') return;
      if (character === "\\") {
        this.token += this.rest.slice(0, 1);
        this.rest = this.rest.slice(1);
      } else if (character === "$") {
        this.takeExpansion();
      } else if (character === "`") {
        this.takeBacktick();
      }
    }
  }
  takeDollar() {
    if (this.rest.startsWith("'")) {
      this.rest = this.rest.slice(1);
      this.takeAnsiCQuoted();
      return;
    }
    if (this.rest.startsWith('"')) {
      this.rest = this.rest.slice(1);
      this.takeLocaleTranslated();
      return;
    }
    this.takeExpansion();
  }
  takeLocaleTranslated() {
    this.markUnread();
    this.takeDoubleQuoted();
  }
  takeAnsiCQuoted() {
    const quoted2 = ansiCQuoted(this.rest);
    this.token += quoted2.text;
    this.rest = this.rest.slice(quoted2.length);
  }
  takeExpansion() {
    if (this.rest.startsWith("(")) {
      this.token += "$";
      this.takeParenthesizedExpansion();
      return;
    }
    if (this.rest.startsWith("{")) {
      const span = this.spanBefore("}");
      this.token += `$${span}}`;
      this.rest = this.rest.slice(span.length + 1);
      return;
    }
    this.token += "$";
  }
  takeParenthesizedExpansion() {
    const arithmeticLength = arithmeticExpansionLength(this.rest);
    if (arithmeticLength !== void 0) {
      this.rest = this.rest.slice(arithmeticLength);
      return;
    }
    this.rest = this.rest.slice(1);
    this.deferNestedCommands(this.takeSubstitutionBody());
  }
  takeSubstitutionBody() {
    let nesting = 1;
    let body = "";
    while (this.rest !== "") {
      const ordinary = leadingRunWithout(this.rest, "()");
      body += ordinary;
      this.rest = this.rest.slice(ordinary.length);
      const character = this.rest.slice(0, 1);
      this.rest = this.rest.slice(1);
      if (character === "(") {
        nesting += 1;
        body += "(";
      } else if (character === ")") {
        nesting -= 1;
        if (nesting === 0) return body;
        body += ")";
      }
    }
    return body;
  }
  takeBacktick() {
    const span = this.spanBefore("`");
    this.noteTheSpelling(span);
    this.token += "$";
    this.rest = this.rest.slice(span.length + 1);
    this.deferNestedCommands(span);
  }
  dropComment() {
    this.rest = this.rest.slice(this.spanBefore("\n").length);
  }
  takeRedirect() {
    this.redirectTargetPending = true;
    while (this.rest !== "" && ">&|".includes(this.rest.slice(0, 1))) {
      this.rest = this.rest.slice(1);
    }
  }
  takeInputRedirect() {
    this.dropTheRedirectedDescriptor();
    if (this.rest.startsWith("<<")) {
      this.rest = this.rest.slice(2);
      this.endToken();
      this.herestringPending = true;
      return;
    }
    if (this.rest.startsWith("<")) {
      this.rest = this.rest.slice(1);
      const stripsTabs = this.rest.startsWith("-");
      if (stripsTabs) this.rest = this.rest.slice(1);
      this.pendingHeredocs.push({ delimiter: this.takeHeredocDelimiter(), stripsTabs });
      return;
    }
    this.endToken();
    this.takeRedirect();
  }
  takeHeredocDelimiter() {
    let delimiter = "";
    while (this.rest !== "") {
      const leading = this.rest.slice(0, 1);
      if (leading === " " || leading === "	") {
        if (delimiter !== "") return delimiter;
        this.rest = this.rest.slice(1);
        continue;
      }
      const ordinary = leadingRunWithout(this.rest, SPECIAL_CHARACTERS);
      if (ordinary !== "") {
        delimiter += ordinary;
        this.rest = this.rest.slice(ordinary.length);
        continue;
      }
      if (leading !== "'" && leading !== '"' && leading !== "\\") return delimiter;
      this.rest = this.rest.slice(1);
    }
    return delimiter;
  }
  takeHeredocBodies() {
    if (this.pendingHeredocs.length === 0) return;
    this.stripCommandPrefixes();
    while (this.pendingHeredocs.length > 0) {
      const heredoc = this.pendingHeredocs.shift();
      const body = this.takeHeredocBody(heredoc);
      if (isShellInterpreter(this.commandTokens[0] ?? "")) this.deferNestedCommands(body);
      else this.unreadStdin += body;
    }
  }
  takeHeredocBody(heredoc) {
    if (heredoc.stripsTabs) return this.takeBodyByLines(heredoc);
    return this.takeBodyToTerminator(heredoc.delimiter) ?? this.takeBodyByLines(heredoc);
  }
  takeBodyToTerminator(delimiter) {
    const at = this.rest.indexOf(`
${delimiter}
`);
    if (at === -1) return void 0;
    const body = this.rest.slice(0, at);
    this.rest = this.rest.slice(body.length + delimiter.length + 2);
    return body;
  }
  takeBodyByLines(heredoc) {
    let body = "";
    while (this.rest !== "") {
      const line = this.spanBefore("\n");
      this.rest = this.rest.slice(line.length + 1);
      const probe = heredoc.stripsTabs ? line.replace(/^\t+/, "") : line;
      if (probe === heredoc.delimiter) return body;
      body += `${line}
`;
    }
    return body;
  }
  spanBefore(stopper) {
    const at = this.rest.indexOf(stopper);
    return at === -1 ? this.rest : this.rest.slice(0, at);
  }
};

// core/src/shell/line-verdict.ts
function lineVerdict(commandLine, judge) {
  let verdict = "clear";
  let tokens = [];
  let stdin = "";
  for (const record of lexShellCommands(commandLine)) {
    switch (record.kind) {
      case "unreadPayload":
        if (verdict === "clear") verdict = "unread";
        break;
      case "commandWord":
        verdict = judge({ tokens, stdin }, verdict);
        tokens = [record.word];
        stdin = "";
        break;
      case "argument":
        tokens.push(record.word);
        break;
      case "stdinText":
        stdin += record.text;
        break;
    }
  }
  return judge({ tokens, stdin }, verdict);
}

// core/src/shell/working-directory.ts
import { realpathSync as realpathSync4, statSync as statSync3 } from "node:fs";
import path15 from "node:path";
var DIRECTORY_CHANGING_WORDS = /* @__PURE__ */ new Set(["cd", "pushd"]);
var DIRECTORY_STACK_WORDS = /* @__PURE__ */ new Set(["popd"]);
var EXPORTING_WORDS = /* @__PURE__ */ new Set(["export", "declare", "typeset", "local", "readonly"]);
var REPOSITORY_VARIABLE = /^GIT_(DIR|WORK_TREE)(=|$)/;
var SPELLED_BY_AN_EXPANSION = /[$`*?[{]/;
var RELATIVE_TO_HERE = /^\.\.?([\\/]|$)/;
var SEPARATOR_TOKEN = /&&|\|\||[;&|\n()]/g;
var CHANGE_TAKES_EFFECT_BEFORE = /* @__PURE__ */ new Set([void 0, ";", "\n", "&&", "(", ")"]);
var CDPATH_ASSIGNMENT = /(?:^|[\s;&|(])CDPATH=("[^"]*"|'[^']*'|[^\s;&|()<>]*)/g;
var CDPATH_NAMED_OTHERWISE = /CDPATH(?!=)/;
var CDPATH_UNREAD = "$CDPATH";
var COMPOUND_WORDS = /* @__PURE__ */ new Set(["if", "then", "elif", "else", "while", "until", "for", "select", "do", "case", "function"]);
var FUNCTION_DEFINITION = "()";
var CD_LOGICAL = "L";
var CD_PHYSICAL = "P";
var CD_FLAGS_KEEPING_THE_TARGET = /* @__PURE__ */ new Set([CD_LOGICAL, CD_PHYSICAL, "e", "@"]);
function commandsWithTheirDirectory(commandLine, cwd, cdPath = process.env["CDPATH"]) {
  const walk = new DirectoryWalk(cwd, cdPathsOf(commandLine, cdPath));
  for (const record of lexShellStructure(commandLine)) walk.take(record);
  return walk.finish();
}
function cdPathsOf(commandLine, ambient) {
  const paths = [ambient === "" ? void 0 : ambient];
  if (!commandLine.includes("CDPATH")) return paths;
  paths.push(void 0);
  for (const [, value] of commandLine.matchAll(CDPATH_ASSIGNMENT)) paths.push(unquoted(value ?? "") || void 0);
  if (CDPATH_NAMED_OTHERWISE.test(commandLine)) paths.push(CDPATH_UNREAD);
  return union(paths, []);
}
function unquoted(value) {
  const quote = value[0];
  return (quote === '"' || quote === "'") && value.endsWith(quote) && value.length > 1 ? value.slice(1, -1) : value;
}
function union(first, second) {
  return [.../* @__PURE__ */ new Set([...first, ...second])];
}
var DirectoryWalk = class {
  frames;
  cdPaths;
  commands = [];
  open;
  pendingChange;
  separators = "";
  prefixWords = [];
  insideACompound = false;
  constructor(cwd, cdPaths) {
    this.frames = [freshFrame([cwd], [])];
    this.cdPaths = cdPaths;
  }
  take(record) {
    switch (record.kind) {
      case "prefixWords":
        this.closeCommand();
        this.prefixWords = record.words;
        if (record.words.some((word) => COMPOUND_WORDS.has(word))) this.insideACompound = true;
        return;
      case "commandWord":
        this.closeCommand();
        this.settleSeparators();
        if (COMPOUND_WORDS.has(record.word)) this.insideACompound = true;
        this.open = {
          tokens: [record.word],
          stdin: "",
          assignments: [...this.top().assignments, ...record.assignments],
          directories: this.startingDirectories(),
          position: this.top().position
        };
        this.prefixWords = [];
        return;
      case "argument":
        this.open?.tokens.push(record.word);
        return;
      case "stdinText":
        if (this.open !== void 0) this.open.stdin += record.text;
        return;
      case "separator":
        this.closeCommand();
        this.separators += record.text;
        return;
      case "nestedStart": {
        const invoking = this.open;
        this.closeCommand();
        this.settleSeparators();
        const frame = this.top();
        this.frames.push(freshFrame(union(frame.directories, invoking?.directories ?? []), invoking?.assignments ?? frame.assignments));
        return;
      }
      case "nestedEnd":
        this.closeCommand();
        this.settleSeparators();
        this.leaveFrame();
        return;
      case "unreadPayload":
        return;
    }
  }
  finish() {
    this.closeCommand();
    return this.commands;
  }
  startingDirectories() {
    const changes = envDirectoriesOf(this.prefixWords);
    if (changes === "unread") return [void 0];
    return changes.reduce(
      (here, change) => union(here.map((from) => resolvedTarget(from, change, { physical: true, cdPath: void 0 })), []),
      this.top().directories
    );
  }
  closeCommand() {
    const open = this.open;
    if (open === void 0) return;
    this.open = void 0;
    this.commands.push({ command: { tokens: open.tokens, stdin: open.stdin }, assignments: open.assignments, directories: open.directories });
    const change = directoryChangeOf(open.tokens);
    this.pendingChange = change === void 0 ? void 0 : { change, position: open.position };
  }
  settleSeparators() {
    const tokens = this.separators.match(SEPARATOR_TOKEN) ?? [];
    if (this.separators.includes(FUNCTION_DEFINITION)) this.insideACompound = true;
    this.separators = "";
    const pending = this.pendingChange;
    this.pendingChange = void 0;
    if (pending !== void 0) this.applyChange(pending, tokens[0]);
    for (const token of tokens) this.takeSeparator(token);
  }
  applyChange({ change, position }, next) {
    const frame = this.top();
    const before = frame.directories;
    const after = this.changedDirectories(change, before);
    if (this.insideACompound) frame.directories = union(before, after);
    else if (position === "first" && CHANGE_TAKES_EFFECT_BEFORE.has(next)) frame.directories = after;
    else if (position === "afterAnd" && next === "&&") {
      frame.directories = after;
      frame.atListEnd = union(frame.atListEnd, before);
    } else frame.directories = union(before, after);
  }
  takeSeparator(token) {
    const frame = this.top();
    if (token === "&&") frame.position = frame.position === "first" ? "afterAnd" : frame.position;
    else if (token === "||" || token === "|") frame.position = "afterOther";
    else if (token === "(") this.frames.push(freshFrame(frame.directories, frame.assignments));
    else if (token === ")") this.leaveFrame();
    else {
      frame.directories = union(frame.directories, frame.atListEnd);
      frame.atListEnd = [];
      frame.position = "first";
    }
  }
  changedDirectories(change, from) {
    if (change === "unresolvable") return [void 0];
    const landings = from.flatMap(
      (directory) => this.cdPaths.map((cdPath) => resolvedTarget(directory, change.operand, { physical: change.physical, cdPath }))
    );
    return union(landings, []);
  }
  top() {
    return this.frames[this.frames.length - 1];
  }
  leaveFrame() {
    if (this.frames.length > 1) this.frames.pop();
  }
};
function freshFrame(directories, assignments) {
  return { directories, position: "first", atListEnd: [], assignments };
}
function directoryChangeOf(tokens) {
  const [commandWord, ...operands] = tokens;
  if (commandWord === void 0) return void 0;
  const word = basenameOf(commandWord);
  if (DIRECTORY_CHANGING_WORDS.has(word)) return cdChangeOf(operands);
  if (DIRECTORY_STACK_WORDS.has(word)) return "unresolvable";
  if (EXPORTING_WORDS.has(word) && operands.some((operand) => REPOSITORY_VARIABLE.test(operand))) return "unresolvable";
  return void 0;
}
function cdChangeOf(words) {
  let physical = false;
  let at = 0;
  for (; at < words.length; at += 1) {
    const word = words[at];
    if (word === "--") {
      at += 1;
      break;
    }
    if (!word.startsWith("-") || word === "-") break;
    const flags = [...word.slice(1)];
    if (!flags.every((flag) => CD_FLAGS_KEEPING_THE_TARGET.has(flag))) return "unresolvable";
    const lastMode = flags.filter((flag) => flag === CD_LOGICAL || flag === CD_PHYSICAL).at(-1);
    if (lastMode !== void 0) physical = lastMode === CD_PHYSICAL;
  }
  const operands = words.slice(at);
  const operand = operands[0];
  if (operands.length !== 1 || operand === void 0 || operand === "-") return "unresolvable";
  return { operand, physical };
}
function resolvedTarget(from, target, { physical, cdPath }) {
  if (target === "" || target.startsWith("~") || SPELLED_BY_AN_EXPANSION.test(target)) return void 0;
  if (path15.isAbsolute(target)) return physical ? realPathOf(target) : existingDirectory(path15.resolve(target));
  if (from === void 0) return void 0;
  if (cdPath === void 0 || RELATIVE_TO_HERE.test(target)) return landing(from, target, physical);
  if (SPELLED_BY_AN_EXPANSION.test(cdPath)) return void 0;
  for (const entry of cdPath.split(":")) {
    const found = landing(entry === "" ? from : path15.resolve(from, entry), target, physical);
    if (found !== void 0) return found;
  }
  return landing(from, target, physical);
}
function landing(base, target, physical) {
  return physical ? realPathOf(`${base}${path15.sep}${target}`) : existingDirectory(path15.resolve(base, target));
}
function existingDirectory(target) {
  return isDirectory2(target) ? target : void 0;
}
function realPathOf(target) {
  try {
    return realpathSync4.native(target);
  } catch {
    return void 0;
  }
}
function isDirectory2(target) {
  try {
    return statSync3(target).isDirectory();
  } catch {
    return false;
  }
}

// core/src/gates/commit.ts
var COMMIT_SUBJECTS = ["git"];
var GATED_GIT_VERBS = /* @__PURE__ */ new Set([
  "commit",
  "commit-tree",
  "update-ref",
  "filter-branch",
  "replace",
  "fast-import"
]);
var READ_ONLY_GIT_OPTIONS = /* @__PURE__ */ new Set(["commit:--dry-run", "commit:-h", "commit:--help", "replace:-l"]);
var PLAN_REMEDY = "oso-code: the session verify is not green. Arm the slice and run oso-state verify until its receipt is green, then retry the commit.";
var COMMIT_GATE = {
  gate: "commit",
  errorSubject: "the commit gate",
  judge: judgeCommit
};
function untilGreenMessage(stateContent) {
  const mode = stateValue(stateContent, "mode");
  if (!RETIRED_MODES.has(mode)) return PLAN_REMEDY;
  return `oso-code: this repository's state was armed by the retired ${mode} mode, which nothing finishes any more; run oso-state close to release it, then retry the commit.`;
}
function isThinExecution(stateContent) {
  return stateValue(stateContent, "mode") === "plan" && stateValue(stateContent, "execution") === "thin";
}
function receiptGovernsCommit(cwd, stateContent) {
  if (!isThinExecution(stateContent)) return false;
  const slice = stateValue(stateContent, "active_slice");
  return receiptGovernsSlice(cwd, slice === "" || slice === "none" ? void 0 : slice);
}
function thinPlaceOf(stateFile, stateContent, session, tree) {
  const slice = stateValue(stateContent, "active_slice");
  return { stateFile, session, slice: slice === "" || slice === "none" ? void 0 : slice, tree };
}
function verifyIsGreen(stateContent) {
  return stateValue(stateContent, "verify_green") === "true";
}
function judgeCommit({ envelope }) {
  const destinations = commitDestinationsIn(envelope.commandLine, envelope.cwd);
  if (destinations.size === 0) destinations.set(envelope.cwd, { refusals: [] });
  for (const [directory, { refusals }] of destinations) {
    const outcome = judgeCommitAt(envelope, directory, refusals);
    if (outcome.verdict.kind !== "allow" || (outcome.events?.length ?? 0) > 0) return outcome;
  }
  return ALLOWED;
}
function judgeCommitAt(envelope, directory, callRefusals) {
  const state = sessionStateFor("commit", envelope, directory);
  if (state.kind === "settled") return commitWithoutState(envelope, state.outcome, state.absentStateFile);
  const { session, stateFile, content } = state;
  const verdict = lineVerdict(envelope.commandLine, judgeCommitLine);
  const displacer = displacingSession(content, session);
  if (displacer !== void 0 && verdict === "gated") {
    return denied({ gate: "commit", message: displacedMessage(displacer), event: "commit-denied", session, detail: envelope.commandLine });
  }
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  if (verdict === "clear") return ALLOWED;
  const held = verdict === "gated" ? resumeHoldRefusal(stateFile) : void 0;
  if (held !== void 0) return denied({ gate: "commit", message: `oso-code: ${held}.`, event: "commit-denied", session, detail: envelope.commandLine });
  if (receiptGovernsCommit(directory, content)) {
    const refusal = callRefusals[0] ?? thinCommitRefusal(directory, thinPlaceOf(stateFile, content, session, workingTreeOf(directory)));
    if (refusal === void 0) return ALLOWED;
    if (verdict === "residue" || verdict === "unread") return allowedWithResidueCounted(session, envelope.commandLine);
    return denied({ gate: "commit", message: `oso-code: ${refusal}.`, event: "commit-denied", session, detail: envelope.commandLine });
  }
  if (verifyIsGreen(content)) return ALLOWED;
  if (verdict === "residue" || verdict === "unread") {
    return allowedWithResidueCounted(session, envelope.commandLine);
  }
  return denied({
    gate: "commit",
    message: untilGreenMessage(content),
    event: "commit-denied",
    session,
    detail: envelope.commandLine
  });
}
var UNRESOLVED_DIRECTORY_REFUSAL = "a thin-execution commit names its repository plainly; this line reaches git through a directory it cannot resolve without running it (an expansion, a cd hanging on a pipe, || or a background job, or CDPATH), so name it with git -C <the slice's repository>";
function refusalsReaching(named2, isRepository) {
  if (named2 === void 0) return [UNRESOLVED_DIRECTORY_REFUSAL];
  if (!isRepository) return [`a thin-execution commit runs in a git repository; it refused ${named2}, which is none`];
  return [];
}
function commitDestinationsIn(commandLine, cwd) {
  const destinations = /* @__PURE__ */ new Map();
  const here = physicalPathOf(cwd);
  for (const { command, assignments, directories } of commandsWithTheirDirectory(commandLine, cwd)) {
    if (!isGatedGitCall(command)) continue;
    const refusal = thinCommitLineRefusal(command);
    const reached = new Set(
      directories.flatMap((directory) => directory === void 0 ? [void 0] : commitDirectoriesOf(command, directory, assignments))
    );
    for (const named2 of reached) {
      const isRepository = named2 !== void 0 && (named2 === here || existsSync6(named2) && isInsideGitRepository(named2));
      const judgedAt = isRepository ? named2 : cwd;
      const destination = destinations.get(judgedAt) ?? { refusals: [] };
      destination.refusals.push(...refusalsReaching(named2, isRepository));
      if (refusal !== void 0) destination.refusals.push(refusal);
      destinations.set(judgedAt, destination);
    }
  }
  return destinations;
}
function commitWithoutState(envelope, settled, absentStateFile) {
  if (absentStateFile === void 0) return settled;
  const session = hookSessionId(envelope);
  const commitsSomething = lineVerdict(envelope.commandLine, judgeCommitLine) === "gated";
  if (!commitsSomething) return settled;
  return deniedForMissingLiveAuto("commit", absentStateFile, session, envelope.commandLine) ?? settled;
}
function judgeCommitLine(command, verdict) {
  if (isGatedGitCall(command)) return "gated";
  if (verdict === "clear" && isResidueCall(command, COMMIT_SUBJECTS)) return "residue";
  return verdict;
}
function isGatedGitCall(command) {
  if (!isGitCall(command)) return false;
  const verb = gitVerb(command);
  if (verb === "") return isFedByXargs(command);
  if (!GATED_GIT_VERBS.has(verb)) return false;
  return !gitCallOnlyReports(command, verb);
}
function gitCallOnlyReports(command, verb) {
  let valuePosition = false;
  for (const token of command.tokens.slice(1)) {
    if (token === "--") return false;
    if (!valuePosition && READ_ONLY_GIT_OPTIONS.has(`${verb}:${token}`)) return true;
    valuePosition = token.startsWith("-") && !(token.startsWith("--") && token.includes("="));
  }
  return false;
}

// core/src/gates/edits.ts
var EDITS_GATE = {
  gate: "edits",
  errorSubject: "the slice gate",
  judge: judgeEdits
};
function judgeEdits({ envelope }) {
  const targets = envelope.filePath !== "" ? [envelope.filePath] : writeTargetsOf(envelope);
  const directories = new Set((targets.length === 0 ? [""] : targets).map((target) => repositoryDirectoryOfFile(envelope.cwd, target)));
  for (const directory of directories) {
    const outcome = judgeEditIn(envelope, directory, targets.join(", "));
    if (outcome.verdict.kind !== "allow" || (outcome.events?.length ?? 0) > 0) return outcome;
  }
  return ALLOWED;
}
function judgeEditIn(envelope, directory, detail) {
  const state = sessionStateFor("edits", envelope, directory);
  if (state.kind === "settled") return state.outcome;
  const { session, content } = state;
  const displacer = displacingSession(content, session);
  if (displacer !== void 0) {
    return denied({ gate: "edits", message: displacedMessage(displacer), event: "edit-denied", session, detail });
  }
  if (!planAwaitsItsSlice(content, session)) return ALLOWED;
  return denied({
    gate: "edits",
    message: `oso-code: plan mode is active but no slice is active. Activate it first (${sliceArmingRemedy(session)}), then retry the edit.`,
    event: "edit-denied",
    session,
    detail
  });
}
function planAwaitsItsSlice(stateContent, session) {
  if (foreignOwner(stateContent, session) !== void 0) return false;
  return stateSays(stateContent, "mode", "plan") && !aSliceIsActive(stateContent);
}
function sliceArmingRemedy(session) {
  return osoStateRemedy(session, "set active_slice=<n>");
}
function aSliceIsActive(stateContent) {
  const slices = stateRecords(stateContent, "active_slice");
  return slices.some((slice) => slice !== "") && !slices.includes("none");
}

// core/src/shell/ere.ts
var GREP_ITSELF_REJECTS_IT = /* @__PURE__ */ Symbol("a pattern grep exits 2 on, which therefore matches nothing");
var THE_READER_CANNOT_TRANSLATE_IT = /* @__PURE__ */ Symbol("a pattern grep accepts that this reader cannot express");
var ALPHABETIC_MEMBERS = "\\p{Alphabetic}";
var ALPHANUMERIC_MEMBERS = `${ALPHABETIC_MEMBERS}\\p{Nd}`;
var WHITESPACE_MEMBERS = "\\t\\n\\v\\f\\r \\p{Zs}\\u2028\\u2029";
var WORD_MEMBERS = `_${ALPHANUMERIC_MEMBERS}`;
var NO_BREAK_SPACE = "\\u00a0";
var POSIX_CLASS_MEMBERS = {
  alpha: ALPHABETIC_MEMBERS,
  digit: "0-9",
  alnum: ALPHANUMERIC_MEMBERS,
  upper: "\\p{Uppercase}",
  lower: "\\p{Lowercase}",
  space: WHITESPACE_MEMBERS,
  blank: "\\t \\p{Zs}",
  punct: `\\p{P}\\p{S}\\p{M}${NO_BREAK_SPACE}`,
  print: "\\p{L}\\p{M}\\p{N}\\p{P}\\p{S}\\p{Zs}",
  graph: `\\p{L}\\p{M}\\p{N}\\p{P}\\p{S}${NO_BREAK_SPACE}`,
  cntrl: "\\p{Cc}\\u2028\\u2029",
  xdigit: "0-9A-Fa-f"
};
var ON_A_WORD = `(?=[${WORD_MEMBERS}])`;
var OFF_A_WORD = `(?![${WORD_MEMBERS}])`;
var AFTER_A_WORD = `(?<=[${WORD_MEMBERS}])`;
var BEFORE_A_WORD = `(?<![${WORD_MEMBERS}])`;
var GNU_CLASS_ESCAPES = {
  w: `[${WORD_MEMBERS}]`,
  W: `[^${WORD_MEMBERS}]`,
  s: `[${WHITESPACE_MEMBERS}]`,
  S: `[^${WHITESPACE_MEMBERS}]`
};
var GNU_WORD_EDGE_ESCAPES = {
  b: `(?:${AFTER_A_WORD}${OFF_A_WORD}|${BEFORE_A_WORD}${ON_A_WORD})`,
  B: `(?:${AFTER_A_WORD}${ON_A_WORD}|${BEFORE_A_WORD}${OFF_A_WORD})`,
  "<": `${BEFORE_A_WORD}${ON_A_WORD}`,
  ">": `${AFTER_A_WORD}${OFF_A_WORD}`
};
var GNU_LINE_ANCHOR_ESCAPES = {
  "`": "^",
  "'": "$"
};
var ANY_CHARACTER_IN_A_LINE = "[^\\n]";
var INTERVAL = /^\{(\d*)(,\d*)?\}/;
var POSIX_CLASS_NAME = /^\[:([A-Za-z]+):\]/;
var BACKREFERENCE = /^[1-9]$/;
var UNESCAPED_IN_JS = /^[A-Za-z0-9]$/;
var ASCII_DIGIT = /^[0-9]$/;
var ASCII_LETTER = /^[A-Za-z]$/;
var FIRST_NON_ASCII_CODE_POINT = 128;
var TOP_LEVEL = 0;
function ereReads(pattern, subject) {
  const expression = compiledEre(pattern);
  if (expression === THE_READER_CANNOT_TRANSLATE_IT) return "untranslatable";
  if (expression === GREP_ITSELF_REJECTS_IT) return "unmatched";
  return grepLinesOf(subject).some((line) => expression.test(line)) ? "matched" : "unmatched";
}
function unread(reading) {
  return reading === GREP_ITSELF_REJECTS_IT || reading === THE_READER_CANNOT_TRANSLATE_IT;
}
function grepLinesOf(subject) {
  const lines = subject.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}
function compiledEre(pattern) {
  const source = jsSourceOf(pattern);
  if (unread(source)) return source;
  try {
    return new RegExp(source, "u");
  } catch {
    return GREP_ITSELF_REJECTS_IT;
  }
}
function jsSourceOf(pattern) {
  const read = readAlternation(pattern, 0, TOP_LEVEL);
  if (unread(read)) return read;
  if (read.after !== pattern.length) return GREP_ITSELF_REJECTS_IT;
  return read.source;
}
function readAlternation(pattern, from, depth) {
  let source = "";
  let cursor = from;
  for (; ; ) {
    const branch = readBranch(pattern, cursor, depth);
    if (unread(branch)) return branch;
    source += branch.source;
    cursor = branch.after;
    if (pattern[cursor] !== "|") return { source, after: cursor };
    source += "|";
    cursor += 1;
  }
}
function readBranch(pattern, from, depth) {
  let source = "";
  let cursor = from;
  for (; ; ) {
    const settled = pastQuantifiersWithNothingToRepeat(pattern, cursor, depth);
    if (unread(settled)) return settled;
    cursor = settled;
    if (branchEndsAt(pattern, cursor, depth)) return { source, after: cursor };
    const piece = readPiece(pattern, cursor, depth);
    if (unread(piece)) return piece;
    source += piece.source;
    cursor = piece.after;
  }
}
function branchEndsAt(pattern, at, depth) {
  const character = pattern[at];
  if (character === void 0 || character === "|") return true;
  return character === ")" && depth > TOP_LEVEL;
}
function pastQuantifiersWithNothingToRepeat(pattern, from, depth) {
  let cursor = from;
  for (; ; ) {
    const quantifier = readQuantifier(pattern, cursor);
    if (quantifier === void 0) return cursor;
    if (endsAnEmptyGroup(pattern, quantifier, depth)) return GREP_ITSELF_REJECTS_IT;
    cursor = quantifier.after;
  }
}
function endsAnEmptyGroup(pattern, quantifier, depth) {
  return depth > TOP_LEVEL && quantifier.spelling === "operator" && pattern[quantifier.after] === ")";
}
function readPiece(pattern, from, depth) {
  const atom = readAtom(pattern, from, depth);
  if (unread(atom)) return atom;
  return withQuantifiers(pattern, atom, depth);
}
function withQuantifiers(pattern, atom, depth) {
  let piece = atom;
  for (; ; ) {
    const quantifier = readQuantifier(pattern, piece.after);
    if (quantifier === void 0) return piece;
    if (atom.width === "assertsAPosition" && endsAnEmptyGroup(pattern, quantifier, depth)) {
      return GREP_ITSELF_REJECTS_IT;
    }
    piece = { source: `(?:${piece.source})${quantifier.source}`, after: quantifier.after };
  }
}
function readQuantifier(pattern, at) {
  const character = pattern[at];
  if (character === "*" || character === "+" || character === "?") {
    return { source: character, after: at + 1, spelling: "operator" };
  }
  const interval = INTERVAL.exec(pattern.slice(at));
  if (interval === null) return void 0;
  const [spelled, low = "", high] = interval;
  if (low === "" && high === void 0) return void 0;
  return {
    source: `{${low === "" ? "0" : low}${high ?? ""}}`,
    after: at + spelled.length,
    spelling: "interval"
  };
}
function readAtom(pattern, from, depth) {
  const character = characterAt(pattern, from);
  if (character === ".") return consuming(ANY_CHARACTER_IN_A_LINE, from + 1);
  if (character === "^" || character === "$") {
    return { source: character, after: from + 1, width: "assertsAPosition" };
  }
  if (character === "[") return asAtom(readBracket(pattern, from), "consumesInput");
  if (character === "(") return asAtom(readGroup(pattern, from, depth), "consumesInput");
  if (character === "\\") return readEscape(pattern, from);
  return consuming(asJsLiteral(character), from + character.length);
}
function consuming(source, after) {
  return { source, after, width: "consumesInput" };
}
function asAtom(read, width) {
  return unread(read) ? read : { ...read, width };
}
function readGroup(pattern, from, depth) {
  const inner = readAlternation(pattern, from + 1, depth + 1);
  if (unread(inner)) return inner;
  if (pattern[inner.after] !== ")") return GREP_ITSELF_REJECTS_IT;
  return { source: `(${inner.source})`, after: inner.after + 1 };
}
function readEscape(pattern, from) {
  if (from + 1 >= pattern.length) return GREP_ITSELF_REJECTS_IT;
  const escaped = characterAt(pattern, from + 1);
  const after = from + 1 + escaped.length;
  const wordEdge = GNU_WORD_EDGE_ESCAPES[escaped];
  if (wordEdge !== void 0) return { source: wordEdge, after, width: "assertsAPosition" };
  const lineAnchor = GNU_LINE_ANCHOR_ESCAPES[escaped];
  if (lineAnchor !== void 0) return { source: lineAnchor, after, width: "assertsAPosition" };
  const characterClass = GNU_CLASS_ESCAPES[escaped];
  if (characterClass !== void 0) return consuming(characterClass, after);
  if (BACKREFERENCE.test(escaped)) return consuming(`\\${escaped}`, after);
  return consuming(asJsLiteral(escaped), after);
}
function readBracket(pattern, from) {
  const negated = pattern[from + 1] === "^";
  const opens = from + (negated ? 2 : 1);
  const leading = readAnyLeadingClosingBracket(pattern, opens);
  if (unread(leading)) return leading;
  let members = leading.source;
  let cursor = leading.after;
  for (; ; ) {
    const character = pattern[cursor];
    if (character === void 0) return GREP_ITSELF_REJECTS_IT;
    if (character === "]") return { source: `[${negated ? "^" : ""}${members}]`, after: cursor + 1 };
    const member = readBracketMember(pattern, cursor);
    if (unread(member)) return member;
    members += member.source;
    cursor = member.after;
  }
}
function readAnyLeadingClosingBracket(pattern, at) {
  if (pattern[at] !== "]") return { source: "", after: at };
  return readRangeOrCharacter(pattern, at);
}
function readBracketMember(pattern, from) {
  if (pattern.startsWith("[:", from)) return readPosixClass(pattern, from);
  if (pattern.startsWith("[.", from)) return readCollatingSymbol(pattern, from);
  if (pattern.startsWith("[=", from)) return readEquivalenceClass(pattern, from);
  return readRangeOrCharacter(pattern, from);
}
function readPosixClass(pattern, from) {
  const named2 = POSIX_CLASS_NAME.exec(pattern.slice(from));
  if (named2 === null) return GREP_ITSELF_REJECTS_IT;
  const members = POSIX_CLASS_MEMBERS[named2[1]];
  if (members === void 0) return GREP_ITSELF_REJECTS_IT;
  const after = from + named2[0].length;
  if (aRangeOpensAt(pattern, after)) return GREP_ITSELF_REJECTS_IT;
  return { source: members, after };
}
function readCollatingSymbol(pattern, from) {
  const symbol = characterAt(pattern, from + 2);
  const closing = from + 2 + symbol.length;
  if (symbol === "" || !pattern.startsWith(".]", closing)) return GREP_ITSELF_REJECTS_IT;
  const after = closing + 2;
  if (aRangeOpensAt(pattern, after)) return THE_READER_CANNOT_TRANSLATE_IT;
  return { source: asJsLiteral(symbol), after };
}
function readEquivalenceClass(pattern, from) {
  const representative = characterAt(pattern, from + 2);
  const closing = from + 2 + representative.length;
  if (!pattern.startsWith("=]", closing)) return GREP_ITSELF_REJECTS_IT;
  const after = closing + 2;
  if (aRangeOpensAt(pattern, after)) return GREP_ITSELF_REJECTS_IT;
  const members = equivalentToInEveryLocale(representative);
  if (members === void 0) return THE_READER_CANNOT_TRANSLATE_IT;
  return { source: members, after };
}
function equivalentToInEveryLocale(representative) {
  if (ASCII_DIGIT.test(representative)) return asJsLiteral(representative);
  if (!ASCII_LETTER.test(representative)) return void 0;
  return asJsLiteral(representative.toLowerCase()) + asJsLiteral(representative.toUpperCase());
}
function aRangeOpensAt(pattern, at) {
  return pattern[at] === "-" && pattern[at + 1] !== "]" && pattern[at + 1] !== void 0;
}
function readRangeOrCharacter(pattern, from) {
  const low = characterAt(pattern, from);
  const dash = from + low.length;
  const highStarts = dash + 1;
  if (pattern[dash] !== "-" || highStarts >= pattern.length || pattern[highStarts] === "]") {
    return { source: asJsLiteral(low), after: dash };
  }
  const high = characterAt(pattern, highStarts);
  const range = rangeMembersOf(low, high);
  if (unread(range)) return range;
  return { source: range, after: highStarts + high.length };
}
function rangeMembersOf(low, high) {
  const lowest = low.codePointAt(0) ?? 0;
  const highest = high.codePointAt(0) ?? 0;
  if (lowest >= FIRST_NON_ASCII_CODE_POINT || highest >= FIRST_NON_ASCII_CODE_POINT) {
    return THE_READER_CANNOT_TRANSLATE_IT;
  }
  if (lowest > highest) return GREP_ITSELF_REJECTS_IT;
  return `${asJsLiteral(low)}-${asJsLiteral(high)}`;
}
function characterAt(pattern, at) {
  const codePoint = pattern.codePointAt(at);
  return codePoint === void 0 ? "" : String.fromCodePoint(codePoint);
}
function asJsLiteral(character) {
  if (UNESCAPED_IN_JS.test(character)) return character;
  return `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`;
}

// core/src/gates/proddeploy.ts
var PRODUCTION_BOUNDARY_SUBJECTS = ["git", "deploy", "vercel", "netlify", "firebase"];
var DEPLOY_CLIS = /* @__PURE__ */ new Set(["vercel", "netlify", "firebase"]);
var STATE_RECORD_LINE = /^([A-Za-z0-9_]+=|[\t\v\f\r ]*$)/;
var RUN_BRANCH_REF = /^oso-run\/[a-z0-9-]+$/;
var RUN_BRANCH_REFSPEC = /^[^:]+:(refs\/heads\/)?oso-run\/[a-z0-9-]+$/;
var PUSH_OPTIONS_TAKING_A_VALUE = /* @__PURE__ */ new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);
var PUSH_OPTIONS_SENDING_MORE_THAN_ITS_REFSPECS = /* @__PURE__ */ new Set([
  "--tags",
  "--follow-tags",
  "--all",
  "--branches",
  "--mirror"
]);
var FOLLOW_TAGS_CONFIG = /push\.followtags/i;
var GIT_CONFIG_VARIABLE = /^GIT_CONFIG_[A-Za-z0-9_]*(=|$)/;
var TAKE_THE_RUN_BACK = "set auto=done";
var SHELL_TOOL_NAMES = [...toolNamesFor("claude", "proddeploy"), ...toolNamesFor("opencode", "proddeploy")];
var PROD_DEPLOY_GATE = {
  gate: "proddeploy",
  errorSubject: "the production boundary gate",
  judge: judgeProductionBoundary
};
function judgeProductionBoundary({ envelope }) {
  const session = hookSessionId(envelope);
  if (session === "") return payloadUnparseable();
  const ownStateFile = stateFileFor(envelope.cwd);
  const boundaries = productionBoundariesOf(ownStateFile, session);
  const [boundary] = boundaries;
  if (boundary === void 0) return ALLOWED;
  if (envelope.toolName.includes("deploy")) {
    return denyProductionBoundary(boundary, mcpDeployStaysWithTheOperator(session), envelope.toolName);
  }
  if (!SHELL_TOOL_NAMES.includes(envelope.toolName)) return ALLOWED;
  for (const each of boundaries) {
    const patternsFile = each.stateFile === ownStateFile ? denyPatternsFileIn(envelope.cwd) : denyPatternsFileFor(each.stateFile);
    const denial = denialByDenyPatterns(each, envelope.commandLine, patternsFile);
    if (denial !== void 0) return denial;
  }
  const strictest = boundaries.find((each) => each.runMarker === "armed") ?? boundaries.find((each) => each.runMarker === "orphaned") ?? boundary;
  return judgeCommandLine(strictest, envelope.commandLine);
}
function denialByDenyPatterns(boundary, command, patternsFile) {
  const reading = howThisRepositoryReadsTheCommand(patternsFile, command);
  switch (reading.kind) {
    case "aPatternBites":
      return denyProductionBoundary(boundary, thisRepositoryDeniesTheCommand(boundary.session), command);
    case "aPatternIsUnreadable":
      return denyUnreadableDenyPattern(boundary, reading.pattern);
    case "noPatternBites":
      return void 0;
  }
}
function judgeCommandLine(boundary, command) {
  const { runMarker, session } = boundary;
  const gitConfigIsSet = lineNamesAGitConfigVariable(command);
  const judgeLine = (lexed, verdict) => judgeProductionLine(lexed, verdict, gitConfigIsSet);
  switch (lineVerdict(command, judgeLine)) {
    case "production":
      return denyProductionBoundary(boundary, deployStaysWithTheOperator(session), command);
    case "unread":
      return denyProductionBoundary(boundary, theLineIsPastWhatTheBoundaryReads(session), command);
    case "push":
      if (runMarker === "orphaned") return denyProductionBoundary(boundary, "", command);
      if (runMarker !== "armed") return ALLOWED;
      return denied({
        gate: "proddeploy",
        message: theRunPushesItsOwnBranchOnly(session),
        event: "run-branch-push-denied",
        session,
        detail: command
      });
    case "residue":
      return allowedWithResidueCounted(session, command);
    case "clear":
      return ALLOWED;
  }
}
function takeTheRunBack(session) {
  return `Take the run back (${osoStateRemedy(session, TAKE_THE_RUN_BACK)})`;
}
function mcpDeployStaysWithTheOperator(session) {
  return `oso-code: an unattended run is in flight, so an MCP deploy stays with the operator. ${takeTheRunBack(session)} and run the deploy yourself.`;
}
function thisRepositoryDeniesTheCommand(session) {
  return `oso-code: an unattended run is in flight, and this repository denies this command while one is. ${takeTheRunBack(session)} and run it from your own terminal.`;
}
function deployStaysWithTheOperator(session) {
  return `oso-code: an unattended run is in flight, so a production deploy stays with the operator. ${takeTheRunBack(session)} and deploy from your own terminal, or deploy after the run closes at its pull request.`;
}
function theLineIsPastWhatTheBoundaryReads(session) {
  return `oso-code: an unattended run is in flight, and this command line is past what the production boundary can read, so it is treated as a production deploy. ${takeTheRunBack(session)} and run it from your own terminal, or spell it in lines this boundary can read.`;
}
function aDenyPatternIsPastWhatTheBoundaryReads(session, pattern) {
  return `oso-code: an unattended run is in flight, and a deploy-deny pattern of this repository (${pattern}) is past what the production boundary can read, so this command is denied rather than allowed on a pattern nothing checked. Rewrite that pattern in the POSIX ERE the boundary reads, or ${takeTheRunBack(session)} and run it from your own terminal.`;
}
function theRunPushesItsOwnBranchOnly(session) {
  return `oso-code: an unattended run is in flight, and it pushes its own oso-run/* branch and nothing else. Push that branch instead (git push origin oso-run/<name>), or take the run back (${osoStateRemedy(session, TAKE_THE_RUN_BACK)}) and push from your own terminal.`;
}
function denyProductionBoundary(boundary, message, detail) {
  return deniedUnderTheBoundary(boundary, { message, event: "prod-deploy-denied", detail });
}
function denyUnreadableDenyPattern(boundary, pattern) {
  return deniedUnderTheBoundary(boundary, {
    message: aDenyPatternIsPastWhatTheBoundaryReads(boundary.session, pattern),
    event: "deploy-deny-pattern-untranslatable",
    detail: pattern
  });
}
function deniedUnderTheBoundary(boundary, denial) {
  if (boundary.runMarker === "uncertain") {
    return deniedForUnusableState("proddeploy", boundary.stateFile, boundary.session);
  }
  if (boundary.runMarker === "orphaned") {
    const missing = deniedForMissingLiveAuto("proddeploy", boundary.stateFile, boundary.session, denial.detail);
    if (missing !== void 0) return missing;
  }
  return denied({ gate: "proddeploy", session: boundary.session, ...denial });
}
function lineNamesAGitConfigVariable(commandLine) {
  return lexShellCommands(commandLine).some(namesAGitConfigVariable);
}
function namesAGitConfigVariable(record) {
  if (record.kind === "commandWord") return record.assignments.some((word) => GIT_CONFIG_VARIABLE.test(word));
  return record.kind === "argument" && GIT_CONFIG_VARIABLE.test(record.word);
}
function judgeProductionLine(command, verdict, gitConfigIsSet) {
  if (runsAProductionDeploy(command)) return "production";
  if (verdict !== "production" && runsCodeFedByXargs(command)) return "unread";
  const verdictTakesAPush = verdict !== "production" && verdict !== "unread";
  if (verdictTakesAPush && pushesOffTheRunBranch(command, gitConfigIsSet)) return "push";
  if (verdict === "clear" && isResidueCall(command, PRODUCTION_BOUNDARY_SUBJECTS)) return "residue";
  return verdict;
}
function runsAProductionDeploy(command) {
  const deployCli = deployCommandName(command);
  if (deployCli === void 0) return false;
  if (isFedByXargs(command)) return true;
  if (deployCli === "vercel") return vercelTargetsProduction(command);
  if (deployCli === "netlify") return commandCarries(command, "deploy") && commandCarries(command, "--prod");
  return commandCarries(command, "deploy");
}
function deployCommandName(command) {
  for (const [index, token] of command.tokens.entries()) {
    const word = packageSpecName(token);
    if (DEPLOY_CLIS.has(word)) return word;
    if (index === 0 && !PACKAGE_RUNNERS.has(word)) return void 0;
  }
  return void 0;
}
function packageSpecName(token) {
  const word = basenameOf(token);
  const at = word.lastIndexOf("@");
  return at > 0 ? word.slice(0, at) : word;
}
function vercelTargetsProduction(command) {
  return command.tokens.some(
    (token, index) => token === "--prod" || token === "--target=production" || token === "--target" && command.tokens[index + 1] === "production"
  );
}
function commandCarries(command, word) {
  return command.tokens.includes(word);
}
function pushesOffTheRunBranch(command, gitConfigIsSet) {
  if (!isGitCall(command)) return false;
  const { verb, at: pushAt } = gitVerbAt(command);
  if (isFedByXargs(command)) return verb === "push" || verb === "";
  if (verb !== "push") return false;
  if (gitConfigIsSet) return true;
  if (command.tokens.slice(1, pushAt).some((option) => FOLLOW_TAGS_CONFIG.test(option))) return true;
  return !pushesOnlyRunBranchRefspecs(command.tokens.slice(pushAt + 1));
}
function pushesOnlyRunBranchRefspecs(pushArguments) {
  const positionals = [];
  let optionsEnded = false;
  for (let at = 0; at < pushArguments.length; at += 1) {
    const argument = pushArguments[at];
    if (optionsEnded || !argument.startsWith("-")) positionals.push(argument);
    else if (argument === "--") optionsEnded = true;
    else if (PUSH_OPTIONS_SENDING_MORE_THAN_ITS_REFSPECS.has(argument)) return false;
    else if (PUSH_OPTIONS_TAKING_A_VALUE.has(argument)) at += 1;
  }
  const refspecs = positionals.slice(1);
  return refspecs.length > 0 && refspecs.every(isRunBranchRefspec);
}
function isRunBranchRefspec(refspec) {
  return RUN_BRANCH_REF.test(refspec) || RUN_BRANCH_REFSPEC.test(refspec);
}
function productionBoundariesOf(here, session) {
  const runMarker = runMarkerOf(here, session);
  const own = runMarker === "unmarked" ? [] : [{ runMarker, stateFile: here, session }];
  const live = stateFilesOfSession(session).filter((stateFile) => stateFile !== here && runMarkerOf(stateFile, session) === "armed").map((stateFile) => ({ runMarker: "armed", stateFile, session }));
  return [...own, ...live];
}
function runMarkerOf(stateFile, session) {
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return liveAutoRunWithoutState(stateFile) === void 0 ? "unmarked" : "orphaned";
  if (state.kind === "unusable") return "uncertain";
  if (!readsAsStateRecords(state.content)) return "uncertain";
  if (stateValue(state.content, "session") !== session) return "unmarked";
  return stateValue(state.content, "auto") === "running" ? "armed" : "unmarked";
}
function readsAsStateRecords(content) {
  return content.split("\n").every((line) => STATE_RECORD_LINE.test(line));
}
function howThisRepositoryReadsTheCommand(patternsFile, command) {
  const content = readFileIfPresent(patternsFile, "skip");
  if (content === void 0) return { kind: "noPatternBites" };
  const readings = content.split("\n").filter((pattern) => pattern !== "").map((pattern) => ({ pattern, reading: ereReads(pattern, command) }));
  if (readings.some((one) => one.reading === "matched")) return { kind: "aPatternBites" };
  const unreadable = readings.find((one) => one.reading === "untranslatable");
  if (unreadable === void 0) return { kind: "noPatternBites" };
  return { kind: "aPatternIsUnreadable", pattern: unreadable.pattern };
}

// core/src/gates/reanchor.ts
var REANCHOR_GATE = {
  gate: "reanchor",
  errorSubject: "the re-anchor gate",
  judge: judgeReanchor
};
var OPENING_BY_SOURCE = /* @__PURE__ */ new Map([
  [
    "compact",
    "oso-code: this session was compacted while a run was in flight \u2014 the window that held the position is gone, the run is not. Re-read the position before the next action, from what outlives a compaction:"
  ],
  [
    "resume",
    "oso-code: this session was resumed while a run was in flight \u2014 the window that held the position is gone, the run is not. Re-read the position before the next action, from what outlives a session:"
  ],
  [
    "startup",
    "oso-code: this session opened while a run of this repository was in flight \u2014 nothing in the window holds its position, the run does. Re-read the position before the next action, from what outlives a session:"
  ]
]);
function judgeReanchor({ envelope }) {
  const sessionId = hookSessionId(envelope);
  const restored = sessionId === "" ? [] : restoreParkedStates(sessionId);
  const events = restored.map((stateFile) => ({ event: "state-restored-on-resume", session: sessionId, command: stateFile }));
  const opening = OPENING_BY_SOURCE.get(envelope.source);
  if (opening === void 0 || sessionId === "" || !isDirectory(envelope.cwd)) return { ...ALLOWED, events };
  const stateFiles = stateFilesSeenFrom(envelope.cwd, sessionId);
  const joined = contextsJoined(stateFiles.map((stateFile) => reanchoredOn({ envelope, sessionId, opening, stateFile })));
  return { ...joined, events: [...events, ...joined.events] };
}
function reanchoredOn(reanchoring) {
  const held = heldChangesLineOn(reanchoring);
  const outcome = positionOutcomeOn(reanchoring);
  return held === void 0 ? outcome : contextsJoined([contextOutcome([held]), outcome]);
}
function heldChangesLineOn({ envelope, sessionId, stateFile }) {
  if (envelope.source !== "resume") return void 0;
  const content = readFileIfPresent(stateFile, "skip");
  if (content === void 0 || stateValue(content, "session") !== sessionId) return void 0;
  const held = holdIfChangedSinceCheckpoint(stateFile, sessionId, stateValue(content, "repo_path") || envelope.cwd);
  if (held === void 0) return void 0;
  return HELD_CHANGES_NOTICE;
}
function positionOutcomeOn({ envelope, sessionId, opening, stateFile }) {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === void 0) return judgeMissingState(sessionId, stateFile);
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
function judgeMissingState(sessionId, stateFile) {
  const run2 = liveAutoRunWithoutState(stateFile);
  if (run2 === void 0) return ALLOWED;
  const lines = [
    `${liveRunStateGone("production deploys and commits are denied until it is re-armed")} Re-arm it before anything else: ${liveRunRearmRemedy(sessionId, run2)}.`,
    ...positionLines(journalFileOf(stateFile)),
    ...closingLines(run2.auto === RUN_ARMED)
  ];
  const context = { kind: "context", additionalContext: lines.join("\n") };
  return { verdict: context, events: [{ event: "state-missing-live-auto", session: sessionId }] };
}
function contextsJoined(outcomes) {
  const contexts = outcomes.flatMap(({ verdict }) => verdict.kind === "context" ? [verdict.additionalContext] : []);
  const events = outcomes.flatMap((outcome) => outcome.events);
  if (contexts.length === 0) return { ...ALLOWED, events };
  return { verdict: { kind: "context", additionalContext: contexts.join("\n") }, events };
}
function foreignRunRoutes(content, sessionId) {
  const change = stateValue(content, "auto_change");
  const owner = stateValue(content, "session");
  return [
    `oso-code: an unattended run of this repository is still live (auto=${stateValue(content, "auto")}${change === "" ? "" : `, change ${change}`}), owned by session ${owner}, not by this one. Two routes:`,
    `- resume it: \`oso-state --session ${sessionId} resume\` takes the state over for this session, then re-read the position as below and continue the run. It is refused while the owner never ended; add --owner-gone only after the operator confirms that session no longer runs.`,
    `- end it: \`oso-state --session ${sessionId} resume\` (same rule), then \`oso-state --session ${sessionId} set auto=done\` and \`oso-state --session ${sessionId} close\`.`,
    "Re-read the position before the next action, from what outlives a session:"
  ];
}
function contextOutcome(lines) {
  return { verdict: { kind: "context", additionalContext: lines.join("\n") }, events: [] };
}
function sliceIsArmed(content) {
  if (stateValue(content, "mode") !== "plan") return false;
  const activeSlice = stateValue(content, "active_slice");
  return activeSlice !== "" && activeSlice !== "none";
}
function positionLines(journalFile) {
  const lines = [
    "- the change position: mem_search oso/index, then mem_get_observation on the row it returns, and read its NEXT: line.",
    "- the arming: the Arming milestone in the run journal names the slice, the plan topic and the decision IDs; the active plan slice is in the oso/<change>/plan topic, read with mem_search and mem_get_observation.",
    "- the run flags: oso-state show (mode, active_slice, verify_green, auto)."
  ];
  if (journalFile !== "") {
    lines.push(`- the milestones already landed: the run journal at ${journalFile}.`);
  }
  lines.push(
    "- the applier reports not yet read: oso-state report, whose pending launches row lists each launch with no applier-done. Read each such report, then record it with oso-state applier-done <slice> <child> <done|blocked|empty>.",
    "- the work in progress: git diff <SLICE START>, SLICE START being the ref the arming names.",
    "- the rules: do not re-run a red check to rediscover it; it was journaled when it first went red. A lost applier report is re-requested from that child, and a re-request is not a launch. A file read before the compaction does not count as read."
  );
  return lines;
}
function closingLines(unattendedRun) {
  const lines = ["Every milestone from here on is still appended with oso-state journal."];
  if (unattendedRun) {
    lines.push(
      "This run is unattended and still in flight: continue it now rather than waiting, and park it per the rules of its own flow if a decision needs the operator."
    );
  }
  return lines;
}

// core/src/gates/stale.ts
import path16 from "node:path";
var ROADMAP_DISARMED_SENTINEL = "none";
var ROADMAP_PLACEHOLDER = "{roadmap}";
var STALE_GATE = {
  gate: "stale",
  errorSubject: "the stale-state gate",
  judge: judgeStale
};
function judgeStale({ envelope }) {
  if (!isDirectory(stateRootDirectory())) return ALLOWED;
  const stateFiles = stateFilesSeenFrom(envelope.cwd, hookSessionId(envelope));
  const advisories = stateFiles.flatMap((stateFile) => advisoriesFor(envelope, stateFile));
  stateFiles.forEach(removeLegacyWaitMarks);
  if (advisories.length === 0) return ALLOWED;
  return { verdict: { kind: "context", additionalContext: advisories.join(" ") }, events: [] };
}
function advisoriesFor(envelope, stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "absent") return [];
  const content = read.kind === "ok" ? read.content : void 0;
  return staleStateAdvisory(envelope.caller, stateFile, content, hookSessionId(envelope));
}
function staleStateAdvisory(caller, stateFile, content, sessionId) {
  if (content === void 0) return [staleStateContext(caller, stateFile, "", sessionId)];
  if (stateValue(content, "session") === sessionId) return [];
  if (!holdsMode(content) && stateValue(content, "auto") !== RUN_ARMED) return [];
  return [staleStateContext(caller, stateFile, content, sessionId)];
}
function staleStateContext(caller, stateFile, content, sessionId) {
  const skillPrefix = skillPrefixFor(caller.host);
  const stateBin = quoted(stateBinPath(caller));
  const clearCommand = `${stateBin} --session ${quoted(sessionId)} clear --force`;
  const adoptCommand = `${stateBin} --session ${quoted(sessionId)} adopt`;
  const leftByAnother = `oso-code: this repository's own runtime state (${path16.basename(stateFile)}) was left by another session, and its flags arm this session's gates too`;
  const mode = stateValue(content, "mode");
  if (RETIRED_MODES.has(mode)) {
    return `${leftByAnother} \u2014 it was armed by the retired ${mode} mode, which nothing resumes any more, so ${clearCommand} drops it.`;
  }
  const roadmapValue = stateValue(content, "roadmap");
  const roadmapInFlight = roadmapValue === ROADMAP_DISARMED_SENTINEL ? "" : roadmapValue;
  if (roadmapInFlight === "") {
    return `${leftByAnother} \u2014 if the user is resuming an oso-code plan change, run ${skillPrefix}plan {change} so step 0 restores the position and re-arms the runtime state; if the other session ended, ${adoptCommand} takes the plan over, and only the operator's word that it is gone allows ${adoptCommand} --owner-gone; otherwise work in a separate worktree.`;
  }
  const routeSlug = CHANGE_SLUG_PATTERN.test(roadmapInFlight) ? roadmapInFlight : ROADMAP_PLACEHOLDER;
  const disarmCommand = `${stateBin} --session ${quoted(sessionId)} set roadmap=none`;
  return `${leftByAnother}, and it names a roadmap in flight \u2014 if the user is resuming that roadmap, run ${skillPrefix}roadmap ${routeSlug} so its chain re-reads its own record and arms the child that record leaves un-run; if that roadmap's session ended, ${adoptCommand} takes it over and ${disarmCommand} then drops the claim it makes on this repository; otherwise work in a separate worktree.`;
}
var SKILL_PREFIXES = { claude: "/oso-code:", opencode: "/oso-" };
function skillPrefixFor(host) {
  return SKILL_PREFIXES[host];
}
function stateBinPath(caller) {
  if (caller.stateBin !== "") return caller.stateBin;
  return path16.join(pluginRootDirectory(), "bin", "oso-state");
}
function quoted(value) {
  return `"${value}"`;
}

// core/src/gates/statebin.ts
import { appendFileSync as appendFileSync4 } from "node:fs";
import path17 from "node:path";
var STATEBIN_GATE = {
  gate: "statebin",
  errorSubject: "the state-bin gate",
  judge: judgeStatebin
};
function judgeStatebin(_request) {
  const envFile = process.env["CLAUDE_ENV_FILE"];
  if (envFile === void 0 || envFile === "") return NO_VERDICT;
  const stateBin = path17.join(pluginRootDirectory(), "bin", "oso-state");
  appendFileSync4(envFile, `export OSO_STATE_BIN=${stateBin}
`);
  return NO_VERDICT;
}

// core/src/gates/teardown.ts
import { existsSync as existsSync7, readdirSync as readdirSync2, renameSync as renameSync3, rmSync as rmSync6, statSync as statSync4 } from "node:fs";
import path18 from "node:path";
var ABANDONED_STATE_DAYS = 7;
var EVENTS_LOG_RETENTION_DAYS = 30;
var SECONDS_PER_DAY = 86400;
var TEARDOWN_GATE = {
  gate: "teardown",
  errorSubject: "the session-teardown gate",
  judge: judgeTeardown
};
function judgeTeardown({ envelope }) {
  const sessionId = hookSessionId(envelope);
  const ownStates = statesArmedBy(sessionId);
  stateFilesSeenFrom(envelope.cwd, sessionId).forEach(removeLegacyWaitMarks);
  const liveStates = ownStates.filter(holdsLiveAuto);
  const retained = liveStates.length > 0 ? ownStates : [];
  if (liveStates.length > 0) {
    for (const stateFile of liveStates) keepLiveRun(sessionId, stateFile);
  } else {
    dropInFlightRegistriesOf(sessionId);
    for (const stateFile of ownStates) parkOwnState(sessionId, stateFile);
  }
  clearOrphanedPendingOf(sanitizeSession(envelope.sessionId), retained);
  clearRoadmapInFlightOf(sessionId, retained);
  rotateAgedEventsLog();
  pruneAbandonedState(sessionId, ownStates);
  return NO_VERDICT;
}
function statesArmedBy(sessionId) {
  if (sessionId === "") return [];
  return stateFilesSorted().filter((stateFile) => stateValueOf(stateFile, "session") === sessionId);
}
function holdsLiveAuto(stateFile) {
  const read = readStateFile(stateFile);
  return read.kind === "ok" && isLiveAuto(read.content);
}
function keepLiveRun(sessionId, stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "ok") {
    writeStatePairs(stateFile, ["owner_ended=true"], sessionId);
    syncLiveAutoMarker(stateFile, read.content);
  }
  rmSync6(`${stateFile}.lock`, { recursive: true, force: true });
  logEvent({ event: "teardown-kept-live-auto", session: sessionId, command: stateFile });
}
function dropInFlightRegistriesOf(sessionId) {
  if (sessionId === "") return;
  for (const repository of entriesOfDirectory(runsRootDirectory())) {
    rmSync6(sessionRunDirectoryOf(repository, sessionId), { recursive: true, force: true });
  }
}
function parkOwnState(sessionId, stateFile) {
  parkState(stateFile, sessionId);
  rmSync6(`${stateFile}.lock`, { recursive: true, force: true });
  logEvent({ event: "teardown-parked-state", session: sessionId, command: stateFile });
}
function dropStateFile(stateFile) {
  rmSync6(stateFile, { force: true });
  rmSync6(`${stateFile}.lock`, { recursive: true, force: true });
}
function clearOrphanedPendingOf(realSessionId, retained) {
  if (realSessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (retained.includes(stateFile)) continue;
    if (stateValueOf(stateFile, "plan_approval_session") !== realSessionId) continue;
    if (stateValueOf(stateFile, "plan_approval") !== "pending") continue;
    if (holdsLiveAuto(stateFile)) continue;
    dropStateFile(stateFile);
  }
}
function clearRoadmapInFlightOf(sessionId, retained) {
  if (sessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (retained.includes(stateFile)) continue;
    if (stateValueOf(stateFile, "session") !== sessionId) continue;
    const roadmap = stateValueOf(stateFile, "roadmap");
    if (roadmap === "" || roadmap === "none") continue;
    if (holdsLiveAuto(stateFile)) continue;
    dropStateFile(stateFile);
  }
}
function rotateAgedEventsLog() {
  const eventsLog = path18.join(stateRootDirectory(), "events.jsonl");
  if (!olderThanDays(eventsLog, EVENTS_LOG_RETENTION_DAYS)) return;
  renameSync3(eventsLog, `${eventsLog}.1`);
}
function pruneAbandonedState(sessionId, ownStates) {
  if (sessionId === "") return;
  const parkedRoot = parkedRootDirectory();
  for (const session of entriesOfDirectory(parkedRoot)) {
    const parked = path18.join(parkedRoot, session);
    if (!olderThanDays(parked, ABANDONED_STATE_DAYS)) continue;
    for (const name of entriesOfDirectory(parked)) {
      if (!holdsApprovedPlan(path18.join(parked, name))) rmSync6(path18.join(parked, name), { force: true });
    }
    if (entriesOfDirectory(parked).length === 0) rmSync6(parked, { recursive: true, force: true });
  }
  for (const stateFile of stateFilesSorted()) {
    if (ownStates.includes(stateFile)) continue;
    if (existsSync7(`${stateFile}.lock`)) continue;
    if (!olderThanDays(stateFile, ABANDONED_STATE_DAYS)) continue;
    if (holdsApprovedPlan(stateFile)) continue;
    rmSync6(stateFile, { force: true });
    clearLiveAutoMarker(stateFile);
  }
}
function holdsApprovedPlan(stateFile) {
  return stateValueOf(stateFile, "mode") === "plan" && stateValueOf(stateFile, "plan_approval") === "approved";
}
function olderThanDays(target, days) {
  const age = secondsSinceModified(target);
  return age !== void 0 && age >= days * SECONDS_PER_DAY;
}
function stateValueOf(stateFile, key) {
  const read = readStateFile(stateFile);
  return read.kind === "ok" ? stateValue(read.content, key) : "";
}
function stateFilesSorted() {
  return directoryEntries(stateRootDirectory()).filter((name) => name.endsWith(".state")).sort().map((name) => path18.join(stateRootDirectory(), name)).filter((target) => isFile(target));
}
function directoryEntries(directory) {
  try {
    return readdirSync2(directory);
  } catch {
    return [];
  }
}
function isFile(target) {
  const stats = statSync4(target, { throwIfNoEntry: false });
  return stats !== void 0 && stats.isFile();
}

// core/src/gates/unknown.ts
import path21 from "node:path";

// core/src/install/opencode.ts
import path19 from "node:path";

// core/src/install/backup.ts
var DISK_BLOCK_SIZE_BYTES = 512;
var BYTES_PER_KIB = 1024;
var DISK_BLOCKS_PER_KIB = BYTES_PER_KIB / DISK_BLOCK_SIZE_BYTES;

// core/src/install/json.ts
import { readFileSync as readFileSync3 } from "node:fs";
var JsonParseError = class extends Error {
  file;
  constructor(file, cause) {
    super(`cannot parse JSON at ${file}`, { cause });
    this.name = "JsonParseError";
    this.file = file;
  }
};
function readJsonFile(file) {
  if (!isReadableRegularFile(file)) return void 0;
  try {
    return JSON.parse(readFileSync3(file, "utf8"));
  } catch (cause) {
    throw new JsonParseError(file, cause);
  }
}

// core/src/install/opencode-config.ts
var EDIT_RULES_THE_HOST_RESOLVES_BY_LAST_MATCH = [
  { pattern: "*", verdict: "allow" },
  { pattern: ".config/opencode/**", verdict: "deny" },
  { pattern: "**/.config/opencode/**", verdict: "deny" },
  { pattern: ".opencode/**", verdict: "deny" },
  { pattern: "**/.opencode/**", verdict: "deny" },
  { pattern: ".git/**", verdict: "deny" },
  { pattern: "**/.git/**", verdict: "deny" },
  { pattern: ".local/state/oso-code/**", verdict: "deny" },
  { pattern: "**/.local/state/oso-code/**", verdict: "deny" }
];
var EDIT_CONTROL_BOUNDING_A_REACH = `edit denied on ${EDIT_RULES_THE_HOST_RESOLVES_BY_LAST_MATCH.filter(
  (rule) => rule.verdict === "deny"
).map((rule) => rule.pattern).join(" ")}`;
var PATH_SEPARATOR = "/";
var SURFACE_AT_ANY_DEPTH_PREFIX = "**/";
var APPLIER_TIER_AGENTS = Object.entries(APPLIER_AGENT_BY_TIER);
var OPENCODE_AGENTS_PER_PROFILE_ROLE = {
  applier: APPLIER_TIER_AGENTS.map(([, agent]) => agent),
  judges: ["oso-debt-sweep", "oso-doubt-pass", "oso-security-reviewer"],
  explorer: [EXPLORER_AGENT]
};
var OPENCODE_AGENTS_THE_PROFILE_DRIVES = Object.values(OPENCODE_AGENTS_PER_PROFILE_ROLE).flat();
var SURFACES_THE_EDIT_CONTROL_DENIES = [
  ...new Set(
    EDIT_RULES_THE_HOST_RESOLVES_BY_LAST_MATCH.filter((rule) => rule.verdict === "deny").map(
      (rule) => literalHeadOf(withoutAnyDepthPrefix(rule.pattern))
    )
  )
];
function withoutAnyDepthPrefix(named2) {
  return named2.startsWith(SURFACE_AT_ANY_DEPTH_PREFIX) ? named2.slice(SURFACE_AT_ANY_DEPTH_PREFIX.length) : named2;
}
function literalHeadOf(pattern) {
  const wildcard = pattern.indexOf("*");
  const head = wildcard === -1 ? pattern : pattern.slice(0, wildcard);
  return head.endsWith(PATH_SEPARATOR) ? head.slice(0, -PATH_SEPARATOR.length) : head;
}

// core/src/install/opencode.ts
function opencodePathsFor(homeDirectory2, environment) {
  const configHome = path19.join(environment["XDG_CONFIG_HOME"] ?? path19.join(homeDirectory2, ".config"), "opencode");
  const stateRoot = path19.join(homeDirectory2, ".local", "state", "oso-code");
  return {
    homeDirectory: homeDirectory2,
    configHome,
    configFile: path19.join(configHome, "opencode.json"),
    globalFile: path19.join(configHome, "AGENTS.md"),
    stateRoot,
    backupsRoot: stateRoot
  };
}

// core/src/install/opencode-install-layout.ts
import path20 from "node:path";
function openCodeInstallTargets(paths) {
  return {
    skills: path20.join(paths.configHome, "skill"),
    agents: path20.join(paths.configHome, "agent"),
    commands: path20.join(paths.configHome, "command"),
    plugin: path20.join(paths.configHome, "plugin"),
    hooks: path20.join(paths.configHome, "hooks"),
    gitHooks: path20.join(paths.configHome, "git-hooks"),
    stateBin: path20.join(paths.configHome, "bin"),
    dist: path20.join(paths.configHome, "dist"),
    engramPlugin: path20.join(paths.configHome, "plugins", "engram.ts"),
    impeccableMount: path20.join(paths.homeDirectory, ".agents", "skills", "impeccable"),
    impeccableOptOut: path20.join(paths.stateRoot, "impeccable-opt-out"),
    ownerRegistry: path20.join(paths.stateRoot, "opencode-install-registry"),
    restoreExercisedMarker: path20.join(paths.stateRoot, ".install-restore-verified-opencode"),
    planArtifactRoot: path20.join(paths.stateRoot, "plans"),
    installRecord: path20.join(paths.configHome, "oso-code-install.json")
  };
}
function isOpenCodeInstallRecord(parsed) {
  const candidate = parsed;
  if (typeof candidate?.version !== "string" || !Array.isArray(candidate.manifest)) return false;
  return candidate.manifest.every((row) => typeof row?.digest === "string" && typeof row.file === "string");
}

// core/src/gates/unknown.ts
var TOOL_NAME = /^[A-Za-z0-9_:.-]+$/;
var UNKNOWN_TOOL_GATE = {
  gate: "unknown",
  errorSubject: "the unknown-tool gate",
  judge: judgeUnknownTool
};
function judgeUnknownTool({ envelope, argv }) {
  const configured = readAllowlist(argv);
  if (configured.kind === "misconfigured") return configurationError(configured.cause);
  return strictestOverSessionStates("unknown", envelope, (state) => judgeToolUnder(envelope, configured.allowlist, state));
}
function judgeToolUnder(envelope, allowlist, state) {
  if (state.kind === "settled") return state.outcome;
  const { session, content } = state;
  const toolName = envelope.toolName;
  if (RELEASE_SHAPED_TOOL.test(toolName)) return deniedAsRelease(toolName, session);
  const harnessTarget = harnessTreeTargetOf(envelope);
  if (harnessTarget !== void 0) return deniedAsHarnessWrite(toolName, harnessTarget, session);
  if (!planAwaitsItsSlice(content, session)) return ALLOWED;
  if (TOOL_NAME.test(toolName) && allowlistCarries(allowlist, toolName)) return ALLOWED;
  return deniedUntilASliceIsArmed(toolName, session);
}
var RELEASE_SHAPED_TOOL = /(deploy|publish|release)/i;
function deniedAsRelease(toolName, session) {
  return denied({
    gate: "unknown",
    message: `oso-code: tool '${toolName}' is shaped like a deploy, publish or release, and this repository carries oso-code run state, so no agent may run it. Run it from your own terminal instead.`,
    event: "release-tool-denied",
    session,
    detail: toolName
  });
}
function deniedAsHarnessWrite(toolName, target, session) {
  return denied({
    gate: "unknown",
    message: `oso-code: '${toolName}' would write ${target}, inside the installed oso-code harness tree, which no agent may change. Change the repository's own copy and reinstall instead.`,
    event: "harness-write-denied",
    session,
    detail: target
  });
}
function deniedUntilASliceIsArmed(toolName, session) {
  return denied({
    gate: "unknown",
    message: `oso-code: plan mode is active but no slice is active, and tool '${toolName === "" ? "<missing>" : toolName}' is not one of the harness's known tools. Before a slice is armed the known tools pass and an unknown tool is refused, as an edit would be. Activate it first (${sliceArmingRemedy(session)}), then retry the call.`,
    event: "unknown-tool-denied",
    session,
    detail: toolName
  });
}
function harnessTreeTargetOf(envelope) {
  const targets = writeTargetsOf(envelope).map((target) => path21.resolve(envelope.cwd, target));
  if (targets.length === 0) return void 0;
  const harnessTree = installedHarnessTree();
  return targets.find((target) => harnessTree.some((directory) => liesWithin(directory, target)));
}
function installedHarnessTree() {
  const paths = opencodePathsFor(homeDirectoryFrom(process.platform, process.env), process.env);
  const targets = openCodeInstallTargets(paths);
  return [targets.skills, targets.agents, targets.commands, targets.plugin, targets.hooks, paths.stateRoot];
}
function liesWithin(directory, target) {
  const relative = path21.relative(directory, target);
  const escapes = relative === ".." || relative.startsWith(`..${path21.sep}`) || path21.isAbsolute(relative);
  return !escapes;
}
function readAllowlist(argv) {
  if (argv[0] !== "--allow" || argv.length !== 2) {
    return { kind: "misconfigured", cause: "missing allowlist" };
  }
  const allowlist = argv[1];
  if (allowlist === "") return { kind: "misconfigured", cause: "empty allowlist" };
  if (!allowlist.split("|").every((tool) => TOOL_NAME.test(tool))) {
    return { kind: "misconfigured", cause: "invalid allowlist" };
  }
  return { kind: "usable", allowlist };
}
function configurationError(cause) {
  return {
    verdict: { kind: "gateError", subject: `the unknown-tool gate configuration (${cause})` },
    events: []
  };
}
function allowlistCarries(allowlist, toolName) {
  return `|${allowlist}|`.includes(`|${toolName}|`);
}

// core/src/gates/version.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import path25 from "node:path";

// core/src/install/opencode-host.ts
import { spawnSync as spawnSync3 } from "node:child_process";
import { mkdtempSync as mkdtempSync2, rmSync as rmSync7 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import path23 from "node:path";

// core/src/install/verify-claude.ts
import path22 from "node:path";
function compareVersionsAscending(a, b) {
  const segmentsOf = (value) => value.split(/(\d+)/).filter((segment) => segment !== "");
  const left = segmentsOf(a);
  const right = segmentsOf(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftSegment = left[index] ?? "";
    const rightSegment = right[index] ?? "";
    const bothNumeric = /^\d+$/.test(leftSegment) && /^\d+$/.test(rightSegment);
    const compared = bothNumeric ? Number(leftSegment) - Number(rightSegment) : leftSegment.localeCompare(rightSegment);
    if (compared !== 0) return compared;
  }
  return 0;
}
function collapsedNewlines(text) {
  return text.replace(/\n+$/, "").replace(/\n/g, " ");
}
function firstExecutableOnPath(environment, binaryName) {
  const entries = (environment["PATH"] ?? "").split(path22.delimiter).filter((entry) => entry !== "");
  for (const entry of entries) {
    const candidate = path22.join(entry, binaryName);
    if (isExecutableRegularFile(candidate)) return candidate;
  }
  return void 0;
}
var POSIX_KERNEL_EXECUTABLE_MAGICS = ["\x7FELF", "#!", "\xCF\xFA\xED\xFE", "\xCE\xFA\xED\xFE", "\xCA\xFE\xBA\xBE"];
var WIN32_KERNEL_EXECUTABLE_MAGICS = ["MZ"];
var WIDEST_EXECUTABLE_MAGIC_BYTES = Math.max(
  ...[...POSIX_KERNEL_EXECUTABLE_MAGICS, ...WIN32_KERNEL_EXECUTABLE_MAGICS].map((magic) => magic.length)
);

// core/src/install/version-line.ts
function versionLineReadingOf(rawOutput, versionLine) {
  const lines = rawOutput.split("\n").filter((line) => line.trim() !== "");
  const matchingLines = lines.filter((line) => versionLine.test(line));
  if (matchingLines.length === 0) return { kind: "unmatched", raw: rawOutput };
  if (matchingLines.length > 1) return { kind: "ambiguous", matches: matchingLines };
  const matchedLine = matchingLines[0] ?? "";
  const captured = versionLine.exec(matchedLine)?.[1];
  return { kind: "matched", version: captured ?? matchedLine, discarded: lines.filter((line) => line !== matchedLine) };
}
function versionOutcomeOf(reading, versionLineShape) {
  if (reading.kind === "matched") {
    return { version: reading.version, note: reading.discarded.length === 0 ? void 0 : extraLinesNote(reading.discarded) };
  }
  if (reading.kind === "unmatched") return { version: void 0, note: unmatchedNote(versionLineShape, reading.raw) };
  return { version: void 0, note: ambiguousNote(versionLineShape, reading.matches) };
}
function extraLinesNote(discarded) {
  const first = discarded[0] ?? "";
  const plural = discarded.length === 1 ? "line" : "lines";
  return `the probe printed ${discarded.length} extra ${plural} beyond the version; first: ${collapsedNewlines(first)}`;
}
function unmatchedNote(versionLineShape, raw) {
  return `the probe printed no line shaped like ${versionLineShape}; raw output: ${collapsedNewlines(raw)}`;
}
function ambiguousNote(versionLineShape, matches) {
  return `the probe printed ${matches.length} lines shaped like ${versionLineShape} (ambiguous): ${collapsedNewlines(matches.join("\n"))}`;
}

// core/src/install/opencode-host.ts
var OPENCODE_BINARY_NAME = "opencode";
var OPENCODE_VERSION_LINE_SHAPE = "a bare dotted version or `opencode v` and a dotted version";
var PROBE_HOME_PREFIX = "oso-opencode-probe.";
var PROBE_TIMEOUT_MILLISECONDS = 1e4;
var ANSI_SELECT_GRAPHIC_RENDITION = /\u001b\[[0-9;]*m/g;
var POSIX_SPACE_CLASS = /[ \t\n\v\f\r]/g;
var OPENCODE_VERSION_LINE = /^(?:opencodev)?(\d+(?:\.\d+)*)$/;
function openCodeHostProbes(environment) {
  const binaryPath = firstExecutableOnPath(environment, OPENCODE_BINARY_NAME);
  if (binaryPath === void 0) return { version: void 0 };
  const outcome = versionOutcomeOf(probedVersion(environment, binaryPath), OPENCODE_VERSION_LINE_SHAPE);
  return outcome.note === void 0 ? { version: outcome.version } : { version: outcome.version, versionNote: outcome.note };
}
function versionFieldOf(probeOutput) {
  const strippedPerLine = probeOutput.replace(ANSI_SELECT_GRAPHIC_RENDITION, "").split("\n").map((line) => line.replace(POSIX_SPACE_CLASS, "")).join("\n");
  return versionLineReadingOf(strippedPerLine, OPENCODE_VERSION_LINE);
}
function probedVersion(environment, binaryPath) {
  const probeHome = mkdtempSync2(path23.join(environment["TMPDIR"] ?? tmpdir2(), PROBE_HOME_PREFIX));
  try {
    const run2 = spawnSync3(binaryPath, ["--version"], {
      env: probeEnvironment(environment, probeHome),
      encoding: "utf8",
      timeout: PROBE_TIMEOUT_MILLISECONDS
    });
    return versionFieldOf(`${run2.stdout ?? ""}${run2.stderr ?? ""}`);
  } finally {
    rmSync7(probeHome, { recursive: true, force: true });
  }
}
function probeEnvironment(environment, probeHome) {
  return {
    ...environment,
    HOME: probeHome,
    USERPROFILE: probeHome,
    TMPDIR: probeHome,
    XDG_CONFIG_HOME: path23.join(probeHome, ".config"),
    XDG_STATE_HOME: path23.join(probeHome, ".local", "state"),
    XDG_CACHE_HOME: path23.join(probeHome, ".cache"),
    XDG_DATA_HOME: path23.join(probeHome, ".local", "share")
  };
}

// core/src/install/opencode-trust.ts
import path24 from "node:path";

// core/src/install/trust.ts
import { readFileSync as readFileSync4 } from "node:fs";
var SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
var RAW_INSTALLED_BYTES = (_relative, target) => readFileSync4(target);
function trustRowDivergences(rows, resolveTarget, bytesOf = RAW_INSTALLED_BYTES) {
  return rows.flatMap((row) => divergenceOf(row, resolveTarget, bytesOf));
}
function divergenceOf(row, resolveTarget, bytesOf) {
  if (!SHA256_HEX_PATTERN.test(row.digest)) return [{ file: row.file, state: { kind: "malformed-published-hash" } }];
  const target = resolveTarget(row.file);
  if (target === void 0) return [{ file: row.file, state: { kind: "outside-the-trust-set" } }];
  if (!isReadableRegularFile(target)) return [{ file: row.file, state: { kind: "missing" } }];
  const actual = sha256Hex(bytesOf(row.file, target));
  return actual === row.digest ? [] : [{ file: row.file, state: { kind: "mismatch", actual } }];
}

// core/src/install/opencode-trust.ts
var INSTALLED_TREE_MAP = [
  { published: "opencode/dist/oso-code.js", installed: "plugin/oso-code.js" },
  { published: "plugin/dist/", installed: "dist/" },
  { published: "plugin/git-hooks/", installed: "git-hooks/" },
  { published: "plugin/bin/", installed: "bin/" }
];
function openCodeTrustTargetUnder(rootKind, root, published) {
  if (rootKind === "source") return path24.join(root, ...published.split("/"));
  const mapped = INSTALLED_TREE_MAP.find((row) => row.published === published || row.published.endsWith("/") && published.startsWith(row.published));
  if (mapped === void 0) return void 0;
  const relative = mapped.published.endsWith("/") ? `${mapped.installed}${published.slice(mapped.published.length)}` : mapped.installed;
  return path24.join(root, ...relative.split("/"));
}

// core/src/install/pins.ts
var SUPPORTED_OPENCODE_VERSION = "2.2.6";
var DOTTED_NUMERIC_VERSION = /^\d+(\.\d+)*$/;
function meetsVersionFloor(found, floor) {
  if (found === void 0 || !DOTTED_NUMERIC_VERSION.test(found)) return false;
  return compareVersionsAscending(found, floor) >= 0;
}

// core/src/gates/opencode-drift.ts
var REINSTALL = "reinstall with `oso install --host opencode --yes` from the oso-code checkout";
var INTACT = { kind: "intact" };
function judgeOpenCodeDrift(envelope) {
  const paths = opencodePathsFor(homeDirectoryFrom(process.platform, process.env), process.env);
  const reading = installRecordReading(openCodeInstallTargets(paths).installRecord);
  const checks = reading.kind === "unread" ? [unchecked("opencode-install-record-unread", reading.cause)] : [versionDrift(reading.record), trustedFileDrift(reading.record, paths.configHome), cliDrift()];
  return outcomeOf(checks, envelope.sessionId);
}
function installRecordReading(installRecord) {
  let parsed;
  try {
    parsed = readJsonFile(installRecord);
  } catch (error) {
    return { kind: "unread", cause: messageOf(error) };
  }
  if (parsed === void 0) return { kind: "unread", cause: `no install record at ${installRecord}` };
  if (!isOpenCodeInstallRecord(parsed)) return { kind: "unread", cause: `the install record at ${installRecord} holds no version and manifest rows` };
  return { kind: "read", record: parsed };
}
function versionDrift(record) {
  const running = process.env.OSO_HARNESS_BUILD_VERSION;
  if (running === void 0 || running === "") return unchecked("opencode-build-version-unknown", "this plugin build embeds no harness version");
  if (running === record.version) return INTACT;
  return drifted(
    `oso-code: the installed OpenCode harness is version ${record.version} but the running plugin build is ${running} \u2014 tell the user once: ${REINSTALL}.`
  );
}
function trustedFileDrift(record, configHome) {
  const divergent = trustRowDivergences(record.manifest, (published) => openCodeTrustTargetUnder("installed", configHome, published));
  if (divergent.length === 0) return INTACT;
  return drifted(
    `oso-code: installed trusted file(s) no longer match the manifest they were installed from: ${divergent.map((divergence) => divergence.file).join(", ")} \u2014 tell the user once: run \`oso verify --host opencode\`, then ${REINSTALL}.`
  );
}
function cliDrift() {
  const probed = openCodeHostProbes(process.env);
  if (probed.version === void 0) return unchecked("opencode-cli-unprobed", probed.versionNote ?? "no opencode on PATH");
  if (meetsVersionFloor(probed.version, SUPPORTED_OPENCODE_VERSION)) return INTACT;
  return drifted(
    `oso-code: this session runs OpenCode ${probed.version}, older than the supported ${SUPPORTED_OPENCODE_VERSION} \u2014 tell the user once: upgrade opencode to ${SUPPORTED_OPENCODE_VERSION} or newer.`
  );
}
function outcomeOf(checks, session) {
  const advice = checks.flatMap((check) => check.kind === "drifted" ? [check.advice] : []);
  const events = checks.flatMap((check) => check.kind === "unchecked" ? [{ event: check.event, session, command: check.cause }] : []);
  if (advice.length === 0) return { verdict: { kind: "allow" }, events };
  return { verdict: { kind: "context", additionalContext: advice.join(" ") }, events };
}
function drifted(advice) {
  return { kind: "drifted", advice };
}
function unchecked(event, cause) {
  return { kind: "unchecked", event, cause };
}

// core/src/gates/version.ts
var RELEASE_VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;
var GITHUB_URL_PREFIX = "https://github.com/";
var FETCH_CONNECT_SECONDS = 2;
var FETCH_TOTAL_SECONDS = 4;
var PUBLISHED_RELEASE_MAX_AGE_SECONDS = 86400;
var TAG_LINE_PATTERN = /refs\/tags\/v([0-9]+\.[0-9]+\.[0-9]+)$/;
var UPDATE_COMMANDS = "claude plugin marketplace update oso-code && claude plugin update oso-code@oso-code";
var VERSION_GATE = {
  gate: "version",
  errorSubject: "the stale-version gate",
  judge: judgeVersion
};
function judgeVersion({ envelope }) {
  if (envelope.source === "compact") return ALLOWED;
  if (envelope.caller.host === "opencode") return judgeOpenCodeDrift(envelope);
  const manifest = readFileOrEmpty(pluginManifestFile());
  const installedVersion = jsonField(manifest, "version");
  if (!RELEASE_VERSION_PATTERN.test(installedVersion)) return ALLOWED;
  const repositorySlug = repositorySlugOf(jsonField(manifest, "repository"));
  if (repositorySlug === void 0) return ALLOWED;
  if (!marketplaceServesRepository(repositorySlug)) return ALLOWED;
  const publishedVersion = publishedReleaseVersion(repositorySlug);
  if (!RELEASE_VERSION_PATTERN.test(publishedVersion)) return ALLOWED;
  if (releaseSortKey(publishedVersion) <= releaseSortKey(installedVersion)) return ALLOWED;
  const context = `oso-code: this session runs plugin version ${installedVersion} and the newest published release is ${publishedVersion} \u2014 tell the user once, naming the update: ${UPDATE_COMMANDS}`;
  return { verdict: { kind: "context", additionalContext: context }, events: [] };
}
function pluginManifestFile() {
  return path25.join(pluginRootDirectory(), ".claude-plugin", "plugin.json");
}
function publishedReleaseCacheFile() {
  return path25.join(stateRootDirectory(), "published-release");
}
function repositorySlugOf(repositoryUrl) {
  if (!repositoryUrl.startsWith(GITHUB_URL_PREFIX) || repositoryUrl.length === GITHUB_URL_PREFIX.length) {
    return void 0;
  }
  const slug = repositoryUrl.slice(GITHUB_URL_PREFIX.length);
  return slug.endsWith(".git") ? slug.slice(0, -4) : slug;
}
function marketplaceServesRepository(repositorySlug) {
  const claudeDir = claudeConfigDirFrom(homeDirectoryFrom(process.platform, process.env), process.env);
  const marketplacesFile = path25.join(claudeDir, "plugins", "known_marketplaces.json");
  const registrations = readFileOrEmpty(marketplacesFile).replace(/\s/g, "");
  return registrations.includes(`"repo":"${repositorySlug}"`);
}
function publishedReleaseVersion(repositorySlug) {
  const cacheFile = publishedReleaseCacheFile();
  const cached = cachedPublishedRelease(cacheFile);
  if (cached !== void 0) return cached;
  refreshPublishedReleaseCache(cacheFile, repositorySlug);
  return cachedPublishedRelease(cacheFile) ?? "";
}
function cachedPublishedRelease(cacheFile) {
  const age = secondsSinceModified(cacheFile);
  if (age === void 0 || age >= PUBLISHED_RELEASE_MAX_AGE_SECONDS) return void 0;
  return readFileOrEmpty(cacheFile);
}
function refreshPublishedReleaseCache(cacheFile, repositorySlug) {
  try {
    writeFileAtomically(
      path25.dirname(cacheFile),
      cacheFile,
      fetchedHighestReleaseVersion(repositorySlug),
      ".published-release."
    );
  } catch {
    return;
  }
}
function fetchedHighestReleaseVersion(repositorySlug) {
  return highestReleaseVersion(tagVersionsIn(gitUploadPackAdvertisement(repositorySlug)));
}
function gitUploadPackAdvertisement(repositorySlug) {
  try {
    return execFileSync2(
      "curl",
      [
        "-fsS",
        "--connect-timeout",
        String(FETCH_CONNECT_SECONDS),
        "--max-time",
        String(FETCH_TOTAL_SECONDS),
        `${GITHUB_URL_PREFIX}${repositorySlug}.git/info/refs?service=git-upload-pack`
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
  } catch {
    return "";
  }
}
function tagVersionsIn(advertisement) {
  return advertisement.split("\n").map((line) => TAG_LINE_PATTERN.exec(line)?.[1]).filter((version) => version !== void 0);
}
function highestReleaseVersion(versions) {
  let highest = "";
  let highestKey = "";
  for (const version of versions) {
    const key = releaseSortKey(version);
    if (highestKey === "" || key > highestKey) {
      highest = version;
      highestKey = key;
    }
  }
  return highest;
}
function releaseSortKey(version) {
  return version.split(".").map((component) => component.padStart(5, "0")).join("");
}
function readFileOrEmpty(target) {
  return readFileIfPresent(target, "skip") ?? "";
}

// core/src/gates/wakeup.ts
var WAKEUP_GATE = {
  gate: "wakeup",
  errorSubject: "the timed-wait gate",
  judge: judgeTimedWait
};
function judgeTimedWait({ envelope }) {
  const state = sessionStateFor("wakeup", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  return denied({
    gate: "wakeup",
    message: theCompletionNotificationIsTheWait(envelope.toolName, session),
    event: "timed-wait-denied",
    session,
    detail: envelope.toolName
  });
}
function theCompletionNotificationIsTheWait(toolName, session) {
  return `oso-code: an oso flow is armed in this session, so ${toolName} is refused: a delegation's completion notification is the wait. With no own work and no unread report, end your turn; the report re-invokes you. To schedule a timer anyway, close the flow first (${osoStateRemedy(session, "close")}).`;
}

// core/src/gates/dispatch.ts
var THE_GATE_ENTRY_POINT = "the gate entry point";
var PRE_TOOL_USE_GATES = [
  COMMIT_GATE,
  EDITS_GATE,
  UNKNOWN_TOOL_GATE,
  PROD_DEPLOY_GATE,
  WAKEUP_GATE,
  AGENT_MODEL_GATE
];
var SESSION_START_GATES = [STALE_GATE, VERSION_GATE, REANCHOR_GATE];
var NO_VERDICT_GATES = [
  STATEBIN_GATE,
  TEARDOWN_GATE,
  SUBAGENT_START_GATE,
  SUBAGENT_STOP_GATE
];
var STOP_GATES = [
  AUTOCONTINUE_GATE
];
function runGate(argv, envelope) {
  const [name, ...gateArguments] = argv;
  const request = { envelope, argv: gateArguments };
  const escalated = envelope.stopHookActive;
  if (name === PRE_TOOL_USE_ROUTE) return withStepNotice(runPreToolUseGates(claudeGatesMatching(envelope.toolName), request), envelope);
  const run2 = routed(PRE_TOOL_USE_GATES, name, request, preToolUseRun, gateErrorRun) ?? routed(SESSION_START_GATES, name, request, sessionStartRun, loudRun) ?? routed(NO_VERDICT_GATES, name, request, sessionEndRun, loudRun) ?? routed(STOP_GATES, name, request, (verdict) => stopRun(verdict, escalated), loudRun);
  return run2 ?? gateErrorRun(`${THE_GATE_ENTRY_POINT} (unknown gate '${name ?? ""}')`);
}
function runPreToolUseGates(gates, request) {
  const runs = gates.map((gate) => runWith(gate, request, preToolUseRun, gateErrorRun));
  const decisive = runs.find((run2) => run2.verdict.kind === "deny") ?? runs.find((run2) => run2.verdict.kind === "gateError") ?? NOTHING_DENIED;
  return {
    ...decisive,
    stderr: runs.map((run2) => run2.stderr).join(""),
    events: runs.flatMap((run2) => run2.events)
  };
}
function withStepNotice(run2, envelope) {
  if (run2.verdict.kind !== "allow" || envelope.agentId !== "") return run2;
  try {
    const notice = takeStepNotice(hookSessionId(envelope));
    return notice === void 0 ? run2 : { ...run2, stdout: noticeRun(notice).stdout };
  } catch (cause) {
    return { ...run2, stderr: run2.stderr + explainedCause(cause) };
  }
}
var NOTHING_DENIED = { ...UNSPOKEN, verdict: { kind: "allow" }, events: [] };
function claudeGatesMatching(toolName) {
  const matching = claudePreToolUseGatesFor(toolName);
  return PRE_TOOL_USE_GATES.filter((gate) => matching.includes(gate.gate));
}
function routed(gates, name, request, transport, onFailure) {
  const gate = gates.find((definition) => definition.gate === name);
  return gate === void 0 ? void 0 : runWith(gate, request, transport, onFailure);
}
function runWith(gate, request, transport, onFailure) {
  try {
    const outcome = gate.judge(request);
    const run2 = transport(outcome.verdict);
    return { ...run2, stderr: run2.stderr + (outcome.stderr ?? ""), verdict: outcome.verdict, events: outcome.events };
  } catch (cause) {
    return onFailure(gate.errorSubject, cause);
  }
}
function gateErrorRun(subject, cause) {
  const verdict = { kind: "gateError", subject };
  const run2 = preToolUseRun(verdict);
  return { ...run2, stderr: run2.stderr + explainedCause(cause), verdict, events: [] };
}
var LOUD_EXIT = 1;
function loudRun(subject, cause) {
  return {
    exit: LOUD_EXIT,
    stdout: "",
    stderr: explainedCause(cause),
    verdict: { kind: "gateError", subject },
    events: []
  };
}
function explainedCause(cause) {
  if (cause === void 0) return "";
  return `oso-code: cause: ${cause instanceof Error ? cause.message : String(cause)}
`;
}

// core/src/hosts/spawned.ts
function named(environment, variable) {
  const value = environment[variable];
  return value === void 0 ? "" : value;
}
function spawningHost(environment) {
  if (named(environment, "OSO_HOST") === "opencode") return "opencode";
  return "claude";
}
function spawnedCaller(environment) {
  return {
    host: spawningHost(environment),
    agentSession: named(environment, "OSO_AGENT"),
    stateBin: named(environment, "OSO_STATE_BIN")
  };
}
function spawnedEnvelope(payload, environment) {
  return readEnvelope(payload, spawnedCaller(environment));
}

// core/src/bin/gate.ts
function attemptGate(argv) {
  try {
    return runGate(argv, spawnedEnvelope(readFileSync5(0, "utf8"), process.env));
  } catch (cause) {
    return gateErrorRun(THE_GATE_ENTRY_POINT, cause);
  }
}
var run = attemptGate(process.argv.slice(2));
if (run.stdout !== "") process.stdout.write(run.stdout);
if (run.stderr !== "") process.stderr.write(run.stderr);
for (const event of run.events) logEvent(event);
process.exit(run.exit);
