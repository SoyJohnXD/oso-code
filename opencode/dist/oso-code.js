// core/src/gates/autocontinue.ts
import { spawnSync } from "node:child_process";
import { closeSync as closeSync2, existsSync as existsSync2, fstatSync, mkdirSync as mkdirSync4, openSync as openSync2, readSync, writeFileSync as writeFileSync2 } from "node:fs";
import path8 from "node:path";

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
  { gate: "unknown", names: { claude: "none", opencode: "oso_plan_cancel" }, capability: "write", mandated: "no" },
  { gate: "unknown", names: { claude: "none", opencode: "oso_wave" }, capability: "write", mandated: "no" }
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
var GatesOwnedElsewhereError = class extends Error {
  constructor(owner) {
    super(
      `the gates are owned by session ${owner} \u2014 that session releases them with \`oso-state --session ${owner} close\`, or \`oso-state --session <id> clear\` resets them if it is gone`
    );
    this.name = "GatesOwnedElsewhereError";
  }
};
var CHANGE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
var NAME_TOKEN_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;
var MODEL_TOKEN_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/:._@-]*$/;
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
  return gitCommonDirectory(directory) || directory;
}
function stateFileFor(cwd) {
  return path.join(stateRootDirectory(), `${sha256Hex(repositoryIdentityFor(cwd))}.state`);
}
function repositoryIdFor(stateFile) {
  return path.basename(stateFile, ".state");
}
function journalFileFor(cwd) {
  const stateFile = stateFileFor(cwd);
  const autoChange = readValue(stateFile, "auto_change") ?? "";
  const change = slugOrUndefined(autoChange) ?? newestWaveChange(stateFile) ?? "run";
  return path.join(runsDirectoryOf(stateFile), `${change}.log`);
}
function slugOrUndefined(candidate) {
  return typeof candidate === "string" && CHANGE_SLUG_PATTERN.test(candidate) ? candidate : void 0;
}
function newestWaveChange(stateFile) {
  const newest = readJsonLines(wavesFileFor(stateFile), "skip").filter((record) => record["kind"] === "wave").at(-1);
  return slugOrUndefined(newest?.["change"]);
}
function wavesFileFor(stateFile) {
  return path.join(runsDirectoryOf(stateFile), "waves.jsonl");
}
var LIVE_AUTO_VALUES = ["running", "parked"];
function isLiveAuto(content) {
  return isLiveAutoValue(stateValue(content, "auto"));
}
function isLiveAutoValue(auto) {
  return LIVE_AUTO_VALUES.includes(auto);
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
function denyPatternsFileFor(stateFile) {
  return path.join(stateRootDirectory(), "deploy-deny", `${repositoryIdFor(stateFile)}.patterns`);
}
function profileFileFor(stateFile) {
  return path.join(stateRootDirectory(), "profiles", `${repositoryIdFor(stateFile)}.profile`);
}
var MODEL_TOKEN_SHAPE = `1 to ${TOKEN_MAX_LENGTH} characters of letters, digits and / : . - _ @`;
function collapsedWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}
function isNameToken(value) {
  return value.length >= 1 && value.length <= TOKEN_MAX_LENGTH && NAME_TOKEN_PATTERN.test(value);
}
function isModelToken(value) {
  return value.length >= 1 && value.length <= TOKEN_MAX_LENGTH && MODEL_TOKEN_PATTERN.test(value);
}
function stateRecords(content, key) {
  const prefix = `${key}=`;
  return content.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
}
function stateValue(content, key) {
  return stateRecords(content, key).join("\n");
}
function recordedStateValue(content, key) {
  const value = stateValue(content, key);
  return value === "" ? null : value;
}
function stateSays(content, key, value) {
  return stateRecords(content, key).includes(value);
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
function writeStatePairs(stateFile, pairs, ownerSession, removedKeys = []) {
  const directory = path.dirname(stateFile);
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  const existing = read.kind === "ok" ? read.content : "";
  const staleKeys = pairsRewriteGreen(pairs) ? [...removedKeys, "green_slice"] : removedKeys;
  let lines = parseStateLines(existing).filter((line) => !staleKeys.includes(line.key));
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
function pairsRewriteGreen(pairs) {
  const keys = pairs.map((pair) => splitPair(pair)[0]);
  return keys.includes("verify_green") && !keys.includes("green_slice");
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
function gitCommonDirectory(cwd) {
  try {
    const output = execFileSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return output.replace(/\n+$/, "");
  } catch {
    return "";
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

// core/src/verdict/usage.ts
import path4 from "node:path";

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync3, mkdirSync as mkdirSync3 } from "node:fs";
import path3 from "node:path";

// core/src/verdict/grammar.ts
var RECORDED_VERDICTS = ["pass", "fail", "blocked", "none"];
var VERDICT_SHAPES = ["valid", "malformed"];
var STATUS_LINE = /^\s*status\s*:\s*(done|blocked)\s*$/i;
var VERDICT_LINE = /^\s*verdict\s*:\s*(pass|fail|blocked)\s*$/i;
function parseAgentVerdict(text) {
  const parsed = {};
  for (const line of text.split(/\r?\n/)) {
    const statusMatch = line.match(STATUS_LINE);
    if (statusMatch !== null) {
      parsed.status = statusMatch[1].toLowerCase();
      continue;
    }
    const verdictMatch = line.match(VERDICT_LINE);
    if (verdictMatch !== null) parsed.verdict = verdictMatch[1].toLowerCase();
  }
  return parsed;
}
var MALFORMED_READING = { verdict: "none", verdict_shape: "malformed" };
function readVerdictShape(text) {
  const { verdict } = parseAgentVerdict(text);
  const rechecks = readRechecks(text);
  if (verdict === void 0 || rechecks === void 0) return MALFORMED_READING;
  return { verdict, verdict_shape: "valid", ...rechecks };
}
var SECTION_LINE = /^([A-Za-z_]+)\s*:/;
var FINDING_LINE = /^\s*-\s+(.*?)\s*$/;
var RECHECK_LINE = /^\s*(?:-\s+)?recheck\s*:(.*)$/i;
function readRechecks(text) {
  const findings = [];
  const barRechecks = [];
  let section;
  for (const line of text.split(/\r?\n/).map(classifyLine)) {
    if (line.kind === "malformed") return void 0;
    if (line.kind === "section") section = line.section;
    else if (line.kind === "finding" && section === "findings") findings.push({ finding: line.text });
    else if (line.kind === "recheck" && section === "rechecks") barRechecks.push(line.command);
    else if (line.kind === "recheck" && section === "findings") {
      const owner = findings.at(-1);
      if (owner === void 0 || owner.recheck !== void 0) return void 0;
      owner.recheck = line.command;
    }
  }
  return {
    ...findings.length === 0 ? {} : { findings },
    ...barRechecks.length === 0 ? {} : { bar_rechecks: barRechecks }
  };
}
function classifyLine(line) {
  const key = line.match(SECTION_LINE)?.[1]?.toLowerCase();
  if (key === "recheck") return { kind: "malformed" };
  if (key !== void 0) return { kind: "section", section: key === "findings" || key === "rechecks" ? key : void 0 };
  const command = line.match(RECHECK_LINE)?.[1]?.trim();
  if (command !== void 0) return command === "" ? { kind: "malformed" } : { kind: "recheck", command };
  const finding = line.match(FINDING_LINE)?.[1];
  return finding === void 0 ? { kind: "other" } : { kind: "finding", text: finding };
}
var SLICE_LINE = /^\s*slice\s*:\s*(.*?)\s*$/i;
var ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
var SLICE_ID = new RegExp(`^${ID_SHAPE}$`);
var RISK_HIGH_LINE = /^\s*risk\s*:\s*high(?:\s.*)?$/i;
function isSliceId(value) {
  return SLICE_ID.test(value);
}
var TOKEN_LINE = new RegExp(`^\\s*token\\s*:\\s*(${ID_SHAPE})\\s*$`, "i");
var NO_TOKEN_LINE = /^\s*token\s*:\s*(?:none|n\/a|-)\s*$/i;
function readLaunchToken(text) {
  return text.split(/\r?\n/).filter((line) => !NO_TOKEN_LINE.test(line)).map((line) => line.match(TOKEN_LINE)?.[1]).find((token) => token !== void 0);
}
function readSliceBlocks(text) {
  const readings = [];
  let block;
  for (const line of text.split(/\r?\n/)) {
    if (SLICE_LINE.test(line)) {
      if (block !== void 0) readings.push(readSliceBlock(block));
      block = [line];
      continue;
    }
    block?.push(line);
  }
  if (block !== void 0) readings.push(readSliceBlock(block));
  return readings;
}
function readSliceBlock(lines) {
  const id = lines[0].match(SLICE_LINE)[1];
  if (!isSliceId(id)) return { verdict: "none", verdict_shape: "malformed" };
  const reading = readVerdictShape(lines.join("\n"));
  if (reading.verdict_shape === "malformed") return { slice: id, ...reading };
  if (!lines.some((line) => RISK_HIGH_LINE.test(line))) return { slice: id, ...reading };
  return { slice: id, ...reading, highRisk: true };
}

// core/src/verdict/record.ts
var VERIFIER_ROLE = "verifier";
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var RISK_HIGH = "risk-high";
var BATCH_BLOCKED = "batch-blocked";
var MARKER_KINDS = ["arm", RISK_HIGH, BATCH_BLOCKED, ...SLICE_MARKS];
var RECHECK_PASS = "recheck-pass";
var VERIFY_RECHECK_PASS = "verify-recheck-pass";
function verdictsFileFor(stateFile) {
  return path3.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
}
function appendVerdict(verdictsFile, capture) {
  return appendJsonLine(verdictsFile, capture.session, () => {
    const arming = newestArmingOf(readVerdicts(verdictsFile).entries, capture.slice);
    return {
      time: isoTimestamp(),
      host: capture.host,
      session: capture.session,
      change: capture.change,
      slice: capture.slice,
      attempt: arming.filter(isVerifierRecord).length + 1,
      role: capture.role,
      model: capture.model,
      verdict: capture.verdict,
      verdict_shape: capture.verdict_shape,
      escalated: arming.some((entry) => isMarkerOf("escalated", entry)),
      ...capture.batch === void 0 ? {} : { batch: capture.batch },
      ...capture.findings === void 0 ? {} : { findings: capture.findings },
      ...capture.bar_rechecks === void 0 ? {} : { bar_rechecks: capture.bar_rechecks }
    };
  });
}
function appendMarker(verdictsFile, marker) {
  return appendJsonLine(verdictsFile, marker.session, () => ({
    kind: marker.kind,
    slice: marker.slice,
    session: marker.session,
    change: marker.change,
    time: isoTimestamp(),
    ...marker.wave === void 0 ? {} : { wave: marker.wave },
    ...marker.reason === void 0 ? {} : { reason: marker.reason }
  }));
}
function readVerdicts(verdictsFile) {
  const lines = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "");
  const entries = lines.flatMap((line) => {
    const entry = logEntryOf(line);
    return entry === void 0 ? [] : [entry];
  });
  return { entries, skippedLines: lines.length - entries.length };
}
function newestArmingOf(entries, slice) {
  if (slice === null) return [];
  return armingsOf(entries).newestArmingOfSlice.get(slice) ?? [];
}
function isMarkerOf(kind, entry) {
  return "kind" in entry && entry.kind === kind;
}
function isRecheckPass(entry) {
  return "kind" in entry && entry.kind === RECHECK_PASS;
}
function isVerifyRecheckPass(entry) {
  return "kind" in entry && entry.kind === VERIFY_RECHECK_PASS;
}
function isVerifierRecord(entry) {
  return !("kind" in entry) && entry.role === VERIFIER_ROLE;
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
    if (entry.slice !== null) newestArmingOfSlice.get(entry.slice)?.push(entry);
  }
  return { everyArming, armMarkers, newestArmingOfSlice };
}
function appendJsonLine(jsonlFile, session, lineOf) {
  try {
    const line = `${JSON.stringify(lineOf())}
`;
    withOwnerOnlyUmask(() => {
      mkdirSync3(path3.dirname(jsonlFile), { recursive: true });
      appendFileSync3(jsonlFile, line);
    });
    return true;
  } catch (error) {
    logEvent({ event: TELEMETRY_WRITE_FAILED, session, command: causeOf(error) });
    return false;
  }
}
function logEntryOf(line) {
  const parsed = jsonObjectOf(line);
  if (parsed === void 0) return void 0;
  if (parsed["kind"] === RECHECK_PASS) return recheckPassOf(parsed);
  if (parsed["kind"] === VERIFY_RECHECK_PASS) return verifyRecheckPassOf(parsed);
  if ("kind" in parsed) return markerOf(parsed);
  return verdictRecordOf(parsed);
}
function markerOf(fields) {
  const { slice, session, change, time, wave, reason } = fields;
  const kind = MARKER_KINDS.find((value) => value === fields["kind"]);
  if (kind === void 0 || !isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  if (wave !== void 0 && !isText(wave)) return void 0;
  if (reason !== void 0 && !isText(reason)) return void 0;
  return { kind, slice, session, change, time, ...wave === void 0 ? {} : { wave }, ...reason === void 0 ? {} : { reason } };
}
function recheckPassOf(fields) {
  const { slice, session, change, verdict_attempt, time } = fields;
  if (!isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  if (typeof verdict_attempt !== "number") return void 0;
  return { kind: RECHECK_PASS, slice, session, change, verdict_attempt, time };
}
function verifyRecheckPassOf(fields) {
  const { slice, session, change, commands, time } = fields;
  if (!isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  if (!Array.isArray(commands) || !commands.every(isVerifyCommandRun)) return void 0;
  return { kind: VERIFY_RECHECK_PASS, slice, session, change, commands, time };
}
function isVerifyCommandRun(value) {
  if (typeof value !== "object" || value === null) return false;
  const { command, exit } = value;
  return isCommand(command) && typeof exit === "number";
}
function verdictRecordOf(fields) {
  const { time, host, session, change, slice, attempt, role, model, verdict, verdict_shape, escalated, batch } = fields;
  const { findings, bar_rechecks } = fields;
  if (!isText(time) || !isText(session) || !isTextOrNull(change) || !isTextOrNull(slice) || !isText(role)) return void 0;
  if (!isHostName(host) || typeof attempt !== "number") return void 0;
  if (!isTextOrNull(model) || typeof escalated !== "boolean") return void 0;
  const recorded = RECORDED_VERDICTS.find((value) => value === verdict);
  const shape = VERDICT_SHAPES.find((value) => value === verdict_shape);
  if (recorded === void 0 || shape === void 0) return void 0;
  if (batch !== void 0 && typeof batch !== "number") return void 0;
  if (findings !== void 0 && !isFindingList(findings)) return void 0;
  if (bar_rechecks !== void 0 && !(Array.isArray(bar_rechecks) && bar_rechecks.every(isCommand))) return void 0;
  return {
    time,
    host,
    session,
    change,
    slice,
    attempt,
    role,
    model,
    verdict: recorded,
    verdict_shape: shape,
    escalated,
    ...batch === void 0 ? {} : { batch },
    ...findings === void 0 ? {} : { findings },
    ...bar_rechecks === void 0 ? {} : { bar_rechecks }
  };
}
function isFindingList(value) {
  return Array.isArray(value) && value.every(isFinding);
}
function isFinding(value) {
  if (typeof value !== "object" || value === null) return false;
  const { finding, recheck } = value;
  return isText(finding) && (recheck === void 0 || isCommand(recheck));
}
function isCommand(value) {
  return isText(value) && value.trim() !== "";
}
var HOST_NAMES = { claude: true, opencode: true };
function isHostName(value) {
  return isText(value) && Object.hasOwn(HOST_NAMES, value);
}
function isText(value) {
  return typeof value === "string";
}
function isTextOrNull(value) {
  return value === null || typeof value === "string";
}

// core/src/verdict/usage.ts
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path4.join(runsDirectoryOf(stateFile), "usage.jsonl");
}
function roleOfAgent(agentType) {
  if (agentType.includes("oso-applier")) return "applier";
  if (agentType.includes("oso-verifier")) return "verifier";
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
var START_TIME_FIELD_AFTER_COMMAND = 19;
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
function heartbeatFresh(pidFile) {
  const silentSeconds = secondsSinceModified(pidFile);
  const toleratedSeconds = watchLimitsFrom(process.env).pollMs * HEARTBEAT_MISSED_POLLS / 1e3;
  return silentSeconds !== void 0 && silentSeconds < toleratedSeconds;
}
function processStartOf(pid) {
  const stat = readFileIfPresent(`/proc/${pid}/stat`);
  if (stat === void 0) return void 0;
  const fieldsAfterCommand = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fieldsAfterCommand[START_TIME_FIELD_AFTER_COMMAND];
}

// core/src/gates/delegation.ts
import { rmSync as rmSync3 } from "node:fs";
import path5 from "node:path";
var COUNT_PATTERN = /^[0-9]+$/;
var MARK_SUFFIX = ".waiting";
function isCount(value) {
  return COUNT_PATTERN.test(value);
}
function removeLegacyWaitMarks(stateFile) {
  const runs = runsDirectoryOf(stateFile);
  for (const mark of entriesOfDirectory(runs).filter((name) => name.endsWith(MARK_SUFFIX))) {
    const markFile = path5.join(runs, mark);
    if (isRegularNonSymlinkFile(markFile)) rmSync3(markFile, { force: true });
  }
}

// core/src/gates/in-flight.ts
import path7 from "node:path";

// core/src/prose/routes.ts
var VERIFIER_AGENT = "oso-verifier";
var EXPLORER_AGENT = "oso-explorer";
var APPLIER_AGENT_BY_TIER = {
  light: "oso-applier-light",
  default: "oso-applier",
  strong: "oso-applier-strong"
};
var APPLIER_ROLE = {
  id: APPLIER_AGENT_BY_TIER.default,
  claude: { description: "Implements exactly one oso-code assignment \u2014 a plan slice, a debt cleanup, judge findings, or a diagnosis packaged as a ledger. Launched by the /plan, /quick and /debug orchestrators \u2014 not for direct use.", model: "sonnet", tools: ["Read", "Edit", "Write", "NotebookEdit", "Glob", "Grep", "Bash", "mcp__plugin_oso-code_context7__resolve-library-id", "mcp__plugin_oso-code_context7__query-docs"] },
  opencode: { description: "Implements exactly one oso-code assignment: a plan slice, debt cleanup, accepted judge findings, or a diagnosis packaged as a ledger. Launched by the plan, quick, and debug orchestrators; not for direct use.", denies: ["subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["context7"] }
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
    id: VERIFIER_AGENT,
    claude: { description: "Independently verifies one implemented slice \u2014 or one merged wave at its integration gate \u2014 against its criteria and the project's zero-warnings bar. Judges only \u2014 never edits files. Launched by the /plan and /debug orchestrators after each apply.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Independently verifies one implemented slice or one merged wave against its criteria and the project's zero-warning bar. Judges only and never edits source files.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: EXPLORER_AGENT,
    claude: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer. Launched by the oso-code orchestrators; never edits.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer; never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: "oso-debt-sweep",
    claude: null,
    opencode: { description: "Fresh-context judge for the debt-sweep skill: judges code debt and frozen-ledger conformance separately and never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["fallow"] }
  },
  {
    id: "oso-doubt-pass",
    claude: null,
    opencode: { description: "Fresh-context judge for the doubt-pass skill: attacks a candidate ledger using only intent, surface map, and bare decisions, and never edits.", denies: ["glob", "grep", "edit", "shell", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: "oso-security-reviewer",
    claude: null,
    opencode: { description: "Fresh-context judge for the security-pass skill: reviews the supplied change surface as a judge and never edits, commits, or asks back.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
  {
    id: "oso-triage",
    claude: null,
    opencode: { description: "Fresh-context judge for the triage skill: establishes read-only attribution for one red plan-wave check and never diagnoses or fixes beyond it.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_wave", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  }
];

// core/src/verdict/wave.ts
var SLICE_RISKS = ["low", "high"];
var MEMBER_PLACES = ["main", "worktree"];
var NARROWING_CAUSES = ["conflict-twice", "gate-red-twice", "chain"];
var CONCURRENCY_CAPS = [1, 2, 3, 4];
var KNOB_SWITCHES = ["on", "off"];
var VERIFY_DEPTHS = ["wave", "slice"];
var KNOB_NAMES = ["concurrency_cap", "inline_high", "continue_fixes", "verify_depth"];
var KNOB_VOCABULARIES = {
  concurrency_cap: CONCURRENCY_CAPS,
  inline_high: KNOB_SWITCHES,
  continue_fixes: KNOB_SWITCHES,
  verify_depth: VERIFY_DEPTHS
};
var DEFAULT_KNOBS = { concurrency_cap: 4, inline_high: "on", continue_fixes: "on", verify_depth: "wave" };
function knobRecord(knob) {
  return `knobs.${knob}`;
}
var GATE_VERDICTS = ["pass", "fail"];
function verifyDepthOf(wave) {
  return (wave.knobs ?? DEFAULT_KNOBS).verify_depth;
}
var BATCH_MAX_SLICES = 3;
function isBatchSize(sliceCount) {
  return sliceCount >= 2;
}
function readWaveLog(wavesFile) {
  const entries = readJsonLines(wavesFile);
  return {
    waves: wavesWidenedIn(entries),
    tokens: entries.flatMap((entry) => tokenOf(entry) ?? []),
    gates: entries.flatMap((entry) => gateOf(entry) ?? [])
  };
}
function wavesWidenedIn(entries) {
  return entries.reduce((waves, entry) => {
    const wave = waveOf(entry);
    if (wave !== void 0) return [...waves, wave];
    const widening = wideningOf(entry);
    if (widening !== void 0) return amendedNewest(waves, widening, (record) => widenedWave(record, widening.slice, widening.files));
    const placement = placementOf(entry);
    if (placement === void 0) return waves;
    return amendedNewest(waves, placement, (record) => placedWave(record, placement.slice, placement.place));
  }, []);
}
function amendedNewest(waves, { wave, change }, amend) {
  const newest = waves.filter((record) => record.wave === wave && (change === void 0 || record.change === change)).at(-1);
  return waves.map((record) => record === newest ? amend(record) : record);
}
function placedWave(wave, slice, place) {
  return { ...wave, slices: wave.slices.map((member) => member.slice === slice ? { ...member, place } : member) };
}
function placementOf(fields) {
  const { kind, wave, change, slice, place, session, time } = fields;
  const knownPlace = MEMBER_PLACES.find((value) => value === place);
  if (kind !== "place" || typeof wave !== "string" || typeof slice !== "string" || knownPlace === void 0) return void 0;
  if (typeof session !== "string" || typeof time !== "string") return void 0;
  if (change !== void 0 && change !== null && typeof change !== "string") return void 0;
  return { kind, wave, change, slice, place: knownPlace, session, time };
}
function widenedWave(wave, slice, files) {
  return { ...wave, slices: wave.slices.map((member) => member.slice === slice ? withPlannedFiles(member, files) : member) };
}
function withPlannedFiles(member, files) {
  return { ...member, files: [.../* @__PURE__ */ new Set([...member.files, ...files])] };
}
function newestWaveNamed(log, wave) {
  return log.waves.filter((record) => record.wave === wave).at(-1);
}
var SLICE_BRANCH_FAMILY = "oso";
function memberBranchLabel(change, slice) {
  return `${SLICE_BRANCH_FAMILY}/${change ?? "<change>"}/${slice}`;
}
function effectiveRiskOf(wave, slice, entries) {
  if (wave.slices.find((member) => member.slice === slice)?.risk === "high") return "high";
  const raised = entries.some(
    (entry) => isMarkerOf(RISK_HIGH, entry) && entry.slice === slice && Date.parse(entry.time) >= Date.parse(wave.time)
  );
  return raised ? "high" : "low";
}
function newestWave(log) {
  return log.waves.at(-1);
}
function isGeneratedOutput(file, generated) {
  return generated.some((pathspec) => file.startsWith(`${pathspec.replace(/\/+$/, "")}/`) || wildcardPatternOf(pathspec).test(file));
}
var WILDCARDS = { "*": ".*", "?": "." };
function wildcardPatternOf(pathspec) {
  const source = [...pathspec].map((character) => WILDCARDS[character] ?? character.replace(/[.+^${}()|[\]\\]/, "\\$&")).join("");
  return new RegExp(`^${source}$`);
}
function waveOf(fields) {
  const { kind, wave, slices, generated = [], session, change, start, branch, checkout, narrowed = null, time } = fields;
  const knobs = recordedKnobsOf(fields["knobs"] ?? null);
  if (kind !== "wave" || typeof wave !== "string" || typeof session !== "string" || typeof time !== "string") return void 0;
  if (change !== null && typeof change !== "string") return void 0;
  if (!isNullableText(start) || !isNullableText(branch) || !isNullableText(checkout)) return void 0;
  if (!Array.isArray(slices) || !isTextList(generated) || knobs === void 0) return void 0;
  const knownCause = NARROWING_CAUSES.find((cause) => cause === narrowed) ?? null;
  if (narrowed !== null && knownCause === null) return void 0;
  const members = slices.flatMap((member) => recordedWaveSliceOf(member) ?? []);
  return members.length === slices.length ? { kind, wave, slices: members, generated, session, change, start: start ?? null, branch: branch ?? null, checkout: checkout ?? null, knobs, narrowed: knownCause, time } : void 0;
}
function recordedKnobsOf(knobs) {
  if (knobs === null) return null;
  if (typeof knobs !== "object") return void 0;
  const recorded = knobs;
  const valid = KNOB_NAMES.every((knob) => KNOB_VOCABULARIES[knob].includes(recorded[knob] ?? DEFAULT_KNOBS[knob]));
  return valid ? Object.fromEntries(KNOB_NAMES.map((knob) => [knob, recorded[knob] ?? DEFAULT_KNOBS[knob]])) : void 0;
}
function isTextList(value) {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}
function wideningOf(fields) {
  const { kind, wave, change, slice, files, session, time } = fields;
  if (kind !== "files" || typeof wave !== "string" || typeof slice !== "string") return void 0;
  if (change !== void 0 && change !== null && typeof change !== "string") return void 0;
  if (typeof session !== "string" || typeof time !== "string" || !isTextList(files)) return void 0;
  return { kind, wave, change, slice, files, session, time };
}
function isNullableText(value) {
  return value === void 0 || value === null || typeof value === "string";
}
function recordedWaveSliceOf(member) {
  if (typeof member !== "object" || member === null) return void 0;
  const { slice, risk, place = "worktree", files = [] } = member;
  const knownRisk = SLICE_RISKS.find((value) => value === risk);
  const knownPlace = MEMBER_PLACES.find((value) => value === place);
  if (typeof slice !== "string" || knownRisk === void 0 || knownPlace === void 0) return void 0;
  if (!isTextList(files)) return void 0;
  return { slice, risk: knownRisk, place: knownPlace, files };
}
function gateOf(fields) {
  const { kind, wave, verdict, check, session, time } = fields;
  const knownVerdict = GATE_VERDICTS.find((value) => value === verdict);
  if (kind !== "gate" || typeof wave !== "string" || knownVerdict === void 0) return void 0;
  if (typeof session !== "string" || typeof time !== "string" || !isNullableText(check)) return void 0;
  return { kind, wave, verdict: knownVerdict, check: check ?? null, session, time };
}
function tokenOf(fields) {
  const { kind, wave, token, slices, session, time } = fields;
  if (kind !== "token" || typeof wave !== "string" || typeof token !== "string") return void 0;
  if (typeof session !== "string" || typeof time !== "string") return void 0;
  if (!Array.isArray(slices) || !slices.every((slice) => typeof slice === "string")) return void 0;
  return { kind, wave, token, slices, session, time };
}

// core/src/verdict/capture.ts
var VERDICT_BLOCK_REJECTED = "verdict-block-rejected";
function isVerifierAgent(agentType) {
  return agentType === VERIFIER_AGENT || agentType.endsWith(`:${VERIFIER_AGENT}`);
}
function captureVerifierReport(report) {
  try {
    appendReportToItsRepository(report);
  } catch (error) {
    logEvent({ event: TELEMETRY_WRITE_FAILED, session: report.session, command: causeOf(error) });
  }
}
function appendReportToItsRepository({ host, cwd, session, model, report }) {
  if (!isDirectory(cwd)) return;
  const stateFile = stateFileFor(cwd);
  const state = readFileIfPresent(stateFile);
  if (state === void 0) return;
  const change = recordedStateValue(state, "auto_change");
  const context = {
    verdictsFile: verdictsFileFor(stateFile),
    wavesFile: wavesFileFor(stateFile),
    session,
    change,
    base: { host, session, change, role: VERIFIER_ROLE, model }
  };
  const tokenName = readLaunchToken(report);
  if (tokenName === void 0) appendSingleVerdict(context, report, recordedStateValue(state, "active_slice"));
  else appendTokenBlocks(context, report, tokenName);
}
function appendSingleVerdict({ verdictsFile, base }, report, slice) {
  appendVerdict(verdictsFile, { ...base, slice, ...readVerdictShape(report) });
}
function appendTokenBlocks(context, report, tokenName) {
  const { verdictsFile, wavesFile, session, change, base } = context;
  const token = readWaveLog(wavesFile).tokens.filter((registered) => registered.token === tokenName).at(-1);
  if (token === void 0) {
    logEvent({ event: VERDICT_BLOCK_REJECTED, session, command: `token ${tokenName} is not registered` });
    return;
  }
  const blocks = readSliceBlocks(report);
  for (const block of blocks) {
    if (block.slice !== void 0 && !token.slices.includes(block.slice)) {
      logEvent({ event: VERDICT_BLOCK_REJECTED, session, command: `slice ${block.slice} is not under token ${token.token}` });
    }
  }
  const batchBlocked = blocks.length === 0 && readVerdictShape(report).verdict === "blocked";
  for (const slice of token.slices) {
    if (batchBlocked) {
      appendMarker(verdictsFile, { kind: BATCH_BLOCKED, slice, session, change });
      continue;
    }
    const block = blocks.find((candidate) => candidate.slice === slice);
    if (discardsHighRisk(block, token)) {
      appendMarker(verdictsFile, { kind: RISK_HIGH, slice, session, change });
      continue;
    }
    appendVerdict(verdictsFile, tokenRecordOf({ ...base, slice }, token, block));
  }
}
function discardsHighRisk(block, token) {
  return block?.verdict_shape === "valid" && block.highRisk === true && isBatchSize(token.slices.length);
}
function tokenRecordOf(base, token, block) {
  const reading = block?.verdict_shape === "valid" ? { verdict: block.verdict, verdict_shape: "valid", findings: block.findings, bar_rechecks: block.bar_rechecks } : MALFORMED_READING;
  return { ...base, ...reading, batch: token.slices.length };
}

// core/src/gates/preflight.ts
import { existsSync } from "node:fs";
import path6 from "node:path";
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
function sessionStateFor(gate, envelope) {
  const session = hookSessionId(envelope);
  if (session === "") return { kind: "settled", outcome: payloadUnparseable() };
  const stateFile = stateFileFor(envelope.cwd);
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return { kind: "settled", outcome: ALLOWED, absentStateFile: stateFile };
  if (state.kind === "unusable") return { kind: "settled", outcome: deniedForUnusableState(gate, stateFile, session) };
  return { kind: "readable", session, stateFile, content: state.content };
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
  return pluginRootAbove(path6.dirname(fileURLToPath(import.meta.url)));
}
var PLUGIN_ROOT_WRAPPERS = [[], ["plugin"]];
var HOOKS_MANIFEST_LOCATIONS = [["hooks.json"], ["hooks", "hooks.json"]];
var HOOKS_MANIFEST_FINGERPRINT = `/${GATE_BUNDLE}`;
function pluginRootAbove(moduleDirectory) {
  let candidate = moduleDirectory;
  while (true) {
    for (const wrapper of PLUGIN_ROOT_WRAPPERS) {
      const root = path6.join(candidate, ...wrapper);
      if (existsSync(path6.join(root, "bin", "oso-state")) && isVerifiedOsoCodeRoot(root)) return root;
    }
    const parent = path6.dirname(candidate);
    if (parent === candidate) {
      throw new Error(
        `no ancestor of ${moduleDirectory} carries a verified oso-code bin/oso-state, directly or one level under plugin/, to anchor the plugin root on`
      );
    }
    candidate = parent;
  }
}
function isVerifiedOsoCodeRoot(root) {
  return HOOKS_MANIFEST_LOCATIONS.some((segments) => hooksManifestFingerprinted(path6.join(root, ...segments)));
}
function hooksManifestFingerprinted(manifestFile) {
  return readFileIfPresent(manifestFile, "skip")?.includes(HOOKS_MANIFEST_FINGERPRINT) ?? false;
}

// core/src/gates/in-flight.ts
var SUBAGENT_TASK = "subagent";
var SUBAGENT_STOP_EVENT = "SubagentStop";
var SUBAGENT_HANDBACK_TOOL = "SubagentHandback";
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
  const run = armedRunOf(envelope);
  if (run === void 0) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstart");
  writeRegisteredAgent(inFlightRegistryOf(run.stateFile, run.sessionId), {
    agentId: envelope.agentId,
    agentType: envelope.agentType,
    transcriptPath: derivedTranscriptPath(envelope, envelope.agentId),
    startedAt: isoTimestamp()
  });
  return NO_VERDICT;
}
function forgetStoppedAgent({ envelope }) {
  captureVerifierStop(envelope);
  recordSubagentUsage(envelope);
  const run = armedRunOf(envelope);
  if (run === void 0) return NO_VERDICT;
  if (!isNameToken(envelope.agentId)) return unregistered(envelope, "subagentstop");
  forgetAgent(inFlightRegistryOf(run.stateFile, run.sessionId), envelope.agentId);
  recordCompletion(completedAgentsLogOf(run.stateFile, run.sessionId), envelope.agentId);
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
function captureVerifierStop(envelope) {
  if (!isVerifierAgent(envelope.agentType)) return;
  const transcript = agentTranscriptOf(envelope);
  captureVerifierReport({
    host: envelope.caller.host,
    cwd: envelope.cwd,
    session: hookSessionId(envelope),
    model: launchedModelOf(transcript),
    report: verifierReportOf(envelope.lastAssistantMessage, transcript)
  });
}
function agentTranscriptOf(envelope) {
  return isNameToken(envelope.agentId) ? derivedTranscriptPath(envelope, envelope.agentId) : "";
}
function verifierReportOf(finalMessage, transcript) {
  return parseAgentVerdict(finalMessage).verdict === void 0 ? handbackReportOf(transcript) : finalMessage;
}
function handbackReportOf(transcript) {
  if (transcript === "") return "";
  const lines = (readFileIfPresent(transcript, "skip") ?? "").split("\n");
  const messages = lines.flatMap(handbackMessagesIn);
  return messages.at(-1) ?? "";
}
function handbackMessagesIn(line) {
  const content = jsonObjectOf(line)?.["message"]?.content;
  if (!Array.isArray(content)) return [];
  const blocks = content;
  return blocks.filter((block) => block?.type === "tool_use" && block.name === SUBAGENT_HANDBACK_TOOL).map((block) => block?.input?.message).filter((message) => typeof message === "string");
}
function launchedModelOf(transcript) {
  if (transcript === "") return null;
  const meta = readFileIfPresent(transcript.replace(/\.jsonl$/, ".meta.json"), "skip");
  const model = meta === void 0 ? void 0 : jsonObjectOf(meta)?.["model"];
  return typeof model === "string" ? model : null;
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
  const run = sessionRunOf(envelope);
  return run === void 0 ? void 0 : inFlightRegistryOf(run.stateFile, run.sessionId);
}
function armedRunOf(envelope) {
  const run = sessionRunOf(envelope);
  if (run === void 0) return void 0;
  const content = ownRunState(run.stateFile, run.sessionId);
  return content !== void 0 && stateValue(content, "auto") === RUN_ARMED ? run : void 0;
}
function sessionRunOf(envelope) {
  const sessionId = hookSessionId(envelope);
  if (sessionId === "" || !isDirectory(envelope.cwd)) return void 0;
  return { sessionId, stateFile: stateFileFor(envelope.cwd) };
}
function derivedTranscriptPath(envelope, agentId) {
  const sessionId = sanitizeSession(envelope.sessionId);
  if (envelope.transcriptPath === "" || sessionId === "") return "";
  return path7.join(path7.dirname(envelope.transcriptPath), sessionId, "subagents", `agent-${agentId}.jsonl`);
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
  return outcome;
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
  const projectDir = envelope.cwd;
  if (!isDirectory(projectDir)) return ALLOWED;
  const content = ownRunState(stateFileFor(projectDir), sessionId);
  if (content === void 0) return ALLOWED;
  const stop = { envelope, sessionId, projectDir, content };
  const order = isLiveAuto(content) ? `${runClockLine(content)}
${host.order}` : host.order;
  const outcome = host.delegationsReturnInTurn ? continueInTurnRun(stop, order) : continueNotifiedRun(stop, order);
  const turn = textTurnEvent(stop);
  return turn === void 0 ? outcome : { ...outcome, events: [turn, ...outcome.events] };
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
  if (!existsSync2(file)) return { kind: "read", text: "" };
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
  const listed = spawnSync("git", ["-C", projectDir, "for-each-ref", "refs/heads"], {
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
    mkdirSync4(path8.dirname(position.tallyFile), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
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
  return path8.join(path8.dirname(journalFile), `${path8.basename(journalFile, ".log")}.pushes`);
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

// core/src/verdict/launch.ts
import path9 from "node:path";
var LAUNCH_RISKS = ["low", "high", "none"];
var LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"];
var LAUNCH_ROUTES = ["inline", "fresh", "continued", "piece"];
var DEFAULT_LAUNCH_ROUTE = "fresh";
var APPLIER_OUTCOMES = ["done", "blocked", "empty"];
function launchesFileFor(stateFile) {
  return path9.join(runsDirectoryOf(stateFile), "launches.jsonl");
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
  const { kind, slice, model, effort, risk, change, session, route, child, time, files } = fields;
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
  const recordedFiles = Array.isArray(files) && files.every((file) => typeof file === "string") ? files : [];
  return { kind, slice, model, effort: knownEffort, risk: knownRisk, files: recordedFiles, change, session: recordedSession, ...launchPath, time };
}
function applierDoneOf(fields) {
  const { kind, slice, child, outcome, change, session, time } = fields;
  if (kind !== "applier-done" || typeof slice !== "string" || typeof child !== "string" || typeof time !== "string") return void 0;
  if (change !== null && typeof change !== "string") return void 0;
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === void 0) return void 0;
  return { kind, slice, child, outcome: knownOutcome, change, session: typeof session === "string" ? session : null, time };
}
function launchesOfWave(log, wave) {
  const members = wave.slices.map(({ slice }) => slice);
  return log.filter((entry) => entry.kind === "launch" && members.includes(entry.slice) && Date.parse(entry.time) >= Date.parse(wave.time));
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

// core/src/install/json.ts
import { readFileSync as readFileSync2 } from "node:fs";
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
    return JSON.parse(readFileSync2(file, "utf8"));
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
  verifier: [VERIFIER_AGENT],
  judges: ["oso-debt-sweep", "oso-doubt-pass", "oso-security-reviewer", "oso-triage"],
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

// core/src/install/profile.ts
var TIERS = ["light", "default", "strong"];
var PROFILE_NAMES = ["normal", "strong", "custom"];
var EFFORTS = LAUNCH_EFFORTS.filter((effort) => effort !== "default");
var PROFILE_NAME_RECORD = "model_profile";
var ON_DEFAULT = { tier: "default", model: void 0, effort: void 0 };
var TIER_RANK = { light: 0, default: 1, strong: 2 };
var FORKED_JUDGES_FLOOR = "strong";
var NORMAL_APPLIER_TIER_BY_RISK = { low: "default", high: "strong" };
var ProfileMirrorRefusedError = class extends Error {
  constructor(mirror, reason) {
    super(`the profile mirror at ${mirror} is refused: ${reason}`);
    this.name = "ProfileMirrorRefusedError";
  }
};
function readProfile(workingDirectory) {
  const mirror = mirrorFor(workingDirectory);
  const content = mirrorContentAt(mirror.file);
  if (content === void 0) return { kind: "unmirrored", mirror };
  const name = profileNameOfMirror(mirror.file, content);
  const roles = roleChoicesOfMirror(mirror.file, content);
  return { kind: "mirrored", mirror, content, name, roles, knobs: knobsOfMirror(mirror.file, content) };
}
function mirrorContentAt(file) {
  const read = readStateFile(file);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(file, read.cause);
  return read.kind === "absent" ? void 0 : read.content;
}
function launchTiersFor(profile, risk) {
  return { applier: applierTierFor(profile, risk), verifier: profile.roles.verifier.tier };
}
function integrationVerifierTierOfWave(workingDirectory, wave, log) {
  const entries = readVerdicts(verdictsFileFor(stateFileFor(workingDirectory))).entries;
  return integrationVerifierTierFor(readProfile(workingDirectory), wave, launchesOfWave(log, wave), entries);
}
function integrationVerifierTierFor(profile, wave, launches, entries) {
  const highMember = wave.slices.some(({ slice }) => effectiveRiskOf(wave, slice, entries) === "high");
  const highLaunch = launches.some(({ risk }) => risk === "high");
  const strongVerifier = profile.kind === "mirrored" && profile.roles.verifier.tier === "strong";
  return highMember || highLaunch || strongVerifier ? "strong" : "default";
}
function applierTierFor(profile, risk) {
  if (profile.name !== "normal" || risk === void 0) return profile.roles.applier.tier;
  return NORMAL_APPLIER_TIER_BY_RISK[risk];
}
function mirrorFor(workingDirectory) {
  const stateFile = stateFileFor(workingDirectory);
  return { file: profileFileFor(stateFile), repository: repositoryIdentityFor(workingDirectory), digest: repositoryIdFor(stateFile) };
}
function profileNameOfMirror(mirror, content) {
  const declared = requiredRecordOf(mirror, content, PROFILE_NAME_RECORD);
  if (!isProfileName(declared)) {
    const names = PROFILE_NAMES.join(", ");
    throw new ProfileMirrorRefusedError(mirror, `${PROFILE_NAME_RECORD}=${declared} names no profile \u2014 the names are ${names}`);
  }
  return declared;
}
function roleChoicesOfMirror(mirror, content) {
  const choiceOf = (role) => ({
    tier: tierOfMirror(mirror, content, role),
    model: modelOfMirror(mirror, content, role),
    effort: effortOfMirror(mirror, content, role)
  });
  const chosen = {
    applier: choiceOf("applier"),
    verifier: choiceOf("verifier"),
    judges: choiceOf("judges"),
    explorer: choiceOf("explorer")
  };
  const breach = tierFloorBreachOf(chosen);
  if (breach !== void 0) {
    throw new ProfileMirrorRefusedError(mirror, `${breach.reason} \u2014 ${tierRecord(breach.role)}=${breach.floor} would have passed`);
  }
  return chosen;
}
function tierOfMirror(mirror, content, role) {
  const key = tierRecord(role);
  const declared = role === "explorer" ? soleRecordOf(mirror, content, key) ?? ON_DEFAULT.tier : requiredRecordOf(mirror, content, key);
  if (!isTier(declared)) throw new ProfileMirrorRefusedError(mirror, `${key}=${declared} names no tier \u2014 the tiers are ${TIERS.join(", ")}`);
  return declared;
}
function modelOfMirror(mirror, content, role) {
  const key = modelRecord(role);
  const declared = soleRecordOf(mirror, content, key);
  if (declared === void 0) return void 0;
  if (!isModelToken(declared)) {
    throw new ProfileMirrorRefusedError(mirror, `${key}=${JSON.stringify(declared)} names no model \u2014 ${MODEL_TOKEN_SHAPE} would have passed`);
  }
  return declared;
}
function effortOfMirror(mirror, content, role) {
  const key = effortRecord(role);
  const declared = soleRecordOf(mirror, content, key);
  if (declared === void 0) return void 0;
  if (!isEffort(declared)) throw new ProfileMirrorRefusedError(mirror, `${key}=${declared} ${NAMES_NO_EFFORT}`);
  return declared;
}
function knobsOfMirror(mirror, content) {
  return knobsOf(
    (knob) => soleRecordOf(mirror, content, knobRecord(knob)),
    (knob, word, reason) => new ProfileMirrorRefusedError(mirror, `${knobRecord(knob)}=${word} ${reason}`)
  );
}
function knobsOf(wordOf, refused2) {
  const valueOf = (knob) => {
    const word = wordOf(knob);
    if (word === void 0) return DEFAULT_KNOBS[knob];
    const vocabulary = KNOB_VOCABULARIES[knob];
    const value = vocabulary.find((candidate) => String(candidate) === word);
    if (value === void 0) throw refused2(knob, word, `names no value \u2014 the values are ${vocabulary.join(", ")}`);
    return value;
  };
  return {
    concurrency_cap: valueOf("concurrency_cap"),
    inline_high: valueOf("inline_high"),
    continue_fixes: valueOf("continue_fixes"),
    verify_depth: valueOf("verify_depth")
  };
}
function soleRecordOf(mirror, content, key) {
  const records = stateRecords(content, key);
  if (records.length > 1) throw soleRecordRefusal(mirror, key, records.length);
  return records[0];
}
function requiredRecordOf(mirror, content, key) {
  const declared = soleRecordOf(mirror, content, key);
  if (declared === void 0) throw soleRecordRefusal(mirror, key, 0);
  return declared;
}
function soleRecordRefusal(mirror, key, records) {
  const found = records === 0 ? `${key} names no record` : `${key} names ${records} records`;
  return new ProfileMirrorRefusedError(mirror, `${found} \u2014 exactly one ${key}= record would have passed`);
}
function tierFloorBreachOf(chosen) {
  const { judges } = chosen;
  if (judges !== void 0 && TIER_RANK[judges.tier] < TIER_RANK[FORKED_JUDGES_FLOOR]) {
    return {
      reason: `the judges tier ${judges.tier} is below the ${FORKED_JUDGES_FLOOR} tier the forked judges hold`,
      role: "judges",
      floor: FORKED_JUDGES_FLOOR
    };
  }
  return void 0;
}
var NAMES_NO_EFFORT = `names no effort \u2014 the efforts are ${EFFORTS.join(", ")}`;
function tierRecord(role) {
  return `${role}.tier`;
}
function modelRecord(role) {
  return `${role}.model`;
}
function effortRecord(role) {
  return `${role}.effort`;
}
function isProfileName(value) {
  return PROFILE_NAMES.includes(value);
}
function isTier(value) {
  return TIERS.includes(value);
}
function isEffort(value) {
  return EFFORTS.includes(value);
}

// core/src/verdict/strong-launch.ts
import path10 from "node:path";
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
  return path10.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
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
  const state = sessionStateFor("agentmodel", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  const { subagentType, subagentModel } = envelope;
  if (subagentModel === "") return refused(envelope, session, theModelIsUnnamed(envelope.toolName, session));
  const strongClass = strongModelClassOf(subagentModel) ?? (subagentType === FORK_AGENT ? FORK_AGENT : void 0);
  if (strongClass === void 0) return ALLOWED;
  if (isJustified({ workingDirectory: envelope.cwd, stateFile, session, subagentType, strongClass })) return ALLOWED;
  return refused(envelope, session, theStrongLaunchIsUnjustified(envelope, session, strongClass));
}
function isJustified(launch) {
  const history = {
    log: readLaunchLog(launchesFileFor(launch.stateFile)),
    wave: newestWave(readWaveLog(wavesFileFor(launch.stateFile)))
  };
  return hasOpenStrongApplierLaunch(history, launch) || isStrongIntegrationVerifier(history, launch) || consumeStrongLaunchReason(strongLaunchesFileFor(launch.stateFile), launch.session, launch.strongClass);
}
function hasOpenStrongApplierLaunch({ log, wave }, launch) {
  if (!isApplierAgent(launch.subagentType)) return false;
  const sinceWave = wave === void 0 ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  return openLaunches(log, sinceWave).some(
    (open) => open.session === launch.session && strongModelClassOf(open.model) === launch.strongClass
  );
}
var APPLIER_AGENTS = Object.values(APPLIER_AGENT_BY_TIER);
function isApplierAgent(subagentType) {
  return APPLIER_AGENTS.some((agent) => subagentType === agent || subagentType.endsWith(`:${agent}`));
}
function isStrongIntegrationVerifier({ log, wave }, launch) {
  if (launch.strongClass === FORK_AGENT || !isVerifierAgent(launch.subagentType) || wave === void 0) return false;
  return integrationVerifierTierOfWave(launch.workingDirectory, wave, log) === "strong";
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
  return `oso-code: an oso flow is armed in this session, so a ${envelope.toolName} launch on ${envelope.subagentModel} from the main thread needs a justification, and none is registered: no open applier launch of this session runs on ${strongClass}, no oso verifier is due on the strong integration tier, and no unused strong-launch reason names it. ${LIGHTER_RELAUNCH} Or register the justification first: ${osoStateRemedy(session, `applier-launch <slice> ${strongClass} <effort> <risk>`)} for a strong applier, or ${reasonRemedy}.`;
}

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
var KEEP_IT_PLAIN = "a thin-execution commit is a plain git commit in the slice's own checkout, so its pre-commit hook runs: no git option before commit, no --no-verify or -n, no abbreviated option and no plumbing verb";
function thinCommitLineRefusal(command) {
  const { verb, at } = gitVerbAt(command);
  if (verb !== "commit") return `${KEEP_IT_PLAIN}; it refused git ${verb === "" ? "fed by xargs" : verb}`;
  const outsideTheVerb = command.tokens.slice(1, at).find((token) => !GIT_OPTIONS_KEEPING_THE_CHECKOUT.has(token));
  if (outsideTheVerb !== void 0) return `${KEEP_IT_PLAIN}; it refused ${outsideTheVerb}`;
  const refused2 = refusedCommitOption(command.tokens.slice(at + 1));
  return refused2 === void 0 ? void 0 : `${KEEP_IT_PLAIN}; it refused ${refused2}`;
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
var ENV_OPTIONS = {
  takingAValue: ["-u", ...ENV_SPLIT_STRING_OPTIONS],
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
  return new CommandLineLexer(commandLine, 0, false).lex();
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
  leadingPrefixWords = 0;
  replaceString;
  records = [];
  constructor(commandLine, depth, wordsInheritABackslashOrADollar) {
    this.rest = `${commandLine}
`;
    this.depth = depth;
    this.wordsInheritABackslashOrADollar = wordsInheritABackslashOrADollar;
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
          this.endCommand();
        }
        return;
      case "\n":
        this.endToken();
        this.takeHeredocBodies();
        this.endCommand();
        return;
      default:
        this.endCommand();
    }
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
    this.nested.push(...new _CommandLineLexer(payload, this.depth + 1, wordsInheritABackslashOrADollar).lex());
  }
  markUnread() {
    this.nested.push(UNREAD_PAYLOAD);
  }
  emitCommand() {
    this.commandTokens.forEach((word, index) => {
      this.records.push(
        index === 0 ? { kind: "commandWord", word: withSpacesForNewlines(word), assignments: this.assignments } : { kind: "argument", word: withSpacesForNewlines(word) }
      );
    });
    if (this.unreadStdin !== "") {
      this.records.push({ kind: "stdinText", text: withSpacesForNewlines(this.unreadStdin) });
    }
    this.records.push(...this.nested);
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

// core/src/verdict/green-receipt.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { copyFileSync, existsSync as existsSync4, mkdtempSync, rmSync as rmSync5, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path12 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync as existsSync3, mkdirSync as mkdirSync5, readFileSync as readFileSync3, renameSync as renameSync2, rmSync as rmSync4 } from "node:fs";
import path11 from "node:path";

// core/src/state/transitions.ts
function armPlan() {
  return { mode: "plan", active_slice: "none", verify_green: "false" };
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
  const root = path11.join(stateRootDirectory(), "plans");
  const dir = path11.join(root, repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path11.join(dir, `presented-${digest}.md`),
    approvedFile: path11.join(dir, `approved-${digest}.md`),
    currentFile: path11.join(dir, "current.md")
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
  mkdirSync5(target, { recursive: true, mode: 448 });
  if (!isDirectory(target)) throw new PlanFailure(`${directoryLabel} is not a directory: ${target}`);
}
function runCapturePlan(cwd, sessionId, digest, document) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("capture-plan requires one lowercase SHA-256 digest");
  const stateFile = stateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("capture-plan requires a non-empty plan document on stdin");
  refuseASliceNamingNoCheck("capture-plan", document);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    writePresentedSnapshot(paths, document);
    if (existsSync3(paths.currentFile) && !isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is not a private regular file");
    }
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
        "plan_revision=0"
      ],
      sessionId,
      PRESENTED_PLAN_KEYS
    );
    logEvent({ event: "plan-artifact-captured", session: sessionId, command: digest });
    return 0;
  });
}
var PRESENTED_PLAN_KEYS = ["plan_presented_digest", "plan_presented_base", "plan_presented_turn"];
function heldPlanOf(cwd) {
  const stateFile = stateFileFor(cwd);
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
    current: privatePlanText(paths.currentFile, "current plan")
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
  const stateFile = stateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("present-plan requires a non-empty plan document");
  if (sha256Hex(document) !== digest) {
    throw new PlanFailure("present-plan requires the SHA-256 digest of the document it presents");
  }
  refuseASliceNamingNoCheck("present-plan", document);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = heldPlanOf(cwd);
    if (held.kind === "none") throw new PlanFailure("present-plan requires a held plan; capture a first plan instead");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "present-plan");
    if (held.digest === digest) throw new PlanFailure("the held plan is already this document");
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
  const stateFile = stateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    if (readValue(stateFile, "plan_presented_digest") !== digest) {
      throw new PlanFailure("supersede-plan requires the presented plan to carry this digest");
    }
    const document = privatePlanText(paths.presentedFile, "presented snapshot");
    if (sha256Hex(document) !== digest) {
      throw new PlanFailure("supersede-plan requires the presented snapshot to hash to its digest");
    }
    if (heldPlanOf(cwd).kind === "none") throw new PlanFailure("supersede-plan requires a held plan");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "supersede-plan");
    const revisionText = readValue(stateFile, "plan_revision") ?? "0";
    if (!/^[0-9]+$/.test(revisionText)) throw new PlanFailure("current plan has no valid revision");
    promotePresentedSnapshot(paths, "the presented document");
    writeFileAtomically(paths.dir, paths.currentFile, document, ".current.");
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
        `plan_revision=${Number(revisionText) + 1}`
      ],
      sessionId,
      PRESENTED_PLAN_KEYS
    );
    logEvent({ event: "plan-superseded", session: sessionId, command: digest });
    return 0;
  });
}
function runApprovePlan(cwd, sessionId, digest) {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("approve-plan requires one lowercase SHA-256 digest");
  }
  const stateFile = stateFileFor(cwd);
  mkdirSync5(stateRootDirectory(), { recursive: true });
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
    writeStatePairs(stateFile, ["plan_approval=approved", `plan_snapshot_file=${paths.approvedFile}`], sessionId);
    logEvent({ event: "plan-approval-approved", session: sessionId });
    return 0;
  });
}
function runCancelApprovedPlan(cwd, sessionId, digest) {
  const stateFile = stateFileFor(cwd);
  mkdirSync5(stateRootDirectory(), { recursive: true });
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
function byteIdentical(leftFile, rightFile) {
  return readFileSync3(leftFile).equals(readFileSync3(rightFile));
}
function writePresentedSnapshot(paths, document) {
  if (!existsSync3(paths.presentedFile)) {
    writeFileAtomically(paths.dir, paths.presentedFile, document, ".snapshot.");
    return;
  }
  if (!isPrivateRegularFile(paths.presentedFile)) {
    throw new PlanFailure("presented snapshot is not a private regular file");
  }
  if (readFileSync3(paths.presentedFile, "utf8") !== document) {
    throw new PlanFailure("presented snapshot content disagrees with its approval digest");
  }
}
function promotePresentedSnapshot(paths, promotedLabel) {
  if (!existsSync3(paths.approvedFile)) {
    renameSync2(paths.presentedFile, paths.approvedFile);
    return;
  }
  if (!isPrivateRegularFile(paths.approvedFile)) {
    throw new PlanFailure("approved snapshot is not a private regular file");
  }
  if (!byteIdentical(paths.presentedFile, paths.approvedFile)) {
    throw new PlanFailure(`approved snapshot content disagrees with ${promotedLabel}`);
  }
  rmSync4(paths.presentedFile, { force: true });
}
function privatePlanText(file, label) {
  if (!isPrivateRegularFile(file)) throw new PlanFailure(`${label} is missing or unsafe: ${file}`);
  return readFileSync3(file, "utf8");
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
var VERIFY_CHECK_TOKENS = ["failing-check:", "Verify-exception:"];
var THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES = "Depends-on";
var MARKDOWN_LIST_OR_HEADING = /^[\s>]*(?:#{1,6}\s+)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/;
var MARKDOWN_EMPHASIS = /^[*_]{1,3}/;
var SLICE_LABEL = /^(S\d+|Slice\s+\d+)(?:\s+[A-Z]{2,})*(?:\s*\([^)]*\))?\s*[—–:-]/;
var MARKDOWN_HEADING = /^[\s>]*(#{1,6})\s+/;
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
  const undecorated = line.replace(MARKDOWN_LIST_OR_HEADING, "").replace(MARKDOWN_EMPHASIS, "");
  return SLICE_LABEL.exec(undecorated)?.[1];
}
function approvedSliceText(document, slice) {
  return sliceBlocksIn(document).find(({ label }) => namesTheSameSlice(label, slice))?.text;
}
var SLICE_FIELD = /^[\s>*_-]*(Goal|Files|Verify|Depends-on|Risk)\s*:/u;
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
  const number = /\d+$/.exec(label)?.[0];
  return number !== void 0 && (slice === number || slice === `S${number}`);
}
function namesAVerifyCheck(blockText) {
  const lowered = blockText.toLowerCase();
  return VERIFY_CHECK_TOKENS.some((token) => lowered.includes(token.toLowerCase()));
}

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var FAILING_CHECK = /failing-check:/iu;
var VERIFY_EXCEPTION = "Verify-exception:";
var WORD = /[\p{L}\p{N}]/u;
var COMMAND_SEPARATORS = /^[\s;,]*$/u;
function receiptsFileFor(stateFile) {
  return path12.join(runsDirectoryOf(stateFile), "receipts.jsonl");
}
function approvedVerifyOf(sliceText) {
  const field = sliceFieldOf(sliceText, "Verify");
  if (field === void 0) return { kind: "missing", reason: "its approved block has no Verify line" };
  if (sliceFieldCountOf(sliceText, "Verify") > 1) return { kind: "missing", reason: "its approved block has more than one Verify line" };
  return field.startsWith(VERIFY_EXCEPTION) ? exceptionOf(field.slice(VERIFY_EXCEPTION.length).trim()) : commandsOf(field);
}
function exceptionOf(reason) {
  if (reason.includes("`")) return { kind: "missing", reason: "its Verify line mixes a Verify-exception with commands" };
  const stated = reason.split(FAILING_CHECK)[0] ?? "";
  return WORD.test(stated) ? { kind: "exception", reason } : { kind: "missing", reason: "its Verify-exception states no reason" };
}
function commandsOf(field) {
  const parts = field.split("`");
  if (parts.length % 2 === 0) return { kind: "missing", reason: "its Verify line leaves a backtick unclosed" };
  const delimiter = parts.findIndex((part, index) => index % 2 === 0 && FAILING_CHECK.test(part));
  if (delimiter === -1) return { kind: "missing", reason: "its Verify line names no failing-check: outside its commands" };
  const before = parts.slice(0, delimiter + 1).map((part, index) => index === delimiter ? part.split(FAILING_CHECK)[0] ?? "" : part);
  if (before.some((part, index) => index % 2 === 0 && part.includes(VERIFY_EXCEPTION))) {
    return { kind: "missing", reason: "its Verify line mixes commands with a Verify-exception" };
  }
  const prose = before.filter((_, index) => index % 2 === 0).find((part) => !COMMAND_SEPARATORS.test(part));
  if (prose !== void 0) {
    return { kind: "missing", reason: `its Verify line has text outside backticks before failing-check: (${prose.trim()}); every command goes in backticks, separated by ; or ,` };
  }
  const commands = before.filter((_, index) => index % 2 === 1).map((command) => command.trim());
  if (commands.some((command) => command === "")) return { kind: "missing", reason: "its Verify line names an empty command" };
  if (commands.length === 0) return { kind: "missing", reason: "its Verify line names no command in backticks before failing-check:" };
  return { kind: "commands", commands };
}
function approvedSliceOf(cwd, slice) {
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved") return { refusal: "no approved plan is held" };
  if (sha256Hex(held.document) !== held.digest) return { refusal: "the approved plan snapshot no longer hashes to its approved digest" };
  const sliceText = approvedSliceText(held.document, slice);
  if (sliceText === void 0) return { refusal: `the approved plan has no slice ${slice}` };
  return { digest: held.digest, verify: approvedVerifyOf(sliceText) };
}
function receiptGovernsSlice(cwd, slice) {
  if (slice === void 0) return true;
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved" || sha256Hex(held.document) !== held.digest) return true;
  return approvedSliceText(held.document, slice) !== void 0;
}
function workingTreeOf(cwd) {
  const indexPath = gitOutput(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === void 0) return void 0;
  const scratch = mkdtempSync(path12.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path12.join(scratch, "index");
    if (existsSync4(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
    const env = { ...process.env, GIT_INDEX_FILE: scratchIndex };
    if (gitOutput(cwd, ["add", "-A"], env) === void 0) return void 0;
    return gitOutput(cwd, ["write-tree"], env);
  } finally {
    rmSync5(scratch, { recursive: true, force: true });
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
function gitOutput(cwd, argv, env = process.env) {
  const run = spawnSync2("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout.trim() : void 0;
}
function newestReceiptOf(stateFile, session, slice) {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  let newest = { kind: "none" };
  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    const receipt = parsedReceipt(line);
    if (receipt === void 0) newest = newest.kind === "none" ? newest : { kind: "unreadable" };
    else if (receipt.session === session && receipt.slice === slice) newest = { kind: "found", receipt };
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
  const { verify } = approved;
  if (verify.kind === "missing") return `the approved slice cannot be receipted: ${verify.reason}`;
  const expected = verify.kind === "commands" ? verify.commands : [];
  const ran = receipt.commands.map(({ command }) => command);
  if (ran.length !== expected.length || ran.some((command, index) => command !== expected[index])) return "it ran other commands than the approved Verify";
  if (receipt.commands.some(({ exit }) => exit !== 0)) return "one of its commands did not exit 0";
  if ((verify.kind === "exception" ? verify.reason : null) !== receipt.exception) return "its Verify-exception differs from the approved one";
  return void 0;
}
function thinCommitRefusal(cwd, { stateFile, session, slice, tree }) {
  if (slice === void 0) return "no slice is armed; arm the slice and run oso-state verify before committing";
  const newest = newestReceiptOf(stateFile, session, slice);
  if (newest.kind === "none") return `slice ${slice} has no green receipt; run oso-state verify`;
  if (newest.kind === "unreadable") return `a receipt record after slice ${slice}'s newest one is unreadable; run oso-state verify`;
  const { receipt } = newest;
  const mismatch = receiptMismatch(receipt, approvedSliceOf(cwd, slice));
  if (mismatch !== void 0) return `slice ${slice}'s green receipt is not valid: ${mismatch}; run oso-state verify`;
  if (tree === void 0) return "git could not read the files this commit would record";
  if (tree !== receipt.tree) return `files changed after slice ${slice}'s green receipt; run oso-state verify again on the final files`;
  return void 0;
}

// core/src/gates/wave-commit.ts
import path14 from "node:path";

// core/src/verdict/git.ts
import { spawnSync as spawnSync3 } from "node:child_process";
function gitIn(directory, argv) {
  const run = spawnSync3("git", ["-C", directory, ...argv], { encoding: "utf8" });
  if (run.error !== void 0) return { succeeded: false, stdout: "", message: run.error.message };
  return { succeeded: run.status === 0, stdout: run.stdout, message: `${run.stdout}
${run.stderr}`.trim() };
}
function gitReadIn(directory, argv) {
  const run = gitIn(directory, argv);
  if (!run.succeeded) return run.message === "" ? { kind: "absent" } : { kind: "failed", message: run.message };
  const value = run.stdout.trim();
  return value === "" ? { kind: "absent" } : { kind: "value", value };
}
function statusEntriesOf(porcelainZ) {
  return porcelainZ.split("\0").filter((entry) => entry !== "").map((entry) => ({ path: entry.slice(3), index: entry[0] ?? " ", worktree: entry[1] ?? " " }));
}

// core/src/verdict/receipt.ts
var WAVE_SLICE_PREFIX = "wave-";
function armedWaveNameOf(stateContent) {
  const slice = stateValue(stateContent, "active_slice");
  return slice.startsWith(WAVE_SLICE_PREFIX) ? slice : void 0;
}
function openWindowSliceOf(stateContent) {
  if (stateValue(stateContent, "verify_green") !== "true" || armedWaveNameOf(stateContent) === void 0) return void 0;
  const named = stateValue(stateContent, "green_slice");
  return named === "" ? void 0 : named;
}
function memberGreenReceipt(files, wave, slice) {
  const started = newestWaveNamed(readWaveLog(files.wavesFile), wave);
  if (started === void 0 || !started.slices.some((member) => member.slice === slice)) {
    return { kind: "refused", reason: `slice ${slice} is not in the started ${wave}` };
  }
  const arming = newestArmingOf(readVerdicts(files.verdictsFile).entries, slice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === void 0 && rechecksInsteadOfAVerifier(started, slice, arming) && arming.some(isVerifyRecheckPass)) {
    return { kind: "receipted" };
  }
  if (newest === void 0) {
    return { kind: "refused", reason: `slice ${slice} has no verifier record since its arm` };
  }
  if (!greensTheSlice(arming, newest)) {
    return { kind: "refused", reason: refusalReason(slice, newest) };
  }
  if (entriesAfter(arming, newest).some((entry) => isMarkerOf(RISK_HIGH, entry))) {
    return { kind: "refused", reason: `slice ${slice} carries a ${RISK_HIGH} marker newer than its pass and is verified solo` };
  }
  return { kind: "receipted" };
}
function rechecksInsteadOfAVerifier(wave, slice, arming) {
  return verifyDepthOf(wave) === "wave" && effectiveRiskOf(wave, slice, arming) === "low";
}
function greensTheSlice(arming, newest) {
  if (newest.verdict_shape !== "valid") return false;
  if (newest.verdict === "pass") return true;
  return newest.verdict === "fail" && entriesAfter(arming, newest).some((entry) => isRecheckPass(entry) && entry.verdict_attempt === newest.attempt);
}
function entriesAfter(arming, record) {
  return arming.slice(arming.indexOf(record) + 1);
}
function refusalReason(slice, record) {
  const verdict = record.verdict_shape === "malformed" ? "malformed" : record.verdict;
  return `the newest verifier record of slice ${slice} is ${verdict}: ${JSON.stringify(record)}`;
}

// core/src/verdict/worktrees.ts
import path13 from "node:path";
function worktreeListingIn(cwd, repositoryOptions = []) {
  const listing = gitIn(cwd, [...repositoryOptions, "worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: `git worktree list failed in ${cwd}: ${listing.message}` };
  return { worktrees: listedWorktreesOf(listing.stdout) };
}
var LOCAL_BRANCH_PREFIX = "refs/heads/";
function runCheckoutOf(worktrees, run) {
  if (run?.checkout !== void 0 && run.checkout !== null) {
    const recorded = path13.resolve(run.checkout);
    return worktrees.find((worktree) => path13.resolve(worktree.path) === recorded);
  }
  const onBranch = run === void 0 || run.branch === null ? void 0 : worktrees.find((worktree) => worktree.branch === `${LOCAL_BRANCH_PREFIX}${run.branch}`);
  return onBranch ?? worktrees[0];
}
function listedWorktreesOf(porcelain) {
  return porcelain.split(/\n\n+/).map((block) => block.split("\n")).flatMap((lines) => {
    const worktree = lines.find((line) => line.startsWith("worktree "));
    const branch = lines.find((line) => line.startsWith("branch "));
    return worktree === void 0 ? [] : [{ path: worktree.slice("worktree ".length), branch: branch?.slice("branch ".length) }];
  });
}

// core/src/gates/wave-membership.ts
var SLICE_BRANCH_SEGMENTS = 3;
var LOCAL_BRANCH_PREFIX2 = "refs/heads/";
function armedWaveIn(stateFile, stateContent) {
  const name = armedWaveNameOf(stateContent);
  if (name === void 0) return void 0;
  return { name, record: newestWaveNamed(readWaveLog(wavesFileFor(stateFile)), name) };
}
function isMemberBranch(branch, change, slice) {
  const local = branch.startsWith(LOCAL_BRANCH_PREFIX2) ? branch.slice(LOCAL_BRANCH_PREFIX2.length) : branch;
  const segments = local.split("/");
  if (segments.length !== SLICE_BRANCH_SEGMENTS || segments[0] !== SLICE_BRANCH_FAMILY) return false;
  return segments[2] === slice && (change === null || segments[1] === change);
}

// core/src/gates/wave-commit.ts
var ADMITTED = { kind: "admitted" };
var NOT_AN_INTEGRATION_COMMIT = { kind: "unadmitted", reason: void 0 };
function windowMembershipRefusal(stateFile, stateContent, place) {
  const bound = boundWindowOf(stateFile, stateContent);
  if (bound === void 0 || typeof bound === "string") return bound;
  return sitePlacementRefusal(bound, place);
}
function integrationCommitVerdict(stateFile, stateContent, place, index) {
  const wave = armedWaveIn(stateFile, stateContent)?.record;
  if (wave === void 0) return NOT_AN_INTEGRATION_COMMIT;
  const site = commitSiteOf(place, wave);
  if ("failure" in site) return { kind: "unadmitted", reason: `the committing tree could not be read (${site.failure})` };
  if (!isSameTree(site.tree, site.main)) return NOT_AN_INTEGRATION_COMMIT;
  const mergeHead = gitReadIn(place.cwd, [...place.repositoryOptions, "rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  if (mergeHead.kind === "failed") return { kind: "unadmitted", reason: `MERGE_HEAD could not be read (${collapsedWhitespace(mergeHead.message)})` };
  const branches = memberBranchesOf(place, wave);
  if ("failure" in branches) return { kind: "unadmitted", reason: branches.failure };
  if (mergeHead.kind === "value") {
    return mergeResolutionVerdict({ stateFile, wave, place, index }, branches, mergeHead.value);
  }
  return index === "final" ? regenerationVerdict(wave, place, branches) : NOT_AN_INTEGRATION_COMMIT;
}
function boundWindowOf(stateFile, stateContent) {
  const window = openWindowSliceOf(stateContent);
  if (window === void 0) return void 0;
  const armed = armedWaveIn(stateFile, stateContent);
  const member = armed?.record?.slices.find((candidate) => candidate.slice === window);
  if (armed?.record === void 0 || member === void 0) {
    return `oso-code: the green window names slice ${window}, and slice ${window} is not a member of the started ${armed?.name ?? "wave"}, so the commit is refused.`;
  }
  return { wave: armed.record, member };
}
function sitePlacementRefusal({ wave, member }, place) {
  const site = commitSiteOf(place, wave);
  if ("failure" in site) {
    return `oso-code: the green window names slice ${member.slice}, but the committing tree could not be read (${site.failure}), so the commit is refused.`;
  }
  const inMain = isSameTree(site.tree, site.main);
  if (member.place === "main") {
    if (inMain) return void 0;
    return `oso-code: slice ${member.slice} is placed in the main checkout ${site.main}, so its green window refuses a commit from ${site.tree}. Commit it from the main checkout.`;
  }
  if (!inMain && site.branch !== void 0 && isMemberBranch(site.branch, wave.change, member.slice)) return void 0;
  const label = memberBranchLabel(wave.change, member.slice);
  return `oso-code: slice ${member.slice} is placed in a worktree on ${label}, so its green window refuses a commit from ${site.tree} on ${site.branch ?? "a detached HEAD"}. Commit it from its own worktree.`;
}
function mergeResolutionVerdict({ stateFile, wave, place, index }, branches, mergeHead) {
  const merging = branches.find(({ tip }) => tip === mergeHead);
  if (merging === void 0) return { kind: "unadmitted", reason: `MERGE_HEAD ${mergeHead} is the tip of no member branch of ${wave.wave}` };
  const receipt = memberGreenReceipt({ verdictsFile: verdictsFileFor(stateFile), wavesFile: wavesFileFor(stateFile) }, wave.wave, merging.slice);
  if (receipt.kind === "refused") return { kind: "unadmitted", reason: receipt.reason };
  if (index === "pending") return ADMITTED;
  const paths = pendingPathsIn(place);
  if ("failure" in paths) return { kind: "unadmitted", reason: paths.failure };
  const changed = gitPathsIn(place, ["diff", "--name-only", "-z", "--no-renames", "HEAD...MERGE_HEAD"]);
  if ("failure" in changed) return { kind: "unadmitted", reason: changed.failure };
  const stray = paths.staged.filter((file) => !changed.paths.includes(file) && !isGeneratedOutput(file, wave.generated));
  if (stray.length === 0) return ADMITTED;
  return { kind: "unadmitted", reason: `the merge of ${merging.branch} stages paths that branch never changed: ${stray.join(", ")}` };
}
function regenerationVerdict(wave, place, branches) {
  const paths = pendingPathsIn(place);
  if ("failure" in paths) return { kind: "unadmitted", reason: paths.failure };
  const outside = paths.staged.filter((file) => !isGeneratedOutput(file, wave.generated));
  if (paths.staged.length === 0 || outside.length > 0) {
    return { kind: "unadmitted", reason: `a regenerate commit stages only ${wave.wave}'s declared generated outputs, not ${outside.join(", ") || "nothing"}` };
  }
  for (const { slice } of wave.slices.filter((member) => member.place === "worktree")) {
    const landing = branches.filter((branch) => branch.slice === slice);
    if (landing.length === 0) return { kind: "unadmitted", reason: `slice ${slice} has no branch ${memberBranchLabel(wave.change, slice)}` };
    for (const { branch, tip } of landing) {
      const landed = gitIn(place.cwd, [...place.repositoryOptions, "merge-base", "--is-ancestor", tip, "HEAD"]);
      if (!landed.succeeded) return { kind: "unadmitted", reason: landed.message === "" ? `${branch} is not in HEAD` : collapsedWhitespace(landed.message) };
    }
  }
  return ADMITTED;
}
function commitSiteOf({ cwd, repositoryOptions }, run) {
  const tree = gitReadIn(cwd, [...repositoryOptions, "rev-parse", "--show-toplevel"]);
  if (tree.kind !== "value") return { failure: tree.kind === "failed" ? collapsedWhitespace(tree.message) : `git names no work tree for ${cwd}` };
  const listing = worktreeListingIn(cwd, repositoryOptions);
  if ("failure" in listing) return { failure: collapsedWhitespace(listing.failure) };
  const main = runCheckoutOf(listing.worktrees, run)?.path;
  if (main === void 0) return { failure: `git lists no worktree in ${cwd}` };
  const branch = gitReadIn(cwd, [...repositoryOptions, "symbolic-ref", "--short", "-q", "HEAD"]);
  if (branch.kind === "failed") return { failure: collapsedWhitespace(branch.message) };
  return { tree: tree.value, main, branch: branch.kind === "value" ? branch.value : void 0 };
}
function memberBranchesOf(place, wave) {
  const listed = gitIn(place.cwd, [...place.repositoryOptions, "for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads/oso/"]);
  if (!listed.succeeded) return { failure: `git for-each-ref failed: ${collapsedWhitespace(listed.message)}` };
  return listed.stdout.split("\n").filter((line) => line !== "").flatMap((line) => {
    const [tip = "", branch = ""] = line.split(" ");
    const member = wave.slices.find(({ slice, place: memberPlace }) => memberPlace === "worktree" && isMemberBranch(branch, wave.change, slice));
    return member === void 0 ? [] : [{ slice: member.slice, branch, tip }];
  });
}
function pendingPathsIn(place) {
  const status = gitIn(place.cwd, [...place.repositoryOptions, "--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]);
  if (!status.succeeded) return { failure: `git status failed: ${collapsedWhitespace(status.message)}` };
  const entries = statusEntriesOf(status.stdout);
  return {
    staged: entries.filter(({ index }) => !" ?".includes(index)).map(({ path: file }) => file),
    pending: entries.filter(({ worktree }) => worktree !== " ").map(({ path: file }) => file)
  };
}
function gitPathsIn(place, argv) {
  const run = gitIn(place.cwd, [...place.repositoryOptions, ...argv]);
  if (!run.succeeded) return { failure: `git ${argv[0] ?? ""} failed: ${collapsedWhitespace(run.message)}` };
  return { paths: run.stdout.split("\0").filter((file) => file !== "") };
}
function isSameTree(first, second) {
  return path14.resolve(first) === path14.resolve(second);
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
var REMEDY_BY_MODE = {
  plan: "Resume plan mode's apply \u2192 verify loop until the verifier returns pass",
  quick: "Finish quick mode's close step \u2014 run the project's checks to zero warnings",
  debug: "Finish debug mode's close step \u2014 run the quality-pass judge to zero warnings"
};
var REMEDY_FOR_ANY_MODE = "Finish the active mode's checks to zero warnings \u2014 plan mode's apply \u2192 verify loop, or quick/debug mode's close step";
var COMMIT_GATE = {
  gate: "commit",
  errorSubject: "the commit gate",
  judge: judgeCommit
};
function untilGreenMessage(stateContent, integrationRefusal) {
  const remedy = REMEDY_BY_MODE[stateValue(stateContent, "mode")] ?? REMEDY_FOR_ANY_MODE;
  const message = `oso-code: the session verify is not green. ${remedy}, then retry the commit.`;
  return integrationRefusal === void 0 ? message : `${message}
oso-code: it is no integration commit of the armed wave: ${integrationRefusal}.`;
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
var REPOSITORY_VALUE_OPTIONS = ["-C", "--git-dir", "--work-tree"];
function judgeCommit({ envelope }) {
  const state = sessionStateFor("commit", envelope);
  if (state.kind === "settled") return commitWithoutState(envelope, state.outcome, state.absentStateFile);
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  const repositoryOptions = [];
  const thinLineRefusals = [];
  const verdict = lineVerdict(envelope.commandLine, (command, soFar) => {
    if (isGatedGitCall(command)) {
      repositoryOptions.push(repositoryOptionsOf(command));
      const refusal = thinCommitLineRefusal(command);
      if (refusal !== void 0) thinLineRefusals.push(refusal);
    }
    return judgeCommitLine(command, soFar);
  });
  if (verdict === "clear") return ALLOWED;
  if (receiptGovernsCommit(envelope.cwd, content)) {
    const refusal = thinLineRefusals[0] ?? thinCommitRefusal(envelope.cwd, thinPlaceOf(stateFile, content, session, workingTreeOf(envelope.cwd)));
    if (refusal === void 0) return ALLOWED;
    if (verdict === "residue" || verdict === "unread") return allowedWithResidueCounted(session, envelope.commandLine);
    return denied({ gate: "commit", message: `oso-code: ${refusal}.`, event: "commit-denied", session, detail: envelope.commandLine });
  }
  const judged = { stateFile, stateContent: content, session, commandLine: envelope.commandLine };
  const places = repositoryOptions.map((options) => ({ cwd: envelope.cwd, repositoryOptions: options }));
  if (verifyIsGreen(content)) return windowBindingOutcome(judged, places);
  const integration = places.map((place) => integrationCommitVerdict(stateFile, content, place, "pending"));
  if (places.length > 0 && integration.every((verdict2) => verdict2.kind === "admitted")) return ALLOWED;
  if (verdict === "residue" || verdict === "unread") {
    return allowedWithResidueCounted(session, envelope.commandLine);
  }
  const reason = integration.flatMap((verdict2) => verdict2.kind === "unadmitted" && verdict2.reason !== void 0 ? [verdict2.reason] : [])[0];
  return denied({
    gate: "commit",
    message: untilGreenMessage(content, reason),
    event: "commit-denied",
    session,
    detail: envelope.commandLine
  });
}
function commitWithoutState(envelope, settled, absentStateFile) {
  if (absentStateFile === void 0) return settled;
  const session = hookSessionId(envelope);
  const commitsSomething = lineVerdict(envelope.commandLine, judgeCommitLine) === "gated";
  if (!commitsSomething) return settled;
  return deniedForMissingLiveAuto("commit", absentStateFile, session, envelope.commandLine) ?? settled;
}
function windowBindingOutcome({ stateFile, stateContent, session, commandLine }, places) {
  for (const place of places) {
    const message = windowMembershipRefusal(stateFile, stateContent, place);
    if (message !== void 0) return denied({ gate: "commit", message, event: "commit-denied", session, detail: commandLine });
  }
  return ALLOWED;
}
function repositoryOptionsOf(command) {
  const { at } = gitVerbAt(command);
  const options = command.tokens.slice(1, at);
  return options.flatMap((token, position) => {
    if (REPOSITORY_VALUE_OPTIONS.some((option) => token.startsWith(`${option}=`))) return [token];
    if (REPOSITORY_VALUE_OPTIONS.includes(token)) return [token, options[position + 1] ?? ""];
    return [];
  });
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
import { realpathSync as realpathSync2 } from "node:fs";
import path15 from "node:path";
var EDITS_GATE = {
  gate: "edits",
  errorSubject: "the slice gate",
  judge: judgeEdits
};
function judgeEdits({ envelope }) {
  const state = sessionStateFor("edits", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;
  if (!planAwaitsItsSlice(content, session)) {
    if (foreignOwner(content, session) !== void 0) return ALLOWED;
    const misplaced = waveCheckoutRefusal(stateFile, content, envelope);
    if (misplaced === void 0) return ALLOWED;
    return denied({ gate: "edits", message: misplaced, event: "edit-denied", session, detail: envelope.filePath });
  }
  return denied({
    gate: "edits",
    message: `oso-code: plan mode is active but no slice is active. Activate it first (${sliceArmingRemedy(session)}), then retry the edit.`,
    event: "edit-denied",
    session,
    detail: envelope.filePath
  });
}
function waveCheckoutRefusal(stateFile, stateContent, envelope) {
  const armed = armedWaveIn(stateFile, stateContent);
  if (armed === void 0) return void 0;
  const edited = canonicalLocation(path15.resolve(envelope.cwd, envelope.filePath));
  const listing = worktreeListingIn(envelope.cwd);
  if ("failure" in listing) return `oso-code: ${armed.name} is armed, but the repository's trees could not be listed (${listing.failure}), so the edit is refused.`;
  const main = runCheckoutOf(listing.worktrees, armed.record);
  const owner = listing.worktrees.filter((worktree) => isWithin(canonicalLocation(worktree.path), edited)).sort((first, second) => second.path.length - first.path.length)[0];
  if (owner === void 0 || owner === main) return void 0;
  const record = armed.record;
  const ownsIt = record !== void 0 && record.slices.some(
    (member) => member.place === "worktree" && isMemberBranch(owner.branch ?? "", record.change, member.slice)
  );
  if (ownsIt) return void 0;
  return `oso-code: ${armed.name} is armed, so edits land only in the main checkout ${main?.path ?? "(unlisted)"} or the worktree of one of its worktree members; ${edited} lies in the worktree ${owner.path}.`;
}
function canonicalLocation(location) {
  try {
    return realpathSync2.native(location);
  } catch (error) {
    const parent = path15.dirname(location);
    if (!isMissingPath(error) || parent === location) throw error;
    return path15.join(canonicalLocation(parent), path15.basename(location));
  }
}
function isMissingPath(error) {
  return isErrnoException(error) && (error.code === "ENOENT" || error.code === "ENOTDIR");
}
function isWithin(directory, location) {
  const relative = path15.relative(path15.resolve(directory), path15.resolve(location));
  return !path15.isAbsolute(relative) && relative.split(path15.sep)[0] !== "..";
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
  const stateFile = stateFileFor(envelope.cwd);
  const runMarker = runMarkerOf(stateFile, session);
  if (runMarker === "unmarked") return ALLOWED;
  const boundary = { runMarker, stateFile, session };
  if (envelope.toolName.includes("deploy")) {
    return denyProductionBoundary(boundary, mcpDeployStaysWithTheOperator(session), envelope.toolName);
  }
  if (!SHELL_TOOL_NAMES.includes(envelope.toolName)) return ALLOWED;
  return judgeAgainstDenyPatterns(boundary, envelope.commandLine);
}
function judgeAgainstDenyPatterns(boundary, command) {
  const reading = howThisRepositoryReadsTheCommand(boundary.stateFile, command);
  switch (reading.kind) {
    case "aPatternBites":
      return denyProductionBoundary(boundary, thisRepositoryDeniesTheCommand(boundary.session), command);
    case "aPatternIsUnreadable":
      return denyUnreadableDenyPattern(boundary, reading.pattern);
    case "noPatternBites":
      return judgeCommandLine(boundary, command);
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
function howThisRepositoryReadsTheCommand(stateFile, command) {
  const content = readFileIfPresent(denyPatternsFileFor(stateFile), "skip");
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
  const opening = OPENING_BY_SOURCE.get(envelope.source);
  if (opening === void 0) return ALLOWED;
  const sessionId = hookSessionId(envelope);
  if (sessionId === "") return ALLOWED;
  if (!isDirectory(envelope.cwd)) return ALLOWED;
  const stateFile = stateFileFor(envelope.cwd);
  const content = readFileIfPresent(stateFile, "skip");
  if (content === void 0) return judgeMissingState(envelope, sessionId, stateFile);
  const journalFile = journalFileFor(envelope.cwd);
  const wavesFile = wavesFileFor(stateFile);
  if (stateValue(content, "session") !== sessionId) {
    if (envelope.source === "compact" || !isLiveAuto(content)) return ALLOWED;
    const lines = [...foreignRunRoutes(content, sessionId), ...positionLines(journalFile, wavesFile), runClockLine(content, isoTimestamp())];
    return contextOutcome(lines);
  }
  if (envelope.source === "startup" && !isLiveAuto(content)) return ALLOWED;
  const unattendedRun = stateValue(content, "auto") === RUN_ARMED;
  if (!unattendedRun && !sliceIsArmed(content)) return ALLOWED;
  const clock = isLiveAuto(content) ? [runClockLine(content)] : [];
  return contextOutcome([opening, ...positionLines(journalFile, wavesFile), ...clock, ...closingLines(unattendedRun)]);
}
function judgeMissingState(envelope, sessionId, stateFile) {
  const run = liveAutoRunWithoutState(stateFile);
  if (run === void 0) return ALLOWED;
  const lines = [
    `${liveRunStateGone("production deploys and commits are denied until it is re-armed")} Re-arm it before anything else: ${liveRunRearmRemedy(sessionId, run)}.`,
    ...positionLines(journalFileFor(envelope.cwd), wavesFileFor(stateFile)),
    ...closingLines(run.auto === RUN_ARMED)
  ];
  const context = { kind: "context", additionalContext: lines.join("\n") };
  return { verdict: context, events: [{ event: "state-missing-live-auto", session: sessionId }] };
}
function foreignRunRoutes(content, sessionId) {
  const change = stateValue(content, "auto_change");
  const owner = stateValue(content, "session");
  return [
    `oso-code: an unattended run of this repository is still live (auto=${stateValue(content, "auto")}${change === "" ? "" : `, change ${change}`}), owned by session ${owner}, not by this one. Two routes:`,
    `- resume it: \`oso-state --session ${sessionId} resume\` takes the state over for this session, then re-read the position as below and continue the run.`,
    `- end it: \`oso-state --session ${sessionId} resume\`, then \`oso-state --session ${sessionId} set auto=done\` and \`oso-state --session ${sessionId} close\`.`,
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
function positionLines(journalFile, wavesFile) {
  const lines = [
    "- the change position: mem_search oso/index, then mem_get_observation on the row it returns, and read its NEXT: line.",
    "- the arming: the Arming milestone in the run journal names the slice or wave, the plan topic and the decision IDs; the active plan slice is in the oso/<change>/plan topic, read with mem_search and mem_get_observation.",
    "- the run flags: oso-state show (mode, active_slice, verify_green, auto)."
  ];
  if (journalFile !== "") {
    lines.push(`- the milestones already landed: the run journal at ${journalFile}.`);
  }
  lines.push(
    `- the wave members already landed, if a wave is in flight: git log <WAVE START>..HEAD, WAVE START being the start of the newest wave record in ${wavesFile}.`,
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
  const stateFile = stateFileFor(envelope.cwd);
  const advisories = advisoriesFor(envelope, stateFile);
  removeLegacyWaitMarks(stateFile);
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
  const clearCommand = `${stateBin} --session ${quoted(sessionId)} clear`;
  const leftByAnother = `oso-code: this repository's own runtime state (${path16.basename(stateFile)}) was left by another session, and its flags arm this session's gates too`;
  const roadmapValue = stateValue(content, "roadmap");
  const roadmapInFlight = roadmapValue === ROADMAP_DISARMED_SENTINEL ? "" : roadmapValue;
  if (roadmapInFlight === "") {
    return `${leftByAnother} \u2014 if the user is resuming an oso-code plan change, run ${skillPrefix}plan {change} so step 0 restores the position and re-arms the runtime state; if they are not, that state is stale and ${clearCommand} drops it.`;
  }
  const routeSlug = CHANGE_SLUG_PATTERN.test(roadmapInFlight) ? roadmapInFlight : ROADMAP_PLACEHOLDER;
  const disarmCommand = `${stateBin} --session ${quoted(sessionId)} set roadmap=none`;
  return `${leftByAnother}, and it names a roadmap in flight \u2014 if the user is resuming that roadmap, run ${skillPrefix}roadmap ${routeSlug} so its chain re-reads its own record and arms the child that record leaves un-run; if that roadmap is over or abandoned, ${disarmCommand} drops the claim it makes on this repository and ${clearCommand} drops the whole file.`;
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
import { execFileSync as execFileSync2 } from "node:child_process";
import { existsSync as existsSync5, readdirSync as readdirSync2, renameSync as renameSync3, rmSync as rmSync6, rmdirSync, statSync as statSync3 } from "node:fs";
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
  const ownState = stateArmedBy(sessionId);
  removeLegacyWaitMarks(stateFileFor(envelope.cwd));
  if (ownState !== void 0 && holdsLiveAuto(ownState)) {
    keepLiveRun(sessionId, ownState);
  } else {
    removeWorktreesOf(sessionId, ownState);
    dropInFlightRegistriesOf(sessionId);
    dropStateFile(ownState);
  }
  clearOrphanedPendingOf(sanitizeSession(envelope.sessionId));
  clearRoadmapInFlightOf(sessionId);
  rotateAgedEventsLog();
  pruneAbandonedState(sessionId, ownState);
  return NO_VERDICT;
}
function stateArmedBy(sessionId) {
  if (sessionId === "") return void 0;
  return stateFilesSorted().find((stateFile) => stateValueOf(stateFile, "session") === sessionId);
}
function holdsLiveAuto(stateFile) {
  const read = readStateFile(stateFile);
  return read.kind === "ok" && isLiveAuto(read.content);
}
function keepLiveRun(sessionId, stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "ok") syncLiveAutoMarker(stateFile, read.content);
  rmSync6(`${stateFile}.lock`, { recursive: true, force: true });
  logEvent({ event: "teardown-kept-live-auto", session: sessionId, command: stateFile });
}
function removeWorktreesOf(sessionId, stateFile) {
  if (sessionId === "") return;
  const sessionWorktrees = path18.join(stateRootDirectory(), "worktrees", sessionId);
  if (!isDirectory(sessionWorktrees)) return;
  if (stateFile === void 0) return;
  const repoPath = stateValueOf(stateFile, "repo_path");
  if (repoPath === "") return;
  for (const worktree of subdirectoriesSorted(sessionWorktrees)) {
    const removed = gitWorktreeRemove(repoPath, worktree);
    logEvent({ event: removed ? "worktree-removed" : "worktree-teardown-failed", session: sessionId, command: worktree });
  }
  if (!gitWorktreePrune(repoPath)) {
    logEvent({ event: "worktree-prune-failed", session: sessionId, command: repoPath });
  }
  try {
    rmdirSync(sessionWorktrees);
  } catch {
    return;
  }
}
function dropInFlightRegistriesOf(sessionId) {
  if (sessionId === "") return;
  for (const repository of entriesOfDirectory(runsRootDirectory())) {
    rmSync6(sessionRunDirectoryOf(repository, sessionId), { recursive: true, force: true });
  }
}
function dropStateFile(stateFile) {
  if (stateFile === void 0) return;
  rmSync6(stateFile, { force: true });
  rmSync6(`${stateFile}.lock`, { recursive: true, force: true });
}
function clearOrphanedPendingOf(realSessionId) {
  if (realSessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (stateValueOf(stateFile, "plan_approval_session") !== realSessionId) continue;
    if (holdsLiveAuto(stateFile)) continue;
    const ownerSession = sanitizeSession(stateValueOf(stateFile, "session"));
    removeWorktreesOf(ownerSession, stateFile);
    dropStateFile(stateFile);
  }
}
function clearRoadmapInFlightOf(sessionId) {
  if (sessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (stateValueOf(stateFile, "session") !== sessionId) continue;
    const roadmap = stateValueOf(stateFile, "roadmap");
    if (roadmap === "" || roadmap === "none") continue;
    if (holdsLiveAuto(stateFile)) continue;
    removeWorktreesOf(sessionId, stateFile);
    dropStateFile(stateFile);
  }
}
function rotateAgedEventsLog() {
  const eventsLog = path18.join(stateRootDirectory(), "events.jsonl");
  if (!olderThanDays(eventsLog, EVENTS_LOG_RETENTION_DAYS)) return;
  renameSync3(eventsLog, `${eventsLog}.1`);
}
function pruneAbandonedState(sessionId, ownState) {
  if (sessionId === "") return;
  for (const stateFile of stateFilesSorted()) {
    if (stateFile === ownState) continue;
    if (existsSync5(`${stateFile}.lock`)) continue;
    if (!olderThanDays(stateFile, ABANDONED_STATE_DAYS)) continue;
    const abandonedId = sanitizeSession(stateValueOf(stateFile, "session"));
    removeWorktreesOf(abandonedId, stateFile);
    rmSync6(stateFile, { force: true });
    clearLiveAutoMarker(stateFile);
  }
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
function subdirectoriesSorted(directory) {
  return directoryEntries(directory).sort().map((name) => path18.join(directory, name)).filter((target) => isDirectory(target));
}
function directoryEntries(directory) {
  try {
    return readdirSync2(directory);
  } catch {
    return [];
  }
}
function isFile(target) {
  const stats = statSync3(target, { throwIfNoEntry: false });
  return stats !== void 0 && stats.isFile();
}
function gitWorktreeRemove(repoPath, worktreePath) {
  try {
    execFileSync2("git", ["-C", repoPath, "worktree", "remove", worktreePath], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function gitWorktreePrune(repoPath) {
  try {
    execFileSync2("git", ["-C", repoPath, "worktree", "prune"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// core/src/gates/unknown.ts
import path21 from "node:path";

// core/src/install/opencode.ts
import path19 from "node:path";

// core/src/install/backup.ts
var DISK_BLOCK_SIZE_BYTES = 512;
var BYTES_PER_KIB = 1024;
var DISK_BLOCKS_PER_KIB = BYTES_PER_KIB / DISK_BLOCK_SIZE_BYTES;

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
  const state = sessionStateFor("unknown", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, content } = state;
  const toolName = envelope.toolName;
  if (RELEASE_SHAPED_TOOL.test(toolName)) return deniedAsRelease(toolName, session);
  const harnessTarget = harnessTreeTargetOf(envelope);
  if (harnessTarget !== void 0) return deniedAsHarnessWrite(toolName, harnessTarget, session);
  if (!planAwaitsItsSlice(content, session)) return ALLOWED;
  if (TOOL_NAME.test(toolName) && allowlistCarries(configured.allowlist, toolName)) return ALLOWED;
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
var PATCH_TARGET_MARKER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;
function writeTargetsOf({ toolName, filePath, patchText }) {
  if (toolName === "edit" || toolName === "write") return filePath === "" ? [] : [filePath];
  if (toolName === "patch") return [...patchText.matchAll(PATCH_TARGET_MARKER)].map((marker) => (marker[1] ?? "").trim());
  return [];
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
import { execFileSync as execFileSync3 } from "node:child_process";
import path25 from "node:path";

// core/src/install/opencode-host.ts
import { spawnSync as spawnSync4 } from "node:child_process";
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
    const run = spawnSync4(binaryPath, ["--version"], {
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
    return execFileSync3(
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
  if (name === PRE_TOOL_USE_ROUTE) return runPreToolUseGates(claudeGatesMatching(envelope.toolName), request);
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

// core/src/plan/delta.ts
var PlanDeltaError = class extends Error {
};
function planDeltaOf({ base, next, current }) {
  if (base.length === 0) throw new PlanDeltaError("plan delta requires a non-empty base document");
  if (next.length === 0) throw new PlanDeltaError("plan delta requires a non-empty next document");
  return {
    segments: alignedSegments(sectionsOf(base), sectionsOf(next)),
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
function sectionsOf(document) {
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

// core/src/prose/applier-proof.ts
var APPLIER_PROOF_HEADER = "=== applier_proof ===";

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
import { existsSync as existsSync6, readFileSync as readFileSync5, statSync as statSync4 } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
function deriveRootId(cwd) {
  const meta = findGitMetadata(cwd);
  return hashId(meta === null ? resolve(cwd) : meta.commonDir);
}
function commonDirOf(cwd) {
  const meta = findGitMetadata(cwd);
  return meta === null ? "" : meta.commonDir;
}
function roleOf(cwd) {
  const meta = findGitMetadata(cwd);
  if (meta === null) {
    return "none";
  }
  return meta.isWorktree ? "child" : "root";
}
function publishIdentity(cwd) {
  return { OSO_AGENT: deriveRootId(cwd) };
}
function findGitMetadata(cwd) {
  let dir = resolve(cwd);
  for (; ; ) {
    const dotGit = join(dir, ".git");
    if (existsSync6(dotGit)) {
      let isDir = false;
      try {
        isDir = statSync4(dotGit).isDirectory();
      } catch {
        isDir = false;
      }
      if (isDir) {
        if (isRealGitDir(dotGit)) {
          return { commonDir: dotGit, isWorktree: false };
        }
      } else {
        const gitDir = worktreeGitDir(dotGit, dir);
        if (gitDir !== null) {
          return { commonDir: stripWorktreesSuffix(gitDir), isWorktree: true };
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
  return existsSync6(join(dotGit, "HEAD")) && existsSync6(join(dotGit, "objects"));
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
  const path26 = isAbsolute(raw) ? raw : join(baseDir, raw);
  return resolve(path26);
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

// opencode/plugin/oso/wave.ts
import { dirname as dirname2, isAbsolute as isAbsolute2, resolve as resolve2 } from "node:path";

// opencode/plugin/oso/verdict-capture.ts
var SUBAGENT_TOOL = "subagent";
var SUBAGENT_RUNNING = "running";
function captureSubagentVerdict(call, directory) {
  const agent = call.input?.agent;
  if (call.tool !== SUBAGENT_TOOL || typeof agent !== "string" || !isVerifierAgent(agent)) {
    return;
  }
  const report = subagentReportOf(call);
  if (report !== void 0) {
    captureOpenCodeVerifierReport({ directory, model: null, report });
  }
}
function captureOpenCodeVerifierReport({ directory, model, report }) {
  captureVerifierReport({ host: "opencode", cwd: directory, session: deriveRootId(directory), model, report });
}
function subagentReportOf(call) {
  if (call.status === "error") {
    return "";
  }
  const outcome = call.result?.output ?? {};
  if (outcome.status === SUBAGENT_RUNNING) {
    return void 0;
  }
  return typeof outcome.output === "string" ? outcome.output : "";
}

// opencode/plugin/oso/wave.ts
async function launchWave(request) {
  const pinned = await pinEveryChildSession(request);
  return Promise.all(pinned.map((child) => startChild(child, request)));
}
function pinEveryChildSession(request) {
  const scope = {
    projectCommonDir: commonDirOf(request.projectDirectory),
    singleApplierCall: request.launches.filter((launch) => launch.agent === "applier").length === 1
  };
  return Promise.all(request.launches.map((launch) => pinChildSession(launch, scope, request)));
}
function isBatch(launch) {
  return "packets" in launch;
}
function isContinuation(launch) {
  return "session" in launch;
}
function childDirectory(launch, projectDirectory) {
  return isBatch(launch) ? projectDirectory : launch.worktree;
}
async function pinChildSession(launch, scope, request) {
  if (isContinuation(launch)) {
    return findChildSession(launch, scope, request);
  }
  const directory = childDirectory(launch, request.projectDirectory);
  const rejection = launchRejection(launch, scope);
  if (rejection !== void 0) {
    return { state: "unpinnable", launch, directory, reason: rejection };
  }
  const hostAgent = isBatch(launch) ? VERIFIER_AGENT : launch.hostAgent;
  try {
    const session = await withinBound(
      () => request.transport.create({
        directory,
        title: `${hostAgent} in ${directory}`,
        parentSessionID: request.parentSessionID,
        hostAgent
      }),
      request.timeoutMs
    );
    if (session.directory !== directory) {
      return {
        state: "unpinnable",
        launch,
        directory,
        reason: `the host pinned the child session to ${session.directory}, not to ${directory}`
      };
    }
    return { state: "pinned", launch, sessionID: session.id, directory };
  } catch (error) {
    return { state: "unpinnable", launch, directory, reason: `the child session could not be created: ${messageOf2(error)}` };
  }
}
async function findChildSession(launch, scope, request) {
  let record;
  try {
    record = await withinBound(() => request.transport.find({ sessionID: launch.session }), request.timeoutMs);
  } catch (error) {
    return { state: "unpinnable", launch, reason: `session ${launch.session} cannot be continued: ${messageOf2(error)}` };
  }
  const rejection = continuationRejection(launch, record, scope, request);
  if (rejection !== void 0) {
    return { state: "unpinnable", launch, directory: record.directory, reason: rejection };
  }
  return { state: "pinned", launch, sessionID: record.id, directory: record.directory };
}
function continuationRejection(launch, record, scope, request) {
  if (record.parentSessionID !== request.parentSessionID) {
    return `session ${launch.session} is not a child of this session`;
  }
  if (agentKindOf(record.hostAgent) !== launch.agent) {
    return `session ${launch.session} runs ${record.hostAgent === "" ? "no named agent" : record.hostAgent}, not a ${launch.agent}`;
  }
  if (launch.agent === "verifier" && record.directory === request.projectDirectory) {
    return void 0;
  }
  return proofRejection(launch) ?? treeRejection(record.directory, launch.agent, scope);
}
function agentKindOf(hostAgent) {
  if (hostAgent === VERIFIER_AGENT) {
    return "verifier";
  }
  return Object.values(APPLIER_AGENT_BY_TIER).includes(hostAgent) ? "applier" : void 0;
}
function launchRejection(launch, scope) {
  if (isBatch(launch)) {
    return launch.packets.map((packet) => treeRejection(packet.worktree, launch.agent, scope)).find((rejection) => rejection !== void 0);
  }
  return proofRejection(launch) ?? treeRejection(launch.worktree, launch.agent, scope);
}
function proofRejection({ agent, applierProof }) {
  if (agent === "verifier" || applierProof === void 0) {
    return void 0;
  }
  return "applier_proof reaches a verifier child only, and this child runs as an applier";
}
function treeRejection(tree, agent, scope) {
  if (!isAbsolute2(tree)) {
    return `${tree} is not an absolute path`;
  }
  const role = roleOf(tree);
  if (role === "root" && resolve2(tree) === mainCheckoutOf(scope.projectCommonDir)) {
    return agent === "verifier" || scope.singleApplierCall ? void 0 : `${tree} is the main checkout, which an applier child may run in only as the single applier child of a call`;
  }
  if (role !== "child") {
    return `${tree} is not a git worktree, it is ${role}`;
  }
  const worktreeCommonDir = commonDirOf(tree);
  if (worktreeCommonDir !== scope.projectCommonDir) {
    return `${tree} belongs to ${worktreeCommonDir}, not to this project at ${scope.projectCommonDir}`;
  }
  return void 0;
}
function mainCheckoutOf(commonDir) {
  return dirname2(commonDir);
}
async function startChild(child, request) {
  const { agent } = child.launch;
  if (child.state === "unpinnable") {
    return { outcome: "blocked", worktree: child.directory, agent, sessionID: continuedSessionOf(child.launch), reason: child.reason };
  }
  const { sessionID, directory } = child;
  try {
    await withinBound(() => request.transport.send({ sessionID, prompt: promptOf(child.launch) }), request.timeoutMs);
  } catch (error) {
    return { outcome: "blocked", worktree: directory, agent, sessionID, reason: `the child prompt was not admitted: ${messageOf2(error)}` };
  }
  request.rail.expect(sessionID);
  void collectChildReport(child, request).then((report) => request.rail.deliver(report));
  return { outcome: "launched", worktree: directory, agent, sessionID };
}
function continuedSessionOf(launch) {
  return isContinuation(launch) ? launch.session : void 0;
}
async function collectChildReport(child, request) {
  const { launch, sessionID, directory } = child;
  try {
    const raw = await withinBound(() => request.transport.awaitReply({ sessionID }), request.timeoutMs);
    if (launch.agent === "verifier") {
      captureOpenCodeVerifierReport({ directory: request.projectDirectory, model: null, report: raw });
    }
    return { outcome: "reported", worktree: directory, agent: launch.agent, sessionID, verdict: parseAgentVerdict(raw), raw };
  } catch (error) {
    const unstopped = await interruptChild(sessionID, request.transport);
    const failure = `the child turn did not complete: ${messageOf2(error)}`;
    return {
      outcome: "blocked",
      worktree: directory,
      agent: launch.agent,
      sessionID,
      reason: unstopped === void 0 ? failure : `${failure}; ${unstopped}`
    };
  }
}
function promptOf(launch) {
  if (isBatch(launch)) {
    return [launch.prompt, ...launch.packets.map(packetSection)].join("\n\n");
  }
  const { prompt, applierProof } = launch;
  return applierProof === void 0 ? prompt : `${prompt}

${APPLIER_PROOF_HEADER}
${applierProof}`;
}
function packetSection({ slice, goal, files, worktree, sliceStart, criteria, decisionBlock, applierProof }) {
  const body = [
    `GOAL:
${goal}`,
    `EXPECTED FILES:
${files}`,
    `WORKTREE PATH: ${worktree}`,
    `SLICE START: ${sliceStart}`,
    `CRITERIA:
${criteria}`,
    `DECISION BLOCK:
${decisionBlock}`,
    `${APPLIER_PROOF_HEADER}
${applierProof}`
  ].join("\n\n");
  return `=== slice packet: ${slice} ===
${body}`;
}
var INTERRUPT_BOUND_MS = 1e4;
async function interruptChild(sessionID, transport) {
  try {
    await withinBound(() => transport.interrupt({ sessionID }), INTERRUPT_BOUND_MS);
    return void 0;
  } catch (error) {
    return `the child session was left running: ${messageOf2(error)}`;
  }
}
function lastMessageOfType(messages, type) {
  return [...messages].reverse().find((message) => message.type === type);
}
function pinnedSessionTransport(session) {
  return {
    create: async ({ directory, title, parentSessionID, hostAgent }) => {
      const { id } = await session.create({
        location: { directory },
        title,
        agent: hostAgent,
        parentID: parentSessionID === "" ? void 0 : parentSessionID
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
    }
  };
}
function finalReplyText(messages) {
  const lastUser = [...messages].reverse().findIndex((message) => message.type === "user");
  const turn = lastUser === -1 ? messages : messages.slice(messages.length - lastUser);
  const end = lastMessageOfType(turn, "idle");
  if (end === void 0) {
    throw new Error("the host reported no end of turn for the child session");
  }
  if (end.outcome !== "succeeded") {
    throw new Error(`the child turn ended ${end.outcome}${end.error === void 0 ? "" : `: ${messageOf2(end.error)}`}`);
  }
  const reply = lastMessageOfType(turn, "assistant");
  if (reply === void 0) {
    throw new Error("the host returned no assistant reply for the child session");
  }
  return reply.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
}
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
function withinBound(run, timeoutMs) {
  return new Promise((resolve4, reject) => {
    const timer = setTimeout(() => reject(new Error(`the ${timeoutMs}ms bound expired`)), timeoutMs);
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve4(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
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
    description: "Abandons the approved plan this repository is executing, at the operator's explicit request and never on your own reading of one. The operator's answer to the authorization prompt this raises IS the abandonment. A grant writes mode=plan, active_slice=none, verify_green=false and plan_approval=cancelled, which closes the edit and commit gates and leaves nothing for the amendment lane to amend; the approved document, the run's own markers and every other state key are left exactly as they stand. Call it only when the operator asks to abandon the plan, never to unstick a denied tool call.",
    input: { type: "object", properties: {}, required: [] },
    options: DIRECT_CALL,
    execute: async (_input, call) => cancelOnOperatorGrant(host, call)
  };
}
async function approveOnOperatorGrant(host, plan, call) {
  const directory = await host.directoryOf(call.sessionID);
  const presentation = { host, call, directory, owner: deriveRootId(directory), digest: sha256Hex(plan), plan };
  const held = heldPlanReadingOf(directory);
  if (held.kind === "unreadable") return approveTheWholePlan(presentation, held.cause);
  if (held.kind === "none") return approveTheWholePlan(presentation);
  if (held.digest === presentation.digest) {
    return held.approval === "approved" ? alreadyApproved(presentation) : approveTheWholePlan(presentation);
  }
  const operatorTurn = await operatorTurnOf(host, call);
  const presented = presentedPlanOf(directory);
  if (presented?.digest !== presentation.digest || presented.base !== held.digest) {
    return presentTheDelta(presentation, held, operatorTurn);
  }
  if (presented.turn === operatorTurn) {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} returned the delta for this document earlier in this same operator turn. Relay it to the operator as turn-ending plain text, wait for the operator's next message, and only then call again with the identical plan.`);
  }
  return supersedeOnOperatorGrant(presentation, held);
}
function heldPlanReadingOf(directory) {
  try {
    return heldPlanOf(directory);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return { kind: "unreadable", cause: err.message };
  }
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
  const { host, call, directory, owner, digest, plan } = presentation;
  refuseReplacingAHeldPlanWhileASliceIsActive(directory, PLAN_APPROVAL_TOOL_ID);
  runCapturePlan(directory, owner, digest, plan);
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, { digest, characters: plan.length });
  promoteThePresentedPlan(directory, owner, digest);
  const granted = `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}. Execution may begin against that exact document, and the operational plan is amendable under ${owner}.`;
  const metadata = { digest, owner, session: call.sessionID };
  if (unavailableDelta === void 0) return { content: granted, metadata };
  return {
    content: `The plan delta was unavailable, so the whole plan went to the operator instead: ${unavailableDelta}. Tell the operator the delta was unavailable and why. ${granted}`,
    metadata: { ...metadata, deltaUnavailable: unavailableDelta }
  };
}
function alreadyApproved({ call, owner, digest }) {
  return {
    content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: the plan document whose digest is ${digest} is already the approved plan, so nothing changed.`,
    metadata: { digest, owner, session: call.sessionID }
  };
}
async function presentTheDelta(presentation, held, operatorTurn) {
  const delta = deltaAgainst(held, presentation.plan);
  recordThePresentation(presentation, operatorTurn);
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
async function supersedeOnOperatorGrant(presentation, held) {
  const { host, call, directory, owner, digest, plan } = presentation;
  refuseReplacingAHeldPlanWhileASliceIsActive(directory, PLAN_APPROVAL_TOOL_ID);
  const delta = deltaAgainst(held, plan);
  const summary = delta.kind === "computed" ? { summary: delta.summary } : {};
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, {
    digest,
    characters: plan.length,
    base: held.digest,
    ...deltaMetadataOf(delta),
    ...summary
  });
  supersedeTheHeldPlan(directory, owner, digest);
  const through = delta.kind === "computed" ? `through the delta whose digest is ${delta.digest}` : `with no delta digest, because the delta could not be computed: ${delta.cause}`;
  return {
    content: `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}, over the base plan whose digest is ${held.digest}, ${through}. The new document superseded the previous plan, whose snapshot stays on disk as history, and the operational plan is amendable under ${owner}. Update the Engram oso/{change}/plan topic with the new document.`,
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
  const owner = deriveRootId(directory);
  const approved = approvedPlanFor(directory, owner);
  if (approved.kind !== "approved") {
    throw new Error(`${PLAN_CANCEL_TOOL_ID} has no approved plan to abandon: ${approved.detail}`);
  }
  await askOperator(host, call, PLAN_CANCEL_TOOL_ID, approved.digest, { digest: approved.digest });
  abandonTheApprovedPlan(directory, owner, approved.digest);
  return {
    content: `The operator granted ${PLAN_CANCEL_TOOL_ID} for the approved plan whose digest is ${approved.digest}. Its state now reads plan_approval=cancelled beside the disarmed triple, so no slice is armed, no commit passes the green gate and no amendment lands; the approved document itself is untouched.`,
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
function recordThePresentation({ directory, owner, digest, plan }, operatorTurn) {
  try {
    runPresentPlan(directory, owner, digest, plan, operatorTurn);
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
function planDocumentOf(args) {
  const plan = args?.plan;
  if (typeof plan !== "string" || plan.trim() === "") {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} needs the plan document it is asking the operator to approve`);
  }
  return plan;
}

// opencode/plugin/oso/installed-tree.ts
import { dirname as dirname3, resolve as resolve3 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function stateBinPath2() {
  const explicit = process.env.OSO_STATE_BIN;
  if (explicit !== void 0 && explicit !== "") {
    return explicit;
  }
  return resolve3(dirname3(fileURLToPath2(import.meta.url)), "..", "bin", "oso-state");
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
  const { path: targetPath, patchText } = args;
  return hostEnvelope(callerFor(cwd), {
    sessionId: input.sessionID ?? "",
    cwd,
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
var reportsInFlight = /* @__PURE__ */ new Set();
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
  if (endsTheSession(event) && !reportsInFlight.has(sessionID)) {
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
function expectChildReport(childID, parentID, nowMs = Date.now()) {
  reportsInFlight.add(childID);
  childSessions.set(childID, { parentID, startedMs: nowMs, lastActivityMs: nowMs, phase: "running" });
}
async function deliverChildReport({ parentID, childID, report, admit }) {
  reportsInFlight.delete(childID);
  const child = childSessions.get(childID);
  if (child !== void 0) {
    child.phase = "completed";
  }
  try {
    await admit(report);
  } catch (error) {
    recordTrace({
      origin: "wave-report",
      detail: `the report of child session ${childID} did not reach session ${parentID}: ${messageOf2(error)}`,
      severity: "advisory",
      sessionID: parentID
    });
    redriveHeldRun(parentID);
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
import { spawnSync as spawnSync5 } from "node:child_process";
import { readdirSync as readdirSync3, readFileSync as readFileSync6, rmSync as rmSync8, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname4, join as join2 } from "node:path";
var MARKER_PREFIX = "oso-live-";
var MARKER_SUFFIX = ".json";
function markerPath(commonDir, sessionId) {
  return join2(commonDir, `${MARKER_PREFIX}${sessionId}${MARKER_SUFFIX}`);
}
function readMarkerFile(path26) {
  try {
    return normalizeMarker(JSON.parse(readFileSync6(path26, "utf8")));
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
  if (markers.length === 0 || holdsLiveAutoRun(stateFileFor(dirname4(commonDir)))) {
    return [];
  }
  return markers.filter((marker) => !isLive(marker));
}
function listStale(commonDir) {
  const orphans = [];
  for (const marker of staleMarkers(commonDir)) {
    for (const path26 of marker.worktrees) {
      orphans.push({ path: path26, sessionId: marker.sessionId });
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
    for (const path26 of marker.worktrees) {
      if (removeWorktree(commonDir, path26, git)) {
        reaped.push(path26);
      } else {
        left.push(path26);
        tornDown = false;
      }
    }
    if (tornDown) {
      dropMarkerQuietly(commonDir, marker.sessionId);
    }
  }
  return { reaped, left };
}
function removeWorktree(commonDir, path26, git) {
  const cwd = dirname4(commonDir);
  if (!runGit(git, ["worktree", "remove", path26], cwd)) {
    return false;
  }
  runGit(git, ["worktree", "prune"], cwd);
  return true;
}
function runGit(git, args, cwd) {
  try {
    const result = spawnSync5(git, args, { cwd, encoding: "utf8" });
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

// opencode/plugin/oso/wave-tool.ts
var CHILD_BOUND_MS = 30 * 60 * 1e3;
var MAX_WAVE_CHILDREN = 4;
function waveTool(host) {
  return {
    name: "oso_wave",
    description: "Launches one oso-code wave: every child is an oso-applier or oso-verifier session pinned to its own git worktree of this project (a verifier child may instead carry a batch of up to 3 packets and run pinned to the project directory, and the main checkout is accepted for a call's single applier child and for any verifier child or batch packet), a call holds at most 4 children, and all children are opened before any of them is prompted. The call returns each child's session id at once; each child's report, with its status/verdict line, arrives later as a message in this session. A child naming `session` continues that existing child session of this session instead of opening one. A child that cannot be pinned or continued, cannot run, or outlives its bound comes back blocked with the reason and never as a verdict.",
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
                description: "Absolute path of the git worktree the child runs inside, or the main checkout for a verifier child or a call's single applier child."
              },
              session: {
                type: "string",
                description: "The session id an earlier oso_wave call returned for a child of this session: the prompt continues that child in place, in place of worktree, packets and slice. An unknown session comes back blocked, never as a fresh child."
              },
              agent: { type: "string", enum: ["applier", "verifier"], description: "Which oso-code agent the child runs as." },
              prompt: { type: "string", description: "The full assignment the child receives as its turn." },
              applier_proof: {
                type: "string",
                description: "The applier's proof, scan, and decisions_used report blocks for the slice this child verifies, verbatim and alone \u2014 a verifier child's field, which an applier child offered it comes back blocked for."
              },
              slice: {
                type: "string",
                description: "The slice an applier child builds. Its risk in the armed wave picks the applier's tier, and so its variant agent; without it the child runs on the default tier."
              },
              packets: {
                type: "array",
                description: "A verifier child's batch: up to 3 slice packets, in place of worktree and applier_proof. The child runs pinned to the project directory and each packet's worktree and applier_proof reach it.",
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
                    applier_proof: { type: "string", description: "The slice's applier proof, scan, and decisions_used blocks, verbatim and alone." }
                  },
                  required: ["slice", "goal", "files", "worktree", "slice_start", "criteria", "decision_block", "applier_proof"]
                }
              }
            },
            required: ["agent", "prompt"]
          }
        }
      },
      required: ["children"]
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
        timeoutMs: CHILD_BOUND_MS
      });
      return {
        content: starts.map(renderStart).join("\n\n"),
        metadata: { title: waveTitle(starts), children: starts.length, blocked: blockedCount(starts), sessions: launchedSessions(starts) }
      };
    }
  };
}
function reportRailInto(host, parentID) {
  return {
    expect: (childID) => expectChildReport(childID, parentID),
    deliver: (report) => deliverChildReport({
      parentID,
      childID: report.sessionID,
      report: renderReport(report),
      admit: async (text) => {
        await host.session.synthetic({ sessionID: parentID, text, description: `oso_wave report of ${report.sessionID}`, delivery: "queue" });
      }
    })
  };
}
function parseLaunches(args, projectDirectory) {
  const children = args?.children;
  if (!Array.isArray(children) || children.length === 0) {
    throw new Error("oso_wave needs a children array carrying at least one child");
  }
  if (children.length > MAX_WAVE_CHILDREN) {
    throw new Error(`oso_wave runs at most ${MAX_WAVE_CHILDREN} children per call, and this call carries ${children.length}`);
  }
  return children.map((child, index) => parseLaunch(child, index, projectDirectory));
}
function applierAgentFor(projectDirectory, slice) {
  const reading = readProfile(projectDirectory);
  if (reading.kind === "unmirrored") {
    return APPLIER_AGENT_BY_TIER.default;
  }
  return APPLIER_AGENT_BY_TIER[launchTiersFor(reading, recordedRiskOf(projectDirectory, slice)).applier];
}
function recordedRiskOf(projectDirectory, slice) {
  if (slice === void 0) {
    return void 0;
  }
  const wave = readWaveLog(wavesFileFor(stateFileFor(projectDirectory))).waves.filter((record) => record.slices.some((member) => member.slice === slice)).at(-1);
  return wave?.slices.find((member) => member.slice === slice)?.risk;
}
function parseLaunch(child, index, projectDirectory) {
  const record = typeof child === "object" && child !== null ? child : {};
  const { worktree, packets, slice, session } = record;
  if (session !== void 0) {
    return parseContinuation(record, index);
  }
  if (slice !== void 0 && record.agent !== "applier") {
    throw new Error(`oso_wave child ${index} names a slice, which only an applier child may`);
  }
  if (packets !== void 0) {
    return parseBatchLaunch(record, index);
  }
  if (typeof worktree !== "string" || worktree === "") {
    throw new Error(`oso_wave child ${index} needs a worktree path, not ${JSON.stringify(worktree)}`);
  }
  const { agent, prompt, applierProof } = parseAssignment(record, index);
  if (slice !== void 0 && (typeof slice !== "string" || !isSliceId(slice))) {
    throw new Error(`oso_wave child ${index} needs a slice id matching the slice id rule, not ${JSON.stringify(slice)}`);
  }
  const hostAgent = agent === "applier" ? applierAgentFor(projectDirectory, slice) : VERIFIER_AGENT;
  return { worktree, agent, hostAgent, prompt, applierProof };
}
function parseContinuation(record, index) {
  const { worktree, packets, slice, session } = record;
  if (typeof session !== "string" || session === "") {
    throw new Error(`oso_wave child ${index} needs a session id, not ${JSON.stringify(session)}`);
  }
  if (worktree !== void 0 || packets !== void 0 || slice !== void 0) {
    throw new Error(`oso_wave child ${index} continues session ${session}, so it names no worktree, packets or slice`);
  }
  return { session, ...parseAssignment(record, index) };
}
function parseAssignment(record, index) {
  const { agent, prompt, applier_proof: applierProof } = record;
  if (!isWaveAgent(agent)) {
    throw new Error(`oso_wave child ${index} needs agent "applier" or "verifier", not ${JSON.stringify(agent)}`);
  }
  if (typeof prompt !== "string" || prompt === "") {
    throw new Error(`oso_wave child ${index} needs a prompt`);
  }
  if (applierProof !== void 0 && (typeof applierProof !== "string" || applierProof === "")) {
    throw new Error(`oso_wave child ${index} needs applier_proof as the applier's three report blocks, not ${JSON.stringify(applierProof)}`);
  }
  return { agent, prompt, applierProof };
}
function parseBatchLaunch(record, index) {
  const { worktree, agent, prompt, applier_proof: applierProof, packets } = record;
  if (agent !== "verifier") {
    throw new Error(`oso_wave child ${index} carries packets, which only a verifier child may, not ${JSON.stringify(agent)}`);
  }
  if (worktree !== void 0 || applierProof !== void 0) {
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
  if (duplicate !== void 0) {
    throw new Error(`oso_wave child ${index} names the slice id ${duplicate.slice} in more than one packet`);
  }
  return { agent, prompt, packets: parsed };
}
function parsePacket(packet, childIndex, index) {
  const record = typeof packet === "object" && packet !== null ? packet : {};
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
    applierProof: requiredText(applierProof, "applier_proof as the applier's three report blocks", where)
  };
}
function requiredText(value, need, where) {
  if (typeof value !== "string" || value === "") {
    throw new Error(`${where} needs ${need}, not ${JSON.stringify(value)}`);
  }
  return value;
}
function isWaveAgent(value) {
  return value === "applier" || value === "verifier";
}
function waveTitle(starts) {
  const blocked = blockedCount(starts);
  const children = starts.length === 1 ? "1 child" : `${starts.length} children`;
  return blocked === 0 ? `wave: ${children} launched` : `wave: ${children}, ${blocked} blocked`;
}
function blockedCount(starts) {
  return starts.filter((start) => start.outcome === "blocked").length;
}
function launchedSessions(starts) {
  return starts.flatMap((start) => start.outcome === "launched" ? [start.sessionID] : []);
}
function renderStart(start) {
  if (start.outcome === "blocked") {
    return `=== ${childHeading(start)} \u2014 blocked: ${start.reason} ===`;
  }
  return `=== ${childHeading(start)} \u2014 launched; its report arrives as a message in this session ===`;
}
function renderReport(report) {
  if (report.outcome === "blocked") {
    return `=== ${childHeading(report)} \u2014 blocked: ${report.reason} ===`;
  }
  return `=== ${childHeading(report)} \u2014 ${verdictSummary(report)} ===
${report.raw}`;
}
function childHeading({ worktree, agent, sessionID }) {
  const tree = worktree ?? "an unknown tree";
  return sessionID === void 0 ? `${tree} (${agent})` : `${tree} (${agent}, session ${sessionID})`;
}
function verdictSummary({ verdict: parsed, raw }) {
  const lines = [];
  if (parsed.status !== void 0) {
    lines.push(`status: ${parsed.status}`);
  }
  const blocks = readSliceBlocks(raw);
  if (blocks.length > 1) {
    lines.push(`verdict: ${blocks.map((block) => `${block.slice ?? "unnamed"} ${block.verdict}`).join(", ")}`);
  } else if (parsed.verdict !== void 0) {
    lines.push(`verdict: ${parsed.verdict}`);
  }
  return lines.length === 0 ? "no verdict line" : lines.join(", ");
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
function identityEnvFor(cwd) {
  return { ...publishIdentity(cwd), OSO_STATE_BIN: stateBinPath2() };
}
async function sessionOf(ctx, sessions, sessionID) {
  const known = sessions.get(sessionID);
  if (known !== void 0) {
    return known;
  }
  try {
    const { location, parentID } = await ctx.session.get({ sessionID });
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
    runLifecycleGate("teardown", { sessionID, directory, moment: "end" });
  }
  busSessions.clear();
  releaseHeldRuns();
  sweepStaleWorktrees(directory);
}
function anchorCreatedSession(event, directory) {
  const anchor = runCreatedSessionAnchor(event, directory);
  const sessionID = event.data?.sessionID ?? "";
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
async function continueOnIdle(ctx, sessions, sessionID) {
  const { directory, primary } = await sessionOf(ctx, sessions, sessionID);
  markSessionLive(sessionID, directory);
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
    editor.add(waveTool(host));
    editor.add(planApprovalTool(host));
    editor.add(planCancelTool(host));
  });
  await ctx.tool.hook("execute.before", async (call) => {
    const { directory } = await sessionOf(ctx, sessions, call.sessionID);
    const refusal = firstToolGateRefusal(
      { tool: call.tool, sessionID: call.sessionID, callID: call.id, cwd: directory },
      { args: call.input ?? {} }
    );
    if (refusal !== void 0) {
      throw new Error(refusal);
    }
  });
  await ctx.tool.hook("execute.after", async (call) => {
    captureSubagentVerdict(call, (await sessionOf(ctx, sessions, call.sessionID)).directory);
  });
  await ctx.shell.hook("create.before", (creation) => {
    try {
      Object.assign(creation.env, identityEnvFor(creation.cwd));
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
