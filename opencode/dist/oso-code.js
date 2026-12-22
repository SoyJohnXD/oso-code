// core/src/gates/autocontinue.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { closeSync as closeSync2, existsSync as existsSync5, fstatSync, mkdirSync as mkdirSync5, openSync as openSync2, readSync, writeFileSync as writeFileSync2 } from "node:fs";
import path10 from "node:path";

// core/src/hosts/background-tasks.ts
var NO_BACKGROUND_TASKS = { kind: "absent" };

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
var NO_HOOK_FIELD_NAMED = {
  payloadRead: "json",
  sessionId: "",
  hookEventName: "",
  cwd: "",
  toolName: "",
  filePath: "",
  patchText: "",
  commandLine: "",
  source: "",
  agentId: "",
  agentType: "",
  subagentType: "",
  subagentModel: "",
  permissionMode: "",
  transcriptPath: "",
  turnId: "",
  lastAssistantMessage: "",
  escapedLastAssistantMessage: "",
  prompt: "",
  escapedPrompt: "",
  stopHookActive: false,
  backgroundTasks: NO_BACKGROUND_TASKS
};
function hostEnvelope(caller, named) {
  const { payloadRead, stopHookActive, backgroundTasks, ...text } = { ...NO_HOOK_FIELD_NAMED, ...named };
  return { ...asHookFieldValues(text), payloadRead, stopHookActive, backgroundTasks, caller };
}
function asHookFieldValues(text) {
  const read = Object.entries(text).map(([name, value]) => [name, asHookFieldValue(value)]);
  return Object.fromEntries(read);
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
    const named = Array.isArray(node) ? void 0 : node[field];
    if (typeof named === "string") return named;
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
  const named = toolNamesFor(host, row.gate);
  const shaped = SHAPED_TOOL_NAMES[row.gate]?.[host] ?? "none";
  return (shaped === "none" ? named : [...named, shaped]).join("|");
}
function toolNamesFor(host, gate) {
  const named = [];
  for (const row of TOOL_ROWS) {
    const name = row.names[host];
    if (row.gate !== gate || name === "none" || named.includes(name)) continue;
    named.push(name);
  }
  return named;
}

// core/src/install/report.ts
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

// core/src/state/in-flight-registry.ts
import { appendFileSync as appendFileSync2, closeSync, constants as constants2, mkdirSync as mkdirSync2, openSync, rmSync as rmSync2, writeSync } from "node:fs";
import path2 from "node:path";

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

// core/src/state/store.ts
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
var GatesOwnedElsewhereError = class extends Error {
  constructor(owner) {
    super(
      `the gates are owned by session ${owner} \u2014 that session releases them with \`oso-state --session ${owner} close\`; if it has ended, \`oso-state --session <id> adopt\` takes the plan over, with --owner-gone only after the operator confirms that session no longer runs`
    );
    this.name = "GatesOwnedElsewhereError";
  }
};
var FolderNeverArmedError = class extends Error {
  constructor(directory) {
    super(`${directory} is no git repository and is never armed; run it for each repository with --repo <path>`);
    this.name = "FolderNeverArmedError";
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
function holdsLiveAutoRun(stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "ok") return isLiveAuto(read.content);
  if (read.kind === "absent") return liveAutoRunWithoutState(stateFile) !== void 0;
  return true;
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
function parkedPlansFor(stateFile, exceptSession) {
  const parkedRoot = parkedRootDirectory();
  return entriesOfDirectory(parkedRoot).filter((session) => session !== exceptSession).map((session) => ({ session, file: path.join(parkedRoot, session, path.basename(stateFile)) })).filter(({ file }) => stateSays(readFileIfPresent(file, "skip") ?? "", "mode", "plan"));
}
var ParkedPlanOfAnotherSessionError = class extends Error {
  constructor(session) {
    super(
      `session ${session} left an active plan parked in this worktree; \`oso-state --session <id> adopt --from ${session}\` takes it over so it can continue or close it, or work from a worktree of its own (git worktree add)`
    );
    this.name = "ParkedPlanOfAnotherSessionError";
  }
};
function refuseAParkedPlanOfAnotherSession(stateFile, sessionId) {
  const live = readStateFile(stateFile);
  if (live.kind === "ok" && holdsMode(live.content)) return;
  const [parked] = parkedPlansFor(stateFile, sessionId);
  if (parked !== void 0) throw new ParkedPlanOfAnotherSessionError(parked.session);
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
function collapsedWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}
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
function foreignGateOwner(stateFile, sessionId) {
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  if (read.kind === "absent" || !holdsMode(read.content)) return void 0;
  return foreignOwner(read.content, sessionId);
}
function refuseGateWritesByAForeignSession(stateFile, sessionId) {
  const owner = foreignGateOwner(stateFile, sessionId);
  if (owner !== void 0) throw new GatesOwnedElsewhereError(owner);
}
function displacingSession(stateContent, session) {
  if (!adoptedFromOf(stateContent).includes(session)) return void 0;
  return foreignOwner(stateContent, session);
}
function refuseArmingOutsideARepository(directory) {
  if (!isInsideGitRepository(directory)) throw new FolderNeverArmedError(directory);
}
var StateClaimedByAnotherWorktreeError = class extends Error {
  constructor(worktree) {
    super(`this plan state is held by the worktree ${worktree}; work from that worktree, or close its plan there first`);
    this.name = "StateClaimedByAnotherWorktreeError";
  }
};
function refuseAStateClaimedByAnotherWorktree(stateFile, directory) {
  const here = gitLocation(directory.replace(/\r$/, ""))?.topLevel ?? "";
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content) || here === "") return;
  const claimed = stateValue(read.content, "worktree");
  if (claimed !== "" && claimed !== here) throw new StateClaimedByAnotherWorktreeError(claimed);
}
function armableStateFileFor(directory) {
  refuseArmingOutsideARepository(directory);
  const stateFile = stateFileFor(directory);
  refuseAStateClaimedByAnotherWorktree(stateFile, directory);
  return stateFile;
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
function writeStateValues(cwd, sessionId, pairs) {
  const stateFile = stateFileFor(cwd);
  mkdirSync(stateRootDirectory(), { recursive: true });
  withLock(stateFile, sessionId, () => {
    writeStatePairs(stateFile, pairs, sessionId);
    logSet(sessionId, pairs);
  });
}
function logSet(sessionId, pairs) {
  logEvent({ event: `set:${pairs.join(" ")}`, session: sessionId });
}
function clearStateFile(stateFile) {
  rmSync(stateFile, { force: true });
}
function isSymlink(target) {
  const stats = lstatOrUndefined(target);
  return stats !== void 0 && stats.isSymbolicLink();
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
function withLock(stateFile, sessionId, run) {
  const release = acquireLock(stateFile, sessionId);
  try {
    return run();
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
function withOwnerOnlyUmask(run) {
  const previous = process.umask(63);
  try {
    return run();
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

// core/src/state/in-flight-registry.ts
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
  const entryFile = path2.join(registry, agentId);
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
  withOwnerOnlyUmask(() => writeFileAtomically(registry, path2.join(registry, agent.agentId), record, ".registering-"));
}
function markEndedWithoutNotice(registry, agentId) {
  appendMark(registry, agentId, "ended_without_notice");
}
function appendMark(registry, agentId, mark) {
  let entry;
  try {
    entry = openSync(path2.join(registry, agentId), APPEND_WITHOUT_CREATING);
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
  rmSync2(path2.join(registry, agentId), { recursive: true, force: true });
}
function recordCompletion(completedAgentsLog, agentId) {
  withOwnerOnlyUmask(() => {
    mkdirSync2(path2.dirname(completedAgentsLog), { recursive: true });
    appendFileSync2(completedAgentsLog, `${isoTimestamp()} ${agentId}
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
import { copyFileSync, existsSync as existsSync3, mkdtempSync, rmSync as rmSync4, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path5 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync as existsSync2, mkdirSync as mkdirSync3, readFileSync as readFileSync2, realpathSync as realpathSync2, renameSync as renameSync2, rmSync as rmSync3 } from "node:fs";
import path3 from "node:path";

// core/src/state/decided.ts
var HEADER_CELLS = ["Id", "Decided", "Destination"];
var DECIDED_HEADER = `| ${HEADER_CELLS.join(" | ")} |`;
var DESTINATION_FORMS = `a slice (S1, or S1, S2), all, later: <where>, or dropped: "<the operator's words>"`;
var ROW_ID = /^R[1-9]\d*$/u;
function isDecidedRowId(value) {
  return ROW_ID.test(value);
}
function readDecidedRows(sections, knownSlices) {
  const refusals = [];
  const effective = /* @__PURE__ */ new Map();
  for (const { text, slices } of sections) {
    for (const { label } of slices.filter((slice) => tableIn(slice.text).found)) {
      refusals.push(`the table of decided rows sits inside slice ${label}; give it a heading of its own, outside the slices`);
    }
    const table = tableIn(text);
    refusals.push(...table.strayLines.map((line) => `the row ${line.trim()} is cut off from its table; remove the blank line above it`));
    const inThisSection = /* @__PURE__ */ new Set();
    for (const line of table.rowLines) {
      const row = rowCellsOf(line);
      if (typeof row === "string") {
        refusals.push(row);
        continue;
      }
      if (inThisSection.has(row.id)) refusals.push(`${row.id} appears twice; keep one row for each id`);
      inThisSection.add(row.id);
      effective.set(row.id, row);
    }
  }
  const ids = [...effective.keys()].sort((left, right) => rowNumberOf(left) - rowNumberOf(right));
  refusals.push(...numbersSkippedBy(ids).map((id) => `${id} is missing from the numbering; a decided row is never deleted, only sent to later or dropped`));
  const rows = ids.flatMap((id) => {
    const { decided, destination: written } = effective.get(id);
    const destination = destinationOf(id, written, knownSlices);
    if (typeof destination !== "string") return [{ id, decided, destination }];
    refusals.push(destination);
    return [];
  });
  return { rows, ids, refusals };
}
function rowsLostSince(before, now) {
  return before.ids.filter((id) => !now.ids.includes(id));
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
var TABLE_SEPARATOR = /^[\s>|:]*-[\s|:-]*$/u;
var HEADING = /^[\s>]*#{1,6}\s/u;
var ROW_OPENING = /^[\s>]*\|\s*R\d+\s*\|/u;
function tableIn(text) {
  const rowLines = [];
  const strayLines = [];
  let found = false;
  let inside = false;
  let afterBlank = true;
  for (const line of text.split("\n")) {
    const blank = line.trim() === "";
    if (opensTheDecidedTable(line)) {
      found = true;
      inside = true;
    } else if (endsTheDecidedTable(line)) {
      inside = false;
    } else if (inside && !TABLE_SEPARATOR.test(line)) {
      rowLines.push(line);
    } else if (found && !inside && afterBlank && ROW_OPENING.test(line)) {
      strayLines.push(line);
    }
    afterBlank = blank;
  }
  return { found, rowLines, strayLines };
}
function opensTheDecidedTable(line) {
  const cells = cellsOf(line).map((cell) => undecorated(cell).toLowerCase());
  return cells.length === HEADER_CELLS.length && HEADER_CELLS.every((name, at) => cells[at] === name.toLowerCase());
}
function endsTheDecidedTable(line) {
  return line.trim() === "" || HEADING.test(line);
}
function cellsOf(line) {
  return line.replace(/^[\s>]*\|?/u, "").replace(/(?<!\\)\|\s*$/u, "").split(/(?<!\\)\|/u).map((cell) => cell.replaceAll("\\|", "|").trim());
}
function undecorated(cell) {
  return cell.replace(/^[`*_\s]+|[`*_\s]+$/gu, "");
}
function rowCellsOf(line) {
  const cells = cellsOf(line);
  const [written = "", decided = "", destination = ""] = cells;
  const id = undecorated(written);
  if (!isDecidedRowId(id)) return `the row ${line.trim()} has no id of the form R1, R2\u2026`;
  if (cells.length !== 3) return `${id} has ${cells.length} cells where the table has 3; write a | inside a cell as \\|`;
  if (decided === "") return `${id} does not say what was decided`;
  return { id, decided, destination };
}
function rowNumberOf(id) {
  return Number(id.slice(1));
}
function numbersSkippedBy(ids) {
  const last = ids.at(-1);
  if (last === void 0) return [];
  return Array.from({ length: rowNumberOf(last) }, (_, index) => `R${index + 1}`).filter((id) => !ids.includes(id));
}
function destinationOf(id, written, knownSlices) {
  const cell = undecorated(written);
  if (cell === "") return `${id} has no destination; give it ${DESTINATION_FORMS}`;
  if (cell.toLowerCase() === "all") return { kind: "all" };
  const [, keyword, text = ""] = /^(later|dropped)\s*:(.*)$/iu.exec(cell) ?? [];
  if (keyword !== void 0) {
    const said = text.replace(/^[\s"'“”«»]+|[\s"'“”«»]+$/gu, "");
    if (keyword.toLowerCase() === "later") return said === "" ? `${id} is left for later without saying where; write later: <where>` : { kind: "later", where: said };
    return said === "" ? `${id} is dropped without the operator's words; write dropped: "<their words>"` : { kind: "dropped", words: said };
  }
  const slices = [];
  for (const name of cell.split(",").map(undecorated)) {
    const number = /^(?:S|Slice\s+)(\d+)$/iu.exec(name)?.[1];
    if (number === void 0) return `${id} goes to "${name}", which is no destination; give it ${DESTINATION_FORMS}`;
    if (!knownSlices.has(`S${number}`)) return `${id} goes to S${number}, a slice this plan does not have`;
    slices.push(`S${number}`);
  }
  return { kind: "slices", slices };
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
var NO_COMMAND = /^none\b\s*[—–:-]*\s*(.*)$/iu;
var WORD = /[\p{L}\p{N}]/u;
var CLOSING_PERIOD = /\.\s*$/u;
var BLOCK_START = /^\s*(?:$|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~)/u;
var BLOCK_MARKERS = /^(?:\s|>|[-*+]\s|\d+[.)]\s)*/u;
var OPENS_WITH_A_COMMAND = /^`(?!``)/u;
var TRAILING_SEPARATOR = /[;,]\s*$/u;
var PLANNING_REPOSITORY = ".";
function readFullBars(sections) {
  return readCommandLines(sections, "Full bar", (text) => backtickedCommandsOf(text, "Full bar"));
}
function readCloseOnlyLines(sections) {
  return readCommandLines(sections, "Close-only", (text) => {
    const none = NO_COMMAND.exec(text);
    if (none === null) return backtickedCommandsOf(text, "Close-only");
    return WORD.test(none[1] ?? "") ? { kind: "commands", commands: [] } : { kind: "missing", reason: "its Close-only line says none and states no reason" };
  });
}
function readCommandLines(sections, label, commandsOf) {
  const read = /* @__PURE__ */ new Map();
  const refusals = [];
  for (const section of sections) {
    const named = /* @__PURE__ */ new Set();
    const lines = section.split("\n");
    for (const [index, line] of lines.entries()) {
      const match = LABELLED_LINE.exec(line);
      if (match === null || match[1] !== label) continue;
      const repository = (match[2] ?? "").replaceAll("`", "").trim() || PLANNING_REPOSITORY;
      const place = placeNamed(repository);
      if (named.has(repository)) refusals.push(`the plan has more than one ${label} line for ${place}`);
      named.add(repository);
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

// core/src/state/slice-ledger.ts
var LIST_SEPARATOR = ",";
var SHA_SEPARATOR = "@";
var SLICE_LEDGER_KEYS = [STARTED_SLICES_KEY, CLOSED_SLICES_KEY];
function listOf(stateFile, key) {
  return (readValue(stateFile, key) ?? "").split(LIST_SEPARATOR).filter((entry) => entry !== "");
}
function startedSlicesOf(stateFile) {
  return listOf(stateFile, STARTED_SLICES_KEY);
}
function closedSlicesOf(stateFile) {
  return listOf(stateFile, CLOSED_SLICES_KEY).map((entry) => {
    const at = entry.indexOf(SHA_SEPARATOR);
    return at === -1 ? { slice: entry, sha: "" } : { slice: entry.slice(0, at), sha: entry.slice(at + 1) };
  });
}

// core/src/state/transitions.ts
function armPlan() {
  return { mode: "plan", active_slice: "none", verify_green: "false" };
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

// core/src/state/whole-suite.ts
function wholeSuiteRefusals({ fullBars, closeOnly, slices, markRequired }) {
  const unmarked = markRequired ? fullBars.filter(({ repository }) => !closeOnly.lines.some((line) => line.repository === repository)) : [];
  const absent = closeOnly.refusals.length > 0 ? [] : unmarked.map(({ repository }) => `the plan has no Close-only line for ${placeNamed(repository)}; name there, in its own paragraph, the Full bar commands that test the whole system, or write none \u2014 <reason>`);
  const unknown = closeOnly.lines.flatMap(({ repository, commands }) => {
    const bar = fullBars.find((line) => line.repository === repository)?.commands ?? [];
    return commands.filter((command) => !bar.includes(command)).map((command) => `the Close-only line of ${placeNamed(repository)} names ${command}, which is not in its Full bar line`);
  });
  const repeated = closeOnly.lines.flatMap(
    ({ repository, commands }) => slices.filter((slice) => slice.repository === repository).slice(0, -1).filter(({ highRisk, settled }) => !highRisk && !settled).flatMap(
      (slice) => slice.commands.filter((command) => commands.includes(command)).map((command) => `slice ${slice.label} runs ${command}, which tests the whole system; a low-risk slice before the last one runs the tests of what it touches`)
    )
  );
  return [...closeOnly.refusals, ...absent, ...unknown, ...repeated];
}

// core/src/state/plan.ts
var PlanFailure = class extends Error {
};
var PlanApprovalError = class extends Error {
};
var PLAN_DIGEST_PATTERN = /^[0-9a-f]{64}$/;
function isValidPlanDigest(value) {
  return PLAN_DIGEST_PATTERN.test(value);
}
function planPaths(stateFile, digest) {
  const root = path3.join(stateRootDirectory(), "plans");
  const dir = path3.join(root, repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path3.join(dir, `presented-${digest}.md`),
    approvedFile: path3.join(dir, `approved-${digest}.md`),
    currentFile: path3.join(dir, "current.md"),
    currentDigestFile: path3.join(dir, "current.sha256"),
    cancelledFile: path3.join(dir, `cancelled-${digest}`)
  };
}
function ensurePlanDirectory(paths) {
  requireNonSymlinkDirectory(stateRootDirectory(), "state root");
  requireNonSymlinkDirectory(paths.root, "plan root");
  requireNonSymlinkDirectory(paths.dir, "repository plan directory", "repository plan path");
  chmodSync(paths.root, 448);
  chmodSync(paths.dir, 448);
}
function requireNonSymlinkDirectory(target, symlinkLabel, directoryLabel = symlinkLabel) {
  if (isSymlink(target)) throw new PlanFailure(`${symlinkLabel} is a symlink: ${target}`);
  mkdirSync3(target, { recursive: true, mode: 448 });
  if (!isDirectory(target)) throw new PlanFailure(`${directoryLabel} is not a directory: ${target}`);
}
function writeOperationalPlan(paths, document, suffix) {
  const digest = sha256Hex(document);
  writeFileAtomically(paths.dir, paths.currentFile, document, suffix);
  writeFileAtomically(paths.dir, paths.currentDigestFile, `${digest}
`, ".current-digest.");
  return digest;
}
function runCapturePlan(cwd, sessionId, digest, document, root) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("capture-plan requires one lowercase SHA-256 digest");
  const stateFile = armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("capture-plan requires a non-empty plan document on stdin");
  refuseASliceNamingNoCheck("capture-plan", document);
  const planRoot = planRootOf(cwd, root);
  refuseASliceOutsideItsRepository("capture-plan", document, planRoot);
  refuseAnUnreadableFullBar("capture-plan", document, planRoot);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
    refuseADocumentThatIsNotTheDeltaCandidate(stateFile, "capture-plan", sha256Hex(document));
    const republishing = holdsAPlan(stateFile);
    const earlier = republishing ? versionToKeep(stateFile, paths.currentFile) : void 0;
    refuseALostDecision("capture-plan", document, earlier);
    refuseARepeatedWholeSuite("capture-plan", document, planRoot, earlierPlanOf({ stateFile, planRoot, document, held: earlier }));
    if (republishing && sliceLedgerHoldsAnySlice(stateFile)) {
      const held = heldPlanOf(cwd);
      if (held.kind === "held") refuseRedefiningAStartedOrClosedSlice(stateFile, "capture-plan", document, held.current);
    }
    writePresentedSnapshot(paths, document);
    if (existsSync2(paths.currentFile) && !isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is not a private regular file");
    }
    rmSync3(paths.currentDigestFile, { force: true });
    writeFileAtomically(paths.dir, paths.currentFile, document, ".current.");
    const arming = armPlan();
    writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "plan_approval=pending",
        `plan_approval_digest=${digest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.presentedFile}`,
        `plan_current_file=${paths.currentFile}`,
        "plan_revision=0",
        `plan_current_digest=${sha256Hex(document)}`,
        ...planRootPairOf(planRoot)
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, DELTA_CANDIDATE_KEY, "plan_child_digest", ...republishing && sliceLedgerHoldsAnySlice(stateFile) ? [] : FIRST_PLAN_KEYS_TO_DROP, ...planRoot === void 0 ? ["plan_root"] : []]
    );
    logEvent({ event: "plan-artifact-captured", session: sessionId, command: digest });
    return 0;
  });
}
function refuseADocumentThatIsNotTheDeltaCandidate(stateFile, verb, digest) {
  const candidate = readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "";
  if (candidate !== "" && candidate !== digest) {
    throw new PlanFailure(`${verb} is refused: the document the operator saw is the delta candidate ${candidate}, not ${digest}; publish that document, or drop the candidate with oso-state cancel-delta`);
  }
}
var PRESENTED_PLAN_KEYS = ["plan_presented_digest", "plan_presented_base", "plan_presented_turn"];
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
function presentedPlanOf(cwd) {
  const stateFile = stateFileFor(cwd);
  const [digest, base, turn] = PRESENTED_PLAN_KEYS.map((key) => readValue(stateFile, key));
  if (digest === void 0 || base === void 0 || turn === void 0 || !isValidPlanDigest(digest)) return void 0;
  if (!isPrivateRegularFile(planPaths(stateFile, digest).presentedFile)) return void 0;
  return { digest, base, turn };
}
function runPresentPlan(cwd, sessionId, digest, document, turn) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("present-plan requires one lowercase SHA-256 digest");
  if (turn === "" || turn.includes("\n")) throw new PlanFailure("present-plan requires a single-line turn id");
  const stateFile = armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("present-plan requires a non-empty plan document");
  if (sha256Hex(document) !== digest) {
    throw new PlanFailure("present-plan requires the SHA-256 digest of the document it presents");
  }
  refuseASliceNamingNoCheck("present-plan", document);
  refuseAnUnreadableFullBar("present-plan", document, planRootOf(cwd));
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = heldPlanOf(cwd);
    if (held.kind === "none") throw new PlanFailure("present-plan requires a held plan; capture a first plan instead");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "present-plan");
    if (held.digest === digest) throw new PlanFailure("the held plan is already this document");
    const earlier = versionToKeep(stateFile, paths.currentFile);
    refuseALostDecision("present-plan", document, earlier);
    refuseARepeatedWholeSuite("present-plan", document, planRootOf(cwd), earlierPlanOf({ stateFile, planRoot: planRootOf(cwd), document, held: earlier }));
    writePresentedSnapshot(paths, document);
    writeStatePairs(
      stateFile,
      [`plan_presented_digest=${digest}`, `plan_presented_base=${held.digest}`, `plan_presented_turn=${turn}`],
      sessionId
    );
    logEvent({ event: "plan-presented", session: sessionId, command: digest });
    return 0;
  });
}
function runSupersedePlan(cwd, sessionId, digest) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("supersede-plan requires one lowercase SHA-256 digest");
  const stateFile = armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseADocumentThatIsNotTheDeltaCandidate(stateFile, "supersede-plan", digest);
    if (readValue(stateFile, "plan_presented_digest") !== digest) {
      throw new PlanFailure("supersede-plan requires the presented plan to carry this digest");
    }
    const document = privatePlanText(paths.presentedFile, "presented snapshot");
    if (sha256Hex(document) !== digest) {
      throw new PlanFailure("supersede-plan requires the presented snapshot to hash to its digest");
    }
    const heldBeforeSupersede = heldPlanOf(cwd);
    if (heldBeforeSupersede.kind === "none") throw new PlanFailure("supersede-plan requires a held plan");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "supersede-plan");
    refuseRedefiningAStartedOrClosedSlice(stateFile, "supersede-plan", document, heldBeforeSupersede.current);
    refuseALostDecision("supersede-plan", document, versionToKeep(stateFile, paths.currentFile));
    const revisionText = readValue(stateFile, "plan_revision") ?? "0";
    if (!/^[0-9]+$/.test(revisionText)) throw new PlanFailure("current plan has no valid revision");
    promotePresentedSnapshot(paths, "the presented document");
    rmSync3(paths.cancelledFile, { force: true });
    writeOperationalPlan(paths, document, ".current.");
    const arming = armPlan();
    writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "plan_approval=approved",
        `plan_approval_digest=${digest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.approvedFile}`,
        `plan_current_file=${paths.currentFile}`,
        `plan_revision=${Number(revisionText) + 1}`,
        `plan_current_digest=${sha256Hex(document)}`
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, DELTA_CANDIDATE_KEY, "plan_child_digest", ...sliceLedgerHoldsAnySlice(stateFile) ? [] : FIRST_PLAN_KEYS_TO_DROP]
    );
    logEvent({ event: "plan-superseded", session: sessionId, command: digest });
    return 0;
  });
}
function runApprovePlan(cwd, sessionId, digest) {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("approve-plan requires one lowercase SHA-256 digest");
  }
  const stateFile = armableStateFileFor(cwd);
  mkdirSync3(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    if (!isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable pending plan approval for session ${sessionId}`);
    }
    if (readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("pending plan approval belongs to another session");
    }
    if (readValue(stateFile, "mode") !== "plan") {
      throw new PlanApprovalError("pending approval is not attached to plan mode state");
    }
    if (readValue(stateFile, "plan_approval") !== "pending") {
      throw new PlanApprovalError("plan approval is not pending");
    }
    if (readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("pending plan digest changed before approval");
    }
    const paths = planPaths(stateFile, digest);
    ensurePlanDirectory(paths);
    if (readValue(stateFile, "plan_snapshot_file") !== paths.presentedFile) {
      throw new PlanFailure("pending state does not name the expected presented snapshot");
    }
    if (readValue(stateFile, "plan_current_file") !== paths.currentFile) {
      throw new PlanFailure("pending state does not name the expected current plan");
    }
    if (!isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is missing or unsafe");
    }
    if (isPrivateRegularFile(paths.presentedFile)) {
      if (!byteIdentical(paths.currentFile, paths.presentedFile)) {
        throw new PlanFailure("the pending plan changed since it was presented; capture it again before approving");
      }
      promotePresentedSnapshot(paths, "the pending document");
    } else if (!isPrivateRegularFile(paths.approvedFile)) {
      throw new PlanFailure("presented plan snapshot is missing");
    }
    rmSync3(paths.cancelledFile, { force: true });
    writeOperationalPlan(paths, readFileSync2(paths.currentFile, "utf8"), ".current.");
    writeStatePairs(stateFile, ["plan_approval=approved", `plan_snapshot_file=${paths.approvedFile}`], sessionId);
    logEvent({ event: "plan-approval-approved", session: sessionId });
    return 0;
  });
}
function runCancelPlan(cwd, sessionId, digest) {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("cancel-plan requires one lowercase SHA-256 digest");
  }
  const stateFile = stateFileFor(cwd);
  mkdirSync3(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    if (!isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable pending plan approval for session ${sessionId}`);
    }
    if (readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("pending plan approval belongs to another session");
    }
    if (readValue(stateFile, "plan_approval") !== "pending") {
      throw new PlanApprovalError("plan approval is not pending");
    }
    if (readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("pending plan digest changed before cancellation");
    }
    const paths = planPaths(stateFile, digest);
    if (readValue(stateFile, "plan_snapshot_file") === paths.presentedFile) {
      rmSync3(paths.presentedFile, { force: true });
    }
    if (readValue(stateFile, "plan_current_file") === paths.currentFile) {
      rmSync3(paths.currentFile, { force: true });
      rmSync3(paths.currentDigestFile, { force: true });
    }
    clearStateFile(stateFile);
    logEvent({ event: "plan-approval-cancelled", session: sessionId });
    return 0;
  });
}
function runCancelApprovedPlan(cwd, sessionId, digest) {
  const stateFile = stateFileFor(cwd);
  mkdirSync3(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    if (!isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable approved plan for session ${sessionId}`);
    }
    if (readValue(stateFile, "plan_approval") !== "approved") {
      throw new PlanApprovalError("plan approval is not approved");
    }
    if (readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("the approved plan belongs to another session");
    }
    if (readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("approved plan digest changed before abandonment");
    }
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const paths = planPaths(stateFile, digest);
    ensurePlanDirectory(paths);
    writeFileAtomically(paths.dir, paths.cancelledFile, `${sessionId}
`, ".cancelled.");
    const disarming = armPlan();
    writeStatePairs(
      stateFile,
      [
        `mode=${disarming.mode}`,
        `active_slice=${disarming.active_slice}`,
        `verify_green=${disarming.verify_green}`,
        "plan_approval=cancelled"
      ],
      sessionId,
      PRESENTED_PLAN_KEYS
    );
    logEvent({ event: "plan-approval-abandoned", session: sessionId, command: digest });
    return 0;
  });
}
function planRootOf(cwd, root) {
  const named = root === void 0 ? cwd : path3.resolve(cwd, root);
  const top = gitTopLevelOf(named);
  if (top !== void 0) return top;
  if (root === void 0) return void 0;
  if (!isDirectory(named)) throw new PlanFailure(`the planning root ${named} is no directory`);
  return realpathSync2(named);
}
function planRootPairOf(planRoot) {
  return planRoot === void 0 ? [] : [`plan_root=${planRoot}`];
}
function sliceRepositoryOf(root, sliceText, here) {
  if (root === void 0) {
    const named2 = repoFieldOf(sliceText) || ".";
    return named2 === "." ? { kind: "here" } : { kind: "unresolved", reason: `it names Repo ${named2}, but the plan records no planning root; publish it again` };
  }
  const named = namedRepositoryOf(root, sliceText);
  if (named.kind === "unresolved") return named;
  return named.repository === here ? { kind: "here" } : { kind: "elsewhere", repository: named.repository };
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
  const named = field || ".";
  const repository = gitTopLevelOf(path3.resolve(base, named));
  if (repository === void 0) return { kind: "unresolved", reason: `its Repo ${named} is no git repository under ${base}` };
  return { kind: "resolved", repository };
}
function divergentRepositoryOf(held, here) {
  if (held.root === void 0) return void 0;
  const mine = readValue(stateFileFor(here), "plan_current_digest");
  for (const { text } of sliceBlocksIn(held.current)) {
    const named = namedRepositoryOf(held.root, text);
    if (named.kind !== "resolved" || named.repository === here) continue;
    const theirs = readValue(stateFileFor(named.repository), "plan_current_digest");
    if (theirs !== void 0 && theirs !== mine) return named.repository;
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
function leavesTheFolder(folder, named) {
  if (path3.isAbsolute(named)) return true;
  const relative = path3.relative(folder, path3.resolve(folder, named));
  return relative === ".." || relative.startsWith(`..${path3.sep}`) || path3.isAbsolute(relative);
}
function refuseASliceOutsideItsRepository(verb, document, planRoot) {
  if (planRoot === void 0 || isInsideGitRepository(planRoot)) return;
  for (const { label, text } of sliceBlocksIn(document)) {
    const named = namedRepositoryOf(planRoot, text);
    if (named.kind === "unresolved") throw new PlanFailure(`${verb} is refused: slice ${label}: ${named.reason}`);
  }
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
function resolvesTo(named, repository) {
  return named.kind === "resolved" && named.repository === repository;
}
function fullBarReadingOf(document) {
  return readFullBars(sectionsOf(document));
}
function refuseAnUnreadableFullBar(verb, document, planRoot) {
  const { lines: bars, refusals } = fullBarReadingOf(document);
  const places = planRoot === void 0 ? [] : bars.map(({ repository }) => ({ repository, named: repositoryNamedBy(planRoot, repository) }));
  const unresolved = places.flatMap(({ repository, named }) => named.kind === "unresolved" ? [`the Full bar line of ${repository} names no repository: ${named.reason}`] : []);
  const resolved = places.flatMap(({ named }) => named.kind === "resolved" ? [named.repository] : []);
  const repeated = resolved.filter((repository, index) => resolved.indexOf(repository) !== index).map((repository) => `the plan has more than one Full bar line for ${repository}`);
  const reasons = [...refusals, ...unresolved, ...repeated];
  if (reasons.length > 0) throw new PlanFailure(`${verb} is refused: ${reasons.join("; ")}`);
}
var NO_EARLIER_PLAN = { marked: true, settledSlices: [] };
function refuseARepeatedWholeSuite(verb, document, planRoot, earlier = NO_EARLIER_PLAN) {
  const byRepository = ({ lines, refusals }) => ({
    lines: lines.map((line) => ({ ...line, repository: repositoryKeyOf(planRoot, line.repository) })),
    refusals
  });
  const reasons = wholeSuiteRefusals({
    fullBars: byRepository(fullBarReadingOf(document)).lines,
    closeOnly: byRepository(readCloseOnlyLines(sectionsOf(document))),
    slices: plannedChecksIn(document, planRoot, earlier.settledSlices),
    markRequired: earlier.marked
  });
  if (reasons.length > 0) throw new PlanFailure(`${verb} is refused: ${reasons.join("; ")}`);
}
function hasAFullBarWithoutCloseOnly(document) {
  return fullBarReadingOf(document).lines.length > 0 && readCloseOnlyLines(sectionsOf(document)).lines.length === 0;
}
function repositoryKeyOf(planRoot, named) {
  const repository = named || PLANNING_REPOSITORY;
  if (planRoot === void 0) return repository;
  const resolved = repositoryNamedBy(planRoot, repository);
  if (resolved.kind === "unresolved") return repository;
  return resolved.repository === gitTopLevelOf(planRoot) ? PLANNING_REPOSITORY : resolved.repository;
}
function plannedChecksIn(document, planRoot, settledSlices) {
  const effective = new Map(sliceBlocksIn(document).map(({ label, text }) => [label.replace(/^\D+/u, "S"), text]));
  return [...effective].map(([label, text]) => {
    const verify = verifyCommandsOf(sliceFieldOf(text, "Verify") ?? "");
    return {
      label,
      repository: repositoryKeyOf(planRoot, repoFieldOf(text)),
      highRisk: HIGH_RISK.test(sliceFieldOf(text, "Risk") ?? ""),
      commands: verify.kind === "commands" ? verify.commands : [],
      settled: settledSlices.some((slice) => namesTheSameSlice(label, slice))
    };
  });
}
function earlierPlanOf({ stateFile, planRoot, document, held, child }) {
  const here = held === void 0 ? [] : [{ document: held, settledSlices: ledgerSlicesOf(stateFile) }];
  const elsewhere = otherStatesOf(stateFile, planRoot, document).flatMap((other) => versionHeldIn(other, planRoot, child, document));
  const versions = [...here, ...elsewhere];
  return {
    marked: !versions.some((version) => hasAFullBarWithoutCloseOnly(version.document)),
    settledSlices: versions.flatMap(({ settledSlices }) => settledSlices)
  };
}
function ledgerSlicesOf(stateFile) {
  return [...closedSlicesOf(stateFile).map(({ slice }) => slice), ...startedSlicesOf(stateFile)];
}
function otherStatesOf(stateFile, planRoot, document) {
  if (planRoot === void 0) return [];
  const places = [repositoryNamedBy(planRoot, "."), ...sliceBlocksIn(document).map(({ text }) => namedRepositoryOf(planRoot, text))];
  const repositories = places.flatMap((named) => named.kind === "resolved" ? [named.repository] : []);
  return [...new Set(repositories.map((repository) => stateFileFor(repository)))].filter((other) => other !== stateFile);
}
function versionHeldIn(other, planRoot, child, document) {
  if (!holdsAPlan(other) || readValue(other, "plan_root") !== planRoot || readValue(other, "plan_child_digest") !== child) return [];
  const { currentFile } = planPaths(other, readValue(other, "plan_approval_digest") ?? "");
  if (!isPrivateRegularFile(currentFile)) return [];
  const theirs = readFileSync2(currentFile, "utf8");
  const isKept = (slice) => definesTheSameSlice(approvedSliceText(theirs, slice), approvedSliceText(document, slice));
  if (!sliceBlocksIn(theirs).some(({ label }) => isKept(label.replace(/^\D+/u, "S")))) return [];
  return [{ document: theirs, settledSlices: ledgerSlicesOf(other).filter(isKept) }];
}
function definesTheSameSlice(theirs, ours) {
  if (theirs === void 0 || ours === void 0) return false;
  return sliceTitleIn(theirs) === sliceTitleIn(ours) && sliceFieldOf(theirs, "Verify") === sliceFieldOf(ours, "Verify");
}
function repositoriesOfPlan(document, root) {
  const planning = gitTopLevelOf(root);
  return workedRepositoriesOf(document, root).filter((repository) => repository !== planning);
}
function workedRepositoriesOf(document, root) {
  const repositories = /* @__PURE__ */ new Set();
  const slices = sliceBlocksIn(document);
  for (const { label, text } of slices) {
    const named = namedRepositoryOf(root, text);
    if (named.kind === "unresolved") throw new PlanFailure(`slice ${label}: ${named.reason}`);
    repositories.add(named.repository);
  }
  if (slices.length === 0) {
    for (const field of childRepoFieldsIn(document)) {
      const named = repositoryNamedBy(root, field);
      if (named.kind === "unresolved") throw new PlanFailure(`a child's ${named.reason.replace(/^its /u, "")}`);
      repositories.add(named.repository);
    }
  }
  return [...repositories];
}
function plannedFromFolderOf(folder, owner) {
  const root = realpathSync2(folder);
  const holding = stateFilesWhere(
    (content) => stateValue(content, "plan_root") === root && stateValue(content, "plan_approval_session") === owner && ["pending", "approved"].includes(stateValue(content, "plan_approval"))
  );
  const [first] = holding;
  if (first === void 0) return { kind: "none" };
  const digests = [...new Set(holding.map((stateFile) => readValue(stateFile, "plan_approval_digest") ?? ""))];
  if (digests.length > 1) return { kind: "disagreeing", digests };
  const digest = digests[0] ?? "";
  if (!isValidPlanDigest(digest)) throw new PlanFailure(`the plan held from ${folder} has no valid digest`);
  const paths = planPaths(first, digest);
  const snapshot = readValue(first, "plan_approval") === "approved" ? paths.approvedFile : paths.presentedFile;
  const repositories = repositoriesOfPlan(privatePlanText(snapshot, "the immutable snapshot"), root);
  const anchor = repositories.find((repository) => holding.includes(stateFileFor(repository)));
  if (anchor === void 0) throw new PlanFailure(`no repository the plan held from ${folder} names holds it`);
  return { kind: "held", anchor, repositories };
}
function byteIdentical(leftFile, rightFile) {
  return readFileSync2(leftFile).equals(readFileSync2(rightFile));
}
function writePresentedSnapshot(paths, document) {
  if (!existsSync2(paths.presentedFile)) {
    writeFileAtomically(paths.dir, paths.presentedFile, document, ".snapshot.");
    return;
  }
  if (!isPrivateRegularFile(paths.presentedFile)) {
    throw new PlanFailure("presented snapshot is not a private regular file");
  }
  if (readFileSync2(paths.presentedFile, "utf8") !== document) {
    throw new PlanFailure("presented snapshot content disagrees with its approval digest");
  }
}
function promotePresentedSnapshot(paths, promotedLabel) {
  if (!existsSync2(paths.approvedFile)) {
    renameSync2(paths.presentedFile, paths.approvedFile);
    return;
  }
  if (!isPrivateRegularFile(paths.approvedFile)) {
    throw new PlanFailure("approved snapshot is not a private regular file");
  }
  if (!byteIdentical(paths.presentedFile, paths.approvedFile)) {
    throw new PlanFailure(`approved snapshot content disagrees with ${promotedLabel}`);
  }
  rmSync3(paths.presentedFile, { force: true });
}
function privatePlanText(file, label) {
  if (!isPrivateRegularFile(file)) throw new PlanFailure(`${label} is missing or unsafe: ${file}`);
  return readFileSync2(file, "utf8");
}
function refuseReplacingAHeldPlanWhileASliceIsActive(cwd, verb) {
  const stateFile = stateFileFor(cwd);
  const approval = readValue(stateFile, "plan_approval");
  if (approval === void 0 || approval === "cancelled") return;
  const activeSlice = readValue(stateFile, "active_slice") ?? "none";
  if (activeSlice !== "none") {
    throw new PlanFailure(`${verb} is refused while ${activeSlice} is active; close or abandon the active slice first`);
  }
}
var EXECUTION_AMENDMENT_HEADING = "Execution amendment";
var PLAN_MODE_FEEDBACK_HEADING = "Plan Mode feedback";
var AMENDMENT_SECTION_START = new RegExp(`^(?=## (?:${EXECUTION_AMENDMENT_HEADING}|${PLAN_MODE_FEEDBACK_HEADING}) \u2014 \\S+$)`, "mu");
var VERIFY_CHECK_TOKENS = ["failing-check:", "Verify-exception:"];
var THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES = "Depends-on";
var MARKDOWN_LIST_OR_HEADING = /^[\s>]*(?:#{1,6}\s+)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/;
var MARKDOWN_EMPHASIS = /^[*_]{1,3}/;
var SLICE_LABEL = /^(S\d+|Slice\s+\d+)(?:\s+[A-Z]{2,})*(?:\s*\([^)]*\))?\s*[—–:-]/;
var MARKDOWN_HEADING = /^[\s>]*(#{1,6})\s+/;
var FIRST_PLAN_KEYS_TO_DROP = [...SLICE_LEDGER_KEYS, ANNOUNCED_STEP_KEY];
function versionToKeep(stateFile, currentFile) {
  const holdsAChildPlan = readValue(stateFile, "plan_child_digest") !== void 0;
  return holdsAChildPlan || !isPrivateRegularFile(currentFile) ? void 0 : readFileSync2(currentFile, "utf8");
}
function refuseALostDecision(verb, document, before) {
  const reading = decidedReadingOf(document);
  const lost = before === void 0 ? [] : rowsLostSince(decidedReadingOf(before), reading);
  const refusals = [
    ...reading.refusals,
    ...lost.map((id) => `${id} was in the plan held here and is gone; keep its row and, if the operator dropped it, write dropped: "<their words>"`)
  ];
  if (refusals.length === 0) return reading.rows;
  const anotherChange = lost.length === 0 ? "" : "; if this plan is another change, close the held one first with oso-state close";
  throw new PlanFailure(`${verb} is refused: ${[...new Set(refusals)].join("; ")}${anotherChange}`);
}
function sectionsOf(document) {
  return withoutFencedLines(document).split(AMENDMENT_SECTION_START);
}
function decidedReadingOf(document) {
  const sections = sectionsOf(document).map((text) => ({ text, slices: sliceBlocksIn(text) }));
  const slices = new Set(sliceBlocksIn(document).map(({ label }) => `S${/\d+$/u.exec(label)[0]}`));
  return readDecidedRows(sections, slices);
}
function holdsAPlan(stateFile) {
  const approval = readValue(stateFile, "plan_approval");
  return approval !== void 0 && approval !== "cancelled";
}
function sliceLedgerHoldsAnySlice(stateFile) {
  return startedSlicesOf(stateFile).length > 0 || closedSlicesOf(stateFile).length > 0;
}
function withoutLineTrailingSpace(text) {
  return text.split("\n").map((line) => line.trimEnd()).join("\n").trim();
}
function refuseRedefiningAStartedOrClosedSlice(stateFile, verb, incoming, effective, named) {
  const closed = closedSlicesOf(stateFile).map(({ slice }) => slice);
  const started = startedSlicesOf(stateFile);
  const guarded = [.../* @__PURE__ */ new Set([...closed, ...started])];
  const stateOf = (slice) => closed.includes(slice) ? "closed" : "started";
  const namedGuard = named === void 0 ? void 0 : guarded.find((slice) => namesTheSameSlice(named, slice));
  if (namedGuard !== void 0) throw new PlanFailure(refusalForGuardedSlice(verb, namedGuard, stateOf(namedGuard)));
  for (const block of sliceBlocksIn(incoming)) {
    const guard = guarded.find((slice) => namesTheSameSlice(block.label, slice));
    if (guard === void 0) continue;
    const before = approvedSliceText(effective, guard);
    if (before === void 0 || withoutLineTrailingSpace(before) !== withoutLineTrailingSpace(block.text)) {
      throw new PlanFailure(refusalForGuardedSlice(verb, guard, stateOf(guard)));
    }
  }
}
function refusalForGuardedSlice(verb, slice, state) {
  const way = state === "closed" ? "a closed slice is never redefined; add a new slice instead" : `reopen it first with oso-state reopen-slice ${slice}`;
  return `${verb} is refused: slice ${slice} is ${state}, so its definition cannot change; ${way}`;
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
  return undecorated2(header).replace(SLICE_LABEL, "").replaceAll("`", "").replace(/[*_.\s]+$/u, "").trim();
}
function refuseASliceNamingNoCheck(verb, document) {
  const uncheckedSlice = firstSliceNamingNoCheck(document);
  if (uncheckedSlice === void 0) return;
  throw new PlanFailure(
    `${verb} requires slice ${uncheckedSlice} to name ${VERIFY_CHECK_TOKENS.join(" or ")} on its Verify line`
  );
}
function firstSliceNamingNoCheck(document) {
  return sliceBlocksIn(document).find(({ text }) => !namesAVerifyCheck(text))?.label;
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
  return SLICE_LABEL.exec(undecorated2(line))?.[1];
}
function undecorated2(line) {
  return line.replace(MARKDOWN_LIST_OR_HEADING, "").replace(MARKDOWN_EMPHASIS, "");
}
function approvedSliceText(document, slice) {
  return sliceBlocksIn(document).filter(({ label }) => namesTheSameSlice(label, slice)).at(-1)?.text;
}
var CHILD_REPO_LINE = /^[\s>*_-]*Repo\**\s*:\**\s*(.+)$/gmu;
var HIGH_RISK = /^[*_`\s]*high\b/iu;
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
function namesAVerifyCheck(blockText) {
  const lowered = blockText.toLowerCase();
  return VERIFY_CHECK_TOKENS.some((token) => lowered.includes(token.toLowerCase()));
}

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

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync3, mkdirSync as mkdirSync4 } from "node:fs";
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
      mkdirSync4(path4.dirname(jsonlFile), { recursive: true });
      appendFileSync3(jsonlFile, line);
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

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var WORD2 = /[\p{L}\p{N}]/u;
function receiptsFileFor(stateFile) {
  return path5.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
  return WORD2.test(stated) ? { kind: "exception", reason } : { kind: "missing", reason: "its Verify-exception states no reason" };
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
  const scratch = mkdtempSync(path5.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path5.join(scratch, "index");
    if (existsSync3(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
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
  const run = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout : void 0;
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
import path6 from "node:path";
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path6.join(runsDirectoryOf(stateFile), "usage.jsonl");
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
function overdueDelegation({ startedMs, lastActivityMs }, nowMs, limits = WATCHDOG_LIMITS) {
  const silentMs = nowMs - lastActivityMs;
  if (silentMs >= limits.silenceMs) return { kind: "stuck", measure: ` silent ${minutes(silentMs)} min` };
  const inFlightMs = nowMs - startedMs;
  if (inFlightMs < limits.longRunningMs) return void 0;
  return { kind: "long-running", measure: ` in flight ${minutes(inFlightMs)} min` };
}
function delegationOverdueAtMs({ startedMs, lastActivityMs }) {
  return Math.min(lastActivityMs + WATCHDOG_LIMITS.silenceMs, startedMs + WATCHDOG_LIMITS.longRunningMs);
}
function minutes(milliseconds) {
  return Math.floor(milliseconds / MINUTE_MS);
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
import path7 from "node:path";
var COUNT_PATTERN = /^[0-9]+$/;
var MARK_SUFFIX = ".waiting";
function isCount(value) {
  return COUNT_PATTERN.test(value);
}
function removeLegacyWaitMarks(stateFile) {
  const runs = runsDirectoryOf(stateFile);
  for (const mark of entriesOfDirectory(runs).filter((name) => name.endsWith(MARK_SUFFIX))) {
    const markFile = path7.join(runs, mark);
    if (isRegularNonSymlinkFile(markFile)) rmSync5(markFile, { force: true });
  }
}

// core/src/gates/in-flight.ts
import path9 from "node:path";

// core/src/gates/preflight.ts
import { existsSync as existsSync4 } from "node:fs";
import path8 from "node:path";
import { fileURLToPath } from "node:url";
var RUN_ARMED = "running";
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}
function hookSessionId(envelope) {
  const named = envelope.caller.agentSession;
  return sanitizeSession(named !== "" ? named : envelope.sessionId);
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
function strictestOverSessionStates(gate, envelope, judge2) {
  let lenient;
  for (const state of sessionStatesFor(gate, envelope)) {
    const outcome = judge2(state);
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
  const run = liveAutoRunWithoutState(stateFile);
  if (run === void 0) return void 0;
  return denied({
    gate,
    message: `${liveRunStateGone("this call cannot be judged")} Re-anchor from the run journal and re-arm the state (${liveRunRearmRemedy(session, run)}), then retry.`,
    event: "state-missing-live-auto",
    session,
    detail
  });
}
function liveRunStateGone(consequence) {
  return `oso-code: an unattended run of this repository is still live in its journal, but its state is gone, so ${consequence}.`;
}
function liveRunRearmRemedy(session, run) {
  const change = run.change === "" ? "<change>" : run.change;
  return osoStateRemedy(session, `set mode=plan auto=${run.auto} auto_change=${change}`);
}
function allowedWithResidueCounted(session, command) {
  return { verdict: { kind: "allow" }, events: [{ event: "residue-allowed", session, command }] };
}
function pluginRootDirectory() {
  const configured = process.env["CLAUDE_PLUGIN_ROOT"];
  if (configured !== void 0 && configured !== "") return configured;
  return pluginRootAbove(path8.dirname(fileURLToPath(import.meta.url)));
}
var PLUGIN_ROOT_WRAPPERS = [[], ["plugin"]];
var HOOKS_MANIFEST_LOCATIONS = [["hooks.json"], ["hooks", "hooks.json"]];
var HOOKS_MANIFEST_FINGERPRINT = `/${GATE_BUNDLE}`;
function pluginRootAbove(moduleDirectory) {
  let candidate = moduleDirectory;
  while (true) {
    for (const wrapper of PLUGIN_ROOT_WRAPPERS) {
      const root = path8.join(candidate, ...wrapper);
      if (existsSync4(path8.join(root, "bin", "oso-state")) && isVerifiedOsoCodeRoot(root)) return root;
    }
    const parent = path8.dirname(candidate);
    if (parent === candidate) {
      throw new Error(
        `no ancestor of ${moduleDirectory} carries a verified oso-code bin/oso-state, directly or one level under plugin/, to anchor the plugin root on`
      );
    }
    candidate = parent;
  }
}
function isVerifiedOsoCodeRoot(root) {
  return HOOKS_MANIFEST_LOCATIONS.some((segments) => hooksManifestFingerprinted(path8.join(root, ...segments)));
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
  let directory = path8.dirname(path8.resolve(cwd, file));
  while (!existsSync4(directory)) {
    const parent = path8.dirname(directory);
    if (parent === directory) return cwd;
    directory = parent;
  }
  return isInsideGitRepository(directory) ? directory : cwd;
}

// core/src/gates/in-flight.ts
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
  for (const run of runs) {
    writeRegisteredAgent(inFlightRegistryOf(run.stateFile, run.sessionId), {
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
  for (const run of runs) {
    forgetAgent(inFlightRegistryOf(run.stateFile, run.sessionId), envelope.agentId);
    recordCompletion(completedAgentsLogOf(run.stateFile, run.sessionId), envelope.agentId);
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
  const run = armedRunsOf(envelope)[0] ?? sessionRunsOf(envelope)[0];
  return run === void 0 ? void 0 : inFlightRegistryOf(run.stateFile, run.sessionId);
}
function armedRunsOf(envelope) {
  return sessionRunsOf(envelope).filter((run) => {
    const content = ownRunState(run.stateFile, run.sessionId);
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
  return path9.join(path9.dirname(envelope.transcriptPath), sessionId, "subagents", `agent-${agentId}.jsonl`);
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
      position: positionOf(stop),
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
    mkdirSync5(path10.dirname(position.tallyFile), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
    writeFileSync2(position.tallyFile, `pushes=${pushes}
${progress.recorded()}`, { mode: OWNER_ONLY_FILE });
    return void 0;
  } catch (cause) {
    return causeOf(cause);
  }
}
function positionOf(stop) {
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
  return path10.join(path10.dirname(journalFile), `${path10.basename(journalFile, ".log")}.pushes`);
}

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

// core/src/state/progress.ts
import path11 from "node:path";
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
    return reviewed === void 0 ? finalReviewNotice(steps, closed) : `Empieza la revisi\xF3n final de ${path11.basename(reviewed)}.`;
  }
  const position = positionOf2(steps, slice);
  const step = steps[position];
  if (step === void 0) return void 0;
  const announced = stateFiles.map(announcementIn).reduce((latest, one) => one.at > latest.at ? one : latest).slice;
  const before = positionOf2(steps, announced);
  const finished = before !== -1 && closed.some((entry) => namesTheSameSlice(entry, announced)) ? `Paso ${before + 1} listo. ` : "";
  return `${finished}Paso ${position + 1} de ${steps.length}${step.title === "" ? "" : `: ${step.title}`}`;
}
function finalReviewNotice(steps, closed) {
  const everyStepClosed = steps.length > 0 && steps.every((step) => closed.some((entry) => namesTheSameSlice(step.slice, entry)));
  if (!everyStepClosed) return "Empieza la revisi\xF3n final.";
  return `${steps.length === 1 ? "El \xFAnico paso est\xE1 listo" : `Los ${steps.length} pasos est\xE1n listos`}. Empieza la revisi\xF3n final.`;
}
function positionOf2(steps, slice) {
  return steps.findIndex((step) => namesTheSameSlice(step.slice, slice));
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
import path12 from "node:path";
var LAUNCH_RISKS = ["low", "high", "none"];
var LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"];
var LAUNCH_ROUTES = ["inline", "fresh", "continued"];
var DEFAULT_LAUNCH_ROUTE = "fresh";
var APPLIER_OUTCOMES = ["done", "blocked", "empty"];
function launchesFileFor(stateFile) {
  return path12.join(runsDirectoryOf(stateFile), "launches.jsonl");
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
import path13 from "node:path";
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
  return path13.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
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
  const named = [];
  for (let position = 0; position < options.length; position += 1) {
    const token = options[position];
    if (token === "-C") {
      directory = physicalPathOf(path14.resolve(directory, options[position + 1] ?? ""));
      position += 1;
      continue;
    }
    const option = REPOSITORY_OPTIONS.find((name) => token === name || token.startsWith(`${name}=`));
    if (option === void 0) continue;
    named.push(token === option ? options[position += 1] ?? "" : token.slice(option.length + 1));
  }
  named.push(...assignments.filter((assignment) => ASSIGNED_REPOSITORY_VARIABLE.test(assignment)).map((assignment) => assignment.slice(assignment.indexOf("=") + 1)));
  return [directory, ...named.map((value) => SPELLED_THROUGH_AN_EXPANSION.test(value) ? void 0 : physicalPathOf(path14.resolve(directory, value)))];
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
  const named = ANSI_C_NAMED_ESCAPES[marker];
  if (named !== void 0) return { text: named, length: 1 };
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
function lineVerdict(commandLine, judge2) {
  let verdict = "clear";
  let tokens = [];
  let stdin = "";
  for (const record of lexShellCommands(commandLine)) {
    switch (record.kind) {
      case "unreadPayload":
        if (verdict === "clear") verdict = "unread";
        break;
      case "commandWord":
        verdict = judge2({ tokens, stdin }, verdict);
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
  return judge2({ tokens, stdin }, verdict);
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
function refusalsReaching(named, isRepository) {
  if (named === void 0) return [UNRESOLVED_DIRECTORY_REFUSAL];
  if (!isRepository) return [`a thin-execution commit runs in a git repository; it refused ${named}, which is none`];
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
    for (const named of reached) {
      const isRepository = named !== void 0 && (named === here || existsSync6(named) && isInsideGitRepository(named));
      const judgedAt = isRepository ? named : cwd;
      const destination = destinations.get(judgedAt) ?? { refusals: [] };
      destination.refusals.push(...refusalsReaching(named, isRepository));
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
  const named = POSIX_CLASS_NAME.exec(pattern.slice(from));
  if (named === null) return GREP_ITSELF_REJECTS_IT;
  const members = POSIX_CLASS_MEMBERS[named[1]];
  if (members === void 0) return GREP_ITSELF_REJECTS_IT;
  const after = from + named[0].length;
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
  const run = liveAutoRunWithoutState(stateFile);
  if (run === void 0) return ALLOWED;
  const lines = [
    `${liveRunStateGone("production deploys and commits are denied until it is re-armed")} Re-arm it before anything else: ${liveRunRearmRemedy(sessionId, run)}.`,
    ...positionLines(journalFileOf(stateFile)),
    ...closingLines(run.auto === RUN_ARMED)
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
function withoutAnyDepthPrefix(named) {
  return named.startsWith(SURFACE_AT_ANY_DEPTH_PREFIX) ? named.slice(SURFACE_AT_ANY_DEPTH_PREFIX.length) : named;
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
    const run = spawnSync3(binaryPath, ["--version"], {
      env: probeEnvironment(environment, probeHome),
      encoding: "utf8",
      timeout: PROBE_TIMEOUT_MILLISECONDS
    });
    return versionFieldOf(`${run.stdout ?? ""}${run.stderr ?? ""}`);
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
  const running = "0.30.0";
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
  const run = routed(PRE_TOOL_USE_GATES, name, request, preToolUseRun, gateErrorRun) ?? routed(SESSION_START_GATES, name, request, sessionStartRun, loudRun) ?? routed(NO_VERDICT_GATES, name, request, sessionEndRun, loudRun) ?? routed(STOP_GATES, name, request, (verdict) => stopRun(verdict, escalated), loudRun);
  return run ?? gateErrorRun(`${THE_GATE_ENTRY_POINT} (unknown gate '${name ?? ""}')`);
}
function runPreToolUseGates(gates, request) {
  const runs = gates.map((gate) => runWith(gate, request, preToolUseRun, gateErrorRun));
  const decisive = runs.find((run) => run.verdict.kind === "deny") ?? runs.find((run) => run.verdict.kind === "gateError") ?? NOTHING_DENIED;
  return {
    ...decisive,
    stderr: runs.map((run) => run.stderr).join(""),
    events: runs.flatMap((run) => run.events)
  };
}
function withStepNotice(run, envelope) {
  if (run.verdict.kind !== "allow" || envelope.agentId !== "") return run;
  try {
    const notice = takeStepNotice(hookSessionId(envelope));
    return notice === void 0 ? run : { ...run, stdout: noticeRun(notice).stdout };
  } catch (cause) {
    return { ...run, stderr: run.stderr + explainedCause(cause) };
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
    const run = transport(outcome.verdict);
    return { ...run, stderr: run.stderr + (outcome.stderr ?? ""), verdict: outcome.verdict, events: outcome.events };
  } catch (cause) {
    return onFailure(gate.errorSubject, cause);
  }
}
function gateErrorRun(subject, cause) {
  const verdict = { kind: "gateError", subject };
  const run = preToolUseRun(verdict);
  return { ...run, stderr: run.stderr + explainedCause(cause), verdict, events: [] };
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

// core/src/install/profile.ts
var EFFORTS = LAUNCH_EFFORTS.filter((effort) => effort !== "default");
var NAMES_NO_EFFORT = `names no effort \u2014 the efforts are ${EFFORTS.join(", ")}`;

// core/src/plan/delta.ts
var PlanDeltaError = class extends Error {
};
function planDeltaOf({ base, next, current }) {
  if (base.length === 0) throw new PlanDeltaError("plan delta requires a non-empty base document");
  if (next.length === 0) throw new PlanDeltaError("plan delta requires a non-empty next document");
  return {
    segments: alignedSegments(sectionsOf2(base), sectionsOf2(next)),
    droppedAmendments: amendmentsIn(current ?? "").filter(({ text }) => !next.includes(text))
  };
}
function renderPlanDelta(delta) {
  return [...segmentReport(delta.segments), ...droppedAmendmentReport(delta.droppedAmendments), ""].join("\n");
}
function planDeltaSummaryOf(delta) {
  return `${segmentSummaryOf(delta.segments)} Dropped amendments: ${delta.droppedAmendments.length}.`;
}
function planDeltaDigestOf(delta) {
  return sha256Hex(renderPlanDelta(delta));
}
var LINE_WITH_TERMINATOR = /[^\n]*\n|[^\n]+$/g;
function sectionsOf2(document) {
  const sections = [];
  const occurrences = /* @__PURE__ */ new Map();
  const nextOccurrence = (scope) => {
    const scopeId = JSON.stringify(scope);
    const occurrence = (occurrences.get(scopeId) ?? 0) + 1;
    occurrences.set(scopeId, occurrence);
    return occurrence;
  };
  let enclosing;
  for (const line of document.match(LINE_WITH_TERMINATOR) ?? []) {
    const heading = headingTextOf(line);
    const slice = sliceLabelOpening(line);
    if (heading !== void 0) {
      const name = slice ?? heading;
      enclosing = { kind: "heading", heading: name, occurrence: nextOccurrence([name]) };
      sections.push({ key: enclosing, body: line });
    } else if (slice !== void 0 && enclosing !== void 0) {
      const occurrence = nextOccurrence([enclosing.heading, enclosing.occurrence, slice]);
      sections.push({ key: { kind: "slice", section: enclosing, slice, occurrence }, body: line });
    } else {
      const open = sections.at(-1);
      if (open === void 0) sections.push({ key: { kind: "preamble" }, body: line });
      else open.body += line;
    }
  }
  return sections.map(({ key, body }) => ({ key, alignmentId: JSON.stringify(key), body }));
}
function headingTextOf(line) {
  const bare = withoutTerminator(line);
  const marker = MARKDOWN_HEADING.exec(bare);
  return marker === null ? void 0 : bare.slice(marker[0].length).trim();
}
function withoutTerminator(text) {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}
function alignedSegments(baseSections, nextSections) {
  const baseIds = baseSections.map(({ alignmentId }) => alignmentId);
  const nextIds = nextSections.map(({ alignmentId }) => alignmentId);
  const keptInOrder = idsKeptInOrder(baseIds, nextIds);
  const pendingRemovals = baseSections.flatMap(
    ({ key, alignmentId, body }, basePosition) => nextIds.includes(alignmentId) ? [] : [{ kind: "removed", key, base: body, basePosition }]
  );
  const segments = [];
  nextSections.forEach((section, nextPosition) => {
    const basePosition = baseIds.indexOf(section.alignmentId);
    if (basePosition === -1) {
      segments.push({ kind: "added", key: section.key, next: section.body, nextPosition });
      return;
    }
    const moved = !keptInOrder.has(section.alignmentId);
    if (!moved) {
      const removedBefore = pendingRemovals.filter((removal) => removal.basePosition < basePosition);
      segments.push(...pendingRemovals.splice(0, removedBefore.length));
    }
    segments.push(alignedSegment(baseSections[basePosition], section, { basePosition, nextPosition, moved }));
  });
  return [...segments, ...pendingRemovals];
}
function idsKeptInOrder(baseIds, nextIds) {
  const sharedBase = baseIds.filter((id) => nextIds.includes(id));
  const sharedNext = nextIds.filter((id) => baseIds.includes(id));
  const kept = sequenceDiffOf(sharedBase, sharedNext).filter(({ change }) => change === "kept");
  return new Set(kept.map(({ line }) => line));
}
function alignedSegment(baseSection, nextSection, placement) {
  const fields = { key: nextSection.key, base: baseSection.body, next: nextSection.body, ...placement };
  if (baseSection.body === nextSection.body) return { kind: "unchanged", ...fields };
  const onlyWhitespaceDiffers = collapsedWhitespace(baseSection.body) === collapsedWhitespace(nextSection.body);
  const kind = onlyWhitespaceDiffers ? "format-only" : "changed";
  return { kind, lines: sequenceDiffOf(linesOf(baseSection.body), linesOf(nextSection.body)), ...fields };
}
function linesOf(body) {
  return withoutTerminator(body).split("\n");
}
function sequenceDiffOf(base, next) {
  const width = next.length + 1;
  const commonFrom = new Uint32Array((base.length + 1) * width);
  const common = (baseAt2, nextAt2) => commonFrom[baseAt2 * width + nextAt2] ?? 0;
  for (let baseAt2 = base.length - 1; baseAt2 >= 0; baseAt2 -= 1) {
    for (let nextAt2 = next.length - 1; nextAt2 >= 0; nextAt2 -= 1) {
      commonFrom[baseAt2 * width + nextAt2] = base[baseAt2] === next[nextAt2] ? common(baseAt2 + 1, nextAt2 + 1) + 1 : Math.max(common(baseAt2 + 1, nextAt2), common(baseAt2, nextAt2 + 1));
    }
  }
  const changes = [];
  let baseAt = 0;
  let nextAt = 0;
  while (baseAt < base.length && nextAt < next.length) {
    if (base[baseAt] === next[nextAt]) {
      changes.push({ change: "kept", line: base[baseAt] });
      baseAt += 1;
      nextAt += 1;
    } else if (common(baseAt + 1, nextAt) >= common(baseAt, nextAt + 1)) {
      changes.push({ change: "removed", line: base[baseAt] });
      baseAt += 1;
    } else {
      changes.push({ change: "added", line: next[nextAt] });
      nextAt += 1;
    }
  }
  return [
    ...changes,
    ...base.slice(baseAt).map((line) => ({ change: "removed", line })),
    ...next.slice(nextAt).map((line) => ({ change: "added", line }))
  ];
}
var AMENDMENT_OPENING = new RegExp(`^## (${EXECUTION_AMENDMENT_HEADING}|${PLAN_MODE_FEEDBACK_HEADING}) \u2014 (\\S+)$`);
var AMENDMENT_METADATA_THEN_TEXT = /^\n(?:- [^\n]*\n)+\n([\s\S]*)$/;
function amendmentsIn(current) {
  const opened = [];
  for (const line of current.split("\n")) {
    const opening = AMENDMENT_OPENING.exec(line);
    if (opening === null) opened.at(-1)?.lines.push(line);
    else opened.push({ heading: opening[1], sliceId: opening[2], lines: [] });
  }
  return opened.map(({ heading, sliceId, lines }) => {
    const metadataThenText = AMENDMENT_METADATA_THEN_TEXT.exec(lines.join("\n"));
    if (metadataThenText === null) {
      throw new PlanDeltaError(
        `current.md amendment "${heading} \u2014 ${sliceId}" carries no metadata block before its text`
      );
    }
    return { heading, sliceId, text: metadataThenText[1].trimEnd() };
  });
}
var SEGMENT_KINDS = ["changed", "added", "removed", "format-only", "unchanged"];
function segmentReport(segments) {
  const differing = segments.filter(differs);
  if (differing.length === 0) return [segmentSummaryOf(segments)];
  const unchanged = segments.filter((segment) => segment.kind === "unchanged" && !segment.moved);
  return [
    segmentSummaryOf(segments),
    ...unchanged.length === 0 ? [] : [`Unchanged: ${unchanged.map(({ key }) => labelOf(key)).join(", ")}.`],
    ...differing.flatMap((segment) => [
      `${segment.kind} ${labelOf(segment.key)}${isMoved(segment) ? ", moved" : ""}`,
      ...signedLinesOf(segment).map((line) => `  ${line}`)
    ])
  ];
}
function segmentSummaryOf(segments) {
  if (!segments.some(differs)) return `No changes: the new plan matches the base in all ${segments.length} sections.`;
  const counts = SEGMENT_KINDS.map((kind) => `${segments.filter((segment) => segment.kind === kind).length} ${kind}`);
  return `Plan delta: ${counts.join(", ")}, ${segments.filter(isMoved).length} moved.`;
}
function differs(segment) {
  return segment.kind !== "unchanged" || segment.moved;
}
function isMoved(segment) {
  return segment.kind !== "added" && segment.kind !== "removed" && segment.moved;
}
function labelOf(key) {
  if (key.kind === "preamble") return "preamble";
  if (key.kind === "slice") {
    return `${key.slice}${key.occurrence === 1 ? "" : ` #${key.occurrence}`} in ${labelOf(key.section)}`;
  }
  return key.occurrence === 1 ? `"${key.heading}"` : `"${key.heading}" #${key.occurrence}`;
}
function signedLinesOf(segment) {
  if (segment.kind === "added") return linesOf(segment.next).map((line) => `+ ${line}`);
  if (segment.kind === "removed") return linesOf(segment.base).map((line) => `- ${line}`);
  if (segment.kind === "unchanged") return [];
  return segment.lines.flatMap(({ change, line }) => {
    if (change === "kept") return [];
    return [`${change === "added" ? "+" : "-"} ${line}`];
  });
}
function droppedAmendmentReport(amendments) {
  if (amendments.length === 0) return ["Dropped amendments: none."];
  return [
    `Dropped amendments: ${amendments.length}.`,
    ...amendments.flatMap(({ heading, sliceId, text }) => [
      `- ${heading} \u2014 ${sliceId}`,
      ...text.split("\n").map((line) => `  ${line}`)
    ])
  ];
}

// core/src/routes/render.ts
var OPENCODE_HOOKS = [
  "execute.before",
  "context",
  "compaction",
  "cleanup"
];
function openCodeRoutes() {
  return GATE_ROWS.filter((row) => row.wiring.opencode === "wired").map((row) => {
    const matcher = matcherFor("opencode", row);
    return {
      hook: openCodeHookNamed(row.mechanism.opencode, row.gate),
      gate: row.gate,
      matcher: matcher === "" ? matcher : wholeToolName(matcher),
      allow: row.gate === "unknown" ? toolNamesFor("opencode", "unknown") : []
    };
  });
}
function openCodeHookNamed(mechanism, gate) {
  const hook = OPENCODE_HOOKS.find((candidate) => candidate === mechanism);
  if (hook === void 0) throw new Error(`gate ${gate} names no OpenCode hook the adapter routes: ${mechanism}`);
  return hook;
}

// opencode/plugin/oso/identity.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync8, readFileSync as readFileSync5, statSync as statSync5 } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
function deriveRootId(cwd) {
  const meta = findGitMetadata(cwd);
  return hashId(meta === null ? resolve(cwd) : meta.gitDir);
}
function commonDirOf(cwd) {
  const meta = findGitMetadata(cwd);
  return meta === null ? "" : meta.commonDir;
}
function publishIdentity(cwd) {
  return { OSO_AGENT: deriveRootId(cwd) };
}
function findGitMetadata(cwd) {
  let dir = resolve(cwd);
  for (; ; ) {
    const dotGit = join(dir, ".git");
    if (existsSync8(dotGit)) {
      let isDir = false;
      try {
        isDir = statSync5(dotGit).isDirectory();
      } catch {
        isDir = false;
      }
      if (isDir) {
        if (isRealGitDir(dotGit)) {
          return { gitDir: dotGit, commonDir: dotGit, isWorktree: false };
        }
      } else {
        const gitDir = worktreeGitDir(dotGit, dir);
        if (gitDir !== null) {
          return { gitDir, commonDir: stripWorktreesSuffix(gitDir), isWorktree: true };
        }
      }
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}
function isRealGitDir(dotGit) {
  return existsSync8(join(dotGit, "HEAD")) && existsSync8(join(dotGit, "objects"));
}
function worktreeGitDir(dotGit, baseDir) {
  let content;
  try {
    content = readFileSync5(dotGit, "utf8");
  } catch {
    return null;
  }
  const line = content.split("\n")[0]?.trim() ?? "";
  if (!line.startsWith("gitdir:")) {
    return null;
  }
  const raw = line.slice("gitdir:".length).trim();
  if (raw === "") {
    return null;
  }
  const path27 = isAbsolute(raw) ? raw : join(baseDir, raw);
  return resolve(path27);
}
function stripWorktreesSuffix(gitDir) {
  const marker = `${sep}worktrees${sep}`;
  const idx = gitDir.lastIndexOf(marker);
  if (idx === -1) {
    return gitDir;
  }
  return gitDir.slice(0, idx);
}
function hashId(input) {
  return createHash2("sha256").update(input).digest("hex").slice(0, 16);
}

// opencode/plugin/oso/ownership.ts
var parents = /* @__PURE__ */ new Map();
var WRITING_OSO_STATE_VERBS = /* @__PURE__ */ new Set([
  "set",
  "clear",
  "close",
  "close-slice",
  "reopen-slice",
  "accept-changes",
  "resume",
  "capture-plan",
  "approve-plan",
  "cancel-plan",
  "amend-plan",
  "child-plan",
  "restore-plan",
  "deny-pattern",
  "verify",
  "review",
  "mark",
  "env-report",
  "applier-launch",
  "applier-done",
  "plan-delta",
  "cancel-delta",
  "strong-launch"
]);
var WRITING_GIT_VERBS = /* @__PURE__ */ new Set([
  "add",
  "commit",
  "commit-tree",
  "update-ref",
  "push",
  "merge",
  "rebase",
  "reset",
  "cherry-pick",
  "checkout",
  "switch",
  "restore",
  "stash",
  "apply",
  "am",
  "rm",
  "mv",
  "clean"
]);
var GIT_OPTIONS_WITH_A_VALUE = /* @__PURE__ */ new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
var WRITING_TOOLS = /^(edit|write|patch|.*fix_apply)$/u;
function recordSessionParent(sessionID, parentID) {
  if (sessionID !== "" && parentID !== void 0 && parentID !== "") parents.set(sessionID, parentID);
}
function hostSessionOf(directory) {
  return readValue(stateFileFor(directory), "host_session") ?? "";
}
function recordHostSession(repositories, owner, sessionID) {
  for (const repository of repositories) writeStateValues(repository, owner, [`host_session=${sessionID}`]);
}
function sessionBelongsToPlan(sessionID, holder) {
  const seen = /* @__PURE__ */ new Set();
  for (let current = sessionID; current !== void 0 && !seen.has(current); current = parents.get(current)) {
    if (current === holder) return true;
    seen.add(current);
  }
  return false;
}
function isForeignToPlan(sessionID, directory) {
  const holder = hostSessionOf(directory);
  return holder !== "" && sessionID !== "" && !sessionBelongsToPlan(sessionID, holder);
}
function foreignPlanMessage(holder) {
  return `oso-code: session ${holder} holds this worktree's plan, so this session does not write in it. Work from a worktree of its own (git worktree add), or ask the operator to run oso-state adopt here.`;
}
function ownershipRefusal(input, output) {
  const sessionID = input.sessionID ?? "";
  const directory = input.cwd ?? process.cwd();
  const holder = hostSessionOf(directory);
  if (holder === "" || sessionID === "" || sessionBelongsToPlan(sessionID, holder)) return void 0;
  return writesTheWorktree(input.tool, output.args ?? {}) ? foreignPlanMessage(holder) : void 0;
}
function writesTheWorktree(tool, args) {
  if (WRITING_TOOLS.test(tool)) return true;
  if (tool !== "shell") return false;
  const command = typeof args["command"] === "string" ? args["command"] : typeof args["script"] === "string" ? args["script"] : "";
  return command.split(/[;&|\n]+/u).some(segmentWrites);
}
function segmentWrites(segment) {
  const tokens = segment.trim().split(/\s+/u).map((token) => token.replace(/^["']+|["']+$/gu, ""));
  const osoState = tokens.findIndex((token) => /(?:^|\/)oso-state\}?$|^\$\{?OSO_STATE_BIN/u.test(token));
  if (osoState !== -1) return WRITING_OSO_STATE_VERBS.has(verbAfter(tokens, osoState, /* @__PURE__ */ new Set(["--session", "--repo"])) ?? "");
  const git = tokens.findIndex((token) => token === "git" || token.endsWith("/git"));
  if (git !== -1) return WRITING_GIT_VERBS.has(verbAfter(tokens, git, GIT_OPTIONS_WITH_A_VALUE) ?? "");
  return false;
}
function verbAfter(tokens, at, optionsWithAValue) {
  for (let index = at + 1; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (optionsWithAValue.has(token)) index += 1;
    else if (!token.startsWith("-")) return token;
  }
  return void 0;
}

// opencode/plugin/oso/plan-state.ts
function approvedPlanFor(directory, owner) {
  const approval = stateKeyOf(directory, "plan_approval");
  if (approval !== "approved") {
    return {
      kind: "unapproved",
      detail: `this repository's plan approval reads ${approval === "" ? "nothing at all" : `"${approval}"`}`
    };
  }
  const presenter = stateKeyOf(directory, "plan_approval_session");
  if (presenter !== owner) {
    return {
      kind: "unapproved",
      detail: `the approved plan is owned by ${presenter === "" ? "no recorded identity" : presenter}, not by ${owner}`
    };
  }
  return { kind: "approved", digest: stateKeyOf(directory, "plan_approval_digest") };
}
function stateKeyOf(directory, key) {
  return readValue(stateFileFor(directory), key) ?? "";
}

// opencode/plugin/oso/tool.ts
var DIRECT_CALL = { codemode: false };
function messageOf2(error) {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string" && error !== "") {
    return error;
  }
  const record = error;
  return nonEmptyText(record?.message) ?? nonEmptyText(record?.data?.message) ?? nonEmptyText(record?.name) ?? `an unnamed failure: ${JSON.stringify(error)}`;
}
function nonEmptyText(value) {
  return typeof value === "string" && value !== "" ? value : void 0;
}

// opencode/plugin/oso/approval.ts
var PLAN_APPROVAL_TOOL_ID = "oso_plan_approve";
var PLAN_CANCEL_TOOL_ID = "oso_plan_cancel";
function planApprovalTool(host) {
  return {
    name: PLAN_APPROVAL_TOOL_ID,
    description: "The approval gate for the oso-code plan mode's phases 1 through 5. Deliver the complete phase-5 document as turn-ending plain text first, then call this tool in a later turn carrying those exact bytes. The operator's answer to the authorization prompt this raises IS the approval: a grant records the approved plan and opens the amendment lane against it, and a refusal comes back as an error approving nothing \u2014 the presentation captured before the prompt stays on disk unpromoted, so this repository is left exactly as unapproved as it was. Nothing this session says or writes can stand in for that answer, and no earlier grant carries over to a later call. When a plan is already held and you pass a changed document, the first call returns the delta the harness computed and changes no plan state. Relay that delta as turn-ending text. Then, once the operator's next message opens a later turn, call again with the identical plan to raise the authorization prompt. The grant binds the digest of the full new document.",
    input: {
      type: "object",
      properties: {
        plan: {
          type: "string",
          description: "The complete phase-5 document, byte for byte as the operator just read it."
        }
      },
      required: ["plan"]
    },
    options: DIRECT_CALL,
    execute: async (input, call) => approveOnOperatorGrant(host, planDocumentOf(input), call)
  };
}
function planCancelTool(host) {
  return {
    name: PLAN_CANCEL_TOOL_ID,
    description: "Abandons the approved plan this repository is executing, in every repository its slices name, at the operator's explicit request and never on your own reading of one. The operator's answer to the authorization prompt this raises IS the abandonment. A grant writes mode=plan, active_slice=none, verify_green=false and plan_approval=cancelled, which closes the edit and commit gates and leaves nothing for the amendment lane to amend; the approved document, the run's own markers and every other state key are left exactly as they stand. Call it only when the operator asks to abandon the plan, never to unstick a denied tool call.",
    input: { type: "object", properties: {}, required: [] },
    options: DIRECT_CALL,
    execute: async (_input, call) => cancelOnOperatorGrant(host, call)
  };
}
function refuseAForeignSession(call, directory, toolId) {
  if (isForeignToPlan(call.sessionID, directory)) {
    throw new Error(`${toolId} raised no prompt: ${foreignPlanMessage(hostSessionOf(directory))}`);
  }
}
async function approveOnOperatorGrant(host, plan, call) {
  const directory = await host.directoryOf(call.sessionID);
  refuseAForeignSession(call, directory, PLAN_APPROVAL_TOOL_ID);
  const owner = deriveRootId(directory);
  const presentation = { host, call, directory, owner, digest: sha256Hex(plan), plan, targets: repositoriesToHold(directory, plan) };
  const held = heldPlanReadingOf(directory, owner);
  if (held.kind === "unreadable") return approveTheWholePlan(presentation, held.cause);
  if (held.kind === "none") return approveTheWholePlan(presentation);
  if (held.plan.digest === presentation.digest) {
    return held.plan.approval === "approved" ? alreadyApproved(presentation) : approveTheWholePlan(presentation);
  }
  const operatorTurn = await operatorTurnOf(host, call);
  const presented = presentedPlanOf(held.anchor);
  if (presented?.digest !== presentation.digest || presented.base !== held.plan.digest) {
    return presentTheDelta(presentation, held, operatorTurn);
  }
  if (presented.turn === operatorTurn) {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} returned the delta for this document earlier in this same operator turn. Relay it to the operator as turn-ending plain text, wait for the operator's next message, and only then call again with the identical plan.`);
  }
  return supersedeOnOperatorGrant(presentation, held);
}
function repositoriesToHold(directory, plan) {
  let named;
  try {
    named = repositoriesOfPlan(plan, directory);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} raised no prompt: ${err.message}`);
  }
  if (isInsideGitRepository(directory)) return [directory, ...named];
  if (named.length === 0) {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} raised no prompt: the plan names no repository. ${directory} is no git repository and is never armed, so a plan approved from it names each repository it changes on its slices' Repo.`);
  }
  return named;
}
function heldPlanReadingOf(directory, owner) {
  try {
    if (isInsideGitRepository(directory)) return heldIn(directory, (held) => previousRepositoriesOf(directory, held));
    const folder = plannedFromFolderOf(directory, owner);
    if (folder.kind === "none") return folder;
    if (folder.kind === "disagreeing") {
      throw new Error(`${PLAN_APPROVAL_TOOL_ID} cannot tell which plan ${directory} holds: the repositories planned from it hold different plans (${folder.digests.join(", ")}). Abandon the stale one in its repository first.`);
    }
    return heldIn(folder.anchor, () => folder.repositories);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return { kind: "unreadable", cause: err.message };
  }
}
function heldIn(anchor, previousOf) {
  const held = heldPlanOf(anchor);
  return held.kind === "none" ? held : { kind: "held", anchor, plan: held, previous: previousOf(held) };
}
async function operatorTurnOf(host, call) {
  const unresolved = (cause) => new Error(`${PLAN_APPROVAL_TOOL_ID} cannot tell which operator message started this turn: ${cause}`);
  const messages = await host.session.context({ sessionID: call.sessionID }).catch((err) => {
    throw unresolved(`the host session API failed: ${messageOf2(err)}`);
  });
  const calling = messages.findIndex((message) => message.id === call.messageID);
  if (calling === -1) throw unresolved(`the calling message ${call.messageID} is not in the session`);
  const operatorMessage = messages.slice(0, calling).filter((message) => message.type === "user").at(-1);
  if (operatorMessage === void 0) throw unresolved(`no operator message precedes the calling message ${call.messageID}`);
  return operatorMessage.id;
}
async function approveTheWholePlan(presentation, unavailableDelta) {
  const { host, call, directory, owner, digest, plan, targets } = presentation;
  refuseReplacingWhereItLands(targets);
  const [home = directory, ...others] = targets;
  const elsewhere = targets.filter((one) => one !== directory);
  runCapturePlan(home, owner, digest, plan, directory);
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, { digest, characters: plan.length, ...elsewhere.length > 0 ? { repositories: elsewhere } : {} });
  promoteThePresentedPlan(home, owner, digest);
  publishInto(others, directory, owner, digest, plan);
  recordHostSession(targets, owner, call.sessionID);
  const granted = `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}. Execution may begin against that exact document, and the operational plan is amendable under ${owner}.` + publishedNote(elsewhere);
  const metadata = { digest, owner, session: call.sessionID };
  if (unavailableDelta === void 0) return { content: granted, metadata };
  return {
    content: `The plan delta was unavailable, so the whole plan went to the operator instead: ${unavailableDelta}. Tell the operator the delta was unavailable and why. ${granted}`,
    metadata: { ...metadata, deltaUnavailable: unavailableDelta }
  };
}
function alreadyApproved({ call, directory, owner, digest, plan, targets }) {
  const missing = targets.filter((repository) => !holdsApproved(repository, digest));
  publishInto(missing, directory, owner, digest, plan);
  const repaired = missing.length === 0 ? " approved plan, so nothing changed." : ` approved plan; the grant it already carries was published into ${missing.join(", ")}, which lacked it.`;
  return {
    content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: the plan document whose digest is ${digest} is already the${repaired}`,
    metadata: { digest, owner, session: call.sessionID }
  };
}
async function presentTheDelta(presentation, { anchor, plan: held }, operatorTurn) {
  const delta = deltaAgainst(held, presentation.plan);
  recordThePresentation(presentation, anchor, operatorTurn);
  const metadata = { step: "delta", digest: presentation.digest, base: held.digest, ...deltaMetadataOf(delta) };
  const callAgain = `Then, once the operator's next message opens a LATER turn, call ${PLAN_APPROVAL_TOOL_ID} again with the identical plan bytes. This call changed no plan state, and the held plan whose digest is ${held.digest} stays in force.`;
  if (delta.kind === "unavailable") {
    return {
      content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: a plan is already held, but the delta could not be computed: ${delta.cause}. The operator already has the whole plan as your own turn-ending text, so tell them the delta was unavailable and why, and that confirming will approve the whole new document. ${callAgain}`,
      metadata
    };
  }
  return {
    content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: a plan is already held, so this call returns the delta the harness computed. Relay the delta below to the operator VERBATIM as turn-ending plain text. ${callAgain}

${delta.text}`,
    metadata
  };
}
async function supersedeOnOperatorGrant(presentation, { anchor, plan: held, previous }) {
  const { host, call, directory, owner, digest, plan, targets } = presentation;
  refuseReplacingWhereItLands(targets);
  const delta = deltaAgainst(held, plan);
  const summary = delta.kind === "computed" ? { summary: delta.summary } : {};
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, {
    digest,
    characters: plan.length,
    base: held.digest,
    ...deltaMetadataOf(delta),
    ...summary
  });
  abandonIn(previous.filter((repository) => !targets.includes(repository)), owner, held.digest);
  if (targets.includes(anchor)) supersedeTheHeldPlan(anchor, owner, digest);
  else if (held.approval === "pending") withdrawThePendingPlan(anchor, owner, held.digest);
  const others = targets.filter((repository) => repository !== anchor);
  publishInto(others, directory, owner, digest, plan);
  recordHostSession(targets, owner, call.sessionID);
  const through = delta.kind === "computed" ? `through the delta whose digest is ${delta.digest}` : `with no delta digest, because the delta could not be computed: ${delta.cause}`;
  return {
    content: `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}, over the base plan whose digest is ${held.digest}, ${through}. The new document superseded the previous plan, whose snapshot stays on disk as history, and the operational plan is amendable under ${owner}. Update the Engram oso/{change}/plan topic with the new document.${publishedNote(others)}`,
    metadata: { digest, owner, session: call.sessionID, base: held.digest, ...deltaMetadataOf(delta) }
  };
}
function deltaAgainst(held, plan) {
  try {
    const delta = planDeltaOf({ base: held.document, next: plan, current: held.current });
    return {
      kind: "computed",
      text: renderPlanDelta(delta),
      digest: planDeltaDigestOf(delta),
      summary: planDeltaSummaryOf(delta)
    };
  } catch (err) {
    if (!(err instanceof PlanDeltaError)) throw err;
    return { kind: "unavailable", cause: err.message };
  }
}
function deltaMetadataOf(delta) {
  return delta.kind === "computed" ? { deltaDigest: delta.digest } : { deltaUnavailable: delta.cause };
}
async function cancelOnOperatorGrant(host, call) {
  const directory = await host.directoryOf(call.sessionID);
  refuseAForeignSession(call, directory, PLAN_CANCEL_TOOL_ID);
  const owner = deriveRootId(directory);
  const held = heldPlanReadingOf(directory, owner);
  if (held.kind === "unreadable") throw new Error(`${PLAN_CANCEL_TOOL_ID} cannot read the held plan: ${held.cause}`);
  const anchor = held.kind === "held" ? held.anchor : directory;
  const approved = approvedPlanFor(anchor, owner);
  if (approved.kind !== "approved") {
    throw new Error(`${PLAN_CANCEL_TOOL_ID} has no approved plan to abandon: ${approved.detail}`);
  }
  const others = held.kind === "held" ? held.previous.filter((repository) => repository !== anchor) : [];
  const elsewhere = anchor === directory ? others : [anchor, ...others];
  await askOperator(host, call, PLAN_CANCEL_TOOL_ID, approved.digest, { digest: approved.digest, ...elsewhere.length > 0 ? { repositories: elsewhere } : {} });
  const abandoned = abandonIn(others, owner, approved.digest);
  abandonTheApprovedPlan(anchor, owner, approved.digest);
  const reached = anchor === directory ? abandoned : [anchor, ...abandoned];
  return {
    content: `The operator granted ${PLAN_CANCEL_TOOL_ID} for the approved plan whose digest is ${approved.digest}. Its state now reads plan_approval=cancelled beside the disarmed triple, so no slice is armed, no commit passes the green gate and no amendment lands; the approved document itself is untouched.` + (reached.length === 0 ? "" : ` The same abandonment was recorded in ${reached.join(", ")}.`),
    metadata: { digest: approved.digest, session: call.sessionID }
  };
}
function askOperator(host, call, action, digest, metadata) {
  return host.permission.assert({
    sessionID: call.sessionID,
    agent: call.agent,
    action,
    resources: [digest],
    metadata,
    source: { type: "tool", messageID: call.messageID, id: call.id }
  });
}
function promoteThePresentedPlan(directory, owner, digest) {
  try {
    runApprovePlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError) && !(err instanceof PlanFailure)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not record the operator's approval: ${err.message}`);
  }
}
function recordThePresentation({ owner, digest, plan }, anchor, operatorTurn) {
  try {
    runPresentPlan(anchor, owner, digest, plan, operatorTurn);
  } catch (err) {
    if (!(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not present the changed plan: ${err.message}`);
  }
}
function supersedeTheHeldPlan(directory, owner, digest) {
  try {
    runSupersedePlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not record the operator's approval: ${err.message}`);
  }
}
function abandonTheApprovedPlan(directory, owner, digest) {
  try {
    runCancelApprovedPlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_CANCEL_TOOL_ID} did not abandon the plan: ${err.message}`);
  }
}
function withdrawThePendingPlan(repository, owner, digest) {
  try {
    runCancelPlan(repository, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} could not withdraw the pending plan from ${repository}: ${err.message}`);
  }
}
function refuseReplacingWhereItLands(targets) {
  for (const repository of targets) refuseReplacingAHeldPlanWhileASliceIsActive(repository, PLAN_APPROVAL_TOOL_ID);
}
function holdsApproved(repository, digest) {
  try {
    const held = heldPlanOf(repository);
    return held.kind === "held" && held.approval === "approved" && held.digest === digest;
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return false;
  }
}
function previousRepositoriesOf(directory, held) {
  try {
    return repositoriesOfPlan(held.document, held.root ?? directory);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return [];
  }
}
function abandonIn(repositories, owner, digest) {
  const holding = repositories.filter((one) => holdsApproved(one, digest));
  for (const repository of holding) abandonTheApprovedPlan(repository, owner, digest);
  return holding;
}
function publishInto(repositories, root, owner, digest, plan) {
  for (const repository of repositories.filter((one) => !holdsApproved(one, digest))) {
    try {
      runCapturePlan(repository, owner, digest, plan, root);
      runApprovePlan(repository, owner, digest);
    } catch (err) {
      if (!(err instanceof PlanApprovalError) && !(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
      throw new Error(`${PLAN_APPROVAL_TOOL_ID} recorded the grant here but could not publish it into ${repository}: ${err.message}`);
    }
  }
}
function publishedNote(repositories) {
  return repositories.length === 0 ? "" : ` The same approval was published into ${repositories.join(", ")}.`;
}
function planDocumentOf(args) {
  const plan = args?.plan;
  if (typeof plan !== "string" || plan.trim() === "") {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} needs the plan document it is asking the operator to approve`);
  }
  return plan;
}

// opencode/plugin/oso/gates.ts
import path26 from "node:path";

// opencode/plugin/oso/installed-tree.ts
import { dirname as dirname2, resolve as resolve2 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function stateBinPath2() {
  const explicit = process.env.OSO_STATE_BIN;
  if (explicit !== void 0 && explicit !== "") {
    return explicit;
  }
  return resolve2(dirname2(fileURLToPath2(import.meta.url)), "..", "bin", "oso-state");
}

// opencode/plugin/oso/gates.ts
var routes = openCodeRoutes();
var denyVerdict = (message) => ({
  kind: "deny",
  message
});
var blockVerdict = (message) => ({
  kind: "block",
  message
});
var allowVerdict = { kind: "allow", message: "" };
function callerFor(directory) {
  return { host: "opencode", agentSession: publishIdentity(directory).OSO_AGENT, stateBin: stateBinPath2() };
}
function composeEnvelope(input, output) {
  const cwd = input.cwd ?? process.cwd();
  const args = output.args ?? {};
  const { path: targetPath, patchText, workdir } = args;
  return hostEnvelope(callerFor(cwd), {
    sessionId: input.sessionID ?? "",
    cwd: typeof workdir === "string" && workdir !== "" ? path26.resolve(cwd, workdir) : cwd,
    toolName: input.tool,
    commandLine: commandLineFor(args),
    filePath: typeof targetPath === "string" ? targetPath : "",
    patchText: typeof patchText === "string" ? patchText : ""
  });
}
function composeLifecycleEnvelope(input) {
  return hostEnvelope(callerFor(input.directory), {
    sessionId: input.sessionID,
    cwd: input.directory,
    source: input.moment === "end" ? "" : input.moment
  });
}
function commandLineFor(args) {
  const script = args.script;
  if (typeof script === "string") {
    return script;
  }
  const command = args.command;
  if (typeof command === "string") {
    return command;
  }
  return "";
}
function matchesTool(matcher, tool) {
  return routeMatcher(matcher).test(tool);
}
function assertGateRoutesCompile(gateRoutes) {
  for (const route of gateRoutes) {
    routeMatcher(route.matcher);
  }
}
function routeMatcher(matcher) {
  try {
    return new RegExp(matcher);
  } catch (err) {
    throw new Error(
      `the installed gate route table carries a matcher no regular expression compiles from: ${JSON.stringify(matcher)} (${messageOf2(err)})`
    );
  }
}
function routeForGate(gateRoutes, gate) {
  return gateRoutes.find((route) => route.gate === gate);
}
function argvFor(route) {
  return route.allow.length > 0 ? [route.gate, "--allow", route.allow.join("|")] : [route.gate];
}
function judge(route, envelope) {
  try {
    const run = runGate(argvFor(route), envelope);
    for (const event of run.events) {
      logEvent(event);
    }
    return { kind: "judged", verdict: run.verdict, stderr: run.stderr };
  } catch (err) {
    return { kind: "unusable", detail: `the ${route.gate} gate could not run: ${messageOf2(err)}` };
  }
}
function failureDetail(gate, stderr) {
  const reported = stderr.trim();
  return reported !== "" ? reported : `oso-code: gate ${gate} failed unexpectedly and reported no cause`;
}
function runToolGate(route, input, output) {
  const judged = judge(route, composeEnvelope(input, output));
  if (judged.kind === "unusable") {
    return blockVerdict(`oso-code: ${judged.detail}`);
  }
  if (judged.verdict.kind === "deny") {
    return denyVerdict(judged.verdict.message);
  }
  if (judged.verdict.kind === "gateError") {
    return blockVerdict(failureDetail(route.gate, judged.stderr));
  }
  return allowVerdict;
}
function firstToolGateRefusal(input, output) {
  const foreign = ownershipRefusal(input, output);
  if (foreign !== void 0) {
    return foreign;
  }
  for (const route of routes) {
    if (route.hook !== "execute.before" || !matchesTool(route.matcher, input.tool)) {
      continue;
    }
    const verdict = runToolGate(route, input, output);
    if (verdict.kind !== "allow") {
      return verdict.message;
    }
  }
  return void 0;
}
function runAdvisoryGate(route, input) {
  const judged = judge(route, composeLifecycleEnvelope(input));
  if (judged.kind === "unusable") {
    return { kind: "failed", detail: judged.detail };
  }
  if (judged.verdict.kind === "gateError") {
    return { kind: "failed", detail: failureDetail(route.gate, judged.stderr) };
  }
  return judged.verdict.kind === "context" ? { kind: "context", text: judged.verdict.additionalContext } : { kind: "silent" };
}
function runCreatedSessionAnchor(event, directory) {
  const { sessionID = "", parentID = "" } = event.data ?? {};
  const route = routeForGate(routes, "reanchor");
  if (event.type !== "session.created" || sessionID === "" || parentID !== "" || route === void 0) {
    return void 0;
  }
  return runAdvisoryGate(route, { sessionID, directory, moment: "startup" });
}

// opencode/plugin/oso/trace.ts
var TRACE_SINK_ORDER = ["state", "log"];
function recordTrace(input) {
  const severity = input.severity ?? "advisory";
  const results = [];
  let stateSinkBroken = false;
  for (const sink of TRACE_SINK_ORDER) {
    if (sink === "state") {
      const ok = tryStateSink(input.origin, input.detail, input.sessionID);
      stateSinkBroken = !ok;
      results.push({ sink, ok });
      continue;
    }
    results.push({ sink, ok: tryLogSink(input.origin, input.detail, severity, stateSinkBroken) });
  }
  return results;
}
function tryStateSink(origin, detail, sessionID) {
  if (sessionID === void 0 || sessionID === "") {
    return false;
  }
  try {
    return logEvent({ event: origin, session: sessionID, command: detail });
  } catch {
    return false;
  }
}
function tryLogSink(origin, detail, severity, stateSinkBroken) {
  try {
    const stateNote = stateSinkBroken ? " (state sink also failed)" : "";
    console.error(`oso-code: [${severity}] ${origin}: ${detail}${stateNote}`);
    return true;
  } catch {
    return false;
  }
}

// opencode/plugin/oso/continuation-rail.ts
var ENDING_EVENTS = /* @__PURE__ */ new Set([
  "session.idle",
  "session.deleted",
  "session.execution.failed",
  "session.execution.interrupted"
]);
var childSessions = /* @__PURE__ */ new Map();
var driving = /* @__PURE__ */ new Set();
var heldRuns = /* @__PURE__ */ new Map();
function trackSessionEvent(event, nowMs = Date.now()) {
  const { sessionID = "", parentID = "" } = event.data ?? {};
  if (event.type === "session.created") {
    recordLaunchedChild(sessionID, parentID, nowMs);
    return;
  }
  const child = childSessions.get(sessionID);
  if (child === void 0 || child.phase === "completed") {
    return;
  }
  if (endsTheSession(event)) {
    child.phase = "completed";
    redriveHeldRun(child.parentID);
    return;
  }
  child.lastActivityMs = nowMs;
}
function recordLaunchedChild(sessionID, parentID, nowMs) {
  if (sessionID !== "" && parentID !== "" && !childSessions.has(sessionID)) {
    childSessions.set(sessionID, { parentID, startedMs: nowMs, lastActivityMs: nowMs, phase: "running" });
  }
}
function endsTheSession(event) {
  return ENDING_EVENTS.has(event.type);
}
function continueUnattendedRun(request) {
  if (request.sessionID === "" || childSessions.has(request.sessionID)) {
    return Promise.resolve({ kind: "not-this-runs-session" });
  }
  if (driving.has(request.sessionID)) {
    return Promise.resolve({ kind: "already-driving" });
  }
  driving.add(request.sessionID);
  return postUntilTheRunStops(request).catch((error) => standDownTraced(request, `the continuation rail failed: ${messageOf2(error)}`)).finally(() => {
    driving.delete(request.sessionID);
  });
}
function releaseHeldRuns() {
  for (const held of heldRuns.values()) {
    clearTimeout(held.wake);
  }
  heldRuns.clear();
}
async function postUntilTheRunStops(request) {
  let step;
  try {
    step = nextContinuationStep(request);
  } catch (error) {
    endHold(request.sessionID);
    return standDownTraced(request, `the unattended run could not be read: ${messageOf2(error)}`);
  }
  if (step.kind === "held") {
    holdUntilAChildSettles(request, step.children);
    return { kind: "stood-down" };
  }
  endHold(request.sessionID);
  if (step.kind === "stop") {
    return { kind: "stood-down" };
  }
  try {
    await request.admitTurn(step.order);
  } catch (error) {
    return standDownTraced(request, `the continuation turn did not land: ${messageOf2(error)}`);
  }
  return { kind: "admitted", order: step.order };
}
function nextContinuationStep(request) {
  releaseOverdueChildren(request);
  const children = childSessionsOf(request.sessionID);
  const envelope = hostEnvelope(callerFor(request.directory), {
    sessionId: request.sessionID,
    cwd: request.directory,
    backgroundTasks: { kind: "object", ...children },
    lastAssistantMessage: typeof request.lastReply === "string" ? request.lastReply : ""
  });
  const run = runGate(["autocontinue"], envelope);
  for (const event of run.events) {
    logEvent(event);
  }
  if (typeof request.lastReply === "object" && isLiveAutoValue(readValue(stateFileFor(request.directory), "auto") ?? "")) {
    logEvent({ event: AUTO_TEXT_TURN_UNREADABLE_EVENT, session: request.sessionID, command: request.lastReply.unreadable });
  }
  if (run.verdict.kind === "push") {
    return { kind: "push", order: run.verdict.reason };
  }
  const held = children.active.length > 0 && run.events.some((event) => event.event === RUN_HELD_EVENT);
  return held ? { kind: "held", children: children.active } : { kind: "stop" };
}
function holdUntilAChildSettles(request, children) {
  const previous = heldRuns.get(request.sessionID);
  if (previous === void 0) {
    traceRun(request, `the run is held while child sessions run: ${children.join(", ")}`);
  } else {
    clearTimeout(previous.wake);
  }
  const untilOverdueMs = Math.max(0, earliestOverdueMs(children) - nowOf(request));
  const wake = setTimeout(() => redriveHeldRun(request.sessionID), untilOverdueMs).unref();
  heldRuns.set(request.sessionID, { request, wake });
}
function earliestOverdueMs(children) {
  const clocks = children.flatMap((childID) => childSessions.get(childID) ?? []);
  return Math.min(...clocks.map(delegationOverdueAtMs));
}
function redriveHeldRun(parentID) {
  const held = heldRuns.get(parentID);
  if (held !== void 0) {
    void continueUnattendedRun(held.request);
  }
}
function endHold(parentID) {
  const held = heldRuns.get(parentID);
  if (held !== void 0) {
    clearTimeout(held.wake);
    heldRuns.delete(parentID);
  }
}
function releaseOverdueChildren(request) {
  const nowMs = nowOf(request);
  for (const [childID, child] of childSessions) {
    if (child.parentID !== request.sessionID || child.phase !== "running") {
      continue;
    }
    const overdue = overdueDelegation(child, nowMs);
    if (overdue !== void 0) {
      child.phase = "reported";
      reportOverdueChild(request, childID, overdue);
    }
  }
}
function reportOverdueChild(request, childID, overdue) {
  const report = `child session ${childID} ${overdue.kind}:${overdue.measure} \u2014 released from the hold`;
  traceRun(request, report);
  try {
    appendJournal(journalFileFor(request.directory), `auto-continue: ${report}`);
  } catch (error) {
    traceRun(request, `the report on child session ${childID} could not be journaled: ${messageOf2(error)}`);
  }
}
function childSessionsOf(parentID) {
  const children = [...childSessions].filter(([, child]) => child.parentID === parentID);
  return {
    active: children.filter(([, child]) => child.phase === "running").map(([childID]) => childID),
    completed: children.filter(([, child]) => child.phase === "completed").map(([childID]) => childID)
  };
}
function standDownTraced(request, reason) {
  traceRun(request, reason);
  return { kind: "failed", reason };
}
function traceRun(request, detail) {
  recordTrace({ origin: "auto-continue", detail, severity: "advisory", sessionID: request.sessionID });
}
function nowOf(request) {
  return (request.now ?? Date.now)();
}

// opencode/plugin/oso/lifecycle.ts
import { spawnSync as spawnSync4 } from "node:child_process";
import { readdirSync as readdirSync3, readFileSync as readFileSync6, rmSync as rmSync8, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname3, join as join2 } from "node:path";
var MARKER_PREFIX = "oso-live-";
var MARKER_SUFFIX = ".json";
function markerPath(commonDir, sessionId) {
  return join2(commonDir, `${MARKER_PREFIX}${sessionId}${MARKER_SUFFIX}`);
}
function readMarkerFile(path27) {
  try {
    return normalizeMarker(JSON.parse(readFileSync6(path27, "utf8")));
  } catch {
    return null;
  }
}
function normalizeMarker(parsed) {
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const record = parsed;
  const sessionId = record.sessionId;
  const pid = record.pid;
  if (typeof sessionId !== "string" || sessionId === "") {
    return null;
  }
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  const worktrees = Array.isArray(record.worktrees) ? record.worktrees.filter((entry) => typeof entry === "string") : [];
  const commonDir = typeof record.commonDir === "string" ? record.commonDir : "";
  const updatedAt = typeof record.updatedAt === "number" ? record.updatedAt : 0;
  return { sessionId, pid, commonDir, worktrees, updatedAt };
}
function listMarkers(commonDir) {
  if (commonDir === "") {
    return [];
  }
  let entries;
  try {
    entries = readdirSync3(commonDir);
  } catch {
    return [];
  }
  const markers = [];
  for (const entry of entries) {
    if (!entry.startsWith(MARKER_PREFIX) || !entry.endsWith(MARKER_SUFFIX)) {
      continue;
    }
    const marker = readMarkerFile(join2(commonDir, entry));
    if (marker !== null) {
      markers.push(marker);
    }
  }
  return markers;
}
function isLive(marker) {
  if (marker.pid === process.pid) {
    return true;
  }
  try {
    process.kill(marker.pid, 0);
    return true;
  } catch (err) {
    return err.code !== "ESRCH";
  }
}
function staleMarkers(commonDir) {
  const markers = listMarkers(commonDir);
  if (markers.length === 0 || holdsLiveAutoRunAmong(commonDir, markers)) {
    return [];
  }
  return markers.filter((marker) => !isLive(marker));
}
function holdsLiveAutoRunAmong(commonDir, markers) {
  const roots = [dirname3(commonDir), ...markers.flatMap((marker) => marker.worktrees)];
  return roots.some((root) => holdsLiveAutoRun(stateFileFor(root)));
}
function listStale(commonDir) {
  const orphans = [];
  for (const marker of staleMarkers(commonDir)) {
    for (const path27 of marker.worktrees) {
      orphans.push({ path: path27, sessionId: marker.sessionId });
    }
  }
  return orphans;
}
function buildStaleAdvice(orphans) {
  if (orphans.length === 0) {
    return "";
  }
  const lines = orphans.map(
    (orphan) => `  - ${orphan.path} (left by dead session ${orphan.sessionId})`
  );
  return `Stale worktrees from dead sessions remain on disk:
${lines.join("\n")}
Remove them with \`git worktree remove\` and \`git worktree prune\`, or leave them for the harness sweep.`;
}
function queueSystemAdvice(pending, sessionId, advice) {
  if (sessionId === "" || advice === "") {
    return;
  }
  const queued = pending.get(sessionId);
  if (queued === void 0) {
    pending.set(sessionId, [advice]);
    return;
  }
  queued.push(advice);
}
function queuedSystemAdvice(pending, sessionId) {
  return pending.get(sessionId) ?? [];
}
function dropSystemAdvice(pending, sessionId) {
  pending.delete(sessionId);
}
function touchMarker(commonDir, sessionId, options) {
  if (commonDir === "" || sessionId === "") {
    return;
  }
  const marker = {
    sessionId,
    pid: options.pid,
    commonDir,
    worktrees: options.worktrees,
    updatedAt: Date.now()
  };
  writeFileSync3(markerPath(commonDir, sessionId), JSON.stringify(marker));
}
function sweepStale(commonDir, options = {}) {
  const reaped = [];
  const left = [];
  const git = options.git ?? "git";
  for (const marker of staleMarkers(commonDir)) {
    let tornDown = true;
    for (const path27 of marker.worktrees) {
      if (removeWorktree(commonDir, path27, git)) {
        reaped.push(path27);
      } else {
        left.push(path27);
        tornDown = false;
      }
    }
    if (tornDown) {
      dropMarkerQuietly(commonDir, marker.sessionId);
    }
  }
  return { reaped, left };
}
function removeWorktree(commonDir, path27, git) {
  const cwd = dirname3(commonDir);
  if (!runGit(git, ["worktree", "remove", path27], cwd)) {
    return false;
  }
  runGit(git, ["worktree", "prune"], cwd);
  return true;
}
function runGit(git, args, cwd) {
  try {
    const result = spawnSync4(git, args, { cwd, encoding: "utf8" });
    return result.status === 0;
  } catch {
    return false;
  }
}
function dropMarkerQuietly(commonDir, sessionId) {
  try {
    rmSync8(markerPath(commonDir, sessionId), { force: true });
  } catch {
  }
}

// opencode/plugin/oso-code.ts
var advisedSessions = /* @__PURE__ */ new Set();
var busSessions = /* @__PURE__ */ new Set();
var pendingAdvice = /* @__PURE__ */ new Map();
var orphanAdviceValue;
function orphanWorktreeAdviceOnce(directory) {
  if (orphanAdviceValue === void 0) {
    try {
      orphanAdviceValue = buildStaleAdvice(listStale(commonDirOf(directory)));
    } catch (err) {
      orphanAdviceValue = "";
      recordTrace({ origin: "lifecycle.orphan-advice", detail: messageOf2(err), severity: "advisory" });
    }
  }
  return orphanAdviceValue;
}
function runLifecycleGate(gate, input) {
  const route = routeForGate(routes, gate);
  if (route === void 0) {
    return "";
  }
  const outcome = runAdvisoryGate(route, input);
  if (outcome.kind === "failed") {
    recordTrace({
      origin: `gate.${gate}`,
      detail: outcome.detail,
      severity: "advisory",
      sessionID: input.sessionID
    });
    return "";
  }
  return outcome.kind === "context" ? outcome.text : "";
}
function armSessionAdvice(sessionID, directory) {
  if (sessionID === "" || advisedSessions.has(sessionID)) {
    return;
  }
  advisedSessions.add(sessionID);
  queueSystemAdvice(pendingAdvice, sessionID, orphanWorktreeAdviceOnce(directory));
  queueSystemAdvice(
    pendingAdvice,
    sessionID,
    runLifecycleGate("stale", { sessionID, directory, moment: "startup" })
  );
  queueSystemAdvice(
    pendingAdvice,
    sessionID,
    runLifecycleGate("version", { sessionID, directory, moment: "startup" })
  );
}
function markSessionLive(sessionID, directory) {
  if (sessionID === "") {
    return;
  }
  try {
    touchMarker(commonDirOf(directory), sessionID, {
      pid: process.pid,
      worktrees: []
    });
  } catch (err) {
    recordTrace({ origin: "experimental.idle", detail: messageOf2(err), severity: "advisory", sessionID });
  }
}
function checkGateRoutes() {
  try {
    assertGateRoutesCompile(routes);
  } catch (err) {
    recordTrace({ origin: "gate-routes", detail: messageOf2(err), severity: "enforcement" });
  }
}
function identityEnvFor(cwd, sessionID) {
  return { ...publishIdentity(cwd), OSO_STATE_BIN: stateBinPath2(), ...sessionID === "" ? {} : { OSO_HOST_SESSION: sessionID } };
}
var shellCallers = /* @__PURE__ */ new Map();
function rememberShellCaller(args, directory, sessionID) {
  if (typeof args.command === "string") shellCallers.set(args.command, { directory, sessionID });
}
function shellCallerOf(command, cwd) {
  const caller = shellCallers.get(command);
  shellCallers.delete(command);
  return caller ?? { directory: cwd, sessionID: "" };
}
async function sessionOf(ctx, sessions, sessionID) {
  const known = sessions.get(sessionID);
  if (known !== void 0) {
    return known;
  }
  try {
    const { location, parentID } = await ctx.session.get({ sessionID });
    recordSessionParent(sessionID, parentID);
    const session = { directory: location.directory, primary: parentID === void 0 };
    sessions.set(sessionID, session);
    return session;
  } catch (err) {
    recordTrace({ origin: "session.directory", detail: messageOf2(err), severity: "advisory", sessionID });
    return { directory: ctx.location.directory, primary: true };
  }
}
function systemPartOf(text) {
  return { type: "text", text };
}
function sweepStaleWorktrees(directory) {
  try {
    sweepStale(commonDirOf(directory));
  } catch (err) {
    recordTrace({ origin: "lifecycle.sweep", detail: messageOf2(err), severity: "advisory" });
  }
}
function endSessions(directory) {
  for (const sessionID of busSessions) {
    if (isForeignToPlan(sessionID, directory)) continue;
    runLifecycleGate("teardown", { sessionID, directory, moment: "end" });
  }
  busSessions.clear();
  releaseHeldRuns();
  sweepStaleWorktrees(directory);
}
function anchorCreatedSession(event, directory) {
  const sessionID = event.data?.sessionID ?? "";
  if (isForeignToPlan(sessionID, directory)) return;
  const anchor = runCreatedSessionAnchor(event, directory);
  if (event.type === "session.created" && sessionID !== "" && event.data?.parentID === void 0) {
    queueSystemAdvice(pendingAdvice, sessionID, heldChangesAdviceOf(directory));
  }
  if (anchor?.kind === "context") {
    queueSystemAdvice(pendingAdvice, sessionID, anchor.text);
  } else if (anchor?.kind === "failed") {
    recordTrace({ origin: "gate.reanchor", detail: anchor.detail, severity: "advisory", sessionID });
  }
}
function followSessionEvents(ctx) {
  const closing = new AbortController();
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({ signal: closing.signal })) {
        const sessionEvent = event;
        const sessionID = sessionEvent.data?.sessionID ?? "";
        if (sessionID !== "") {
          busSessions.add(sessionID);
        }
        trackSessionEvent(sessionEvent);
        if (sessionEvent.type === "session.created") recordSessionParent(sessionID, sessionEvent.data?.parentID);
        anchorCreatedSession(sessionEvent, ctx.location.directory);
      }
    } catch (err) {
      if (!closing.signal.aborted) {
        recordTrace({ origin: "events.subscribe", detail: messageOf2(err), severity: "advisory" });
      }
    }
  })();
  return () => closing.abort();
}
function ownRepositoryOf(directory) {
  return readValue(stateFileFor(directory), "repo_path") || directory;
}
function ownerOf(directory) {
  return publishIdentity(directory).OSO_AGENT;
}
function heldChangesAdviceOf(directory) {
  try {
    const held = holdIfChangedSinceCheckpoint(stateFileFor(directory), ownerOf(directory), ownRepositoryOf(directory));
    return held === void 0 ? "" : HELD_CHANGES_NOTICE;
  } catch (err) {
    recordTrace({ origin: "checkpoint.resume", detail: messageOf2(err), severity: "advisory" });
    return "";
  }
}
function checkpointTheTurn(directory) {
  try {
    takeCheckpoint(stateFileFor(directory), ownerOf(directory), ownRepositoryOf(directory));
  } catch (err) {
    recordTrace({ origin: "checkpoint.idle", detail: messageOf2(err), severity: "advisory" });
  }
}
async function continueOnIdle(ctx, sessions, sessionID) {
  const { directory, primary } = await sessionOf(ctx, sessions, sessionID);
  markSessionLive(sessionID, directory);
  if (isForeignToPlan(sessionID, directory)) {
    return;
  }
  checkpointTheTurn(directory);
  dropSystemAdvice(pendingAdvice, sessionID);
  trackSessionEvent({ type: "session.idle", data: { sessionID } });
  if (primary) {
    await continueUnattendedRun({
      sessionID,
      directory,
      lastReply: await lastReplyOf(ctx, sessionID),
      admitTurn: async (order) => {
        await ctx.session.prompt({ sessionID, text: order });
      }
    });
  }
}
async function lastReplyOf(ctx, sessionID) {
  try {
    const messages = await ctx.session.context({ sessionID });
    const reply = [...messages].reverse().find((message) => message.type === "assistant");
    const parts = reply?.type === "assistant" ? reply.content : [];
    return parts.flatMap((part) => part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n");
  } catch (error) {
    return { unreadable: messageOf2(error) };
  }
}
async function announceStep(ctx, { directory, primary }, sessionID) {
  try {
    if (!primary) {
      return;
    }
    const notice = takeStepNotice(publishIdentity(directory).OSO_AGENT, sessionID);
    if (notice !== void 0) {
      await ctx.session.synthetic({ sessionID, text: notice, description: notice, resume: false, delivery: "steer" });
    }
  } catch (err) {
    recordTrace({ origin: "step-notice", detail: messageOf2(err), severity: "advisory", sessionID });
  }
}
async function setup(ctx) {
  sweepStaleWorktrees(ctx.location.directory);
  checkGateRoutes();
  const sessions = /* @__PURE__ */ new Map();
  const host = {
    session: ctx.session,
    permission: ctx.permission,
    directoryOf: async (sessionID) => (await sessionOf(ctx, sessions, sessionID)).directory
  };
  await ctx.tool.transform((editor) => {
    editor.add(planApprovalTool(host));
    editor.add(planCancelTool(host));
  });
  await ctx.tool.hook("execute.before", async (call) => {
    const session = await sessionOf(ctx, sessions, call.sessionID);
    const { directory } = session;
    rememberShellCaller(call.input ?? {}, directory, call.sessionID);
    const refusal = firstToolGateRefusal(
      { tool: call.tool, sessionID: call.sessionID, callID: call.id, cwd: directory },
      { args: call.input ?? {} }
    );
    if (refusal !== void 0) {
      throw new Error(refusal);
    }
    await announceStep(ctx, session, call.sessionID);
  });
  await ctx.shell.hook("create.before", (creation) => {
    try {
      const caller = shellCallerOf(creation.command, creation.cwd);
      Object.assign(creation.env, identityEnvFor(caller.directory, caller.sessionID));
    } catch (err) {
      recordTrace({ origin: "create.before", detail: messageOf2(err), severity: "advisory" });
    }
  });
  await ctx.session.hook("experimental.idle", async ({ sessionID }) => {
    try {
      await continueOnIdle(ctx, sessions, sessionID);
    } catch (err) {
      recordTrace({ origin: "experimental.idle", detail: messageOf2(err), severity: "advisory", sessionID });
    }
  });
  await ctx.session.hook("context", async ({ sessionID, system }) => {
    try {
      const { directory, primary } = await sessionOf(ctx, sessions, sessionID);
      if (!primary) {
        return;
      }
      armSessionAdvice(sessionID, directory);
      system.push(...queuedSystemAdvice(pendingAdvice, sessionID).map(systemPartOf));
    } catch (err) {
      recordTrace({ origin: "context", detail: messageOf2(err), severity: "advisory", sessionID });
    }
  });
  await ctx.session.hook("compaction", async ({ sessionID, system }) => {
    const { directory } = await sessionOf(ctx, sessions, sessionID);
    const anchor = runLifecycleGate("reanchor", { sessionID, directory, moment: "compact" });
    if (anchor !== "") {
      system.push(systemPartOf(anchor));
    }
  });
  const closeEvents = followSessionEvents(ctx);
  return () => {
    closeEvents();
    endSessions(ctx.location.directory);
  };
}
var oso_code_default = { id: "oso-code", setup };
export {
  oso_code_default as default
};
