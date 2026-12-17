// core/src/state/cli.ts
import { mkdirSync as mkdirSync5, readFileSync as readFileSync4 } from "node:fs";
import path13 from "node:path";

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
function stateFilesOfSession(sessionId) {
  if (sessionId === "") return [];
  return entriesOfDirectory(stateRootDirectory()).filter((name) => name.endsWith(".state")).map((name) => path.join(stateRootDirectory(), name)).filter((stateFile) => {
    const read = readStateFile(stateFile);
    return read.kind === "ok" && stateValue(read.content, "session") === sessionId;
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
var RETIRED_STATE_KEYS = ["green_slice"];
function writeStatePairs(stateFile, pairs, ownerSession, removedKeys = []) {
  const directory = path.dirname(stateFile);
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  const existing = read.kind === "ok" ? read.content : "";
  const staleKeys = [...removedKeys, ...RETIRED_STATE_KEYS];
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
function logSet(sessionId, pairs) {
  logEvent({ event: `set:${pairs.join(" ")}`, session: sessionId });
}
function clearStateFile(stateFile) {
  rmSync(stateFile, { force: true });
}
function removeStateKeys(stateFile, content, keys) {
  const kept = parseStateLines(content).filter((line) => !keys.includes(line.key) && !RETIRED_STATE_KEYS.includes(line.key));
  if (kept.every((line) => line.key === "session")) {
    clearStateFile(stateFile);
    return;
  }
  renameSync(createTempFile(path.dirname(stateFile), serializeStateLines(kept)), stateFile);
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
function isPrivateRegularFile(target) {
  if (process.platform === "win32") return isReadableRegularFile(target);
  if (!isReadableRegularFile(target)) return false;
  return (statSync(target).mode & 511) === 384;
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
var commonDirectoryOf = /* @__PURE__ */ new Map();
function gitCommonDirectory(cwd) {
  const known = commonDirectoryOf.get(cwd);
  if (known !== void 0) return known;
  const found = spawnedGitCommonDirectory(cwd);
  if (found !== "") commonDirectoryOf.set(cwd, found);
  return found;
}
function spawnedGitCommonDirectory(cwd) {
  try {
    const output = execFileSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return canonicalPathOf(output.replace(/\n+$/, ""));
  } catch {
    return "";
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

// core/src/verdict/launch.ts
import path3 from "node:path";

// core/src/verdict/grammar.ts
var RECORDED_VERDICTS = ["pass", "fail", "blocked", "none"];
var VERDICT_SHAPES = ["valid", "malformed"];
var ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
var SLICE_ID = new RegExp(`^${ID_SHAPE}$`);
function isSliceId(value) {
  return SLICE_ID.test(value);
}

// core/src/install/knobs.ts
var KNOB_SWITCHES = ["on", "off"];
var KNOB_VOCABULARIES = {
  inline_high: KNOB_SWITCHES,
  continue_fixes: KNOB_SWITCHES
};
var DEFAULT_KNOBS = { inline_high: "on", continue_fixes: "on" };
function knobRecord(knob) {
  return `knobs.${knob}`;
}

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync2 } from "node:fs";
import path2 from "node:path";
var VERIFIER_ROLE = "verifier";
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var VERIFY_GREEN_UNRECEIPTED = "verify-green-unreceipted";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var MARKER_KINDS = ["arm", ...SLICE_MARKS];
var RETIRED_ENTRY_KINDS = ["risk-high", "batch-blocked", "verify-recheck-pass"];
var RECHECK_PASS = "recheck-pass";
function verdictsFileFor(stateFile) {
  return path2.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
}
function appendMarker(verdictsFile, marker) {
  return appendJsonLine(verdictsFile, marker.session, () => ({
    kind: marker.kind,
    slice: marker.slice,
    session: marker.session,
    change: marker.change,
    time: isoTimestamp()
  }));
}
function newlyArmedSliceOf(preWriteSlice, written) {
  const slice = written.get("active_slice");
  if (slice === void 0 || slice === "none" || slice === preWriteSlice) return void 0;
  return written.get("verify_green") === "false" ? slice : void 0;
}
function readVerdicts(verdictsFile) {
  const readings = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "").map(logEntryOf);
  const entries = readings.flatMap((entry) => entry === void 0 || entry === RETIRED ? [] : [entry]);
  return { entries, skippedLines: readings.filter((entry) => entry === void 0).length };
}
function verifierRecordsSinceArm(entries, slice) {
  return newestArmingOf(entries, slice).filter(isVerifierRecord);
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
      mkdirSync2(path2.dirname(jsonlFile), { recursive: true });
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
  if (RETIRED_ENTRY_KINDS.includes(parsed["kind"])) return RETIRED;
  if (parsed["kind"] === RECHECK_PASS) return recheckPassOf(parsed);
  if ("kind" in parsed) return markerOf(parsed);
  return verdictRecordOf(parsed);
}
function markerOf(fields) {
  const { slice, session, change, time } = fields;
  const kind = MARKER_KINDS.find((value) => value === fields["kind"]);
  if (kind === void 0 || !isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  return { kind, slice, session, change, time };
}
function recheckPassOf(fields) {
  const { slice, session, change, verdict_attempt, time } = fields;
  if (!isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return void 0;
  if (typeof verdict_attempt !== "number") return void 0;
  return { kind: RECHECK_PASS, slice, session, change, verdict_attempt, time };
}
function verdictRecordOf(fields) {
  const { time, host, session, change, slice, attempt, role, model, verdict, verdict_shape, escalated } = fields;
  const { findings, bar_rechecks } = fields;
  if (!isText(time) || !isText(session) || !isTextOrNull(change) || !isTextOrNull(slice) || !isText(role)) return void 0;
  if (!isHostName(host) || typeof attempt !== "number") return void 0;
  if (!isTextOrNull(model) || typeof escalated !== "boolean") return void 0;
  const recorded = RECORDED_VERDICTS.find((value) => value === verdict);
  const shape = VERDICT_SHAPES.find((value) => value === verdict_shape);
  if (recorded === void 0 || shape === void 0) return void 0;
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

// core/src/verdict/launch.ts
var LAUNCH_RISKS = ["low", "high", "none"];
var LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"];
var LAUNCH_ROUTES = ["inline", "fresh", "continued"];
var DEFAULT_LAUNCH_ROUTE = "fresh";
var APPLIER_OUTCOMES = ["done", "blocked", "empty"];
function launchesFileFor(stateFile) {
  return path3.join(runsDirectoryOf(stateFile), "launches.jsonl");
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
function launchKnobRefusal(launch, knobs) {
  if (launch.route === "inline" && launch.risk === "high" && knobs.inline_high === "off") {
    return `${knobRecord("inline_high")}=off in the model profile sends every high-risk slice to an applier \u2014 launch ${launch.slice} fresh`;
  }
  if (launch.route === "continued" && knobs.continue_fixes === "off") {
    const fresh = `launch ${launch.slice} fresh rather than continuing ${launch.child}`;
    return `${knobRecord("continue_fixes")}=off in the model profile makes every fix round a fresh launch \u2014 ${fresh}`;
  }
  return void 0;
}
function appendLaunch(launchesFile, launch) {
  return appendJsonLine(launchesFile, launch.session ?? "", () => ({ kind: "launch", ...launch, time: isoTimestamp() }));
}
function appendApplierDone(launchesFile, done) {
  return appendJsonLine(launchesFile, done.session ?? "", () => ({
    kind: "applier-done",
    ...done,
    time: isoTimestamp()
  }));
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
var FIX_LAUNCH_CAP = 4;
var BUILD_LAUNCHES = 1;
var BLOCKED_STREAK_TO_ESCALATE = 2;
function launchesSinceArming(log, armedAt, slice) {
  return log.filter(
    (entry) => entry.kind === "launch" && entry.slice === slice && (armedAt === null || Date.parse(entry.time) >= Date.parse(armedAt))
  );
}
function newestArmTimeOf(entries, slice) {
  return armingsOf(entries).armMarkers.filter((marker) => marker.slice === slice).at(-1)?.time ?? null;
}
function isEscalatedSinceArming(entries, slice) {
  const arming = armingsOf(entries).newestArmingOfSlice.get(slice) ?? [];
  return arming.some((entry) => isMarkerOf("escalated", entry));
}
function fixLaunchRefusal(log, entries, slice) {
  if (isEscalatedSinceArming(entries, slice)) return void 0;
  const buildAndFixLaunches = launchesSinceArming(log, newestArmTimeOf(entries, slice), slice);
  const fixLaunches = buildAndFixLaunches.length - BUILD_LAUNCHES;
  if (fixLaunches < FIX_LAUNCH_CAP) return void 0;
  return `slice ${slice} already has ${FIX_LAUNCH_CAP} fix launches \u2014 a further fix launch needs the slice escalated: record oso-state mark escalated ${slice} only when the operator grants more rounds, and under AUTO park the run`;
}
function hasBlockedStreak(log, armedAt, slice) {
  const reports = log.filter(
    (entry) => entry.kind === "applier-done" && entry.slice === slice && (armedAt === null || Date.parse(entry.time) >= Date.parse(armedAt))
  );
  const newest = reports.slice(-BLOCKED_STREAK_TO_ESCALATE);
  return newest.length === BLOCKED_STREAK_TO_ESCALATE && newest.every((report2) => report2.outcome === "blocked");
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
  opencode: { description: "Implements exactly one oso-code assignment: a plan slice, debt cleanup, accepted judge findings, or a diagnosis packaged as a ledger. Launched by the plan, quick, and debug orchestrators; not for direct use.", denies: ["subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["context7"] }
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
    claude: { description: "Independently verifies one implemented fix against its criteria and the project's zero-warnings bar. Judges only \u2014 never edits files. Launched by the /debug orchestrator after each apply.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Independently verifies one implemented fix against its criteria and the project's zero-warning bar. Judges only and never edits source files.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] }
  },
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

// core/src/install/profile.ts
var EFFORTS = LAUNCH_EFFORTS.filter((effort) => effort !== "default");
var ProfileMirrorRefusedError = class extends Error {
  constructor(mirror, reason) {
    super(`the profile mirror at ${mirror} is refused: ${reason}`);
    this.name = "ProfileMirrorRefusedError";
  }
};
function readProfileKnobs(stateFile) {
  const file = profileFileFor(stateFile);
  const content = mirrorContentAt(file);
  return content === void 0 ? DEFAULT_KNOBS : knobsOfMirror(file, content);
}
function mirrorContentAt(file) {
  const read = readStateFile(file);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(file, read.cause);
  return read.kind === "absent" ? void 0 : read.content;
}
function knobsOfMirror(mirror, content) {
  return knobsOf(
    (knob) => soleRecordOf(mirror, content, knobRecord(knob)),
    (knob, word, reason) => new ProfileMirrorRefusedError(mirror, `${knobRecord(knob)}=${word} ${reason}`)
  );
}
function knobsOf(wordOf, refused) {
  const valueOf = (knob) => {
    const word = wordOf(knob);
    if (word === void 0) return DEFAULT_KNOBS[knob];
    const vocabulary = KNOB_VOCABULARIES[knob];
    const value = vocabulary.find((candidate) => String(candidate) === word);
    if (value === void 0) throw refused(knob, word, `names no value \u2014 the values are ${vocabulary.join(", ")}`);
    return value;
  };
  return { inline_high: valueOf("inline_high"), continue_fixes: valueOf("continue_fixes") };
}
function soleRecordOf(mirror, content, key) {
  const records = stateRecords(content, key);
  if (records.length > 1) throw soleRecordRefusal(mirror, key, records.length);
  return records[0];
}
function soleRecordRefusal(mirror, key, records) {
  const found = records === 0 ? `${key} names no record` : `${key} names ${records} records`;
  return new ProfileMirrorRefusedError(mirror, `${found} \u2014 exactly one ${key}= record would have passed`);
}
var NAMES_NO_EFFORT = `names no effort \u2014 the efforts are ${EFFORTS.join(", ")}`;

// core/src/scan/changed-lines.ts
import { spawnSync } from "node:child_process";
import { lstatSync as lstatSync2, readFileSync as readFileSync2, realpathSync as realpathSync2 } from "node:fs";
import path4 from "node:path";
var ScanFailure = class extends Error {
};
var MAX_GIT_OUTPUT_BYTES = 64 * 1024 * 1024;
var HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
var DIFF_SOURCE_PREFIX = "--- ";
var DIFF_TARGET_PREFIX = "+++ ";
var DIFF_SOURCE_PATH_PREFIX = "a/";
var DIFF_TARGET_PATH_PREFIX = "b/";
var NO_SUCH_FILE = "/dev/null";
var NUL_BYTE = 0;
var EMPTY_GIT_CONFIG = "/dev/null";
var GIT_FILTER_CONFIG_PATTERN = "^filter\\..*\\.(clean|process)$";
var GIT_FILTER_CONFIG_KEY = /^filter\.(.+)\.(?:clean|process)$/;
function changedFilesSince(cwd, ref) {
  const repositoryRoot = repositoryRootOf(cwd);
  const resolvedTree = resolveTree(cwd, ref);
  const diffPaths = new Set(pathsListedBy(repositoryRoot, diffArguments(resolvedTree, ["--name-only", "-z"])));
  const diffed = addedLinesByFile(diffOf(repositoryRoot, resolvedTree), diffPaths);
  const untracked = pathsListedBy(repositoryRoot, ["ls-files", "--others", "--exclude-standard", "-z"]);
  const tree = readTree(repositoryRoot, [.../* @__PURE__ */ new Set([...diffPaths, ...diffed.keys(), ...untracked])].sort());
  return {
    files: tree.files.map(({ file, text }) => ({ file, text, addedLines: diffed.get(file) ?? everyLineOf(text) })),
    unreadable: tree.unreadable
  };
}
function trackedAndUntrackedFiles(cwd) {
  const repositoryRoot = repositoryRootOf(cwd);
  const paths = pathsListedBy(repositoryRoot, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return readTree(repositoryRoot, [...new Set(paths)].sort());
}
function everyLineOf(text) {
  return new Set(text.split("\n").map((_line, index) => index + 1));
}
function readTree(repositoryRoot, paths) {
  const files = [];
  const unreadable = [];
  for (const file of paths) {
    const result = worktreeTextOf(repositoryRoot, file);
    if (result.kind === "unreadable") unreadable.push(result.failure);
    else files.push({ file, text: result.text });
  }
  return { files, unreadable };
}
function worktreeTextOf(repositoryRoot, file) {
  try {
    const target = confinedRegularFile(repositoryRoot, file);
    const content = readFileSync2(target);
    if (content.includes(NUL_BYTE)) return { kind: "unreadable", failure: { file, cause: "binary content contains NUL byte" } };
    return { kind: "read", text: content.toString("utf8") };
  } catch (error) {
    return { kind: "unreadable", failure: { file, cause: causeOf2(error) } };
  }
}
function confinedRegularFile(repositoryRoot, file) {
  const target = path4.resolve(repositoryRoot, file);
  const relative = path4.relative(repositoryRoot, target);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path4.sep}`) || path4.isAbsolute(relative)) {
    throw new Error(`path escapes repository root: ${file}`);
  }
  const segments = relative.split(path4.sep);
  let current = repositoryRoot;
  for (const [index, segment] of segments.entries()) {
    current = path4.join(current, segment);
    const stats = lstatSync2(current);
    if (stats.isSymbolicLink()) throw new Error(`path uses a symbolic link: ${path4.relative(repositoryRoot, current)}`);
    if (index < segments.length - 1 && !stats.isDirectory()) {
      throw new Error(`path ancestor is not a directory: ${path4.relative(repositoryRoot, current)}`);
    }
    if (index === segments.length - 1 && !stats.isFile()) throw new Error(`path is not a regular file: ${file}`);
  }
  return target;
}
function repositoryRootOf(cwd) {
  const root = gitOutput(cwd, ["rev-parse", "--show-toplevel"]).trim();
  try {
    return realpathSync2(root);
  } catch (error) {
    throw new ScanFailure(`repository root ${root} could not be read: ${causeOf2(error)}`);
  }
}
function resolveTree(cwd, ref) {
  if (ref.startsWith("-")) throw new ScanFailure(`scan ref cannot start with '-': ${ref}`);
  const resolved = gitOutput(cwd, ["rev-parse", "--verify", "--end-of-options", `${ref}^{tree}`]).trim();
  if (!/^[0-9a-f]+$/.test(resolved)) throw new ScanFailure(`scan ref did not resolve to one tree object: ${ref}`);
  return resolved;
}
function diffOf(cwd, tree) {
  return gitOutput(cwd, diffArguments(tree));
}
function diffArguments(tree, options = []) {
  return [
    "-c",
    "core.quotePath=false",
    "diff",
    "-U0",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    ...options,
    `--src-prefix=${DIFF_SOURCE_PATH_PREFIX}`,
    `--dst-prefix=${DIFF_TARGET_PATH_PREFIX}`,
    tree,
    "--"
  ];
}
function pathsListedBy(cwd, argv) {
  return gitOutput(cwd, argv).split("\0").filter((entry) => entry !== "");
}
function gitOutput(cwd, argv) {
  const config = runGit(cwd, ["-c", "core.fsmonitor=false", "config", "--includes", "--name-only", "--get-regexp", GIT_FILTER_CONFIG_PATTERN]);
  if (config.error !== void 0) {
    throw new ScanFailure(`git config could not run in ${cwd}: ${config.error.message}`);
  }
  if (config.status !== 0 && config.status !== 1) {
    throw new ScanFailure(`git config exited ${config.status} in ${cwd}: ${config.stderr.trim()}`);
  }
  const drivers = /* @__PURE__ */ new Set();
  for (const key of config.stdout.split("\n").filter((entry) => entry !== "")) {
    const match = GIT_FILTER_CONFIG_KEY.exec(key);
    if (match === null) throw new ScanFailure(`git filter configuration cannot be safely isolated: ${key}`);
    drivers.add(match[1]);
  }
  const filterOptions = [...drivers].flatMap((driver) => [
    "-c",
    `filter.${driver}.clean=`,
    "-c",
    `filter.${driver}.process=`,
    "-c",
    `filter.${driver}.required=false`
  ]);
  const run = runGit(cwd, ["-c", "core.fsmonitor=false", ...filterOptions, ...argv]);
  if (run.error !== void 0) throw new ScanFailure(`git ${argv.join(" ")} could not run in ${cwd}: ${run.error.message}`);
  if (run.status !== 0) {
    throw new ScanFailure(`git ${argv.join(" ")} exited ${run.status} in ${cwd}: ${run.stderr.trim()}`);
  }
  return run.stdout;
}
function runGit(cwd, argv) {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) {
    if (name.startsWith("GIT_")) delete environment[name];
  }
  environment.GIT_CONFIG_GLOBAL = EMPTY_GIT_CONFIG;
  environment.GIT_CONFIG_SYSTEM = EMPTY_GIT_CONFIG;
  environment.GIT_CONFIG_NOSYSTEM = "1";
  environment.GIT_NO_LAZY_FETCH = "1";
  environment.GIT_ALLOW_PROTOCOL = "";
  return spawnSync("git", [...argv], {
    cwd,
    encoding: "utf8",
    env: environment,
    maxBuffer: MAX_GIT_OUTPUT_BYTES
  });
}
function addedLinesByFile(diff, diffPaths) {
  const byFile = /* @__PURE__ */ new Map();
  let target;
  let nextLine = 0;
  let inHunk = false;
  let sourceHeader;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      sourceHeader = void 0;
      target = void 0;
      continue;
    }
    if (!inHunk && line.startsWith(DIFF_SOURCE_PREFIX)) {
      sourceHeader = line.slice(DIFF_SOURCE_PREFIX.length);
      continue;
    }
    if (!inHunk && sourceHeader !== void 0 && line.startsWith(DIFF_TARGET_PREFIX)) {
      target = targetLinesIn(byFile, line.slice(DIFF_TARGET_PREFIX.length), diffPaths);
      sourceHeader = void 0;
      continue;
    }
    sourceHeader = void 0;
    const hunk = HUNK_HEADER.exec(line);
    if (hunk !== null) {
      inHunk = true;
      nextLine = Number(hunk[1]);
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("+")) {
      target?.add(nextLine);
      nextLine += 1;
    } else if (line.startsWith(" ")) {
      nextLine += 1;
    }
  }
  return byFile;
}
function targetLinesIn(byFile, rawTarget, diffPaths) {
  if (rawTarget === NO_SUCH_FILE) return void 0;
  const file = diffTargetPath(rawTarget);
  if (!diffPaths.has(file)) throw new ScanFailure(`git diff target is absent from its path inventory: ${file}`);
  const existing = byFile.get(file);
  if (existing !== void 0) return existing;
  const lines = /* @__PURE__ */ new Set();
  byFile.set(file, lines);
  return lines;
}
function diffTargetPath(rawTarget) {
  if (!rawTarget.startsWith(DIFF_TARGET_PATH_PREFIX)) {
    throw new ScanFailure(`git diff named a target this scan cannot read as a path: ${DIFF_TARGET_PREFIX}${rawTarget}`);
  }
  return rawTarget.slice(DIFF_TARGET_PATH_PREFIX.length);
}
function causeOf2(error) {
  if (error instanceof Error) {
    const code = "code" in error && typeof error.code === "string" ? `${error.code}: ` : "";
    return `${code}${error.message}`;
  }
  return String(error);
}

// core/src/scan/languages.ts
import path5 from "node:path";
var LANGUAGE_BY_EXTENSION = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".rs": "rust",
  ".sh": "shell",
  ".bash": "shell"
};
var COMMENT_SCAN_LANGUAGES = [...new Set(Object.values(LANGUAGE_BY_EXTENSION))];
var REFERENCE_COUNT_LANGUAGES = ["typescript", "javascript"];
function languageOf(file) {
  return LANGUAGE_BY_EXTENSION[path5.posix.extname(file)];
}
function partitionByLanguage(files, accepted) {
  const read = [];
  const unread2 = [];
  for (const candidate of files) {
    const language = languageOf(candidate.file);
    if (language === void 0 || !accepted.includes(language)) unread2.push(candidate.file);
    else read.push({ ...candidate, language });
  }
  const present = new Set(read.map((candidate) => candidate.language));
  return { read, unread: unread2, languages: COMMENT_SCAN_LANGUAGES.filter((language) => present.has(language)) };
}

// core/src/scan/scan-report.ts
function renderScan(hits, coverage) {
  const cited = hits.map(({ file, line, note, category }) => {
    const label = category === "registered-generated-output-candidate" ? "[registered generated-output candidate] " : "";
    return `${file}:${line}: ${label}${note}
`;
  }).join("");
  const candidates = hits.filter(({ category }) => category === "registered-generated-output-candidate").length;
  const candidateEvidence = candidates === 0 ? "" : `; ${candidates} registered generated-output candidate${candidates === 1 ? "" : "s"} require exact regeneration evidence`;
  return `${cited}${headlineOf(hits.length)}${candidateEvidence}; ${coverage}
`;
}
function readingClause(readFiles, languages) {
  if (readFiles === 0) return "read no changed file";
  return `read ${readFiles} changed file(s) as ${languages.join(", ")}`;
}
function unreadClause(unread2, subject = "changed file") {
  if (unread2.length === 0) return "every changed file was read";
  const paths = [...unread2].sort(compareUnreadEntries).map(unreadPath);
  return `${unread2.length} ${subject}(s) were not read: ${paths.join(", ")}`;
}
function compareUnreadEntries(left, right) {
  return unreadPath(left).localeCompare(unreadPath(right));
}
function unreadPath(unread2) {
  if (typeof unread2 === "string") return unread2;
  return `${unread2.file} (${unread2.cause})`;
}
function headlineOf(count) {
  if (count === 0) return "no hit";
  return count === 1 ? "1 hit" : `${count} hits`;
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

// core/src/scan/abstraction-scan.ts
var USE_SITES_AN_EXPORT_MUST_REACH = 2;
var EXPORTED_VALUE_DECLARATION = /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/;
var MODULE_STATEMENT_OPENING = /^\s*(?:import\b|export\s*[*{])/;
var MODULE_SPECIFIER = /\bfrom\s*["'][^"']*["']|^\s*import\s*["'][^"']*["']|;\s*$/;
function abstractionScanReport(cwd, ref) {
  const tree = changedFilesSince(cwd, ref);
  const changed = partitionByLanguage(tree.files, REFERENCE_COUNT_LANGUAGES);
  const projectTree = trackedAndUntrackedFiles(cwd);
  const project = partitionByLanguage(projectTree.files, REFERENCE_COUNT_LANGUAGES);
  const sourceFiles = project.read.filter((candidate) => !isGeneratedBundle(candidate.file));
  const generatedBundles = project.read.filter((candidate) => isGeneratedBundle(candidate.file));
  const useSiteLines = sourceFiles.flatMap(useSiteLinesOf);
  const hits = changed.read.flatMap(exportsAddedIn).flatMap((exported) => thinlyUsedHitFor(exported, useSiteLines));
  const changedNotRead = [...changed.unread, ...tree.unreadable];
  const coverage = `${readingClause(changed.read.length, changed.languages)}, counting use sites across ${sourceFiles.length} project file(s) and reading no type or interface declaration; ${unreadClause(changedNotRead)}${projectTree.unreadable.length === 0 ? "" : `; ${unreadClause(projectTree.unreadable, "project file")}`}${generatedBundleClause(generatedBundles)}`;
  return renderScan(hits, coverage);
}
function isGeneratedBundle(file) {
  return GENERATED_BUNDLES.includes(file);
}
function generatedBundleClause(generatedBundles) {
  if (generatedBundles.length === 0) return "";
  return `; ${generatedBundles.length} generated bundle(s) were not counted: ${generatedBundles.map(({ file }) => file).join(", ")}`;
}
function exportsAddedIn({ file, text, addedLines }) {
  return text.split("\n").flatMap((lineText, index) => {
    const declared = EXPORTED_VALUE_DECLARATION.exec(lineText);
    if (declared === null || !addedLines.has(index + 1)) return [];
    return [{ file, line: index + 1, name: declared[1] }];
  });
}
function thinlyUsedHitFor(exported, useSiteLines) {
  const uses = useSiteCountOf(exported, useSiteLines);
  if (uses >= USE_SITES_AN_EXPORT_MUST_REACH) return [];
  const note = `${exported.name} is exported with ${uses} use site${uses === 1 ? "" : "s"} outside its declaration`;
  return [{ file: exported.file, line: exported.line, note }];
}
function useSiteCountOf({ file, line, name }, useSiteLines) {
  const mentions = new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`, "g");
  return useSiteLines.filter((candidate) => candidate.file !== file || candidate.line !== line).reduce((total, candidate) => total + [...candidate.text.matchAll(mentions)].length, 0);
}
function useSiteLinesOf({ file, text }) {
  const lines = [];
  let insideModuleStatement = false;
  for (const [index, lineText] of text.split("\n").entries()) {
    if (insideModuleStatement || MODULE_STATEMENT_OPENING.test(lineText)) {
      insideModuleStatement = !MODULE_SPECIFIER.test(lineText);
      continue;
    }
    lines.push({ file, line: index + 1, text: lineText });
  }
  return lines;
}

// core/src/scan/comment-openings.ts
var CODE = { kind: "code" };
var LICENSE_MARKER = /\b(?:Copyright|SPDX-License-Identifier|Licensed under)\b/;
var OPERAND_EXPECTING_KEYWORD = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|do|else|void|throw|yield|await|case)$/;
var CLOSES_AN_OPERAND = /[\w$)\]]$/;
var RUST_RAW_STRING = /^b?r(#*)"/;
var PYTHON_TRIPLE_QUOTES = ['"""', "'''"];
var SHELL_WORD_BOUNDARY = /* @__PURE__ */ new Set([" ", "	", ";", "&", "|", "(", "`"]);
function commentOpeningsIn(language, text) {
  const lines = text.split("\n");
  const marked = licenseHeaderMarked(openingsOf(language, lines), lines);
  return marked.map(({ line, form, text: openingText }) => ({ line, form, text: openingText }));
}
function openingsOf(language, lines) {
  const shebang = shebangOpeningOf(lines);
  const firstLine = shebang.length + 1;
  const readsHashComments = language === "python" || language === "shell";
  const body = readsHashComments ? hashOpenings(lines, firstLine, language) : slashOpenings(lines, firstLine, language);
  return [...shebang, ...body];
}
function shebangOpeningOf(lines) {
  const first = lines[0];
  if (first === void 0 || !first.startsWith("#!")) return [];
  return [{ line: 1, endLine: 1, startColumn: 0, endColumn: first.length, startsLine: true, form: "shebang", text: first.trim() }];
}
function slashOpenings(lines, firstLine, language) {
  const nestsBlocks = language === "rust";
  const openings = [];
  let carry = CODE;
  for (let number = firstLine; number <= lines.length; number += 1) {
    const line = lines[number - 1];
    const resumption = resumeCarry(carry, line, number, nestsBlocks);
    if (resumption.state === "carried") {
      carry = resumption.carry;
      continue;
    }
    openings.push(...resumption.closed);
    carry = CODE;
    let index = resumption.at;
    while (index < line.length) {
      const rest = line.slice(index);
      const lineComment = slashLineCommentFormOf(rest, language);
      if (lineComment !== void 0) {
        openings.push(openingAt(number, index, line, lineComment));
        break;
      }
      if (rest.startsWith("/*")) {
        const block = openedBlockAt(number, index, line, blockCommentFormOf(rest, language));
        const progress = advanceBlock(line, index + 2, 1, nestsBlocks);
        if (progress.state === "open") {
          carry = { ...block, depth: progress.depth };
          break;
        }
        openings.push(closedBlockOpening(block, number, progress.at));
        index = progress.at;
        continue;
      }
      const quoted = skipQuotedRun(line, index, language);
      if (quoted?.state === "carried") {
        carry = quoted.carry;
        break;
      }
      index = quoted?.at ?? index + skippedWidthOf(line, index, language);
    }
  }
  return openings;
}
function hashOpenings(lines, firstLine, language) {
  const openings = [];
  let carry = CODE;
  for (let number = firstLine; number <= lines.length; number += 1) {
    const line = lines[number - 1];
    const resumption = resumeCarry(carry, line, number, false);
    if (resumption.state === "carried") {
      carry = resumption.carry;
      continue;
    }
    carry = CODE;
    let index = resumption.at;
    while (index < line.length) {
      const rest = line.slice(index);
      if (language === "shell" && rest.startsWith("\\")) {
        index += 2;
        continue;
      }
      const quoted = skipQuotedRun(line, index, language);
      if (quoted?.state === "carried") {
        carry = quoted.carry;
        break;
      }
      if (quoted !== void 0) {
        index = quoted.at;
        continue;
      }
      if (rest.startsWith("#") && (language === "python" || opensShellWord(line, index))) {
        openings.push(openingAt(number, index, line, "inline"));
        break;
      }
      index += 1;
    }
  }
  return openings;
}
function resumeCarry(carry, line, number, nestsBlocks) {
  if (carry.kind === "code") return { state: "resumed", at: 0, closed: [] };
  if (carry.kind === "quoted") {
    const closed = advanceQuoted(line, 0, carry.terminator, carry.escaped);
    return closed === void 0 ? { state: "carried", carry } : { state: "resumed", at: closed, closed: [] };
  }
  const progress = advanceBlock(line, 0, carry.depth, nestsBlocks);
  if (progress.state === "open") return { state: "carried", carry: { ...carry, depth: progress.depth } };
  return { state: "resumed", at: progress.at, closed: [closedBlockOpening(carry, number, progress.at)] };
}
function closedBlockOpening({ openedAt, startColumn, startsLine, form, text }, endLine, endColumn) {
  return { line: openedAt, endLine, startColumn, endColumn, startsLine, form, text };
}
function advanceBlock(line, from, depth, nestsBlocks) {
  let index = from;
  let open = depth;
  while (index < line.length) {
    if (line.startsWith("*/", index)) {
      open -= 1;
      index += 2;
      if (open <= 0) return { state: "closed", at: index };
      continue;
    }
    if (nestsBlocks && line.startsWith("/*", index)) {
      open += 1;
      index += 2;
      continue;
    }
    index += 1;
  }
  return { state: "open", depth: open };
}
function skipQuotedRun(line, index, language) {
  const run = quotedRunOpenedAt(line.slice(index), language);
  if (run === void 0) return void 0;
  const { width, terminator, escaped } = run;
  const closed = advanceQuoted(line, index + width, terminator, escaped);
  if (closed === void 0) return { state: "carried", carry: { kind: "quoted", terminator, escaped } };
  return { state: "skipped", at: closed };
}
function advanceQuoted(line, from, terminator, escaped) {
  let index = from;
  while (index < line.length) {
    if (escaped && line[index] === "\\") {
      index += 2;
      continue;
    }
    if (line.startsWith(terminator, index)) return index + terminator.length;
    index += 1;
  }
  return void 0;
}
function quotedRunOpenedAt(rest, language) {
  if (language === "rust") return rustQuotedRunAt(rest);
  if (language === "python") return pythonQuotedRunAt(rest);
  if (language === "shell") return shellQuotedRunAt(rest);
  return scriptQuotedRunAt(rest);
}
function rustQuotedRunAt(rest) {
  const raw = RUST_RAW_STRING.exec(rest);
  if (raw !== null) return { width: raw[0].length, terminator: `"${raw[1]}`, escaped: false };
  return rest.startsWith('"') ? { width: 1, terminator: '"', escaped: true } : void 0;
}
function pythonQuotedRunAt(rest) {
  const triple = PYTHON_TRIPLE_QUOTES.find((quotes) => rest.startsWith(quotes));
  if (triple !== void 0) return { width: triple.length, terminator: triple, escaped: true };
  return singleCharacterQuotedRunAt(rest, ['"', "'"], true);
}
function shellQuotedRunAt(rest) {
  if (rest.startsWith("'")) return { width: 1, terminator: "'", escaped: false };
  return singleCharacterQuotedRunAt(rest, ['"'], true);
}
function scriptQuotedRunAt(rest) {
  return singleCharacterQuotedRunAt(rest, ['"', "'", "`"], true);
}
function singleCharacterQuotedRunAt(rest, quotes, escaped) {
  const quote = quotes.find((candidate) => rest.startsWith(candidate));
  return quote === void 0 ? void 0 : { width: 1, terminator: quote, escaped };
}
function skippedWidthOf(line, index, language) {
  if (language === "rust" && line[index] === "'") return rustTickWidthAt(line, index);
  if (line[index] !== "/" || !opensRegexAt(line, index)) return 1;
  const closed = advanceQuoted(line, index + 1, "/", true);
  return closed === void 0 ? 1 : closed - index;
}
function rustTickWidthAt(line, index) {
  if (line[index + 1] === "\\") {
    const closed = advanceQuoted(line, index + 1, "'", true);
    return closed === void 0 ? 1 : closed - index;
  }
  return line[index + 2] === "'" ? 3 : 1;
}
function opensRegexAt(line, index) {
  const before = line.slice(0, index).trimEnd();
  if (before === "") return true;
  if (OPERAND_EXPECTING_KEYWORD.test(before)) return true;
  return !CLOSES_AN_OPERAND.test(before);
}
function opensShellWord(line, index) {
  if (index === 0) return true;
  return SHELL_WORD_BOUNDARY.has(line[index - 1]);
}
function slashLineCommentFormOf(rest, language) {
  if (!rest.startsWith("//")) return void 0;
  if (language !== "rust") return "inline";
  return rest.startsWith("///") || rest.startsWith("//!") ? "doc" : "inline";
}
function blockCommentFormOf(rest, language) {
  if (rest.startsWith("/**")) return "doc";
  return language === "rust" && rest.startsWith("/*!") ? "doc" : "inline";
}
function openedBlockAt(line, column, text, form) {
  return { kind: "block", depth: 1, openedAt: line, startColumn: column, startsLine: opensLine(text, column), form, text: text.trim() };
}
function openingAt(line, column, text, form) {
  return {
    line,
    endLine: line,
    startColumn: column,
    endColumn: text.length,
    startsLine: opensLine(text, column),
    form,
    text: text.trim()
  };
}
function opensLine(line, column) {
  return line.slice(0, column).trim() === "";
}
function licenseHeaderMarked(openings, lines) {
  const headerEnd = headerEndLineOf(openings, lines);
  if (headerEnd === 0 || !LICENSE_MARKER.test(lines.slice(0, headerEnd).join("\n"))) return [...openings];
  return openings.map((opening) => {
    if (opening.form !== "inline" || opening.line > headerEnd) return opening;
    const commentLines = lines.slice(opening.line - 1, opening.endLine);
    const firstLine = commentLines[0];
    const lastLine = commentLines.at(-1);
    const commentText = opening.line === opening.endLine ? firstLine.slice(opening.startColumn, opening.endColumn) : [firstLine.slice(opening.startColumn), ...commentLines.slice(1, -1), lastLine.slice(0, opening.endColumn)].join("\n");
    return LICENSE_MARKER.test(commentText) ? { ...opening, form: "license" } : opening;
  });
}
function headerEndLineOf(openings, lines) {
  const covered = /* @__PURE__ */ new Set();
  for (const opening of openings) {
    if (!opening.startsLine) continue;
    for (let line = opening.line; line <= opening.endLine; line += 1) covered.add(line);
  }
  let end = 0;
  for (let number = 1; number <= lines.length; number += 1) {
    if (lines[number - 1].trim() !== "" && !covered.has(number)) return end;
    end = number;
  }
  return end;
}

// core/src/scan/comment-scan.ts
function commentScanReport(cwd, ref) {
  const changed = changedFilesSince(cwd, ref);
  const { read, unread: unread2, languages } = partitionByLanguage(changed.files, COMMENT_SCAN_LANGUAGES);
  const hits = read.flatMap(inlineCommentsAddedIn);
  const notRead = [...unread2, ...changed.unreadable];
  return renderScan(hits, `${readingClause(read.length, languages)}; ${unreadClause(notRead)}`);
}
function inlineCommentsAddedIn({ file, text, addedLines, language }) {
  const category = GENERATED_BUNDLES.includes(file) ? "registered-generated-output-candidate" : void 0;
  return commentOpeningsIn(language, text).filter((opening) => opening.form === "inline" && addedLines.has(opening.line)).map((opening) => ({ file, line: opening.line, note: opening.text, ...category === void 0 ? {} : { category } }));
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

// core/src/verdict/receipt.ts
function greenReceiptOf(verdictsFile, preWriteSlice, written) {
  if (written.get("verify_green") !== "true" || preWriteSlice === "none") return { kind: "unguarded" };
  const arming = newestArmingOf(readVerdicts(verdictsFile).entries, preWriteSlice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === void 0) return { kind: "unreceipted", slice: preWriteSlice };
  if (greensTheSlice(arming, newest)) return { kind: "receipted" };
  return { kind: "refused", reason: refusalReason(preWriteSlice, newest) };
}
function greensTheSlice(arming, newest) {
  if (newest.verdict_shape !== "valid") return false;
  if (newest.verdict === "pass") return true;
  return newest.verdict === "fail" && arming.slice(arming.indexOf(newest) + 1).some((entry) => isRecheckPass(entry) && entry.verdict_attempt === newest.attempt);
}
function refusalReason(slice, record) {
  const verdict = record.verdict_shape === "malformed" ? "malformed" : record.verdict;
  return `the newest verifier record of slice ${slice} is ${verdict}: ${JSON.stringify(record)}`;
}

// core/src/verdict/green-receipt.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { copyFileSync, existsSync as existsSync2, mkdtempSync, rmSync as rmSync3, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path7 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync, mkdirSync as mkdirSync3, readFileSync as readFileSync3, realpathSync as realpathSync3, renameSync as renameSync2, rmSync as rmSync2 } from "node:fs";
import path6 from "node:path";

// core/src/state/transitions.ts
function closeSlice() {
  return { active_slice: "none", verify_green: "true", auto_wait: "none" };
}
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
  const root = path6.join(stateRootDirectory(), "plans");
  const dir = path6.join(root, repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path6.join(dir, `presented-${digest}.md`),
    approvedFile: path6.join(dir, `approved-${digest}.md`),
    currentFile: path6.join(dir, "current.md"),
    currentDigestFile: path6.join(dir, "current.sha256"),
    cancelledFile: path6.join(dir, `cancelled-${digest}`)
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
function refuseAnOperationalPlanChangedOutsideTheLanes(stateFile, paths, verb) {
  const recorded = readValue(stateFile, "plan_current_digest");
  if (recorded === void 0) return;
  if (sha256Hex(readFileSync3(paths.currentFile, "utf8")) !== recorded) {
    throw new PlanFailure(`${verb} is refused: the operational plan changed outside an approval or an amendment; publish it again through the approval gate`);
  }
}
function runCapturePlan(cwd, sessionId, digest, document, root) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("capture-plan requires one lowercase SHA-256 digest");
  const stateFile = stateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("capture-plan requires a non-empty plan document on stdin");
  refuseASliceNamingNoCheck("capture-plan", document);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    writePresentedSnapshot(paths, document);
    if (existsSync(paths.currentFile) && !isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is not a private regular file");
    }
    rmSync2(paths.currentDigestFile, { force: true });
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
        ...planRootPairOf(cwd, root)
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, "plan_child_digest", ...planRootPairOf(cwd, root).length === 0 ? ["plan_root"] : []]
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
    current: privatePlanText(paths.currentFile, "current plan"),
    currentDigest: readValue(stateFile, "plan_current_digest"),
    identity: readValue(stateFile, "plan_child_digest") ?? digest,
    root: readValue(stateFile, "plan_root")
  };
}
function runApprovePlan(cwd, sessionId, digest) {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("approve-plan requires one lowercase SHA-256 digest");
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
    rmSync2(paths.cancelledFile, { force: true });
    writeOperationalPlan(paths, readFileSync3(paths.currentFile, "utf8"), ".current.");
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
      rmSync2(paths.presentedFile, { force: true });
    }
    if (readValue(stateFile, "plan_current_file") === paths.currentFile) {
      rmSync2(paths.currentFile, { force: true });
      rmSync2(paths.currentDigestFile, { force: true });
    }
    clearStateFile(stateFile);
    logEvent({ event: "plan-approval-cancelled", session: sessionId });
    return 0;
  });
}
function runAmendPlan(cwd, sessionId, sliceId, document) {
  if (!isNameToken(sliceId)) throw new PlanFailure("amend-plan requires a safe slice id");
  const stateFile = stateFileFor(cwd);
  mkdirSync3(stateRootDirectory(), { recursive: true });
  if (document.length === 0) throw new PlanFailure("amend-plan requires a non-empty document on stdin");
  return withLock(stateFile, sessionId, () => {
    if (!isReadableRegularFile(stateFile)) {
      throw new PlanFailure(`no readable plan for session ${sessionId}`);
    }
    if (readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanFailure("the plan belongs to another session");
    }
    if (readValue(stateFile, "mode") !== "plan") {
      throw new PlanFailure("amendments require active plan execution state");
    }
    const amendmentApproval = readValue(stateFile, "plan_approval");
    const shape = amendmentShapeFor(amendmentApproval);
    const approvalDigest = readValue(stateFile, "plan_approval_digest") ?? "";
    if (!isValidPlanDigest(approvalDigest)) throw new PlanFailure("the plan has no valid digest");
    const paths = planPaths(stateFile, approvalDigest);
    ensurePlanDirectory(paths);
    const amendmentSnapshotFile = amendmentApproval === "approved" ? paths.approvedFile : paths.presentedFile;
    if (readValue(stateFile, "plan_snapshot_file") !== amendmentSnapshotFile) {
      throw new PlanFailure("plan state does not name its expected immutable snapshot");
    }
    if (readValue(stateFile, "plan_current_file") !== paths.currentFile) {
      throw new PlanFailure("plan state does not name its operational plan");
    }
    if (!isPrivateRegularFile(amendmentSnapshotFile)) {
      throw new PlanFailure("the immutable snapshot is missing or unsafe");
    }
    if (!isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is missing or unsafe");
    }
    const revisionText = readValue(stateFile, "plan_revision") ?? "";
    if (!/^[0-9]+$/.test(revisionText)) throw new PlanFailure("current plan has no valid revision");
    const nextRevision = Number(revisionText) + 1;
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseAnOperationalPlanChangedOutsideTheLanes(stateFile, paths, "amend-plan");
    const amended = `${readFileSync3(paths.currentFile, "utf8")}

## ${shape.heading} \u2014 ${sliceId}

- Added-at: ${isoTimestamp()}
- Requested-by: operator
- Classification: ${shape.classification}

${document}
`;
    const amendedDigest = writeOperationalPlan(paths, amended, ".amended.");
    writeStatePairs(stateFile, [`plan_revision=${nextRevision}`, "verify_green=false", `plan_current_digest=${amendedDigest}`], sessionId);
    logEvent({ event: "plan-amended", session: sessionId, command: sliceId });
    return 0;
  });
}
function runChildPlan(cwd, sessionId, digest, document, from) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("child-plan requires one lowercase SHA-256 digest");
  if (document.length === 0) throw new PlanFailure("child-plan requires a non-empty plan document on stdin");
  if (sha256Hex(document) !== digest) throw new PlanFailure("child-plan: the document on stdin does not hash to the digest given");
  refuseASliceNamingNoCheck("child-plan", document);
  const planning = from === void 0 ? cwd : path6.resolve(cwd, from);
  const roadmapState = stateFileFor(planning);
  const roadmap = readValue(roadmapState, "roadmap") ?? "none";
  if (readValue(roadmapState, "plan_approval") !== "approved" || roadmap === "none") {
    throw new PlanFailure(`child-plan is refused: ${planning} holds no approved roadmap`);
  }
  if (readValue(roadmapState, "plan_approval_session") !== sessionId) {
    throw new PlanFailure("child-plan is refused: the approved roadmap belongs to another session");
  }
  const roadmapDigest = readValue(roadmapState, "plan_approval_digest") ?? "";
  if (!isValidPlanDigest(roadmapDigest)) throw new PlanFailure("the approved roadmap has no valid digest");
  const roadmapSnapshot = privatePlanText(planPaths(roadmapState, roadmapDigest).approvedFile, "the approved roadmap");
  if (sha256Hex(roadmapSnapshot) !== roadmapDigest) throw new PlanFailure("the approved roadmap no longer hashes to its digest");
  const stateFile = stateFileFor(cwd);
  return withLock(stateFile, sessionId, () => {
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "child-plan");
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const paths = planPaths(stateFile, roadmapDigest);
    ensurePlanDirectory(paths);
    if (!isPrivateRegularFile(paths.approvedFile)) writeFileAtomically(paths.dir, paths.approvedFile, roadmapSnapshot, ".roadmap.");
    writeOperationalPlan(paths, document, ".child.");
    const arming = armPlan();
    writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "execution=thin",
        "plan_approval=approved",
        `plan_approval_digest=${roadmapDigest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.approvedFile}`,
        `plan_current_file=${paths.currentFile}`,
        "plan_revision=0",
        `plan_current_digest=${digest}`,
        `plan_child_digest=${digest}`,
        ...childPlanRootPairOf(roadmapState, planning),
        `roadmap=${roadmap}`
      ],
      sessionId,
      PRESENTED_PLAN_KEYS
    );
    logEvent({ event: "plan-child-published", session: sessionId, command: digest });
    return 0;
  });
}
function childPlanRootPairOf(roadmapState, planning) {
  const root = readValue(roadmapState, "plan_root");
  if (root !== void 0) return [`plan_root=${root}`];
  return gitTopLevelOf(planning) === void 0 && isDirectory(planning) ? planRootPairOf(planning, ".") : planRootPairOf(planning);
}
function planRootPairOf(cwd, root) {
  const named = root === void 0 ? cwd : path6.resolve(cwd, root);
  const top = gitTopLevelOf(named);
  if (top !== void 0) return [`plan_root=${top}`];
  if (root === void 0) return [];
  if (!isDirectory(named)) throw new PlanFailure(`the planning root ${named} is no directory`);
  return [`plan_root=${realpathSync3(named)}`];
}
function sliceRepositoryOf(root, sliceText, here) {
  const named = sliceFieldOf(sliceText, "Repo")?.replace(/`/gu, "").trim() || ".";
  if (root === void 0) {
    return named === "." ? { kind: "here" } : { kind: "unresolved", reason: `it names Repo ${named}, but the plan records no planning root; publish it again` };
  }
  const target = gitTopLevelOf(path6.resolve(root, named));
  if (target === void 0) return { kind: "unresolved", reason: `its Repo ${named} is no git repository under ${root}` };
  return target === here ? { kind: "here" } : { kind: "elsewhere", repository: target };
}
function runRestorePlan(cwd, sessionId, digest, root) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("restore-plan requires one lowercase SHA-256 digest");
  const stateFile = stateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const approval = readValue(stateFile, "plan_approval");
    if (approval === "approved" || approval === "pending") throw new PlanFailure("restore-plan is refused: this repository already holds a plan");
    if (approval === "cancelled" || existsSync(paths.cancelledFile)) {
      throw new PlanFailure("restore-plan is refused: the operator abandoned this plan; publish it again through the approval gate");
    }
    if (!isPrivateRegularFile(paths.approvedFile)) {
      throw new PlanFailure("restore-plan is refused: no plan with this digest was ever approved here; publish it through the approval gate");
    }
    const snapshot = privatePlanText(paths.approvedFile, "the approved snapshot");
    if (sha256Hex(snapshot) !== digest) throw new PlanFailure("restore-plan is refused: the approved snapshot no longer hashes to its digest");
    const current = operationalPlanToRestore(paths, snapshot);
    ensurePlanDirectory(paths);
    const currentDigest = writeOperationalPlan(paths, current, ".restored.");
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
        "plan_revision=0",
        `plan_current_digest=${currentDigest}`,
        ...planRootPairOf(cwd, root)
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, "plan_child_digest"]
    );
    logEvent({ event: "plan-restored", session: sessionId, command: digest });
    return 0;
  });
}
function operationalPlanToRestore(paths, snapshot) {
  if (!isPrivateRegularFile(paths.currentFile) || !isPrivateRegularFile(paths.currentDigestFile)) return snapshot;
  const kept = readFileSync3(paths.currentFile, "utf8");
  const recorded = readFileSync3(paths.currentDigestFile, "utf8").trim();
  return kept.startsWith(snapshot) && sha256Hex(kept) === recorded ? kept : snapshot;
}
function byteIdentical(leftFile, rightFile) {
  return readFileSync3(leftFile).equals(readFileSync3(rightFile));
}
function writePresentedSnapshot(paths, document) {
  if (!existsSync(paths.presentedFile)) {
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
  if (!existsSync(paths.approvedFile)) {
    renameSync2(paths.presentedFile, paths.approvedFile);
    return;
  }
  if (!isPrivateRegularFile(paths.approvedFile)) {
    throw new PlanFailure("approved snapshot is not a private regular file");
  }
  if (!byteIdentical(paths.presentedFile, paths.approvedFile)) {
    throw new PlanFailure(`approved snapshot content disagrees with ${promotedLabel}`);
  }
  rmSync2(paths.presentedFile, { force: true });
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
function amendmentShapeFor(approval) {
  if (approval === "approved") return { heading: EXECUTION_AMENDMENT_HEADING, classification: "in-scope" };
  if (approval === "pending") return { heading: PLAN_MODE_FEEDBACK_HEADING, classification: "feedback" };
  throw new PlanFailure("amendments require a pending or approved plan");
}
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
  return sliceBlocksIn(document).filter(({ label }) => namesTheSameSlice(label, slice)).at(-1)?.text;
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
  const number = /\d+$/.exec(label)?.[0];
  return number !== void 0 && (slice === number || slice === `S${number}`);
}
function namesAVerifyCheck(blockText) {
  const lowered = blockText.toLowerCase();
  return VERIFY_CHECK_TOKENS.some((token) => lowered.includes(token.toLowerCase()));
}

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var LAUNCH_FAILED_EXIT = 127;
var FAILING_CHECK = /failing-check:/iu;
var VERIFY_EXCEPTION = "Verify-exception:";
var WORD = /[\p{L}\p{N}]/u;
var COMMAND_SEPARATORS = /^[\s;,]*$/u;
function receiptsFileFor(stateFile) {
  return path7.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
  const integrity = planIntegrityRefusal(held);
  if (integrity !== void 0) return { refusal: integrity };
  const sliceText = approvedSliceText(held.current, slice);
  if (sliceText === void 0) return { refusal: `the approved plan has no slice ${slice}` };
  const here = gitTopLevelOf(cwd);
  const repository = here === void 0 ? { kind: "unresolved", reason: "git could not read this repository" } : sliceRepositoryOf(held.root, sliceText, here);
  if (repository.kind === "elsewhere") return { refusal: `slice ${slice} belongs to ${repository.repository}; arm, verify and commit it from there` };
  if (repository.kind === "unresolved") return { refusal: `slice ${slice} has no repository oso can resolve: ${repository.reason}` };
  return { digest: held.identity, verify: approvedVerifyOf(sliceText) };
}
function planIntegrityRefusal(held) {
  if (sha256Hex(held.document) !== held.digest) return "the approved plan snapshot no longer hashes to its approved digest";
  if (held.currentDigest === void 0 || sha256Hex(held.current) !== held.currentDigest) {
    return "the operational plan changed outside an approval or an amendment; publish it again through the amendment lane";
  }
  return void 0;
}
var OSO_PRE_COMMIT = /precommit\.js|git-hooks\/pre-commit/u;
function preCommitHookRefusal(cwd) {
  const hook = gitOutput2(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-commit"]);
  const text = hook === void 0 ? void 0 : readFileIfPresent(hook, "skip");
  if (hook !== void 0 && text !== void 0 && OSO_PRE_COMMIT.test(text) && isExecutableHook(hook)) return void 0;
  return "oso's git pre-commit hook does not run in this repository, so a thin commit could record files its receipt never covered; wire it with `git config core.hooksPath <oso plugin>/git-hooks`, or call that pre-commit from the hook you already have";
}
function isExecutableHook(hook) {
  return process.platform === "win32" || (statSync2(hook).mode & 73) !== 0;
}
function receiptGovernsSlice(cwd, slice) {
  if (slice === void 0) return true;
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved" || planIntegrityRefusal(held) !== void 0) return true;
  return approvedSliceText(held.current, slice) !== void 0;
}
function workingTreeOf(cwd) {
  const indexPath = gitOutput2(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === void 0) return void 0;
  const scratch = mkdtempSync(path7.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path7.join(scratch, "index");
    if (existsSync2(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
    const env = { ...process.env, GIT_INDEX_FILE: scratchIndex };
    if (gitOutput2(cwd, ["add", "-A"], env) === void 0) return void 0;
    return gitOutput2(cwd, ["write-tree"], env);
  } finally {
    rmSync3(scratch, { recursive: true, force: true });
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
function checkoutRootOf(cwd) {
  return gitOutput2(cwd, ["rev-parse", "--show-toplevel"]);
}
function committedTreeOf(cwd) {
  return gitOutput2(cwd, ["rev-parse", "HEAD^{tree}"]);
}
function gitOutput2(cwd, argv, env = process.env) {
  const run = spawnSync2("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout.trim() : void 0;
}
function exitOf(command, cwd) {
  const bash = process.env["CLAUDE_CODE_GIT_BASH_PATH"] || "bash";
  const run = spawnSync2(bash, ["-o", "pipefail", "-c", command], { cwd, stdio: ["ignore", 2, 2] });
  if (run.error !== void 0) {
    process.stderr.write(`oso-state: verify could not launch ${bash}: ${run.error.message}
`);
    return LAUNCH_FAILED_EXIT;
  }
  return run.status ?? LAUNCH_FAILED_EXIT;
}
function verifySlice({ cwd, stateFile, session, slice }) {
  const approved = approvedSliceOf(cwd, slice);
  if ("refusal" in approved) return { kind: "refused", reason: approved.refusal };
  const { digest, verify } = approved;
  if (verify.kind === "missing") return { kind: "refused", reason: `slice ${slice} cannot be receipted: ${verify.reason}` };
  const pending = { kind: GREEN_RECEIPT, slice, session, plan_digest: digest, commands: [], exception: null, tree: "", passed: false, time: isoTimestamp() };
  if (!appendJsonLine(receiptsFileFor(stateFile), session, () => pending)) {
    return { kind: "refused", reason: "the attempt could not be recorded, so nothing ran and no receipt changed" };
  }
  const top = checkoutRootOf(cwd);
  const before = top === void 0 ? void 0 : workingTreeOf(top);
  if (top === void 0 || before === void 0) return { kind: "refused", reason: "git could not read the working tree" };
  const runs = verify.kind === "commands" ? verify.commands.map((command) => ({ command, exit: exitOf(command, top) })) : [];
  const after = workingTreeOf(top);
  const passed = runs.every(({ exit }) => exit === 0) && after === before;
  const receipt = {
    kind: GREEN_RECEIPT,
    slice,
    session,
    plan_digest: digest,
    commands: runs,
    exception: verify.kind === "exception" ? verify.reason : null,
    tree: after ?? before,
    passed,
    time: isoTimestamp()
  };
  if (!appendJsonLine(receiptsFileFor(stateFile), session, () => receipt)) {
    return { kind: "refused", reason: "the green receipt could not be written" };
  }
  if (runs.some(({ exit }) => exit !== 0)) return { kind: "failed", runs };
  if (!passed) return { kind: "refused", reason: "the Verify commands changed the working tree; run verify again on the settled files" };
  return { kind: "receipted", receipt };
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
function verifyExceptionsOf(stateFile, planDigest) {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  const reasons = /* @__PURE__ */ new Map();
  for (const receipt of content.split("\n").flatMap((line) => parsedReceipt(line) ?? [])) {
    if (receipt.plan_digest !== planDigest) continue;
    if (receipt.passed === true && typeof receipt.exception === "string") reasons.set(receipt.slice, receipt.exception);
    else reasons.delete(receipt.slice);
  }
  return [...reasons].map(([slice, reason]) => ({ slice, reason }));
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

// core/src/verdict/readiness.ts
import { spawnSync as spawnSync3 } from "node:child_process";
function readinessOf(cwd) {
  const root = gitOutput3(cwd, ["rev-parse", "--show-toplevel"]);
  if (root === void 0) return { kind: "refused", reasons: ["this directory is not inside a git repository"] };
  const reasons = [];
  const base = gitOutput3(cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (base === void 0) reasons.push("the repository has no commit yet, so the change has no base ref; make its first commit");
  const status = gitOutput3(cwd, ["status", "--porcelain", "--untracked-files=all"]);
  if (status === void 0) reasons.push("git status could not be read");
  else if (status !== "") reasons.push(`the working tree holds uncommitted or untracked work that a slice's commit would record (${changedPathsOf(status)}); commit or stash it first, never discard it`);
  const unhooked = preCommitHookRefusal(cwd);
  if (unhooked !== void 0) reasons.push(unhooked);
  if (reasons.length > 0 || base === void 0) return { kind: "refused", reasons };
  return { kind: "ready", root, base };
}
function changedPathsOf(status) {
  const paths = status.split("\n").map((line) => line.slice(3));
  const shown = paths.slice(0, 5).join(", ");
  return paths.length > 5 ? `${shown} and ${paths.length - 5} more` : shown;
}
function gitOutput3(cwd, argv) {
  const run = spawnSync3("git", ["-C", cwd, ...argv], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.replace(/\n$/u, "") : void 0;
}

// core/src/verdict/scope.ts
import path8 from "node:path";
var OUT_OF_PLAN = "out-of-plan";
function scopeFileFor(stateFile) {
  return path8.join(runsDirectoryOf(stateFile), "scope.jsonl");
}
function thinFindingsOf(stateFile, planDigest) {
  if (planDigest === void 0) return { verify_exceptions: [], out_of_plan: [] };
  const content = readFileIfPresent(scopeFileFor(stateFile), "skip") ?? "";
  const bySlice = /* @__PURE__ */ new Map();
  for (const line of content.split("\n")) {
    const record = parsedOutOfPlan(line);
    if (record === void 0 || record.plan_digest !== planDigest) continue;
    const files = bySlice.get(record.slice) ?? /* @__PURE__ */ new Set();
    record.files.forEach((file) => files.add(file));
    bySlice.set(record.slice, files);
  }
  return {
    verify_exceptions: verifyExceptionsOf(stateFile, planDigest),
    out_of_plan: [...bySlice].map(([slice, files]) => ({ slice, files: [...files] }))
  };
}
function parsedOutOfPlan(line) {
  if (line.trim() === "") return void 0;
  try {
    const value = JSON.parse(line);
    return value.kind === OUT_OF_PLAN && typeof value.slice === "string" && Array.isArray(value.files) ? value : void 0;
  } catch {
    return void 0;
  }
}
function renderThinFindings({ verify_exceptions, out_of_plan }) {
  const rows = [
    ...verify_exceptions.map(({ slice, reason }) => `verify exception    ${slice}: ${reason}`),
    ...out_of_plan.map(({ slice, files }) => `out-of-plan files   ${slice}: ${files.join(", ")}`)
  ];
  return rows.length === 0 ? "" : `
thin execution
${rows.map((row) => `  ${row}`).join("\n")}
`;
}

// core/src/verdict/command.ts
import { spawnSync as spawnSync4 } from "node:child_process";
function commandFailureOf(command, directory, output) {
  const run = spawnSync4(command, { cwd: directory, shell: true, stdio: output === "stderr" ? ["ignore", 2, 2] : "ignore" });
  if (run.error !== void 0) return `${command} could not run: ${run.error.message}`;
  if (run.status === 0) return void 0;
  return run.status === null ? `${command} was killed by ${run.signal}` : `${command} exited ${run.status}`;
}

// core/src/verdict/recheck.ts
function recheckSlice({ cwd, verdictsFile, session, change, slice }) {
  const plan = recheckPlanOf(slice, verifierRecordsSinceArm(readVerdicts(verdictsFile).entries, slice).at(-1));
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const checkout = checkoutRootOf(cwd);
  if (checkout === void 0) return { kind: "refused", reason: `git names no work tree for ${cwd}` };
  const failures = plan.commands.flatMap((command) => commandFailureOf(command, checkout, "discarded") ?? []);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = () => ({ kind: RECHECK_PASS, slice, session, change, verdict_attempt: plan.attempt, time: isoTimestamp() });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: plan.commands.length };
}
function recheckPlanOf(slice, newest) {
  if (newest === void 0) return { refusal: `slice ${slice} has no verifier record since its arm` };
  if (newest.verdict !== "fail" || newest.verdict_shape !== "valid") {
    const verdict = newest.verdict_shape === "malformed" ? "malformed" : newest.verdict;
    return { refusal: `the newest verifier record of slice ${slice} is ${verdict}, and only a fail is rechecked` };
  }
  const findings = newest.findings ?? [];
  if (findings.length === 0) return { refusal: `the newest verdict of slice ${slice} records no findings` };
  const unrechecked = findings.filter((finding) => finding.recheck === void 0).map((finding) => finding.finding);
  if (unrechecked.length > 0) return { refusal: `findings of slice ${slice} carry no recheck: ${unrechecked.join("; ")}` };
  const bar = newest.bar_rechecks ?? [];
  if (bar.length === 0) return { refusal: `the newest verdict of slice ${slice} lists no bar recheck` };
  return { attempt: newest.attempt, commands: [...findings.flatMap((finding) => finding.recheck ?? []), ...bar] };
}

// core/src/verdict/usage.ts
import path9 from "node:path";
var USAGE_ROLES = ["orchestrator", "applier", "verifier", "explorer", "other"];
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path9.join(runsDirectoryOf(stateFile), "usage.jsonl");
}
function sumOf(left, right) {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, left[field] + right[field]]));
}
function readUsage(usageFile) {
  return readJsonLines(usageFile, "skip").filter(isUsageRecord);
}
function isUsageRecord(entry) {
  return typeof entry["session"] === "string" && (entry["scope"] === "subagent" || entry["scope"] === "session") && USAGE_ROLES.includes(entry["role"]) && Array.isArray(entry["models"]) && entry["models"].every(isModelTokens);
}
function isModelTokens(value) {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value;
  return typeof candidate["model"] === "string" && TOKEN_FIELDS.every((field) => typeof candidate[field] === "number" && Number.isFinite(candidate[field]));
}
function usageTotalsOf(records) {
  const newestOfSession = /* @__PURE__ */ new Map();
  for (const record of records) if (record.scope === "session") newestOfSession.set(record.session, record);
  const counted = records.filter((record) => record.scope === "subagent" || newestOfSession.get(record.session) === record);
  const byModel = /* @__PURE__ */ new Map();
  const byRole = /* @__PURE__ */ new Map();
  for (const { role, models } of counted) {
    for (const { model, ...tokens } of models) {
      byModel.set(model, sumOf(byModel.get(model) ?? NO_TOKENS, tokens));
      byRole.set(role, sumOf(byRole.get(role) ?? NO_TOKENS, tokens));
    }
  }
  return {
    by_model: [...byModel].map(([model, tokens]) => ({ model, ...tokens })),
    by_role: USAGE_ROLES.filter((role) => byRole.has(role)).map((role) => ({ role, ...byRole.get(role) }))
  };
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
function recordStrongLaunchReason(file, reason) {
  return appendJsonLine(file, reason.session, () => ({ kind: "reason", ...reason, time: isoTimestamp() }));
}

// core/src/verdict/report.ts
function verdictMetrics(log, greensRead, armedSlice, launchesRead, usageRecords = []) {
  const { everyArming, armMarkers } = armingsOf(log.entries);
  const roundsOfEachSlice = everyArming.map((arming) => arming.filter(isVerifierRecord)).filter((rounds) => rounds.length > 0);
  const verifierRecords = roundsOfEachSlice.flat();
  const firstFailSlices = roundsOfEachSlice.filter((rounds) => rounds[0]?.verdict === "fail").length;
  const launches = launchesRead.log.filter((entry) => entry.kind === "launch");
  const applierOutcomes = applierOutcomesOf(everyArming, armMarkers, launches);
  return {
    active_slice: activeSliceOf(log.entries, armedSlice),
    slices: roundsOfEachSlice.length,
    first_fail_slices: firstFailSlices,
    first_fail_rate_percent: roundsOfEachSlice.length === 0 ? null : oneDecimal(firstFailSlices * 100 / roundsOfEachSlice.length),
    rounds_per_slice: roundsSummary(roundsOfEachSlice.map((rounds) => rounds.length)),
    escalated_slices: everyArming.filter((arming) => arming.some((entry) => isMarkerOf("escalated", entry))).length,
    over_verified: overVerifiedOf(everyArming, armMarkers, launches),
    recheck_closed_slices: everyArming.filter((arming) => arming.some(isRecheckPass)).length,
    verdicts_by_model: verdictsByModel(verifierRecords),
    applier_models: applierRowsOf(applierOutcomes),
    launches_by_route: routeRowsOf(launches, applierOutcomes),
    usage: { ...usageTotalsOf(usageRecords), inline_share: inlineShareOf(launches) },
    pending_launches: pendingLaunchesOf(launchesRead),
    malformed: verifierRecords.filter((record) => record.verdict_shape === "malformed").length,
    skipped_lines: log.skippedLines,
    unreceipted_greens: greensRead.kind === "omitted" ? { omitted: greensRead.reason } : { count: unreceiptedGreenCount(log.entries, greensRead.greens) }
  };
}
function unreceiptedGreensIn(eventsText) {
  return eventsText.split("\n").flatMap((line) => {
    const { session, event } = jsonObjectOf(line) ?? {};
    return event === VERIFY_GREEN_UNRECEIPTED && typeof session === "string" ? [{ session }] : [];
  });
}
function renderReportTable(metrics) {
  const rows = [
    ["active slice", [activeSliceText(metrics)]],
    ["armed slices", [`${metrics.slices} with a verifier record`]],
    ["first-fail rate", [firstFailRateText(metrics)]],
    ["rounds per slice", [roundsText(metrics)]],
    ["escalated slices", [String(metrics.escalated_slices)]],
    ["over-verified slices", overVerifiedText(metrics.over_verified)],
    ["recheck-closed slices", [String(metrics.recheck_closed_slices)]],
    ["verdicts by model", modelRowsText(metrics.verdicts_by_model)],
    ["applier models", applierRowsText(metrics.applier_models)],
    ["launches by route", metrics.launches_by_route.map(routeRowText)],
    ["tokens by model", usageRowsText(metrics.usage.by_model.map((row) => [row.model, row]))],
    ["tokens by role", usageRowsText(metrics.usage.by_role.map((row) => [row.role, row]))],
    ["inline-written share", [inlineShareText(metrics.usage.inline_share)]],
    ["pending launches", pendingLaunchesText(metrics.pending_launches)],
    ["malformed reports", [String(metrics.malformed)]],
    ["skipped lines", [String(metrics.skipped_lines)]],
    ["unreceipted greens", [unreceiptedGreensText(metrics)]]
  ];
  const labelWidth = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows.flatMap(([label, values]) => values.map((value, index) => `${(index === 0 ? label : "").padEnd(labelWidth)}${value}`)).map((line) => `${line}
`).join("");
}
var MAX_VERDICTS_PER_LAUNCH = 2;
function activeSliceOf(entries, armedSlice) {
  if (armedSlice === null) return null;
  const arming = newestArmingOf(entries, armedSlice);
  const newestDiagnosis = arming.map((entry) => isMarkerOf("diagnosed", entry)).lastIndexOf(true);
  return {
    slice: armedSlice,
    verdicts: arming.filter(isVerifierRecord).map((record) => record.verdict),
    rounds: roundsIn(arming),
    rounds_since_diagnosis: newestDiagnosis === -1 ? null : roundsIn(arming.slice(newestDiagnosis + 1))
  };
}
function roundsIn(entries) {
  return entries.filter((entry) => isVerifierRecord(entry) || isMarkerOf("empty-result", entry)).length;
}
function oneDecimal(value) {
  return Math.round(value * 10) / 10;
}
function roundsSummary(rounds) {
  if (rounds.length === 0) return null;
  const sorted = [...rounds].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { max: sorted.at(-1), median };
}
function verdictsByModel(records) {
  const byModel = /* @__PURE__ */ new Map();
  for (const record of records) {
    const counts = byModel.get(record.model) ?? zeroCounts();
    counts[record.verdict] += 1;
    byModel.set(record.model, counts);
  }
  return [...byModel].map(([model, counts]) => ({ model, ...counts }));
}
function zeroCounts() {
  return Object.fromEntries(RECORDED_VERDICTS.map((verdict) => [verdict, 0]));
}
function overVerifiedOf(everyArming, armMarkers, launches) {
  return everyArming.flatMap((arming, index) => {
    const marker = armMarkers[index];
    const verdicts = arming.filter(isVerifierRecord).length;
    const launchCount = launchesSinceArming(launches, marker.time, marker.slice).length;
    return launchCount > 0 && verdicts > launchCount * MAX_VERDICTS_PER_LAUNCH ? [{ slice: marker.slice, verdicts, launches: launchCount }] : [];
  });
}
function overVerifiedText(rows) {
  if (rows.length === 0) return ["none"];
  return rows.map(
    (row) => `${row.slice}: ${row.verdicts} verdicts for ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`
  );
}
function applierOutcomesOf(everyArming, armMarkers, launches) {
  return everyArming.flatMap((arming, index) => {
    const rounds = arming.filter(isVerifierRecord);
    const first = rounds[0];
    if (first === void 0) return [];
    const launch = launchOfFirstVerdict(launches, armMarkers[index], first);
    return [
      {
        risk: launch?.risk ?? null,
        model: launch?.model ?? null,
        route: launch?.route ?? null,
        verdict: first.verdict,
        rounds: rounds.length
      }
    ];
  });
}
function launchOfFirstVerdict(launches, armed, first) {
  const armedAt = Date.parse(armed.time);
  const verdictAt = Date.parse(first.time);
  return launches.filter((launch) => launch.slice === armed.slice && armedAt <= Date.parse(launch.time) && Date.parse(launch.time) <= verdictAt).at(-1);
}
function applierRowsOf(outcomes) {
  const groups = [];
  for (const { risk, model, verdict, rounds } of outcomes) {
    const existing = groups.find((group2) => group2.risk === risk && group2.model === model);
    const group = existing ?? { risk, model, verdicts: [], rounds: [] };
    if (existing === void 0) groups.push(group);
    group.verdicts.push(verdict);
    group.rounds.push(rounds);
  }
  return groups.map(applierRowOf).sort((left, right) => bandRank(left.risk) - bandRank(right.risk));
}
function applierRowOf({ risk, model, verdicts, rounds }) {
  const firstFails = verdicts.filter((verdict) => verdict !== "pass").length;
  return {
    risk,
    model,
    slices: verdicts.length,
    first_fail_slices: firstFails,
    first_fail_rate_percent: oneDecimal(firstFails * 100 / verdicts.length),
    rounds_per_slice: roundsSummary(rounds)
  };
}
function routeRowsOf(launches, outcomes) {
  return LAUNCH_ROUTES.map((route) => {
    const verdicts = outcomes.filter((outcome) => outcome.route === route).map((outcome) => outcome.verdict);
    const firstFails = verdicts.filter((verdict) => verdict !== "pass").length;
    return {
      route,
      launches: launches.filter((launch) => launch.route === route).length,
      slices: verdicts.length,
      first_fail_slices: firstFails,
      first_fail_rate_percent: verdicts.length === 0 ? null : oneDecimal(firstFails * 100 / verdicts.length)
    };
  });
}
function inlineShareOf(launches) {
  const inline = launches.filter((launch) => launch.route === "inline").length;
  const delegated = launches.length - inline;
  return {
    inline_launches: inline,
    delegated_launches: delegated,
    inline_percent: launches.length === 0 ? null : oneDecimal(inline * 100 / launches.length)
  };
}
function usageRowsText(rows) {
  if (rows.length === 0) return ["none \u2014 no usage recorded"];
  return rows.map(
    ([label, tokens]) => `${label}: input ${tokens.input_tokens}, output ${tokens.output_tokens}, cache read ${tokens.cache_read_input_tokens}, cache write ${tokens.cache_creation_input_tokens}`
  );
}
function inlineShareText({ inline_launches: inline, delegated_launches: delegated, inline_percent: percent }) {
  if (percent === null) return "none \u2014 no launches recorded";
  return `${percent.toFixed(1)} % (${inline} inline, ${delegated} delegated launches)`;
}
function pendingLaunchesOf({ log, windowStart }) {
  return openLaunches(log, windowStart).map(({ slice, route, child, model, time }) => ({ slice, route, child, model, time }));
}
function bandRank(risk) {
  return risk === null ? LAUNCH_RISKS.length : LAUNCH_RISKS.indexOf(risk);
}
function unreceiptedGreenCount(entries, greens) {
  const armingSessions = new Set(
    entries.filter((entry) => isMarkerOf("arm", entry)).map((marker) => marker.session)
  );
  return greens.filter((green) => armingSessions.has(green.session)).length;
}
function activeSliceText({ active_slice: active }) {
  if (active === null) return "none \u2014 no slice is armed";
  const rounds = `${active.slice}: ${active.rounds} ${active.rounds === 1 ? "round" : "rounds"}`;
  const diagnosis = active.rounds_since_diagnosis === null ? "no diagnosis yet" : `${active.rounds_since_diagnosis} since diagnosis`;
  const verdicts = active.verdicts.length === 0 ? "no verifier verdict since its arming" : `verdicts ${active.verdicts.join(", ")}`;
  return `${rounds}, ${diagnosis}; ${verdicts}`;
}
function firstFailRateText(metrics) {
  if (metrics.first_fail_rate_percent === null) return "none \u2014 no armed slice holds a verifier record";
  return `${metrics.first_fail_rate_percent.toFixed(1)} % (${metrics.first_fail_slices} of ${metrics.slices} slices)`;
}
function roundsText({ rounds_per_slice: rounds }) {
  return rounds === null ? "none" : `max ${rounds.max}, median ${rounds.median}`;
}
function modelRowsText(models) {
  if (models.length === 0) return ["none"];
  return models.map((counts) => {
    const tally = RECORDED_VERDICTS.map((verdict) => `${verdict} ${counts[verdict]}`).join(", ");
    return `${counts.model ?? "unknown"}: ${tally}`;
  });
}
function applierRowsText(rows) {
  if (rows.length === 0) return ["none"];
  return rows.map((row) => {
    const applier = row.risk === null || row.model === null ? "unregistered" : `risk ${row.risk}, ${row.model}`;
    const rate = `${row.first_fail_rate_percent.toFixed(1)} % first-fail (${row.first_fail_slices} of ${row.slices})`;
    const rounds = row.rounds_per_slice;
    return `${applier}: ${rate}, rounds max ${rounds?.max ?? 0}, median ${rounds?.median ?? 0}`;
  });
}
function routeRowText(row) {
  const launches = `${row.route}: ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`;
  if (row.first_fail_rate_percent === null) return `${launches}, no first verdict`;
  return `${launches}, ${row.first_fail_rate_percent.toFixed(1)} % first-fail (${row.first_fail_slices} of ${row.slices} slices)`;
}
function pendingLaunchesText(pending) {
  if (pending.length === 0) return ["none"];
  return pending.map(({ slice, route, child, model, time }) => {
    const childText = child === null ? "no child id" : `child ${child}`;
    return `${slice}: ${route}, ${childText}, ${model}, launched ${time}`;
  });
}
function unreceiptedGreensText({ unreceipted_greens: greens }) {
  return "omitted" in greens ? `omitted: ${greens.omitted}` : String(greens.count);
}

// core/src/state/known-keys.ts
var GATE_STATE_KEYS = ["mode", "active_slice", "verify_green", "execution"];
var SETTABLE_STATE_KEYS = [...GATE_STATE_KEYS, "repo_path", "auto", "auto_change", "auto_wait", "roadmap"];
var KEYS_CLOSE_REMOVES = [...GATE_STATE_KEYS, "auto_wait"];
var ENUM_VALUES = {
  mode: ["plan", "quick", "debug"],
  verify_green: ["true", "false"],
  auto: ["running", "parked", "done"],
  execution: ["thin"]
};
var settableKeys = new Set(SETTABLE_STATE_KEYS);
var gateKeys = new Set(GATE_STATE_KEYS);
function setPairRejection(pairs) {
  return pairs.map(pairRejection).find((reason) => reason !== void 0);
}
function pairsTouchAGateKey(pairs) {
  return pairs.some((pair) => gateKeys.has(pair.slice(0, pair.indexOf("="))));
}
function pairRejection(pair) {
  const eq = pair.indexOf("=");
  if (eq === -1) return `${pair} is no key=value pair`;
  const key = pair.slice(0, eq);
  const value = pair.slice(eq + 1);
  if (!settableKeys.has(key)) return `${key} is not a known key (${SETTABLE_STATE_KEYS.join(", ")})`;
  if (value.includes("\n")) return `the value of ${key} carries a newline`;
  const allowed = ENUM_VALUES[key];
  if (allowed !== void 0 && !allowed.includes(value)) return `${key}=${value} is not one of ${allowed.join(", ")}`;
  return void 0;
}

// core/src/state/watch.ts
import { rmSync as rmSync5, statSync as statSync3 } from "node:fs";
import path12 from "node:path";

// core/src/state/in-flight-registry.ts
import { appendFileSync as appendFileSync3, closeSync, constants as constants2, mkdirSync as mkdirSync4, openSync, rmSync as rmSync4, writeSync } from "node:fs";
import path11 from "node:path";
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
  const entryFile = path11.join(registry, agentId);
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
function markReported(registry, agentId) {
  appendMark(registry, agentId, "reported");
}
function appendMark(registry, agentId, mark) {
  let entry;
  try {
    entry = openSync(path11.join(registry, agentId), APPEND_WITHOUT_CREATING);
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
  rmSync4(path11.join(registry, agentId), { recursive: true, force: true });
}

// core/src/state/watch.ts
var MINUTE_MS = 6e4;
var DEFAULT_POLL_MS = 3e4;
var SILENCE_LIMIT_MS = 60 * MINUTE_MS;
var LONG_RUNNING_LIMIT_MS = 180 * MINUTE_MS;
var WATCHDOG_LIMITS = { silenceMs: SILENCE_LIMIT_MS, longRunningMs: LONG_RUNNING_LIMIT_MS };
var DELEGATION_NEEDS_ATTENTION_EXIT = 3;
var POSITIVE_INTEGER = /^[1-9]\d*$/;
var START_TIME_FIELD_AFTER_COMMAND = 19;
var ALL_ENDED = { exitCode: 0, lines: ["all delegations ended"] };
function watchInFlight(stateFile, sessionId) {
  const registry = inFlightRegistryOf(stateFile, sessionId);
  const pidFile = watchPidFileOf(stateFile, sessionId);
  const limits = watchLimitsFrom(process.env);
  try {
    for (; ; ) {
      heartbeat(pidFile);
      const end = pollOnce(registry, limits);
      if (end !== void 0) return end;
      sleepSync(limits.pollMs);
    }
  } finally {
    rmSync5(pidFile, { force: true });
  }
}
function watchdogRecordOf(pid) {
  return `watch=${pid}:${processStartOf(pid) ?? ""}
`;
}
function heartbeat(pidFile) {
  const record = watchdogRecordOf(process.pid);
  withOwnerOnlyUmask(() => writeFileAtomically(path12.dirname(pidFile), pidFile, record, ".watch-"));
}
function pollOnce(registry, limits) {
  const { agents, unreadable } = readRegistry(registry);
  if (agents.length === 0 && unreadable.length === 0) return ALL_ENDED;
  const nowMs = Date.now();
  const unreported = agents.filter((agent) => !agent.reported);
  const reports = [
    ...unreadable.map(unreadableReport),
    ...unreported.flatMap((agent) => reportOf(watched(agent), nowMs, limits) ?? [])
  ];
  if (reports.length === 0) return void 0;
  for (const report2 of reports) settle(registry, report2);
  return { exitCode: DELEGATION_NEEDS_ATTENTION_EXIT, lines: reports.map((report2) => report2.line) };
}
function watched(agent) {
  const startedMs = Date.parse(agent.startedAt);
  const transcript = agent.transcriptPath === "" ? void 0 : statSync3(agent.transcriptPath, { throwIfNoEntry: false });
  return { agent, startedMs, lastWriteMs: transcript?.mtimeMs ?? startedMs };
}
function reportOf(watchedAgent, nowMs, limits) {
  const { agent, lastWriteMs, startedMs } = watchedAgent;
  if (agent.endedWithoutNotice) return reported(agent, "ended-without-notice", "");
  const overdue = overdueDelegation({ startedMs, lastActivityMs: lastWriteMs }, nowMs, limits);
  return overdue === void 0 ? void 0 : reported(agent, overdue.kind, overdue.measure);
}
function overdueDelegation({ startedMs, lastActivityMs }, nowMs, limits = WATCHDOG_LIMITS) {
  const silentMs = nowMs - lastActivityMs;
  if (silentMs >= limits.silenceMs) return { kind: "stuck", measure: ` silent ${minutes(silentMs)} min` };
  const inFlightMs = nowMs - startedMs;
  if (inFlightMs < limits.longRunningMs) return void 0;
  return { kind: "long-running", measure: ` in flight ${minutes(inFlightMs)} min` };
}
function reported(agent, kind, measure) {
  return { agentId: agent.agentId, kind, line: `${kind}: ${agent.agentId} (${agent.agentType})${measure}` };
}
function unreadableReport({ agentId }) {
  return { agentId, kind: "unreadable", line: `unreadable: ${agentId}` };
}
function settle(registry, report2) {
  if (report2.kind === "stuck" || report2.kind === "long-running") markReported(registry, report2.agentId);
  else forgetAgent(registry, report2.agentId);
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
function processStartOf(pid) {
  const stat = readFileIfPresent(`/proc/${pid}/stat`);
  if (stat === void 0) return void 0;
  const fieldsAfterCommand = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fieldsAfterCommand[START_TIME_FIELD_AFTER_COMMAND];
}

// core/src/state/cli.ts
var USAGE = `usage: oso-state --session <id> set key=value [key=value ...]
       oso-state --session <id> get key
       oso-state --session <id> show
       oso-state --session <id> clear
       oso-state --session <id> resume
       oso-state --session <id> close
       oso-state --session <id> close-slice <n>
       oso-state --session <id> event <type> [detail]
       oso-state --session <id> capture-plan <sha256> [--root <planning repository>]
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state --session <id> child-plan <sha256> [--from <planning repository>]
       oso-state --session <id> restore-plan <sha256> [--root <planning repository>]
       oso-state --session <id> deny-pattern add <pattern>
       oso-state --session <id> watch
       oso-state --session <id> mark <diagnosed|escalated|empty-result>
       oso-state --session <id> recheck
       oso-state --session <id> verify
       oso-state --session <id> ready
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]
       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>
       oso-state report [--json]

verify runs the armed slice's approved Verify commands (the backticked commands
before failing-check: in the approved plan) under thin execution
(mode=plan execution=thin), each with its own exit status, and records a green
receipt bound to the plan digest and the exact files; any later change makes
the commit refuse until verify runs again. A Verify-exception slice is
receipted without commands and stays visible.

env-report appends an env-report milestone to the run journal and logs an
env-report event with the text, for an environment problem the run cannot fix
(a missing hook script, a failed teardown, a lost state file); --park also
parks the live unattended run in the same locked write, and is refused when no
run is live.

scan reads the working directory's own repository, reports every hit on stdout
and exits 0 whether or not it found any. comments flags the inline comments the
diff since <ref> adds; abstractions flags the exports it adds that fewer than
two use sites reach.

applier-launch records one applier launch of a slice with its model, its effort
(low, medium, high, xhigh, max or default) and its risk (low, high or none), so
report can cross each slice's first verdict with the model that built it. Its
route is inline when the orchestrator writes the slice itself, fresh (the
default) for a new child, and continued for a child resumed by its id, which a
continued launch must name. applier-done records the outcome of a child's
report once it was read. Both record the session --session names, or none
without it. Any other argument list is refused with this usage. applier-launch
is also refused when it breaks the model profile's knobs.

strong-launch records the reason one main-thread launch under an armed flow
runs on an opus- or fable-class model, or as a fork when <model> is fork; the
next such launch of the session nothing else justifies uses it up. It is
refused for any other model.

report reads this repository's verdict records and prints the armed slice with
its rounds since its arming and since its newest diagnosis, the first-fail
rate, rounds per slice, escalated slices, verdicts by model, applier models by
risk band, launches and first-fail rate by route, the launches since the
armed slice's arming that no applier-done answers, malformed reports,
unreceipted greens and the slices a recheck-pass closed; --json prints the same
fields as one JSON object.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed.

recheck runs the recheck commands of the armed slice's newest fail verdict in
the checkout it is run from, and records a recheck-pass only when every one
exits 0; it is refused when a finding carries no recheck.

watch polls this session's in-flight delegations and exits 0 once none is left,
or 3 naming each one silent for 60 minutes, in flight for 3 hours or ended
without notice; each is named once across watches.
`;
var UsageError = class extends Error {
};
var RefusedError = class extends Error {
  verb;
  constructor(verb, reason) {
    super(reason);
    this.verb = verb;
  }
};
function main(argv) {
  try {
    return dispatch(argv);
  } catch (error) {
    return report(error, verbOf(argv));
  }
}
function verbOf(argv) {
  const first = argv[0];
  if (first === "journal" || first === "scan" || first === "report" || first === "applier-launch" || first === "applier-done") return first;
  return argv[2] ?? "";
}
function report(error, verb) {
  if (error instanceof UsageError) {
    process.stderr.write(USAGE);
    return 1;
  }
  if (error instanceof RefusedError) {
    process.stderr.write(`oso-state: ${error.verb} refused: ${error.message}
`);
    return 1;
  }
  if (error instanceof GatesOwnedElsewhereError) {
    process.stderr.write(`oso-state: ${verb} refused: ${error.message}
`);
    return 1;
  }
  if (error instanceof LockTimeoutError) {
    process.stderr.write(`oso-state: ${error.message}
`);
    return 1;
  }
  if (error instanceof JournalAppendError) {
    process.stderr.write(`oso-state: journal: ${error.message}
`);
    return 1;
  }
  if (error instanceof StateFileUnreadableError) {
    process.stderr.write(`oso-state: ${verb}: ${error.message}
`);
    return 1;
  }
  if (error instanceof PlanApprovalError) {
    process.stderr.write(`oso-state: ${error.message}
`);
    return 1;
  }
  if (error instanceof PlanFailure) {
    process.stderr.write(`oso-state: plan: ${error.message}
`);
    return 1;
  }
  if (error instanceof ScanFailure) {
    process.stderr.write(`oso-state: scan: ${error.message}
`);
    return 1;
  }
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`oso-state: ${message}
`);
  return 1;
}
function dispatch(argv) {
  const first = argv[0];
  if (first === "journal") return runJournal(argv.slice(1));
  if (first === "scan") return dispatchScan(argv.slice(1));
  if (first === "report") return runReport(argv.slice(1));
  if (first === "applier-launch") return runApplierLaunch(null, argv.slice(1));
  if (first === "applier-done") return runApplierDone(null, argv.slice(1));
  if (first !== "--session") throw new UsageError();
  const sessionId = sanitizeSession(argv[1] ?? "");
  if (sessionId === "") throw new UsageError();
  const action = argv[2] ?? "";
  const remaining = argv.slice(3);
  switch (action) {
    case "set":
      return runSet(sessionId, remaining);
    case "get":
      return runGet(remaining);
    case "show":
      return runShow();
    case "clear":
      return runClear(sessionId);
    case "resume":
      return runResume(sessionId);
    case "close":
      return runClose(sessionId);
    case "close-slice":
      return runCloseSlice(sessionId, remaining);
    case "event":
      return runEvent(sessionId, remaining);
    case "journal":
      return runJournal(remaining);
    case "env-report":
      return runEnvReport(sessionId, remaining);
    case "capture-plan":
      return runCapturePlan2(sessionId, remaining);
    case "approve-plan":
      return runApprovePlan2(sessionId, remaining);
    case "cancel-plan":
      return runCancelPlan2(sessionId, remaining);
    case "amend-plan":
      return runAmendPlan2(sessionId, remaining);
    case "child-plan":
      return runChildPlan2(sessionId, remaining);
    case "restore-plan": {
      const [digest, root] = digestWithOptional(remaining, "--root");
      return runRestorePlan(process.cwd(), sessionId, digest, root);
    }
    case "deny-pattern":
      return runDenyPattern(sessionId, remaining);
    case "watch":
      return runWatch(sessionId, remaining);
    case "mark":
      return runMark(sessionId, remaining);
    case "verify":
      return runVerify(sessionId, remaining);
    case "ready":
      return runReady(remaining);
    case "recheck":
      return runRecheck(sessionId, remaining);
    case "applier-launch":
      return runApplierLaunch(sessionId, remaining);
    case "applier-done":
      return runApplierDone(sessionId, remaining);
    case "strong-launch":
      return runStrongLaunch(sessionId, remaining);
    case "scan":
      return dispatchScan(remaining);
    case "report":
      return runReport(remaining);
    default:
      throw new UsageError();
  }
}
function dispatchScan(remaining) {
  const [subject, ref, ...rest] = remaining;
  if (rest.length > 0 || ref === void 0 || ref === "") throw new UsageError();
  if (subject === "comments") return writeScan(commentScanReport(process.cwd(), ref));
  if (subject === "abstractions") return writeScan(abstractionScanReport(process.cwd(), ref));
  throw new UsageError();
}
function writeScan(report2) {
  process.stdout.write(report2);
  return 0;
}
function runSet(sessionId, pairs) {
  if (pairs.length < 1) throw new UsageError();
  const rejection = setPairRejection(pairs);
  if (rejection !== void 0) throw new RefusedError("set", rejection);
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const owner = foreignGateOwner(stateFile, sessionId);
    if (owner !== void 0 && pairsTouchAGateKey(pairs)) throw new GatesOwnedElsewhereError(owner);
    const written = new Map(pairs.map(splitPair));
    refuseAutoWithoutAChange(stateFile, written);
    const preWriteSlice = readValue(stateFile, "active_slice") ?? "none";
    const receipt = receiptOfGreen(stateFile, "set", preWriteSlice, written);
    const content = writeStatePairs(stateFile, [...pairs, ...runRepositoryPairOf(written)], owner ?? sessionId);
    syncLiveAutoMarker(stateFile, content);
    logSet(sessionId, pairs);
    logUnreceiptedGreen(sessionId, receipt);
    markArming(stateFile, sessionId, newlyArmedSliceOf(preWriteSlice, written), content);
    process.stdout.write(content);
    return 0;
  });
}
function runRepositoryPairOf(written) {
  if (written.get("auto") !== "running" || written.has("repo_path")) return [];
  const repository = gitTopLevelOf(process.cwd());
  return repository === void 0 ? [] : [`repo_path=${repository}`];
}
function refuseAutoWithoutAChange(stateFile, written) {
  if (written.get("auto") !== "running") return;
  const change = written.get("auto_change") ?? readValue(stateFile, "auto_change") ?? "";
  if (change === "") {
    throw new RefusedError("set", "auto=running needs auto_change, set already or in the same call (auto_change=<change-slug>)");
  }
}
function receiptOfGreen(stateFile, verb, preWriteSlice, written) {
  const receipt = greenReceiptOf(verdictsFileFor(stateFile), preWriteSlice, written);
  if (receipt.kind === "refused") throw new RefusedError(verb, receipt.reason);
  return receipt;
}
function logUnreceiptedGreen(sessionId, receipt) {
  if (receipt.kind !== "unreceipted") return;
  logEvent({ event: VERIFY_GREEN_UNRECEIPTED, session: sessionId, command: receipt.slice });
}
function markArming(stateFile, sessionId, slice, content) {
  if (slice === void 0) return;
  const change = recordedStateValue(content, "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: "arm", slice, session: sessionId, change });
}
function runMark(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const word = remaining[0];
  const mark = SLICE_MARKS.find((value) => value === word);
  if (mark === void 0) throw new RefusedError("mark", `${word} is not one of ${SLICE_MARKS.join(", ")}`);
  const stateFile = stateFileFor(process.cwd());
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError(`mark ${mark}`, "no slice is armed");
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: mark, slice, session: sessionId, change });
  return 0;
}
function runVerify(sessionId, remaining) {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  if (readValue(stateFile, "mode") !== "plan" || readValue(stateFile, "execution") !== "thin") {
    throw new RefusedError("verify", "verify receipts a slice of plan mode's thin execution; set mode=plan execution=thin first");
  }
  refuseGateWritesByAForeignSession(stateFile, sessionId);
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("verify", "no slice is armed");
  const unhooked = preCommitHookRefusal(process.cwd());
  if (unhooked !== void 0) throw new RefusedError("verify", unhooked);
  const outcome = verifySlice({ cwd: process.cwd(), stateFile, session: sessionId, slice });
  if (outcome.kind === "refused") throw new RefusedError("verify", outcome.reason);
  const report2 = outcome.kind === "failed" ? outcome.runs : outcome.receipt.commands;
  process.stdout.write(report2.map(({ command, exit }) => `oso-state: verify ${slice}: ${command} exited ${exit}
`).join(""));
  if (outcome.kind === "failed") return 1;
  const exception = outcome.receipt.exception;
  process.stdout.write(exception === null ? `oso-state: verify ${slice}: green receipt recorded for tree ${outcome.receipt.tree}
` : `oso-state: verify ${slice}: Verify-exception receipted (${exception}) for tree ${outcome.receipt.tree}
`);
  return 0;
}
function runReady(remaining) {
  if (remaining.length > 0) throw new UsageError();
  const readiness = readinessOf(process.cwd());
  if (readiness.kind === "refused") {
    process.stderr.write(readiness.reasons.map((reason) => `oso-state: ready refused: ${reason}
`).join(""));
    return 1;
  }
  process.stdout.write(`oso-state: ready: ${readiness.root} is clean, oso's git hook runs there, base ${readiness.base}
`);
  return 0;
}
function runRecheck(sessionId, remaining) {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("recheck", "no slice is armed");
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const outcome = recheckSlice({ cwd: process.cwd(), verdictsFile: verdictsFileFor(stateFile), session: sessionId, change, slice });
  if (outcome.kind === "refused") throw new RefusedError("recheck", outcome.reason);
  if (outcome.kind === "failed") {
    process.stderr.write(outcome.failures.map((failure) => `oso-state: recheck ${slice}: ${failure}
`).join(""));
    return 1;
  }
  process.stdout.write(`oso-state: recheck ${slice}: ${outcome.commands} commands exited 0, recheck-pass recorded
`);
  return 0;
}
function runApplierLaunch(session, remaining) {
  const [slice, model, effort, risk, route = DEFAULT_LAUNCH_ROUTE, child, ...rest] = remaining;
  if (rest.length > 0 || slice === void 0 || model === void 0 || effort === void 0 || risk === void 0) {
    throw new UsageError();
  }
  const knownEffort = LAUNCH_EFFORTS.find((value) => value === effort);
  const knownRisk = LAUNCH_RISKS.find((value) => value === risk);
  const launchPath = launchPathOf(route, child);
  if (!isSliceId(slice) || !isModelToken(model) || knownEffort === void 0 || knownRisk === void 0 || launchPath === void 0) {
    throw new UsageError();
  }
  const stateFile = stateFileFor(process.cwd());
  const refusal = launchKnobRefusal({ slice, risk: knownRisk, ...launchPath }, readProfileKnobs(stateFile));
  if (refusal !== void 0) throw new RefusedError("applier-launch", refusal);
  const log = readLaunchLog(launchesFileFor(stateFile));
  const capRefusal = fixLaunchRefusal(log, readVerdicts(verdictsFileFor(stateFile)).entries, slice);
  if (capRefusal !== void 0) throw new RefusedError("applier-launch", capRefusal);
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const launch = { slice, model, effort: knownEffort, risk: knownRisk, change, session, ...launchPath };
  if (!appendLaunch(launchesFileFor(stateFile), launch)) {
    throw new RefusedError("applier-launch", "the launch could not be written");
  }
  return 0;
}
function runApplierDone(session, remaining) {
  const [slice, child, outcome, ...rest] = remaining;
  if (rest.length > 0 || slice === void 0 || child === void 0 || !isSliceId(slice) || !isChildId(child)) {
    throw new UsageError();
  }
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === void 0) throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const done = { slice, child, outcome: knownOutcome, change, session };
  if (!appendApplierDone(launchesFileFor(stateFile), done)) {
    throw new RefusedError("applier-done", "the report outcome could not be written");
  }
  escalateOnBlockedStreak(stateFile, slice, change, session);
  return 0;
}
function runStrongLaunch(sessionId, remaining) {
  const [model, reason, ...rest] = remaining;
  if (rest.length > 0 || model === void 0 || reason === void 0 || reason.trim() === "" || !isModelToken(model)) {
    throw new UsageError();
  }
  if (strongClassOfReason(model) === void 0) {
    throw new RefusedError("strong-launch", `${model} is neither an opus- or fable-class model nor fork, so a launch on it needs no reason`);
  }
  const stateFile = stateFileFor(process.cwd());
  if (!recordStrongLaunchReason(strongLaunchesFileFor(stateFile), { session: sessionId, model, reason })) {
    throw new RefusedError("strong-launch", "the reason could not be written");
  }
  return 0;
}
function escalateOnBlockedStreak(stateFile, slice, change, session) {
  const entries = readVerdicts(verdictsFileFor(stateFile)).entries;
  const streak = hasBlockedStreak(readLaunchLog(launchesFileFor(stateFile)), newestArmTimeOf(entries, slice), slice);
  if (!streak || isEscalatedSinceArming(entries, slice)) return;
  if (!appendMarker(verdictsFileFor(stateFile), { kind: "escalated", slice, session: session ?? "", change })) {
    throw new RefusedError("applier-done", "the escalation could not be written");
  }
  process.stdout.write(`oso-state: slice ${slice} escalated after ${BLOCKED_STREAK_TO_ESCALATE} consecutive blocked reports
`);
}
function runReport(remaining) {
  const [flag, ...rest] = remaining;
  if (rest.length > 0 || flag !== void 0 && flag !== "--json") throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  const verdicts = readVerdicts(verdictsFileFor(stateFile));
  const activeSlice = activeSliceIn(stateFile);
  const launchesRead = { log: readLaunchLog(launchesFileFor(stateFile)), windowStart: launchWindowStartOf(verdicts.entries, activeSlice) };
  const metrics = verdictMetrics(verdicts, readGreens(), activeSlice, launchesRead, readUsage(usageFileFor(stateFile)));
  const thin = thinFindingsOf(stateFile, approvedPlanDigestOf(process.cwd()));
  const anyThin = thin.verify_exceptions.length > 0 || thin.out_of_plan.length > 0;
  if (flag === "--json") process.stdout.write(`${JSON.stringify(anyThin ? { ...metrics, thin } : metrics)}
`);
  else process.stdout.write(renderReportTable(metrics) + renderThinFindings(thin));
  return 0;
}
function approvedPlanDigestOf(cwd) {
  try {
    const held = heldPlanOf(cwd);
    return held.kind !== "none" && held.approval === "approved" ? held.identity : void 0;
  } catch {
    return void 0;
  }
}
function activeSliceIn(stateFile) {
  const slice = readValue(stateFile, "active_slice");
  return slice === void 0 || slice === "" || slice === "none" ? null : slice;
}
function readGreens() {
  const eventsLog = eventsLogFile();
  const read = readStateFile(eventsLog);
  if (read.kind === "absent") return { kind: "omitted", reason: `no events log at ${eventsLog}` };
  if (read.kind === "unreadable") return { kind: "omitted", reason: `cannot read ${eventsLog}: ${read.cause}` };
  return { kind: "read", greens: unreceiptedGreensIn(read.content) };
}
function runWatch(sessionId, remaining) {
  if (remaining.length > 0) throw new UsageError();
  const end = watchInFlight(stateFileFor(process.cwd()), sessionId);
  process.stdout.write(end.lines.map((line) => `${line}
`).join(""));
  return end.exitCode;
}
function runGet(remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const key = remaining[0];
  const stateFile = stateFileFor(process.cwd());
  const value = readValue(stateFile, key);
  if (value !== void 0) process.stdout.write(`${value}
`);
  return 0;
}
function runShow() {
  const stateFile = stateFileFor(process.cwd());
  const read = readStateFile(stateFile);
  if (read.kind === "absent") {
    process.stdout.write(`no state at ${stateFile}
`);
    return 0;
  }
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  process.stdout.write(read.content);
  return 0;
}
function runClear(sessionId) {
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    clearStateFile(stateFile);
    clearLiveAutoMarker(stateFile);
    logEvent({ event: "clear", session: sessionId });
    return 0;
  });
}
function runResume(sessionId) {
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  const previous = stateValue(liveRunContent(stateFile, "resume", "take over"), "session");
  if (previous !== sessionId) {
    for (const sibling of stateFilesOfSession(previous).filter((one) => one !== stateFile)) {
      withLock(sibling, sessionId, () => {
        const read = readStateFile(sibling);
        if (read.kind === "ok" && stateValue(read.content, "session") === previous) takeOverState(sibling, read.content, sessionId);
      });
    }
  }
  withLock(stateFile, sessionId, () => takeOverState(stateFile, liveRunContent(stateFile, "resume", "take over"), sessionId));
  return 0;
}
function takeOverState(stateFile, content, sessionId) {
  const approval = stateValue(content, "plan_approval");
  writeStatePairs(stateFile, approval === "approved" || approval === "pending" ? [`plan_approval_session=${sessionId}`] : [], sessionId);
  logEvent({ event: "resume", session: sessionId, command: stateFile });
}
function liveRunContent(stateFile, verb, purpose) {
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  if (read.kind === "absent" || !isLiveAuto(read.content)) {
    throw new RefusedError(verb, `this repository holds no live unattended run to ${purpose}`);
  }
  return read.content;
}
function runClose(sessionId) {
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const read = readStateFile(stateFile);
    if (read.kind === "absent") return 0;
    if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
    const owner = foreignOwner(read.content, sessionId);
    if (owner !== void 0) throw new RefusedError("close", `the state is owned by session ${owner}, not ${sessionId}`);
    removeStateKeys(stateFile, read.content, KEYS_CLOSE_REMOVES);
    logEvent({ event: "close", session: sessionId });
    return 0;
  });
}
function runCloseSlice(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0];
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const activeSlice = readValue(stateFile, "active_slice") ?? "none";
    if (activeSlice !== sliceId) {
      throw new RefusedError(`close-slice ${sliceId}`, `active_slice is ${activeSlice}, not ${sliceId}`);
    }
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const thin = readValue(stateFile, "mode") === "plan" && readValue(stateFile, "execution") === "thin";
    if (thin && receiptGovernsSlice(process.cwd(), sliceId)) refuseClosingAnUncommittedThinSlice(stateFile, sessionId, sliceId);
    const patch = closeSlice();
    const receipt = receiptOfGreen(stateFile, `close-slice ${sliceId}`, sliceId, new Map(Object.entries(patch)));
    writeStatePairs(
      stateFile,
      Object.entries(patch).map(([key, value]) => `${key}=${value}`),
      sessionId
    );
    logEvent({ event: "close-slice", session: sessionId, command: sliceId });
    if (!thin) logUnreceiptedGreen(sessionId, receipt);
    return 0;
  });
}
function refuseClosingAnUncommittedThinSlice(stateFile, sessionId, sliceId) {
  const refusal = thinCommitRefusal(process.cwd(), { stateFile, session: sessionId, slice: sliceId, tree: committedTreeOf(process.cwd()) });
  if (refusal !== void 0) throw new RefusedError(`close-slice ${sliceId}`, `a thin slice closes once its receipted files are committed: ${refusal}`);
}
function runDenyPattern(sessionId, remaining) {
  if (remaining.length !== 2 || remaining[0] !== "add") throw new UsageError();
  const pattern = remaining[1];
  if (ereReads(pattern, "") === "untranslatable") {
    throw new RefusedError("deny-pattern add", `this pattern is past what the production boundary can read: ${pattern}`);
  }
  const stateFile = stateFileFor(process.cwd());
  const patternsFile = denyPatternsFileFor(stateFile);
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const read = readStateFile(patternsFile);
    if (read.kind === "unreadable") throw new StateFileUnreadableError(patternsFile, read.cause);
    const existing = read.kind === "ok" ? read.content.split("\n").filter((line) => line !== "") : [];
    if (existing.includes(pattern)) {
      process.stdout.write(`oso-state: deny-pattern already present in ${patternsFile}
`);
      return 0;
    }
    const content = [...existing, pattern].map((line) => `${line}
`).join("");
    writeFileAtomically(path13.dirname(patternsFile), patternsFile, content, ".patterns.");
    logEvent({ event: "deny-pattern-add", session: sessionId, command: pattern });
    process.stdout.write(`oso-state: wrote ${patternsFile}
`);
    return 0;
  });
}
function runEvent(sessionId, remaining) {
  if (remaining.length < 1 || remaining.length > 2) throw new UsageError();
  const type = remaining[0];
  const detail = remaining[1] ?? "";
  logEvent({ event: type, session: sessionId, command: detail });
  return 0;
}
function runJournal(remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const text = remaining[0];
  if (text === "") throw new UsageError();
  const journalFile = journalFileFor(process.cwd());
  if (readStateFile(stateFileFor(process.cwd())).kind === "absent") {
    logEvent({ event: "journal-state-missing", session: "", command: journalFile });
  }
  if (text === "--path") {
    process.stdout.write(`${journalFile}
`);
    return 0;
  }
  appendJournal(journalFile, text);
  return 0;
}
function runEnvReport(sessionId, remaining) {
  const park = remaining.includes("--park");
  const texts = remaining.filter((argument) => argument !== "--park");
  const [text, ...extra] = texts;
  if (text === void 0 || text === "" || extra.length > 0 || remaining.length - texts.length > 1) throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    if (park) parkLiveRun(stateFile, sessionId);
    appendJournal(journalFileFor(process.cwd()), `env-report: ${text}`);
    logEvent({ event: "env-report", session: sessionId, command: text });
    return 0;
  });
}
function parkLiveRun(stateFile, sessionId) {
  const owner = foreignOwner(liveRunContent(stateFile, "env-report", "park"), sessionId);
  const pairs = ["auto=parked"];
  const content = writeStatePairs(stateFile, pairs, owner ?? sessionId);
  syncLiveAutoMarker(stateFile, content);
  logSet(sessionId, pairs);
}
function runCapturePlan2(sessionId, remaining) {
  const [digest, root] = digestWithOptional(remaining, "--root");
  return runCapturePlan(process.cwd(), sessionId, digest, readStdin(), root);
}
function digestWithOptional(remaining, flag) {
  if (remaining.length === 1) return [remaining[0], void 0];
  if (remaining.length === 3 && remaining[1] === flag && remaining[2] !== "") return [remaining[0], remaining[2]];
  throw new UsageError();
}
function runApprovePlan2(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0];
  return runApprovePlan(process.cwd(), sessionId, digest);
}
function runCancelPlan2(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0];
  return runCancelPlan(process.cwd(), sessionId, digest);
}
function runAmendPlan2(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0];
  return runAmendPlan(process.cwd(), sessionId, sliceId, readStdin());
}
function runChildPlan2(sessionId, remaining) {
  const [digest, from] = digestWithOptional(remaining, "--from");
  return runChildPlan(process.cwd(), sessionId, digest, readStdin(), from);
}
function readStdin() {
  return readFileSync4(0, "utf8");
}
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}

// core/src/bin/oso-state.ts
process.exit(main(process.argv.slice(2)));
