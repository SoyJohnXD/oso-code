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
var ENV_CHDIR_OPTIONS = ["-C", "--chdir"];
var ENV_OPTIONS = {
  takingAValue: ["-u", ...ENV_SPLIT_STRING_OPTIONS, ...ENV_CHDIR_OPTIONS],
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
  return gitLocation(directory)?.gitDir || directory;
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
function runsRootDirectory() {
  return path.join(stateRootDirectory(), "runs");
}
function adoptedFromOf(content) {
  return stateValue(content, "adopted_from").split(",").filter((session) => session !== "");
}
function runsDirectoryOf(stateFile) {
  return path.join(runsRootDirectory(), repositoryIdFor(stateFile));
}
var MODEL_TOKEN_SHAPE = `1 to ${TOKEN_MAX_LENGTH} characters of letters, digits and / : . - _ @`;
function stateRecords(content, key) {
  const prefix = `${key}=`;
  return content.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
}
function stateValue(content, key) {
  return stateRecords(content, key).join("\n");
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
function gitTopLevelOf(directory) {
  try {
    const top = execFileSync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return top === "" ? void 0 : realpathSync(top);
  } catch {
    return void 0;
  }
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
function displacedMessage(owner) {
  return `oso-code: session ${owner} took over this worktree's plan, so this session no longer writes in it. Work from a worktree of its own (git worktree add) or ask the operator to adopt the plan back.`;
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
var SLICE_LEDGER_KEYS = [STARTED_SLICES_KEY, CLOSED_SLICES_KEY];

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
  const repository = gitTopLevelOf(path2.resolve(base, named));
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
function leavesTheFolder(folder, named) {
  if (path2.isAbsolute(named)) return true;
  const relative = path2.relative(folder, path2.resolve(folder, named));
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
function resolvesTo(named, repository) {
  return named.kind === "resolved" && named.repository === repository;
}
function fullBarReadingOf(document) {
  return readFullBars(sectionsOf(document));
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
function sliceTextsOf(document) {
  return sliceBlocksIn(document).map(({ text }) => text);
}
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

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync3 } from "node:fs";
import path3 from "node:path";
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var MARKER_KINDS = ["arm", ...SLICE_MARKS];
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

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var WORD = /[\p{L}\p{N}]/u;
function receiptsFileFor(stateFile) {
  return path4.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
function stagedTreeOf(cwd) {
  return gitOutput(cwd, ["write-tree"]);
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

// core/src/gates/commit.ts
var PLAN_REMEDY = "oso-code: the session verify is not green. Arm the slice and run oso-state verify until its receipt is green, then retry the commit.";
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

// core/src/hosts/hook-run.ts
function gateErrorText(subject) {
  return `oso-code: ${subject} failed unexpectedly and blocked this call instead of opening the gate. No remedy is known for this failure.
`;
}

// core/src/verdict/scope.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import path5 from "node:path";
var OUT_OF_PLAN = "out-of-plan";
var BACKTICKED = /`([^`]+)`/gu;
function scopeFileFor(stateFile) {
  return path5.join(runsDirectoryOf(stateFile), "scope.jsonl");
}
function plannedFilesOf(document, belongs = () => true) {
  return sliceTextsOf(document).filter(belongs).flatMap((text) => [...(sliceFieldOf(text, "Files") ?? "").matchAll(BACKTICKED)].map((match) => match[1].trim()));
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
  const run2 = spawnSync2("git", ["-C", cwd, "diff", "--cached", "--name-only", "--no-renames", "-z"], { encoding: "utf8" });
  return run2.status === 0 ? run2.stdout.split("\0").filter((file) => file !== "") : void 0;
}
function outOfPlanWarning(cwd, stateFile, session, slice) {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return void 0;
  const staged = stagedFilesOf(cwd);
  if (staged === void 0) return `oso-code: slice ${slice}'s staged files could not be listed, so this commit's scope was not checked`;
  const here = gitTopLevelOf(cwd);
  const planned = plannedFilesOf(held.current, (text) => here !== void 0 && sliceRepositoryOf(held.root, text, here).kind === "here");
  const outside = staged.filter((file) => !isPlanned(file, planned));
  if (outside.length === 0) return void 0;
  const record = { kind: OUT_OF_PLAN, slice, session, plan_digest: held.identity, files: outside, time: isoTimestamp() };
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
  const displacer = displacingSession(state.content, session);
  if (displacer !== void 0) return aborted(displacedMessage(displacer), "commit-denied", session);
  if (!armedFlowOwnedBy(state.content, session)) return COMMIT_PROCEEDS;
  const held = resumeHoldRefusal(stateFile);
  if (held !== void 0) return aborted(`oso-code: ${held}.`, "commit-denied", session);
  if (receiptGovernsCommit(cwd, state.content)) {
    const place = thinPlaceOf(stateFile, state.content, session, stagedTreeOf(cwd));
    const refusal = thinCommitRefusal(cwd, place);
    if (refusal !== void 0) return aborted(`oso-code: ${refusal}.`, "commit-denied", session);
    const warning = place.slice === void 0 ? void 0 : outOfPlanWarning(cwd, stateFile, session, place.slice);
    return warning === void 0 ? COMMIT_PROCEEDS : { exit: 0, stderr: `${warning}
`, events: [{ event: "out-of-plan", session }] };
  }
  if (verifyIsGreen(state.content)) return COMMIT_PROCEEDS;
  return aborted(untilGreenMessage(state.content), "commit-denied", session);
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
