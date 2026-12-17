// core/src/hosts/envelope.ts
var JSON_SPACE = "[\\t\\n\\v\\f\\r ]";
var STOP_HOOK_ACTIVE = new RegExp(`"stop_hook_active"${JSON_SPACE}*:${JSON_SPACE}*true`);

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
var ENV_SPLIT_STRING_LONG_OPTION = "--split-string";
var ENV_SPLIT_STRING_OPTIONS = ["-S", ENV_SPLIT_STRING_LONG_OPTION];
var ENV_OPTIONS = {
  takingAValue: ["-u", ...ENV_SPLIT_STRING_OPTIONS],
  takingAnAttachedValueOnly: [],
  standingAlone: ["-i", "-0", "-v", "-"],
  splitsFlagBundles: true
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

// core/src/shell/lexer.ts
var SHELL_INTERPRETERS = /* @__PURE__ */ new Set(["bash", "sh", "dash", "zsh", "ksh"]);
var COMMAND_FLAG_READERS = /* @__PURE__ */ new Set([...SHELL_INTERPRETERS, "script"]);
var CALLBACK_FLAG_READERS = /* @__PURE__ */ new Set(["mapfile", "readarray", "compgen", "complete"]);
var SOURCING_BUILTINS = /* @__PURE__ */ new Set(["source", "."]);
var EVAL_WORD = "eval";
var REMOTE_SHELL_WORD = "ssh";
var TERMINAL_MULTIPLEXER_WORD = "tmux";
var TRAP_WORD = "trap";
var ALIAS_WORD = "alias";
var HISTORY_REPLAYING_WORD = "fc";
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
var StateFileUnreadableError = class extends Error {
  stateFile;
  constructor(stateFile, cause) {
    super(`cannot read state at ${stateFile}: ${cause}`);
    this.name = "StateFileUnreadableError";
    this.stateFile = stateFile;
  }
};
var TOKEN_MAX_LENGTH = 128;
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
function wavesFileFor(stateFile) {
  return path.join(runsDirectoryOf(stateFile), "waves.jsonl");
}
function runsRootDirectory() {
  return path.join(stateRootDirectory(), "runs");
}
function runsDirectoryOf(stateFile) {
  return path.join(runsRootDirectory(), repositoryIdFor(stateFile));
}
var MODEL_TOKEN_SHAPE = `1 to ${TOKEN_MAX_LENGTH} characters of letters, digits and / : . - _ @`;
function collapsedWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}
function stateRecords(content, key) {
  const prefix = `${key}=`;
  return content.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
}
function stateValue(content, key) {
  return stateRecords(content, key).join("\n");
}
function holdsMode(content) {
  return stateRecords(content, "mode").length > 0;
}
function foreignOwner(content, sessionId) {
  const owner = stateValue(content, "session");
  return owner === "" || owner === sessionId ? void 0 : owner;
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
function isPrivateRegularFile(target) {
  if (process.platform === "win32") return isReadableRegularFile(target);
  if (!isReadableRegularFile(target)) return false;
  return (statSync(target).mode & 511) === 384;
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

// core/src/gates/preflight.ts
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}
function readArmedState(stateFile) {
  const read = readStateFile(stateFile);
  if (read.kind === "absent") return { kind: "absent" };
  if (read.kind === "unreadable") return { kind: "unusable" };
  return { kind: "readable", content: read.content };
}
function armedFlowOwnedBy(stateContent, session) {
  return holdsMode(stateContent) && foreignOwner(stateContent, session) === void 0;
}
function osoStateRemedy(session, verbAndArguments) {
  return `oso-state --session ${session} ${verbAndArguments}`;
}
function unusableStateMessage(stateFile, session) {
  return `oso-code: this session is armed but its state file (${stateFile}) cannot be read, so the gate cannot tell whether this call is safe. Remove or repair it (${osoStateRemedy(session, "clear")}), then retry.`;
}
var HOOKS_MANIFEST_FINGERPRINT = `/${GATE_BUNDLE}`;

// core/src/verdict/green-receipt.ts
import { spawnSync } from "node:child_process";
import path4 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync, mkdirSync as mkdirSync2, readFileSync as readFileSync2, renameSync as renameSync2, rmSync as rmSync2 } from "node:fs";
import path2 from "node:path";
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
    currentFile: path2.join(dir, "current.md")
  };
}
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
function privatePlanText(file, label) {
  if (!isPrivateRegularFile(file)) throw new PlanFailure(`${label} is missing or unsafe: ${file}`);
  return readFileSync2(file, "utf8");
}
var THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES = "Depends-on";
var MARKDOWN_LIST_OR_HEADING = /^[\s>]*(?:#{1,6}\s+)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/;
var MARKDOWN_EMPHASIS = /^[*_]{1,3}/;
var SLICE_LABEL = /^(S\d+|Slice\s+\d+)(?:\s+[A-Z]{2,})*(?:\s*\([^)]*\))?\s*[—–:-]/;
var MARKDOWN_HEADING = /^[\s>]*(#{1,6})\s+/;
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
function sliceTextsOf(document) {
  return sliceBlocksIn(document).map(({ text }) => text);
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

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync3 } from "node:fs";
import path3 from "node:path";

// core/src/verdict/grammar.ts
var RECORDED_VERDICTS = ["pass", "fail", "blocked", "none"];
var VERDICT_SHAPES = ["valid", "malformed"];
var ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
var SLICE_ID = new RegExp(`^${ID_SHAPE}$`);
var TOKEN_LINE = new RegExp(`^\\s*token\\s*:\\s*(${ID_SHAPE})\\s*$`, "i");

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
      appendFileSync2(jsonlFile, line);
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

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var FAILING_CHECK = /failing-check:/iu;
var VERIFY_EXCEPTION = "Verify-exception:";
var WORD = /[\p{L}\p{N}]/u;
var COMMAND_SEPARATORS = /^[\s;,]*$/u;
function receiptsFileFor(stateFile) {
  return path4.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
function stagedTreeOf(cwd) {
  return gitOutput(cwd, ["write-tree"]);
}
function gitOutput(cwd, argv, env = process.env) {
  const run2 = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run2.status === 0 ? run2.stdout.trim() : void 0;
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
import path6 from "node:path";

// core/src/verdict/git.ts
import { spawnSync as spawnSync2 } from "node:child_process";
function gitIn(directory, argv) {
  const run2 = spawnSync2("git", ["-C", directory, ...argv], { encoding: "utf8" });
  if (run2.error !== void 0) return { succeeded: false, stdout: "", message: run2.error.message };
  return { succeeded: run2.status === 0, stdout: run2.stdout, message: `${run2.stdout}
${run2.stderr}`.trim() };
}
function gitReadIn(directory, argv) {
  const run2 = gitIn(directory, argv);
  if (!run2.succeeded) return run2.message === "" ? { kind: "absent" } : { kind: "failed", message: run2.message };
  const value = run2.stdout.trim();
  return value === "" ? { kind: "absent" } : { kind: "value", value };
}
function statusEntriesOf(porcelainZ) {
  return porcelainZ.split("\0").filter((entry) => entry !== "").map((entry) => ({ path: entry.slice(3), index: entry[0] ?? " ", worktree: entry[1] ?? " " }));
}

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
var GATE_VERDICTS = ["pass", "fail"];
function verifyDepthOf(wave) {
  return (wave.knobs ?? DEFAULT_KNOBS).verify_depth;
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
import path5 from "node:path";
function worktreeListingIn(cwd, repositoryOptions = []) {
  const listing = gitIn(cwd, [...repositoryOptions, "worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: `git worktree list failed in ${cwd}: ${listing.message}` };
  return { worktrees: listedWorktreesOf(listing.stdout) };
}
var LOCAL_BRANCH_PREFIX = "refs/heads/";
function runCheckoutOf(worktrees, run2) {
  if (run2?.checkout !== void 0 && run2.checkout !== null) {
    const recorded = path5.resolve(run2.checkout);
    return worktrees.find((worktree) => path5.resolve(worktree.path) === recorded);
  }
  const onBranch = run2 === void 0 || run2.branch === null ? void 0 : worktrees.find((worktree) => worktree.branch === `${LOCAL_BRANCH_PREFIX}${run2.branch}`);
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
function windowCommitRefusal(stateFile, stateContent, cwd) {
  const bound = boundWindowOf(stateFile, stateContent);
  if (bound === void 0 || typeof bound === "string") return bound;
  const misplaced = sitePlacementRefusal(bound, { cwd, repositoryOptions: [] });
  if (misplaced !== void 0 || bound.member.place !== "main") return misplaced;
  const paths = pendingPathsIn({ cwd, repositoryOptions: [] });
  if ("failure" in paths) return `oso-code: slice ${bound.member.slice}'s pending paths could not be read (${paths.failure}), so the commit is refused.`;
  return contaminationRefusal(bound, paths);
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
function contaminationRefusal({ wave, member }, { staged, pending }) {
  const tolerated = wave.slices.filter((other) => other.place === "main" && other.slice !== member.slice).flatMap((other) => other.files);
  const strayStaged = staged.filter((file) => !member.files.includes(file) || isGeneratedOutput(file, wave.generated));
  const strayPending = pending.filter((file) => !tolerated.includes(file) && !isGeneratedOutput(file, wave.generated));
  if (strayStaged.length === 0 && strayPending.length === 0) return void 0;
  const findings = [
    strayStaged.length > 0 ? `staged outside its planned files: ${strayStaged.join(", ")}` : [],
    strayPending.length > 0 ? `pending outside the other main members' planned files and the generated outputs: ${strayPending.join(", ")}` : []
  ].flat();
  return `oso-code: the commit of slice ${member.slice} is refused as contamination \u2014 ${findings.join("; ")}. Stage only its planned files and leave pending only what another main member plans or a declared generated output.`;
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
function commitSiteOf({ cwd, repositoryOptions }, run2) {
  const tree = gitReadIn(cwd, [...repositoryOptions, "rev-parse", "--show-toplevel"]);
  if (tree.kind !== "value") return { failure: tree.kind === "failed" ? collapsedWhitespace(tree.message) : `git names no work tree for ${cwd}` };
  const listing = worktreeListingIn(cwd, repositoryOptions);
  if ("failure" in listing) return { failure: collapsedWhitespace(listing.failure) };
  const main = runCheckoutOf(listing.worktrees, run2)?.path;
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
  const run2 = gitIn(place.cwd, [...place.repositoryOptions, ...argv]);
  if (!run2.succeeded) return { failure: `git ${argv[0] ?? ""} failed: ${collapsedWhitespace(run2.message)}` };
  return { paths: run2.stdout.split("\0").filter((file) => file !== "") };
}
function isSameTree(first, second) {
  return path6.resolve(first) === path6.resolve(second);
}

// core/src/gates/commit.ts
var REMEDY_BY_MODE = {
  plan: "Resume plan mode's apply \u2192 verify loop until the verifier returns pass",
  quick: "Finish quick mode's close step \u2014 run the project's checks to zero warnings",
  debug: "Finish debug mode's close step \u2014 run the quality-pass judge to zero warnings"
};
var REMEDY_FOR_ANY_MODE = "Finish the active mode's checks to zero warnings \u2014 plan mode's apply \u2192 verify loop, or quick/debug mode's close step";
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

// core/src/hosts/hook-run.ts
function gateErrorText(subject) {
  return `oso-code: ${subject} failed unexpectedly and blocked this call instead of opening the gate. No remedy is known for this failure.
`;
}

// core/src/verdict/scope.ts
import { spawnSync as spawnSync3 } from "node:child_process";
import path7 from "node:path";
var OUT_OF_PLAN = "out-of-plan";
var BACKTICKED = /`([^`]+)`/gu;
function scopeFileFor(stateFile) {
  return path7.join(runsDirectoryOf(stateFile), "scope.jsonl");
}
function plannedFilesOf(document) {
  return sliceTextsOf(document).flatMap((text) => [...(sliceFieldOf(text, "Files") ?? "").matchAll(BACKTICKED)].map((match) => match[1].trim()));
}
function isPlanned(file, planned) {
  return planned.some((entry) => file === entry || file.startsWith(entry.endsWith("/") ? entry : `${entry}/`) || globMatches(entry, file));
}
var GLOB_PIECE = /\*\*\/|\*\*|\*|\?|[^*?]+/gu;
function globMatches(entry, file) {
  if (!/[*?]/u.test(entry)) return false;
  const pattern = (entry.match(GLOB_PIECE) ?? []).map(globPieceAsRegExp).join("");
  return new RegExp(`^${pattern}$`, "u").test(file);
}
function globPieceAsRegExp(piece) {
  if (piece === "**/") return "(?:.*/)?";
  if (piece === "**") return ".*";
  if (piece === "*") return "[^/]*";
  if (piece === "?") return "[^/]";
  return piece.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
}
function stagedFilesOf(cwd) {
  const run2 = spawnSync3("git", ["-C", cwd, "diff", "--cached", "--name-only", "--no-renames", "-z"], { encoding: "utf8" });
  return run2.status === 0 ? run2.stdout.split("\0").filter((file) => file !== "") : void 0;
}
function outOfPlanWarning(cwd, stateFile, session, slice) {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return void 0;
  const staged = stagedFilesOf(cwd);
  if (staged === void 0) return `oso-code: slice ${slice}'s staged files could not be listed, so this commit's scope was not checked`;
  const planned = plannedFilesOf(held.document);
  const outside = staged.filter((file) => !isPlanned(file, planned));
  if (outside.length === 0) return void 0;
  const record = { kind: OUT_OF_PLAN, slice, session, plan_digest: held.digest, files: outside, time: isoTimestamp() };
  const recorded = appendJsonLine(scopeFileFor(stateFile), session, () => record);
  const fate = recorded ? "recorded for the final review" : "NOT recorded, so the final review will not see them unless you report them";
  return `oso-code: slice ${slice} commits files outside the approved plan, ${fate}: ${outside.join(", ")}`;
}

// core/src/bin/precommit.ts
var COMMIT_PROCEEDS = { exit: 0, stderr: "", events: [] };
var ABORTED_EXIT = 1;
var HOOK_ERROR_EXIT = 2;
function preCommitRun(cwd, marker) {
  const session = sanitizeSession(marker);
  if (session === "") return COMMIT_PROCEEDS;
  const stateFile = stateFileFor(cwd);
  const state = readArmedState(stateFile);
  if (state.kind === "absent") return COMMIT_PROCEEDS;
  if (state.kind === "unusable") {
    return aborted(unusableStateMessage(stateFile, session), "state-unreadable", session);
  }
  if (!armedFlowOwnedBy(state.content, session)) return COMMIT_PROCEEDS;
  if (receiptGovernsCommit(cwd, state.content)) {
    const place = thinPlaceOf(stateFile, state.content, session, stagedTreeOf(cwd));
    const refusal = thinCommitRefusal(cwd, place);
    if (refusal !== void 0) return aborted(`oso-code: ${refusal}.`, "commit-denied", session);
    const warning = place.slice === void 0 ? void 0 : outOfPlanWarning(cwd, stateFile, session, place.slice);
    return warning === void 0 ? COMMIT_PROCEEDS : { exit: 0, stderr: `${warning}
`, events: [{ event: "out-of-plan", session }] };
  }
  if (verifyIsGreen(state.content)) {
    const refusal = windowCommitRefusal(stateFile, state.content, cwd);
    return refusal === void 0 ? COMMIT_PROCEEDS : aborted(refusal, "commit-denied", session);
  }
  const integration = integrationCommitVerdict(stateFile, state.content, { cwd, repositoryOptions: [] }, "final");
  if (integration.kind === "admitted") return COMMIT_PROCEEDS;
  return aborted(untilGreenMessage(state.content, integration.reason), "commit-denied", session);
}
function commitMarkerIn(environment) {
  const named = environment["CLAUDE_CODE_SESSION_ID"];
  if (named !== void 0 && named !== "") return named;
  return environment["OSO_AGENT"] ?? "";
}
function aborted(reason, event, session) {
  return { exit: ABORTED_EXIT, stderr: `${reason}
`, events: [{ event, session }] };
}
function hookFailedClosed(cause) {
  const explained = cause instanceof Error ? cause.message : String(cause);
  return {
    exit: HOOK_ERROR_EXIT,
    stderr: `${gateErrorText("the commit hook")}oso-code: cause: ${explained}
`,
    events: []
  };
}
function attemptPreCommit() {
  try {
    return preCommitRun(process.cwd(), commitMarkerIn(process.env));
  } catch (cause) {
    return hookFailedClosed(cause);
  }
}
var run = attemptPreCommit();
if (run.stderr !== "") process.stderr.write(run.stderr);
for (const event of run.events) logEvent(event);
process.exit(run.exit);
