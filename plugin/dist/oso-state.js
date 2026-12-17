// core/src/state/cli.ts
import { mkdirSync as mkdirSync5, readFileSync as readFileSync4 } from "node:fs";
import path15 from "node:path";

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
function pairsRewriteGreen(pairs) {
  const keys = pairs.map((pair) => splitPair(pair)[0]);
  return keys.includes("verify_green") && !keys.includes("green_slice");
}
function logSet(sessionId, pairs) {
  logEvent({ event: `set:${pairs.join(" ")}`, session: sessionId });
}
function clearStateFile(stateFile) {
  rmSync(stateFile, { force: true });
}
function removeStateKeys(stateFile, content, keys) {
  const kept = parseStateLines(content).filter((line) => !keys.includes(line.key));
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

// core/src/verdict/launch.ts
import path4 from "node:path";

// core/src/verdict/grammar.ts
var RECORDED_VERDICTS = ["pass", "fail", "blocked", "none"];
var VERDICT_SHAPES = ["valid", "malformed"];
var ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
var SLICE_ID = new RegExp(`^${ID_SHAPE}$`);
function isSliceId(value) {
  return SLICE_ID.test(value);
}
var TOKEN_LINE = new RegExp(`^\\s*token\\s*:\\s*(${ID_SHAPE})\\s*$`, "i");

// core/src/verdict/record.ts
import { appendFileSync as appendFileSync2, mkdirSync as mkdirSync2 } from "node:fs";
import path2 from "node:path";
var VERIFIER_ROLE = "verifier";
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var VERIFY_GREEN_UNRECEIPTED = "verify-green-unreceipted";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var RISK_HIGH = "risk-high";
var BATCH_BLOCKED = "batch-blocked";
var MARKER_KINDS = ["arm", RISK_HIGH, BATCH_BLOCKED, ...SLICE_MARKS];
var RECHECK_PASS = "recheck-pass";
var VERIFY_RECHECK_PASS = "verify-recheck-pass";
function verdictsFileFor(stateFile) {
  return path2.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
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
function newlyArmedSliceOf(preWriteSlice, written) {
  const slice = written.get("active_slice");
  if (slice === void 0 || slice === "none" || slice === preWriteSlice) return void 0;
  return written.get("verify_green") === "false" ? slice : void 0;
}
function readVerdicts(verdictsFile) {
  const lines = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "");
  const entries = lines.flatMap((line) => {
    const entry = logEntryOf(line);
    return entry === void 0 ? [] : [entry];
  });
  return { entries, skippedLines: lines.length - entries.length };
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
      mkdirSync2(path2.dirname(jsonlFile), { recursive: true });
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

// core/src/verdict/wave.ts
import path3 from "node:path";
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
function waveWidthRefusal(width, knobs) {
  if (width <= knobs.concurrency_cap) return void 0;
  const cap = knobs.concurrency_cap;
  return `a wave of ${width} slices is wider than the concurrency cap of ${cap} the model profile sets as ${knobRecord("concurrency_cap")}`;
}
var GATE_VERDICTS = ["pass", "fail"];
function waveGatePassed(log, wave) {
  const newest = log.gates.filter((gate) => gate.wave === wave.wave && gate.time >= wave.time).at(-1);
  return newest?.verdict === "pass";
}
function verifyDepthOf(wave) {
  return (wave.knobs ?? DEFAULT_KNOBS).verify_depth;
}
var BATCH_MAX_SLICES = 3;
function isBatchSize(sliceCount) {
  return sliceCount >= 2;
}
function appendWave(wavesFile, wave) {
  return appendJsonLine(wavesFile, wave.session, () => ({ kind: "wave", generated: [], knobs: null, narrowed: null, ...wave, time: isoTimestamp() }));
}
function appendPlannedFilesWidening(wavesFile, widening) {
  return appendJsonLine(wavesFile, widening.session, () => ({ kind: "files", ...widening, time: isoTimestamp() }));
}
function appendMemberPlacement(wavesFile, placement) {
  return appendJsonLine(wavesFile, placement.session, () => ({ kind: "place", ...placement, time: isoTimestamp() }));
}
function appendLaunchToken(wavesFile, token) {
  return appendJsonLine(wavesFile, token.session, () => ({ kind: "token", ...token, time: isoTimestamp() }));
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
function plannedFilesWideningRefusal(wave, slice, files, workspaces) {
  const member = wave.slices.find((candidate) => candidate.slice === slice);
  if (member === void 0) return `slice ${slice} is not in ${wave.wave}`;
  if (member.place !== "main") return `slice ${slice} is placed in a worktree, and only a main member's planned files are widened`;
  return placementRefusal(widenedWave(wave, slice, files).slices, wave.generated, workspaces);
}
function isOwnedBy(record, owner) {
  return owner.change === null ? record.change === null && record.session === owner.session : record.change === owner.change;
}
function waveStartedFor(log, wave, owner) {
  return log.waves.filter((record) => record.wave === wave && isOwnedBy(record, owner)).at(-1);
}
function newestWaveOwnedBy(log, owner) {
  return log.waves.filter((record) => isOwnedBy(record, owner)).at(-1);
}
function waveRestartRefusal(stored, requested, workspaces) {
  const refusal = restartMembersRefusal(stored, requested.members);
  if (refusal !== void 0) return refusal;
  const unrecorded = requested.generated.find((pathspec) => !stored.generated.includes(pathspec));
  if (unrecorded !== void 0) return `${stored.wave} is already started and its generated outputs do not include ${unrecorded}; a re-run changes only member placement and planned files`;
  if (requested.narrowed !== null && requested.narrowed !== stored.narrowed) {
    return `${stored.wave} is already started${stored.narrowed === null ? " with no narrowing cause" : ` narrowed as ${stored.narrowed}`}; the stored record wins`;
  }
  return placementRefusal(restartedMembersOf(stored, requested.members), stored.generated, workspaces);
}
function restartMembersRefusal(stored, requested) {
  const unlisted = stored.slices.find((member) => !requested.some((candidate) => candidate.slice === member.slice));
  if (unlisted !== void 0) return `${stored.wave} is already started with slice ${unlisted.slice}; a re-run lists the same slices`;
  const added = requested.find((candidate) => !stored.slices.some((member) => member.slice === candidate.slice));
  if (added !== void 0) return `${stored.wave} is already started without slice ${added.slice}; a re-run lists the same slices`;
  for (const candidate of requested) {
    const member = stored.slices.find((recorded) => recorded.slice === candidate.slice);
    const refusal = restartedMemberRefusal(stored.wave, member, candidate);
    if (refusal !== void 0) return refusal;
  }
  return void 0;
}
function restartedMemberRefusal(wave, member, candidate) {
  if (candidate.risk !== member.risk) return `slice ${member.slice} is recorded ${member.risk} risk in ${wave}, and a re-run keeps it`;
  if (member.place === "worktree" && candidate.place === "main") return `slice ${member.slice} is placed in a worktree in ${wave}, and a re-run moves a member only from main to a worktree`;
  if (candidate.place === "worktree") return void 0;
  const dropped = member.files.find((file) => !candidate.files.includes(file));
  return dropped === void 0 ? void 0 : `slice ${member.slice} plans ${dropped} in ${wave}, and a re-run only adds planned files`;
}
function restartedMembersOf(stored, requested) {
  return stored.slices.map((member) => {
    const candidate = requested.find((other) => other.slice === member.slice);
    return candidate.place === "worktree" ? { ...member, place: candidate.place } : withPlannedFiles(member, candidate.files);
  });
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
var INSTALL_LOCKFILES = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb"
];
var MANIFEST = "package.json";
function workspacesDeclaredIn(repositoryRoot) {
  const manifest = jsonObjectOf(readFileIfPresent(path3.join(repositoryRoot, MANIFEST)) ?? "");
  const declared = manifest?.["workspaces"];
  const patterns = Array.isArray(declared) ? declared : declared?.packages;
  return isTextList(patterns) ? patterns.map((pattern) => path3.posix.normalize(pattern).replace(/\/+$/, "")) : [];
}
function isInstallManifest(file, workspaces) {
  const base = path3.posix.basename(file);
  if (base !== MANIFEST && !INSTALL_LOCKFILES.includes(base)) return false;
  const directory = path3.posix.dirname(path3.posix.normalize(file));
  return directory === "." || workspaces.some((workspace) => wildcardPatternOf(workspace).test(directory));
}
function mainMemberFilesRefusal(members) {
  const bare = members.find((member) => member.place === "main" && member.files.length === 0);
  if (bare === void 0) return void 0;
  return `slice ${bare.slice} is placed main and plans no files; a main member names its planned files as ${bare.slice}=${bare.risk}@main:<file>,..., or goes to a worktree as ${bare.slice}=${bare.risk}@worktree`;
}
function placementRefusal(members, generated, workspaces) {
  const mainMembers = members.filter((member) => member.place === "main");
  for (const { slice, files } of mainMembers) {
    const manifest = files.find((file) => isInstallManifest(file, workspaces));
    if (manifest !== void 0) return `slice ${slice} is placed main and plans ${manifest}, which only a worktree member may touch`;
  }
  const sources = mainMembers.map(({ slice, files }) => ({ slice, files: files.filter((file) => !isGeneratedOutput(file, generated)) }));
  for (const [index, first] of sources.entries()) {
    for (const second of sources.slice(index + 1)) {
      const shared = first.files.find((file) => second.files.includes(file));
      if (shared !== void 0) return `slices ${first.slice} and ${second.slice} are both placed main and both plan ${shared}`;
    }
  }
  return void 0;
}
function isGeneratedOutput(file, generated) {
  return generated.some((pathspec) => file.startsWith(`${pathspec.replace(/\/+$/, "")}/`) || wildcardPatternOf(pathspec).test(file));
}
var WILDCARDS = { "*": ".*", "?": "." };
function wildcardPatternOf(pathspec) {
  const source = [...pathspec].map((character) => WILDCARDS[character] ?? character.replace(/[.+^${}()|[\]\\]/, "\\$&")).join("");
  return new RegExp(`^${source}$`);
}
function launchTokenRefusal(log, wave, token, slices) {
  if (slices.length === 0) return "a token lists at least one slice";
  if (log.tokens.some((registered) => registered.wave === wave.wave && registered.token === token)) {
    return `token ${token} is already registered`;
  }
  const repeated = slices.find((slice, index) => slices.indexOf(slice) !== index);
  if (repeated !== void 0) return `slice ${repeated} is listed twice`;
  const unknown = slices.find((slice) => !wave.slices.some((member) => member.slice === slice));
  if (unknown !== void 0) return `slice ${unknown} is not in ${wave.wave}`;
  if (slices.length === 1) return void 0;
  if (slices.length > BATCH_MAX_SLICES) return `a batch holds at most ${BATCH_MAX_SLICES} slices, not ${slices.length}`;
  const high = wave.slices.find((member) => member.risk === "high" && slices.includes(member.slice));
  return high === void 0 ? void 0 : `slice ${high.slice} is high risk and is verified solo`;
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

// core/src/verdict/launch.ts
var LAUNCH_RISKS = ["low", "high", "none"];
var LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"];
var LAUNCH_ROUTES = ["inline", "fresh", "continued", "piece"];
var DEFAULT_LAUNCH_ROUTE = "fresh";
var APPLIER_OUTCOMES = ["done", "blocked", "empty"];
function launchesFileFor(stateFile) {
  return path4.join(runsDirectoryOf(stateFile), "launches.jsonl");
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
  const buildAndFixLaunches = launchesSinceArming(log, newestArmTimeOf(entries, slice), slice).filter(({ route }) => route !== "piece");
  const fixLaunches = buildAndFixLaunches.length - BUILD_LAUNCHES;
  if (fixLaunches < FIX_LAUNCH_CAP) return void 0;
  return `slice ${slice} already has ${FIX_LAUNCH_CAP} fix launches \u2014 a further fix launch needs the slice escalated: record oso-state mark escalated ${slice} only when the operator grants more rounds, and under AUTO park the run`;
}
function hasBlockedStreak(log, armedAt, slice) {
  const pieceChildren = new Set(
    log.flatMap((entry) => entry.kind === "launch" && entry.slice === slice && entry.route === "piece" && entry.child !== null ? [entry.child] : [])
  );
  const reports = log.filter(
    (entry) => entry.kind === "applier-done" && entry.slice === slice && !pieceChildren.has(entry.child) && (armedAt === null || Date.parse(entry.time) >= Date.parse(armedAt))
  );
  const newest = reports.slice(-BLOCKED_STREAK_TO_ESCALATE);
  return newest.length === BLOCKED_STREAK_TO_ESCALATE && newest.every((report2) => report2.outcome === "blocked");
}
function launchesOfWave(log, wave) {
  const members = wave.slices.map(({ slice }) => slice);
  return log.filter((entry) => entry.kind === "launch" && members.includes(entry.slice) && Date.parse(entry.time) >= Date.parse(wave.time));
}
function pieceLaunchRefusal(entries, slice, sinceTime) {
  const judged = entries.some(
    (entry) => entry.slice === slice && (isVerifierRecord(entry) || isRecheckPass(entry) || isVerifyRecheckPass(entry)) && Date.parse(entry.time) >= sinceTime
  );
  if (!judged) return void 0;
  return `slice ${slice} already has a verdict since its wave start, and after a verdict a launch is a fix \u2014 launch it fresh or continued, never as a piece`;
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
function overlapCandidates(log, sinceTime) {
  const inline = log.filter((entry) => entry.kind === "launch" && entry.route === "inline" && Date.parse(entry.time) >= sinceTime);
  return [...openLaunches(log, sinceTime), ...inline];
}
function launchClosedBy(open, read) {
  const readable = open.filter(
    (launch) => launch.slice === read.slice && (launch.change === null || read.change === null || launch.change === read.change)
  );
  const ownChild = readable.filter((launch) => launch.child === read.child).at(-1);
  return ownChild ?? readable.filter((launch) => launch.child === null).at(-1);
}
function fileOverlapWarnings(open, wave, files) {
  const members = wave.slices.map(({ slice }) => slice);
  return open.filter((launch) => members.includes(launch.slice)).flatMap(
    (launch) => files.filter((file) => launch.files.includes(file)).map((file) => `${file} is also named by the open ${launch.route} launch of ${launch.slice}${launch.child === null ? "" : ` (${launch.child})`}`)
  );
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
function knobsOf(wordOf, refused) {
  const valueOf = (knob) => {
    const word = wordOf(knob);
    if (word === void 0) return DEFAULT_KNOBS[knob];
    const vocabulary = KNOB_VOCABULARIES[knob];
    const value = vocabulary.find((candidate) => String(candidate) === word);
    if (value === void 0) throw refused(knob, word, `names no value \u2014 the values are ${vocabulary.join(", ")}`);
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

// core/src/scan/changed-lines.ts
import { spawnSync } from "node:child_process";
import { lstatSync as lstatSync2, readFileSync as readFileSync2, realpathSync as realpathSync2 } from "node:fs";
import path5 from "node:path";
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
  const target = path5.resolve(repositoryRoot, file);
  const relative = path5.relative(repositoryRoot, target);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path5.sep}`) || path5.isAbsolute(relative)) {
    throw new Error(`path escapes repository root: ${file}`);
  }
  const segments = relative.split(path5.sep);
  let current = repositoryRoot;
  for (const [index, segment] of segments.entries()) {
    current = path5.join(current, segment);
    const stats = lstatSync2(current);
    if (stats.isSymbolicLink()) throw new Error(`path uses a symbolic link: ${path5.relative(repositoryRoot, current)}`);
    if (index < segments.length - 1 && !stats.isDirectory()) {
      throw new Error(`path ancestor is not a directory: ${path5.relative(repositoryRoot, current)}`);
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
import path6 from "node:path";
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
  return LANGUAGE_BY_EXTENSION[path6.posix.extname(file)];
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

// core/src/verdict/command.ts
import { spawnSync as spawnSync2 } from "node:child_process";
function commandFailureOf(command, directory, output) {
  const run = spawnSync2(command, { cwd: directory, shell: true, stdio: output === "stderr" ? ["ignore", 2, 2] : "ignore" });
  if (run.error !== void 0) return `${command} could not run: ${run.error.message}`;
  if (run.status === 0) return void 0;
  return run.status === null ? `${command} was killed by ${run.signal}` : `${command} exited ${run.status}`;
}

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
function gitOutputIn(directory, argv) {
  const read = gitReadIn(directory, argv);
  return read.kind === "value" ? read.value : null;
}
function changedPathsIn(directory, pathspecs) {
  const argv = ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...pathspecs];
  const run = gitIn(directory, argv);
  if (!run.succeeded) return { failure: `git ${argv.join(" ")} failed in ${directory}: ${run.message}` };
  return statusEntriesOf(run.stdout).map(({ path: path16, index, worktree }) => ({ path: path16, untracked: index === "?" && worktree === "?" }));
}
function statusEntriesOf(porcelainZ) {
  return porcelainZ.split("\0").filter((entry) => entry !== "").map((entry) => ({ path: entry.slice(3), index: entry[0] ?? " ", worktree: entry[1] ?? " " }));
}

// core/src/verdict/worktrees.ts
import path7 from "node:path";
function worktreeListingIn(cwd, repositoryOptions = []) {
  const listing = gitIn(cwd, [...repositoryOptions, "worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: `git worktree list failed in ${cwd}: ${listing.message}` };
  return { worktrees: listedWorktreesOf(listing.stdout) };
}
function checkoutRootOf(cwd) {
  return gitOutputIn(cwd, ["rev-parse", "--show-toplevel"]);
}
function checkoutStateOf(cwd) {
  const toplevel = checkoutRootOf(cwd);
  if (toplevel === null) return { start: null, branch: null, checkout: null };
  return {
    checkout: toplevel,
    start: gitOutputIn(toplevel, ["rev-parse", "HEAD"]),
    branch: gitOutputIn(toplevel, ["symbolic-ref", "--short", "-q", "HEAD"])
  };
}
var LOCAL_BRANCH_PREFIX = "refs/heads/";
function runCheckoutOf(worktrees, run) {
  if (run?.checkout !== void 0 && run.checkout !== null) {
    const recorded = path7.resolve(run.checkout);
    return worktrees.find((worktree) => path7.resolve(worktree.path) === recorded);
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

// core/src/verdict/integration-plan.ts
function integrationPlanOf(target, record) {
  const recorded = recordedStartOf(target, record);
  if ("refusal" in recorded) return recorded;
  const checkout = mainCheckoutOf(target.cwd, recorded);
  if ("refusal" in checkout) return checkout;
  const { main: main2, worktrees } = checkout;
  const { start, members } = recorded;
  const uncommitted = uncommittedMainMemberRefusalOf(main2, recorded);
  if (uncommitted !== void 0) return uncommitted;
  const staleGenerated = staleGeneratedIn(main2, target.regeneration);
  if ("refusal" in staleGenerated) return staleGenerated;
  const pending = [];
  const alreadyIn = [];
  for (const member of members) {
    const placement = memberPlacementOf(main2, start, member, worktrees);
    if ("refusal" in placement) return placement;
    (placement.alreadyIn ? alreadyIn : pending).push(member);
  }
  const foreign = foreignBranchRefusalOf(main2, target, members);
  if (foreign !== void 0) return foreign;
  const standing = members.flatMap(
    ({ slice, branch }) => worktreesHolding(worktrees, branch).map((worktree) => ({ slice, path: worktree.path }))
  );
  return { main: main2, start, members, pending, alreadyIn, standing, staleGenerated };
}
function recordedStartOf({ change, wave, regeneration }, record) {
  if (record === void 0) return { refusal: `no ${wave} was started` };
  if (record.change !== null && record.change !== change) {
    return { refusal: `${wave} was started for change ${record.change}, not ${change}` };
  }
  if (record.start === null || record.branch === null) return { refusal: `${wave} records no start commit or branch` };
  const mismatch = generatedMismatchRefusalOf(record, regeneration);
  if (mismatch !== void 0) return mismatch;
  const members = record.slices.filter(({ place }) => place === "worktree").map(({ slice }) => ({ slice, branch: memberBranchLabel(change, slice) }));
  const mainMembers = record.slices.filter(({ place }) => place === "main");
  return { start: record.start, branch: record.branch, run: record, members, mainMembers, generated: record.generated };
}
function generatedMismatchRefusalOf({ wave, generated }, regeneration) {
  if (regeneration === null) return void 0;
  const given = new Set(regeneration.generated);
  const recorded = new Set(generated);
  if (given.size === recorded.size && [...given].every((pathspec) => recorded.has(pathspec))) return void 0;
  return { refusal: `--generated ${[...given].join(" ")} differs from the generated outputs ${wave} records: ${[...recorded].join(" ") || "none"}` };
}
function mainCheckoutOf(cwd, { start, branch, run }) {
  const listing = worktreeListingIn(cwd);
  if ("failure" in listing) return { refusal: listing.failure };
  const main2 = runCheckoutOf(listing.worktrees, run)?.path;
  if (main2 === void 0) return { refusal: `git lists no worktree in ${cwd}` };
  const toplevel = gitReadIn(cwd, ["rev-parse", "--show-toplevel"]);
  if (toplevel.kind === "failed") return gitFailureRefusal("rev-parse --show-toplevel", cwd, toplevel.message);
  if (toplevel.kind === "absent" || toplevel.value !== main2) return { refusal: `${cwd} is not the main checkout ${main2}` };
  const head = gitReadIn(main2, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (head.kind === "failed") return gitFailureRefusal("symbolic-ref HEAD", main2, head.message);
  if (head.kind === "absent") return { refusal: "the main checkout's HEAD is detached" };
  if (head.value !== branch) return { refusal: `the main checkout is on ${head.value}, not ${branch}` };
  const descends = isAncestor(main2, start, "HEAD");
  if (typeof descends !== "boolean") return descends;
  if (!descends) return { refusal: `the main checkout's HEAD does not descend from the wave start ${start}` };
  const merging = gitReadIn(main2, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  if (merging.kind === "failed") return gitFailureRefusal("rev-parse --verify MERGE_HEAD", main2, merging.message);
  if (merging.kind === "value") return { refusal: "a merge is in progress in the main checkout" };
  return { main: main2, worktrees: listing.worktrees };
}
function uncommittedMainMemberRefusalOf(main2, { start, mainMembers, generated }) {
  for (const { slice, files } of mainMembers) {
    const blocked = (why) => ({ refusal: `blocked: main member ${slice} not committed: ${why}` });
    const sources = files.filter((file) => !isGeneratedOutput(file, generated)).map((file) => `:(literal)${file}`);
    if (sources.length === 0) return blocked("it records no planned source file");
    const pending = changedPathsIn(main2, sources);
    if ("failure" in pending) return { refusal: pending.failure };
    if (pending.length > 0) return blocked(`its planned files hold uncommitted changes: ${pending.map(({ path: path16 }) => path16).join(", ")}`);
    const landed = gitIn(main2, ["log", "-1", "--format=%H", `${start}..HEAD`, "--", ...sources]);
    if (!landed.succeeded) return gitFailureRefusal(`log ${start}..HEAD`, main2, landed.message);
    if (landed.stdout.trim() === "") return blocked(`no commit since the wave start ${start} touches its planned files`);
  }
  return void 0;
}
function staleGeneratedIn(main2, regeneration) {
  const changed = changedPathsIn(main2, []);
  if ("failure" in changed) return { refusal: changed.failure };
  const generated = regeneration?.generated ?? [];
  if (changed.every(({ path: path16 }) => isGeneratedOutput(path16, generated))) return changed;
  return { refusal: "the main checkout has uncommitted changes" };
}
function memberPlacementOf(main2, start, { slice, branch }, worktrees) {
  const read = gitReadIn(main2, ["rev-parse", "-q", "--verify", `refs/heads/${branch}`]);
  if (read.kind === "failed") return gitFailureRefusal(`rev-parse --verify refs/heads/${branch}`, main2, read.message);
  if (read.kind === "absent") return { refusal: `slice ${slice} has no branch ${branch}` };
  const tip = read.value;
  const descends = isAncestor(main2, start, tip);
  if (typeof descends !== "boolean") return descends;
  if (!descends) return { refusal: `${branch} does not descend from the wave start ${start}` };
  if (tip === start) return { refusal: `${branch} holds no commit past the wave start` };
  const merged = isAncestor(main2, tip, "HEAD");
  if (typeof merged !== "boolean") return merged;
  if (merged) return { alreadyIn: true };
  const holding = worktreesHolding(worktrees, branch);
  const [worktree] = holding;
  if (holding.length !== 1 || worktree === void 0) {
    return { refusal: `${holding.length} worktrees hold ${branch}, and exactly one must` };
  }
  return uncommittedRefusalOf(worktree.path, `the worktree of slice ${slice}`) ?? { alreadyIn: false };
}
function foreignBranchRefusalOf(main2, { change, wave }, members) {
  const prefix = `refs/heads/oso/${change}/`;
  const listed = gitIn(main2, ["for-each-ref", "--format=%(refname)", prefix]);
  if (!listed.succeeded) return gitFailureRefusal("for-each-ref", main2, listed.message);
  const candidates = listed.stdout.split("\n").filter((ref) => ref.startsWith(prefix) && !ref.slice(prefix.length).includes("/")).map((ref) => ref.slice("refs/heads/".length)).filter((branch) => !members.some((member) => member.branch === branch));
  for (const branch of candidates) {
    const merged = isAncestor(main2, branch, "HEAD");
    if (typeof merged !== "boolean") return merged;
    if (!merged) return { refusal: `${branch} is not merged and is not a slice of ${wave}` };
  }
  return void 0;
}
function gitFailureRefusal(command, directory, message) {
  return { refusal: `git ${command} failed in ${directory}: ${message}` };
}
function worktreesHolding(worktrees, branch) {
  return worktrees.filter((worktree) => worktree.branch === `refs/heads/${branch}`);
}
function uncommittedRefusalOf(directory, owner) {
  const status = gitIn(directory, ["status", "--porcelain"]);
  if (!status.succeeded) return gitFailureRefusal("status --porcelain", directory, status.message);
  return status.stdout === "" ? void 0 : { refusal: `${owner} has uncommitted changes` };
}
function isAncestor(main2, ancestor, descendant) {
  const run = gitIn(main2, ["merge-base", "--is-ancestor", ancestor, descendant]);
  if (run.succeeded) return true;
  if (run.message === "") return false;
  return gitFailureRefusal(`merge-base --is-ancestor ${ancestor} ${descendant}`, main2, run.message);
}

// core/src/verdict/integrate.ts
function integrateWave(request) {
  const record = newestWaveNamed(readWaveLog(request.wavesFile), request.wave);
  const plan = integrationPlanOf(request, record);
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const discard = staleGeneratedDiscardOf(plan.main, plan.staleGenerated);
  if (discard !== void 0) return gitFailureOf("discard", [], discard);
  const landing = landPendingMembers(plan, request.regeneration);
  if (landing.kind !== "landed") return landing;
  const { merged } = landing;
  if (request.regeneration !== null) {
    const { regeneration } = request;
    const failure = failingOnGitRead("regenerate", merged, () => regenerationFailureOf(plan.main, request.wave, regeneration, merged));
    if (failure !== void 0) return failure;
  }
  const nextWaveStart = failingOnGitRead("next_wave_start", merged, () => headOf(plan.main));
  if (typeof nextWaveStart !== "string") return nextWaveStart;
  const discarded = plan.staleGenerated.map(({ path: path16 }) => path16);
  return { kind: "done", merged, alreadyIn: plan.alreadyIn, discarded, nextWaveStart, teardown: teardownOf(plan) };
}
function integrationReportOf(report2) {
  return [`status: ${report2.kind}`, ...reportBodyOf(report2)].map((line) => `${line}
`).join("");
}
function reportBodyOf(report2) {
  const merged = report2.merged.map(({ slice, branch, commit }) => `merged: ${slice} ${branch} ${commit}`);
  if (report2.kind === "failed") return [`at: ${report2.at}`, ...merged, ...causeLinesOf(report2.cause)];
  if (report2.kind === "conflict") {
    return [
      `at: ${report2.at.slice} ${report2.at.branch}`,
      ...merged,
      ...report2.files.map((file) => `files: ${file}`),
      ...report2.slices.map((slice) => `slices: ${slice}`)
    ];
  }
  return [
    ...merged,
    ...report2.alreadyIn.map(({ slice, branch }) => `already_in: ${slice} ${branch}`),
    ...report2.discarded.map((path16) => `discarded: ${path16}`),
    `next_wave_start: ${report2.nextWaveStart}`,
    ...report2.teardown.map(teardownLineOf)
  ];
}
function causeLinesOf(cause) {
  if (cause.source === "git") return cause.message.split("\n").map((line) => `git: ${line}`);
  return cause.reasons.map((reason) => `reason: ${reason}`);
}
function teardownLineOf(teardown) {
  const line = `${teardown.kind}: ${teardown.slice} ${teardown.target}`;
  return teardown.kind === "left_standing" ? `${line} ${teardown.why}` : line;
}
function staleGeneratedDiscardOf(main2, stale) {
  const tracked = stale.filter(({ untracked: untracked2 }) => !untracked2).map(({ path: path16 }) => path16);
  const untracked = stale.filter(({ untracked: untracked2 }) => untracked2).map(({ path: path16 }) => path16);
  const steps = [
    ...tracked.length > 0 ? [["--literal-pathspecs", "restore", "--source=HEAD", "--staged", "--worktree", "--", ...tracked]] : [],
    ...untracked.length > 0 ? [["--literal-pathspecs", "clean", "-fq", "--", ...untracked]] : []
  ];
  for (const step of steps) {
    const run = gitIn(main2, step);
    if (!run.succeeded) return run;
  }
  return void 0;
}
function landPendingMembers(plan, regeneration) {
  const merged = [];
  for (const member of plan.pending) {
    const landed = failingOnGitRead(`${member.slice} ${member.branch}`, merged, () => landMember(plan, member, regeneration, merged));
    if ("kind" in landed) return landed;
    merged.push(landed);
  }
  return { kind: "landed", merged };
}
function landMember(plan, member, regeneration, merged) {
  const merge = gitIn(plan.main, ["merge", "--no-edit", member.branch]);
  const unmerged = unmergedPathsIn(plan.main, []);
  const at = `${member.slice} ${member.branch}`;
  if (unmerged.length > 0) {
    const concluded = regeneration === null ? void 0 : generatedConclusionOf(plan.main, unmerged, regeneration.generated);
    if (concluded === void 0) return conflictOf(plan, member, merged, unmerged);
    if (!concluded.succeeded) return gitFailureOf(at, merged, concluded);
  } else if (!merge.succeeded) {
    return gitFailureOf(at, merged, merge);
  }
  return { ...member, commit: headOf(plan.main) };
}
function failingOnGitRead(at, merged, step) {
  try {
    return step();
  } catch (error) {
    if (error instanceof GitReadFailure) return { kind: "failed", at, merged, cause: { source: "git", message: error.message } };
    throw error;
  }
}
function gitFailureOf(at, merged, run) {
  return { kind: "failed", at, merged, cause: { source: "git", message: run.message } };
}
function generatedConclusionOf(main2, unmerged, generated) {
  if (unmergedPathsIn(main2, generated).length !== unmerged.length) return void 0;
  const steps = [
    ["--literal-pathspecs", "checkout", "--ours", "--", ...unmerged],
    ["--literal-pathspecs", "add", "--", ...unmerged],
    ["commit", "--no-edit"]
  ];
  for (const step of steps) {
    const run = gitIn(main2, step);
    if (!run.succeeded) return run;
  }
  return { succeeded: true, stdout: "", message: "" };
}
function conflictOf(plan, at, merged, files) {
  const touchesAConflict = ({ branch }) => pathsOf(gitStdoutIn(plan.main, ["diff", "--name-only", "-z", `${plan.start}...${branch}`])).some((path16) => files.includes(path16));
  const slices = plan.members.filter(touchesAConflict).map(({ slice }) => slice);
  return { kind: "conflict", at, merged, files, slices };
}
function regenerationFailureOf(main2, wave, { generated, regenerate, check }, merged) {
  const failed = (at, reasons) => ({ kind: "failed", at, merged, cause: { source: "reason", reasons } });
  const regenerateFailure = commandFailureOf(regenerate, main2, "stderr");
  if (regenerateFailure !== void 0) return failed("regenerate", [regenerateFailure]);
  const declared = changedPathsReadIn(main2, generated);
  const outside = changedPathsReadIn(main2, []).filter((path16) => !declared.includes(path16));
  if (outside.length > 0) return failed("regenerate", outside.map((path16) => `${path16} changed outside the declared generated files`));
  if (declared.length > 0) {
    const committed = commitRegenerated(main2, declared, wave);
    if (!committed.succeeded) return gitFailureOf("regenerate", merged, committed);
  }
  const checkFailure = commandFailureOf(check, main2, "stderr");
  return checkFailure === void 0 ? void 0 : failed("check", [checkFailure]);
}
function commitRegenerated(main2, paths, wave) {
  const added = gitIn(main2, ["--literal-pathspecs", "add", "-A", "--", ...paths]);
  if (!added.succeeded) return added;
  return gitIn(main2, ["commit", "-q", "-m", `chore(build): regenerate generated outputs after ${wave}`]);
}
function teardownOf({ main: main2, members, standing }) {
  const removals = standing.map(({ slice, path: path16 }) => teardownOutcomeOf(slice, path16, gitIn(main2, ["worktree", "remove", path16])));
  const deletions = members.map(({ slice, branch }) => teardownOutcomeOf(slice, branch, gitIn(main2, ["branch", "-d", branch])));
  return [...removals, ...deletions];
}
function teardownOutcomeOf(slice, target, run) {
  if (run.succeeded) return { kind: "torn_down", slice, target };
  return { kind: "left_standing", slice, target, why: run.message.split("\n")[0] ?? "" };
}
function unmergedPathsIn(main2, pathspecs) {
  return pathsOf(gitStdoutIn(main2, ["diff", "--name-only", "-z", "--diff-filter=U", "--", ...pathspecs]));
}
function changedPathsReadIn(main2, pathspecs) {
  const changed = changedPathsIn(main2, pathspecs);
  if ("failure" in changed) throw new GitReadFailure(changed.failure);
  return changed.map(({ path: path16 }) => path16);
}
function pathsOf(nulSeparated) {
  return nulSeparated.split("\0").filter((path16) => path16 !== "");
}
function headOf(main2) {
  return gitStdoutIn(main2, ["rev-parse", "HEAD"]).trim();
}
function gitStdoutIn(main2, argv) {
  const run = gitIn(main2, argv);
  if (!run.succeeded) throw new GitReadFailure(`git ${argv.join(" ")} failed in ${main2}: ${run.message}`);
  return run.stdout;
}
var GitReadFailure = class extends Error {
};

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
function greenReceiptOf(files, preWrite, written) {
  const preWriteSlice = preWrite.slice;
  if (written.get("verify_green") !== "true" || preWriteSlice === "none") return { kind: "unguarded" };
  const named = written.get("green_slice");
  if (named !== void 0 && namesAWindowOf(preWriteSlice, written)) {
    if (preWrite.openWindow !== void 0 && preWrite.openWindow !== named) {
      return { kind: "refused", reason: `the green window of slice ${preWrite.openWindow} is open; close it with verify_green=false before opening slice ${named}'s` };
    }
    return memberGreenReceipt(files, preWriteSlice, named);
  }
  if (keepsTheWaveArmed(preWriteSlice, written)) return { kind: "unreceipted", slice: preWriteSlice };
  const closing = waveClosingReceipt(files, preWriteSlice);
  if (closing !== void 0) return closing;
  const arming = newestArmingOf(readVerdicts(files.verdictsFile).entries, preWriteSlice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === void 0) return { kind: "unreceipted", slice: preWriteSlice };
  if (greensTheSlice(arming, newest)) return { kind: "receipted" };
  return { kind: "refused", reason: refusalReason(preWriteSlice, newest) };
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
function waveClosingReceipt(files, wave) {
  if (!wave.startsWith(WAVE_SLICE_PREFIX)) return void 0;
  const log = readWaveLog(files.wavesFile);
  const started = newestWaveNamed(log, wave);
  if (started === void 0) return void 0;
  if (!waveGatePassed(log, started)) {
    return { kind: "refused", reason: `${wave} has no gate pass; record it with oso-state gate ${wave} pass none before the wave closes` };
  }
  if (verifyDepthOf(started) === "slice") return void 0;
  const integration = readVerdicts(files.verdictsFile).entries.filter((entry) => isVerifierRecord(entry) && entry.slice === wave && entry.time >= started.time).at(-1);
  if (integration?.verdict === "pass" && integration.verdict_shape === "valid") return { kind: "receipted" };
  return { kind: "refused", reason: `${wave} has no captured integration verifier pass since it started; its integration verifier must pass before the wave closes` };
}
function greensTheSlice(arming, newest) {
  if (newest.verdict_shape !== "valid") return false;
  if (newest.verdict === "pass") return true;
  return newest.verdict === "fail" && entriesAfter(arming, newest).some((entry) => isRecheckPass(entry) && entry.verdict_attempt === newest.attempt);
}
function entriesAfter(arming, record) {
  return arming.slice(arming.indexOf(record) + 1);
}
function namesAWindowOf(preWriteSlice, written) {
  const slice = written.get("active_slice") ?? preWriteSlice;
  return preWriteSlice.startsWith(WAVE_SLICE_PREFIX) && slice === preWriteSlice;
}
function keepsTheWaveArmed(preWriteSlice, written) {
  return preWriteSlice.startsWith(WAVE_SLICE_PREFIX) && written.get("active_slice") === preWriteSlice;
}
function refusalReason(slice, record) {
  const verdict = record.verdict_shape === "malformed" ? "malformed" : record.verdict;
  return `the newest verifier record of slice ${slice} is ${verdict}: ${JSON.stringify(record)}`;
}

// core/src/verdict/green-receipt.ts
import { spawnSync as spawnSync4 } from "node:child_process";
import { copyFileSync, existsSync as existsSync2, mkdtempSync, rmSync as rmSync3, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path9 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync, mkdirSync as mkdirSync3, readFileSync as readFileSync3, renameSync as renameSync2, rmSync as rmSync2 } from "node:fs";
import path8 from "node:path";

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
  const root = path8.join(stateRootDirectory(), "plans");
  const dir = path8.join(root, repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path8.join(dir, `presented-${digest}.md`),
    approvedFile: path8.join(dir, `approved-${digest}.md`),
    currentFile: path8.join(dir, "current.md")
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
    if (existsSync(paths.currentFile) && !isPrivateRegularFile(paths.currentFile)) {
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
    const amended = `${readFileSync3(paths.currentFile, "utf8")}

## ${shape.heading} \u2014 ${sliceId}

- Added-at: ${isoTimestamp()}
- Requested-by: operator
- Classification: ${shape.classification}

${document}
`;
    writeFileAtomically(paths.dir, paths.currentFile, amended, ".amended.");
    writeStatePairs(stateFile, [`plan_revision=${nextRevision}`, "verify_green=false"], sessionId);
    logEvent({ event: "plan-amended", session: sessionId, command: sliceId });
    return 0;
  });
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
var LAUNCH_FAILED_EXIT = 127;
var FAILING_CHECK = /failing-check:/iu;
var VERIFY_EXCEPTION = "Verify-exception:";
var WORD = /[\p{L}\p{N}]/u;
var COMMAND_SEPARATORS = /^[\s;,]*$/u;
function receiptsFileFor(stateFile) {
  return path9.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
var OSO_PRE_COMMIT = /precommit\.js|git-hooks\/pre-commit/u;
function preCommitHookRefusal(cwd) {
  const hook = gitOutput2(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-commit"]);
  const text = hook === void 0 ? void 0 : readFileIfPresent(hook, "skip");
  if (hook !== void 0 && text !== void 0 && OSO_PRE_COMMIT.test(text) && isExecutableHook(hook)) return void 0;
  return "oso's git pre-commit hook does not run in this repository, so a thin commit could record files its receipt never covered; wire it with `git config core.hooksPath <oso plugin>/git-hooks`, or call that pre-commit from the hook you already have, or run this change with /plan's execution";
}
function isExecutableHook(hook) {
  return process.platform === "win32" || (statSync2(hook).mode & 73) !== 0;
}
function receiptGovernsSlice(cwd, slice) {
  if (slice === void 0) return true;
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved" || sha256Hex(held.document) !== held.digest) return true;
  return approvedSliceText(held.document, slice) !== void 0;
}
function workingTreeOf(cwd) {
  const indexPath = gitOutput2(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === void 0) return void 0;
  const scratch = mkdtempSync(path9.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path9.join(scratch, "index");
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
function committedTreeOf(cwd) {
  return gitOutput2(cwd, ["rev-parse", "HEAD^{tree}"]);
}
function gitOutput2(cwd, argv, env = process.env) {
  const run = spawnSync4("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout.trim() : void 0;
}
function exitOf(command, cwd) {
  const bash = process.env["CLAUDE_CODE_GIT_BASH_PATH"] || "bash";
  const run = spawnSync4(bash, ["-o", "pipefail", "-c", command], { cwd, stdio: ["ignore", 2, 2] });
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
  const top = gitOutput2(cwd, ["rev-parse", "--show-toplevel"]);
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

// core/src/verdict/scope.ts
import path10 from "node:path";
var OUT_OF_PLAN = "out-of-plan";
function scopeFileFor(stateFile) {
  return path10.join(runsDirectoryOf(stateFile), "scope.jsonl");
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

// core/src/verdict/recheck.ts
function recheckSlice(request) {
  const { verdictsFile, session, change, slice } = request;
  const plan = recheckPlanOf(slice, verifierRecordsSinceArm(readVerdicts(verdictsFile).entries, slice).at(-1));
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const checkout = checkoutOf(request);
  if (typeof checkout !== "string") return { kind: "refused", reason: checkout.refusal };
  const failures = failuresOf(plan.commands, checkout);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = () => ({ kind: RECHECK_PASS, slice, session, change, verdict_attempt: plan.attempt, time: isoTimestamp() });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: plan.commands.length };
}
function verifyRecheckSlice(request) {
  const { verdictsFile, session, change, slice, risk, commands } = request;
  if (risk === "high") {
    return { kind: "refused", reason: `slice ${slice} is high risk and keeps its own verifier pass; a scripted verify recheck is for low-risk slices` };
  }
  const checkout = checkoutOf(request);
  if (typeof checkout !== "string") return { kind: "refused", reason: checkout.refusal };
  const failures = failuresOf(commands, checkout);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = () => ({
    kind: VERIFY_RECHECK_PASS,
    slice,
    session,
    change,
    commands: commands.map((command) => ({ command, exit: 0 })),
    time: isoTimestamp()
  });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the verify-recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: commands.length };
}
function failuresOf(commands, checkout) {
  return commands.flatMap((command) => commandFailureOf(command, checkout, "discarded") ?? []);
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
function checkoutOf({ cwd, slice, place, run }) {
  const listing = worktreeListingIn(cwd);
  if ("failure" in listing) return { refusal: listing.failure };
  const { worktrees } = listing;
  if (place === "main") return runCheckoutOf(worktrees, run)?.path ?? { refusal: `git lists no worktree in ${cwd}` };
  const holding = worktrees.filter((worktree) => holdsTheSliceBranch(worktree, slice));
  if (holding.length === 1) return holding[0].path;
  return { refusal: `${holding.length} worktrees of this repository hold a branch oso/<change>/${slice}, and exactly one must` };
}
function holdsTheSliceBranch({ branch }, slice) {
  const [refs, heads, oso, change, branchSlice, ...rest] = branch?.split("/") ?? [];
  return refs === "refs" && heads === "heads" && oso === "oso" && change !== void 0 && branchSlice === slice && rest.length === 0;
}

// core/src/verdict/usage.ts
import path11 from "node:path";
var USAGE_ROLES = ["orchestrator", "applier", "verifier", "explorer", "other"];
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path11.join(runsDirectoryOf(stateFile), "usage.jsonl");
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
import path12 from "node:path";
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
  return path12.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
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
  const reds = greensRead.kind === "read" ? greensRead.integrationReds : null;
  const armed = armedOutcomesOf(armMarkers, everyArming, reds ?? []);
  const batched = classMetrics(armed.filter((outcome) => outcome.batched));
  const solo = classMetrics(armed.filter((outcome) => !outcome.batched));
  const escapes = escapesOf(armed, greensRead);
  const launches = launchesRead.log.filter((entry) => entry.kind === "launch");
  const applierOutcomes = applierOutcomesOf(everyArming, armMarkers, launches);
  return {
    active_slice: activeSliceOf(log.entries, armedSlice),
    wave_slices: waveSlicesOf(log.entries, armMarkers, armedSlice),
    slices: roundsOfEachSlice.length,
    first_fail_slices: firstFailSlices,
    first_fail_rate_percent: roundsOfEachSlice.length === 0 ? null : oneDecimal(firstFailSlices * 100 / roundsOfEachSlice.length),
    rounds_per_slice: roundsSummary(roundsOfEachSlice.map((rounds) => rounds.length)),
    batched,
    solo,
    escapes,
    recommendation: recommendationOf(batched, solo, escapes),
    escalated_slices: everyArming.filter((arming) => arming.some((entry) => isMarkerOf("escalated", entry))).length,
    over_verified: overVerifiedOf(everyArming, armMarkers, launches),
    recheck_closed_slices: everyArming.filter((arming) => arming.some(isRecheckPass)).length,
    verdicts_by_model: verdictsByModel(verifierRecords),
    applier_models: applierRowsOf(applierOutcomes),
    launches_by_route: routeRowsOf(launches, applierOutcomes),
    usage: { ...usageTotalsOf(usageRecords), inline_share: inlineShareOf(launches) },
    pending_launches: pendingLaunchesOf(launchesRead),
    integration_verifier_tier: launchesRead.integrationVerifierTier,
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
function integrationRedsIn(eventsText) {
  return eventsText.split("\n").flatMap((line) => {
    const { session, event, ts } = jsonObjectOf(line) ?? {};
    const time = typeof ts === "string" ? Date.parse(ts) : Number.NaN;
    return event === INTEGRATION_RED && typeof session === "string" && !Number.isNaN(time) ? [{ session, time }] : [];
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
    ["integration verifier tier", [metrics.integration_verifier_tier ?? "no wave started"]],
    ["malformed reports", [String(metrics.malformed)]],
    ["skipped lines", [String(metrics.skipped_lines)]],
    ["unreceipted greens", [unreceiptedGreensText(metrics)]],
    ...waveSliceRows(metrics),
    ["batched slices", [classText(metrics.batched)]],
    ["solo slices", [classText(metrics.solo)]],
    ["escapes", [escapesText(metrics.escapes)]],
    ["recommendation", [metrics.recommendation]]
  ];
  const labelWidth = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows.flatMap(([label, values]) => values.map((value, index) => `${(index === 0 ? label : "").padEnd(labelWidth)}${value}`)).map((line) => `${line}
`).join("");
}
var INTEGRATION_RED = "integration-red";
var MAX_VERDICTS_PER_LAUNCH = 2;
var MIN_BATCHED_SLICES = 20;
var RARE_ESCAPE_PERCENT = 10;
function armedOutcomesOf(armMarkers, everyArming, reds) {
  const waveStarts = waveStartsOf(armMarkers);
  return everyArming.flatMap((arming, index) => {
    const rounds = arming.filter(isVerifierRecord);
    const first = rounds[0];
    if (first === void 0) return [];
    const marker = armMarkers[index];
    const wave = marker.wave === void 0 ? null : waveKey(marker.session, marker.wave);
    return [
      {
        batched: isBatchSize(first.batch ?? 1),
        rounds: rounds.length,
        firstVerdict: first.verdict,
        wave,
        inRedWave: wave !== null && reds.some((red) => waveOfRed(waveStarts, red) === wave)
      }
    ];
  });
}
var WAVE_KEY_SEPARATOR = "\0";
function waveKey(session, wave) {
  return `${session}${WAVE_KEY_SEPARATOR}${wave}`;
}
function waveStartsOf(armMarkers) {
  const starts = /* @__PURE__ */ new Map();
  for (const marker of armMarkers) {
    if (marker.wave === void 0) continue;
    const key = waveKey(marker.session, marker.wave);
    starts.set(key, Math.min(starts.get(key) ?? Number.POSITIVE_INFINITY, Date.parse(marker.time)));
  }
  return starts;
}
function waveOfRed(waveStarts, red) {
  const candidates = [...waveStarts].filter(
    ([key, start]) => key.startsWith(`${red.session}${WAVE_KEY_SEPARATOR}`) && start <= red.time
  );
  return candidates.sort(([, left], [, right]) => right - left)[0]?.[0];
}
function escapedFirstPass(outcome) {
  return outcome.inRedWave && outcome.firstVerdict === "pass";
}
function classMetrics(outcomes) {
  const firstFails = outcomes.filter((outcome) => outcome.firstVerdict === "fail").length;
  const inWave = outcomes.filter((outcome) => outcome.wave !== null);
  const escaped = inWave.filter(escapedFirstPass).length;
  return {
    slices: outcomes.length,
    first_fail_slices: firstFails,
    first_fail_rate_percent: outcomes.length === 0 ? null : oneDecimal(firstFails * 100 / outcomes.length),
    rounds_per_slice: roundsSummary(outcomes.map((outcome) => outcome.rounds)),
    wave_slices: inWave.length,
    escaped_slices: escaped,
    escape_rate_percent: inWave.length === 0 ? null : oneDecimal(escaped * 100 / inWave.length)
  };
}
function escapesOf(armed, greensRead) {
  if (greensRead.kind === "omitted") return { omitted: greensRead.reason };
  const escaped = armed.filter((outcome) => outcome.batched && escapedFirstPass(outcome));
  return { waves: new Set(escaped.map((outcome) => outcome.wave)).size, batched_slices: escaped.length };
}
function recommendationOf(batched, solo, escapes) {
  if (batched.slices < MIN_BATCHED_SLICES) {
    return `none \u2014 sample too small: ${batched.slices} of ${MIN_BATCHED_SLICES} batched slices needed`;
  }
  if ("omitted" in escapes) return "none \u2014 escapes cannot be counted without the events log";
  const batchedEscapes = batched.escape_rate_percent ?? 0;
  if (batchedEscapes > (solo.escape_rate_percent ?? 0)) {
    return batchedEscapes <= RARE_ESCAPE_PERCENT ? `lower batch to 2 \u2014 batched escapes are rare (${batchedEscapes.toFixed(1)} % <= ${RARE_ESCAPE_PERCENT} %) but above solo` : `revert \u2014 batched escape rate ${batchedEscapes.toFixed(1)} % is above ${RARE_ESCAPE_PERCENT} % and above solo`;
  }
  if ((batched.first_fail_rate_percent ?? 0) > (solo.first_fail_rate_percent ?? 0)) {
    return "lower batch to 2 \u2014 batched first-fail rate is above solo";
  }
  return "keep \u2014 batched first-fail and escape rates are not worse than solo";
}
function waveSlicesOf(entries, armMarkers, armedSlice) {
  const armedMarker = armMarkers.filter((marker) => marker.slice === armedSlice).at(-1);
  if (armedMarker?.wave === void 0) return [];
  const members = armMarkers.filter(
    (marker) => marker.session === armedMarker.session && marker.wave === armedMarker.wave
  );
  return members.flatMap((marker) => activeSliceOf(entries, marker.slice) ?? []);
}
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
function pendingLaunchesOf({ log, wave }) {
  const sinceTime = wave === null ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  return openLaunches(log, sinceTime).map(({ slice, route, child, model, time }) => ({ slice, route, child, model, time }));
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
function waveSliceRows({ wave_slices: members }) {
  return members.map((member) => ["wave slice", [activeSliceText({ active_slice: member })]]);
}
function classText(metrics) {
  if (metrics.slices === 0) return "none";
  const failRate = `${(metrics.first_fail_rate_percent ?? 0).toFixed(1)} % first-fail (${metrics.first_fail_slices} of ${metrics.slices})`;
  const rounds = metrics.rounds_per_slice;
  return `${failRate}, rounds max ${rounds?.max ?? 0}, median ${rounds?.median ?? 0}`;
}
function escapesText(escapes) {
  if ("omitted" in escapes) return `omitted: ${escapes.omitted}`;
  return `${escapes.waves} waves with an integration red held ${escapes.batched_slices} batched-passed slices (conformance-finding escapes are not recorded)`;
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
var GATE_STATE_KEYS = ["mode", "active_slice", "verify_green", "green_slice", "execution"];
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
import path14 from "node:path";

// core/src/state/in-flight-registry.ts
import { appendFileSync as appendFileSync3, closeSync, constants as constants2, mkdirSync as mkdirSync4, openSync, rmSync as rmSync4, writeSync } from "node:fs";
import path13 from "node:path";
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
  const entryFile = path13.join(registry, agentId);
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
    entry = openSync(path13.join(registry, agentId), APPEND_WITHOUT_CREATING);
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
  rmSync4(path13.join(registry, agentId), { recursive: true, force: true });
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
  withOwnerOnlyUmask(() => writeFileAtomically(path14.dirname(pidFile), pidFile, record, ".watch-"));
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
       oso-state --session <id> capture-plan <sha256>
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state --session <id> deny-pattern add <pattern>
       oso-state --session <id> watch
       oso-state --session <id> mark <diagnosed|escalated|empty-result> [slice]
       oso-state --session <id> wave start <wave> [--change <name>] [--narrowed <cause>] [--generated <pathspec> ...] <member> [<member> ...]
       oso-state --session <id> wave files <wave> <slice> <file> [<file> ...]
       oso-state --session <id> launch-token <wave> <token> <slice> [<slice> ...]
       oso-state --session <id> gate <wave> <pass|fail> <failing-check|none>
       oso-state --session <id> promote <slice> <reason>
       oso-state --session <id> recheck [slice] [--verify <command> ...]
       oso-state --session <id> verify
       oso-state --session <id> integrate <change> <wave> [--generated <pathspec> ... --regenerate <cmd> --check <cmd>]
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued|piece] [child] [--files <file> ...]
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
default) for a new child, continued for a child resumed by its id, which a
continued launch must name, and piece for any separable assignment inside a
slice, allowed only before the slice's first verdict since its wave start and
counted neither as a fix launch nor in the blocked streak. --files names the
files the launch writes; a file another open launch of the armed wave also
names is warned on stderr, never refused. applier-done records the outcome of a
child's report once it was read. Both record the session --session names, or
none without it. Any other argument list is refused with this usage. wave start
and applier-launch are also refused when they break the model profile's knobs.

strong-launch records the reason one main-thread launch under an armed flow
runs on an opus- or fable-class model, or as a fork when <model> is fork; the
next such launch of the session nothing else justifies uses it up. It is
refused for any other model.

report reads this repository's verdict records and prints the armed slice with
its rounds since its arming and since its newest diagnosis, the first-fail
rate, rounds per slice, escalated slices, verdicts by model, applier models by
risk band, launches and first-fail rate by route, the launches since the
newest wave start that no applier-done answers, malformed reports, unreceipted
greens and the slices a recheck-pass closed; --json prints the same fields as
one JSON object.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed; inside a started wave it
takes the id of one of the wave's slices instead.

wave start records a wave's slices with their risk, place and planned files,
and the HEAD and branch of the checkout it runs in as the wave start, and arms
each slice, so its rounds are counted per slice. A member is
<slice>=<low|high>@<main|worktree>[:<file>,...], and a member written without @
is a main member, which names its planned files. It is refused when two main
members plan the same file outside the --generated pathspecs, or a main member
plans a lockfile or the package.json of the repository root or of a declared
workspace; the wave records those pathspecs as its generated outputs. The wave
belongs to --change, or to the state's auto_change, and --narrowed
<conflict-twice|gate-red-twice|chain> records why the wave is narrower than the
graph. Started again for the same change and wave, it keeps the stored record,
its start and its verdicts, and only moves a member from main to a worktree or
adds planned files. wave files appends files to a
main member's planned files, refused when one collides with another main
member's planned files or is a lockfile or the package.json of the root or of
a workspace. launch-token registers the slices one verifier launch covers and is
refused for an id outside the wave, a batch of more than 3 slices or a batch
holding a high-risk slice.
gate records the verdict of a started wave's scripted integration gate with the
check that failed, or none when it passed, and logs a failing one as an
integration red.

promote records that a slice of the armed wave became high risk, with its
reason; the slice is then refused a verify recheck and needs its own verifier
pass.

recheck runs the recheck commands of the armed slice's newest fail verdict in
the main checkout, or in its worktree for a worktree member of a started wave,
and records a recheck-pass only when every one exits 0; it is refused when a
finding carries no recheck, and inside a started wave it takes the id of one of
the wave's slices. With --verify <command>, given once per command, it instead
runs those commands of a low-risk member of the started wave in that member's
checkout and records a verify-recheck-pass only when every one exits 0; it is
refused for a high-risk member, which keeps its own verifier pass.

integrate merges each worktree member's branch oso/<change>/<slice> of a
started wave into the main checkout in the recorded order, then removes their
worktrees and deletes their branches without forcing either; a main member is
never merged and must already be committed. It refuses before merging anything
when git does not hold what the wave recorded, exits 2 on a conflict and 3 on
any other failed merge. --generated, --regenerate and --check come together,
and --generated names exactly the wave's recorded generated outputs: conflicts
confined to them keep this side, pending ones are discarded, the regenerate
command rebuilds them once every branch is in and the check must then pass.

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
    case "deny-pattern":
      return runDenyPattern(sessionId, remaining);
    case "watch":
      return runWatch(sessionId, remaining);
    case "mark":
      return runMark(sessionId, remaining);
    case "wave":
      return runWave(sessionId, remaining);
    case "launch-token":
      return runLaunchToken(sessionId, remaining);
    case "gate":
      return runGate(sessionId, remaining);
    case "promote":
      return runPromote(sessionId, remaining);
    case "verify":
      return runVerify(sessionId, remaining);
    case "recheck":
      return runRecheck(sessionId, remaining);
    case "integrate":
      return runIntegrate(sessionId, remaining);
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
    const openWindow = openWindowSliceOf(readFileIfPresent(stateFile, "skip") ?? "");
    const receipt = receiptOfGreen(stateFile, "set", { slice: preWriteSlice, openWindow }, written);
    const content = writeStatePairs(stateFile, pairs, owner ?? sessionId);
    syncLiveAutoMarker(stateFile, content);
    logSet(sessionId, pairs);
    logUnreceiptedGreen(sessionId, receipt);
    markArming(stateFile, sessionId, newlyArmedSliceOf(preWriteSlice, written), content);
    process.stdout.write(content);
    return 0;
  });
}
function refuseAutoWithoutAChange(stateFile, written) {
  if (written.get("auto") !== "running") return;
  const change = written.get("auto_change") ?? readValue(stateFile, "auto_change") ?? "";
  if (change === "") {
    throw new RefusedError("set", "auto=running needs auto_change, set already or in the same call (auto_change=<change-slug>)");
  }
}
function receiptOfGreen(stateFile, verb, preWrite, written) {
  const receipt = greenReceiptOf({ verdictsFile: verdictsFileFor(stateFile), wavesFile: wavesFileFor(stateFile) }, preWrite, written);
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
  if (remaining.length < 1 || remaining.length > 2) throw new UsageError();
  const [word, waveSlice] = remaining;
  const mark = SLICE_MARKS.find((value) => value === word);
  if (mark === void 0) throw new RefusedError("mark", `${word} is not one of ${SLICE_MARKS.join(", ")}`);
  const stateFile = stateFileFor(process.cwd());
  const slice = waveSlice === void 0 ? activeSliceIn(stateFile) : memberOfArmedWave(stateFile, `mark ${mark}`, waveSlice).slice;
  if (slice === null) throw new RefusedError(`mark ${mark}`, "no slice is armed");
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: mark, slice, session: sessionId, change });
  return 0;
}
function memberOfArmedWave(stateFile, verb, slice) {
  const member = newestWave(readWaveLog(wavesFileFor(stateFile)))?.slices.find((candidate) => candidate.slice === slice);
  if (member === void 0) throw new RefusedError(verb, `slice ${slice} is not in the armed wave`);
  return member;
}
function runPromote(sessionId, remaining) {
  const [slice, reason, ...rest] = remaining;
  if (rest.length > 0 || slice === void 0 || reason === void 0 || reason.trim() === "") throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  memberOfArmedWave(stateFile, "promote", slice);
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  if (!appendMarker(verdictsFileFor(stateFile), { kind: RISK_HIGH, slice, session: sessionId, change, reason })) {
    throw new RefusedError("promote", "the promotion could not be written");
  }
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
function runRecheck(sessionId, remaining) {
  const { waveSlice, verify } = recheckArgumentsOf(remaining);
  const stateFile = stateFileFor(process.cwd());
  const member = waveSlice === void 0 ? void 0 : memberOfArmedWave(stateFile, "recheck", waveSlice);
  const slice = member?.slice ?? activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("recheck", "no slice is armed");
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const request = {
    cwd: process.cwd(),
    verdictsFile: verdictsFileFor(stateFile),
    session: sessionId,
    change,
    slice,
    place: member?.place ?? "main",
    run: newestWave(readWaveLog(wavesFileFor(stateFile)))
  };
  if (verify.length > 0 && member === void 0) {
    throw new RefusedError("recheck", `--verify rechecks a member of the started wave, and ${slice} is none: name the member as recheck <slice> --verify <command>`);
  }
  const wave = request.run;
  const risk = wave === void 0 || member === void 0 ? void 0 : effectiveRiskOf(wave, slice, readVerdicts(request.verdictsFile).entries);
  const outcome = member !== void 0 && risk !== void 0 && verify.length > 0 ? verifyRecheckSlice({ ...request, risk, commands: verify }) : recheckSlice(request);
  if (outcome.kind === "refused") throw new RefusedError("recheck", outcome.reason);
  if (outcome.kind === "failed") {
    process.stderr.write(outcome.failures.map((failure) => `oso-state: recheck ${slice}: ${failure}
`).join(""));
    return 1;
  }
  const recorded = verify.length > 0 ? "verify-recheck-pass" : "recheck-pass";
  process.stdout.write(`oso-state: recheck ${slice}: ${outcome.commands} commands exited 0, ${recorded} recorded
`);
  return 0;
}
function recheckArgumentsOf(remaining) {
  const waveSlice = remaining[0]?.startsWith("--") === false ? remaining[0] : void 0;
  const flags = waveSlice === void 0 ? remaining : remaining.slice(1);
  const verify = [];
  for (let index = 0; index < flags.length; index += 2) {
    const command = flags[index + 1];
    if (flags[index] !== "--verify" || command === void 0 || command.trim() === "") throw new UsageError();
    verify.push(command);
  }
  return { waveSlice, verify };
}
function runIntegrate(sessionId, remaining) {
  const outcome = integrateWave(integrateRequestOf(remaining));
  if (outcome.kind === "refused") throw new RefusedError("integrate", outcome.reason);
  if (outcome.kind === "conflict") logEvent({ event: "merge-conflict", session: sessionId, command: outcome.at.branch });
  process.stdout.write(integrationReportOf(outcome));
  return INTEGRATE_EXIT_CODES[outcome.kind];
}
var INTEGRATE_EXIT_CODES = { done: 0, conflict: 2, failed: 3 };
function integrateRequestOf(remaining) {
  const [change, wave, ...flags] = remaining;
  if (change === void 0 || wave === void 0 || change.startsWith("--") || wave.startsWith("--")) throw new UsageError();
  const { generated, regenerate, check } = integrateFlagsOf(flags);
  const cwd = process.cwd();
  const request = { cwd, wavesFile: wavesFileFor(stateFileFor(cwd)), change, wave };
  if (generated.length > 0 && regenerate !== void 0 && check !== void 0) {
    return { ...request, regeneration: { generated, regenerate, check } };
  }
  if (generated.length > 0 || regenerate !== void 0 || check !== void 0) {
    throw new RefusedError("integrate", "--generated, --regenerate and --check come together, or none of them");
  }
  return { ...request, regeneration: null };
}
function integrateFlagsOf(flags) {
  const generated = [];
  let regenerate;
  let check;
  for (let index = 0; index < flags.length; index += 2) {
    const [flag, value] = [flags[index], flags[index + 1]];
    if (value === void 0) throw new UsageError();
    if (flag === "--generated") generated.push(value);
    else if (flag === "--regenerate" && regenerate === void 0) regenerate = value;
    else if (flag === "--check" && check === void 0) check = value;
    else throw new UsageError();
  }
  return { generated, regenerate, check };
}
function runWave(sessionId, remaining) {
  const [subverb, wave, ...rest] = remaining;
  if (wave === void 0) throw new UsageError();
  if (subverb === "files") return runWaveFiles(sessionId, wave, rest);
  if (subverb !== "start") throw new UsageError();
  const startArguments = waveStartArgumentsOf(rest);
  const stateFile = stateFileFor(process.cwd());
  const knobs = readProfileKnobs(stateFile);
  const workspaces = workspacesDeclaredIn(checkoutRootOf(process.cwd()) ?? process.cwd());
  const start = waveStartOf(wave, startArguments, knobs, workspaces);
  if ("refusal" in start) throw new RefusedError("wave start", start.refusal);
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const change = startArguments.change ?? recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
    const wavesFile = wavesFileFor(stateFile);
    const log = readWaveLog(wavesFile);
    const owner = { change, session: sessionId };
    const stored = waveStartedFor(log, wave, owner);
    if (stored !== void 0) return restartWave(sessionId, wavesFile, stored, { ...start, ...startArguments }, workspaces);
    const newest = newestWaveOwnedBy(log, owner);
    if (newest !== void 0 && !waveGatePassed(log, newest)) {
      throw new RefusedError("wave start", `${newest.wave} has no gate pass; record it with oso-state gate ${newest.wave} pass none before the next wave starts`);
    }
    const checkout = checkoutStateOf(process.cwd());
    const { generated, narrowed } = startArguments;
    if (!appendWave(wavesFile, { wave, slices: start.members, generated, session: sessionId, change, ...checkout, knobs, narrowed })) {
      throw new RefusedError("wave start", "the wave record could not be written");
    }
    for (const { slice } of start.members) {
      appendMarker(verdictsFileFor(stateFile), { kind: "arm", slice, session: sessionId, change, wave });
    }
    return 0;
  });
}
function restartWave(sessionId, wavesFile, stored, requested, workspaces) {
  const refusal = waveRestartRefusal(stored, requested, workspaces);
  if (refusal !== void 0) throw new RefusedError("wave start", refusal);
  const restarted = restartedMembersOf(stored, requested.members);
  for (const member of restarted) {
    const recorded = stored.slices.find(({ slice }) => slice === member.slice);
    const added = member.files.filter((file) => !recorded.files.includes(file));
    if (member.place !== recorded.place && !appendMemberPlacement(wavesFile, { wave: stored.wave, change: stored.change, slice: member.slice, place: member.place, session: sessionId })) {
      throw new RefusedError("wave start", "the member placement could not be written");
    }
    if (added.length > 0 && !appendPlannedFilesWidening(wavesFile, { wave: stored.wave, change: stored.change, slice: member.slice, files: added, session: sessionId })) {
      throw new RefusedError("wave start", "the widened planned files could not be written");
    }
  }
  return 0;
}
function runWaveFiles(sessionId, wave, remaining) {
  const [slice, ...listed] = remaining;
  if (slice === void 0 || listed.length === 0 || listed.includes("")) throw new UsageError();
  const files = listed.map((file) => path15.posix.normalize(file));
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const wavesFile = wavesFileFor(stateFile);
    const started = newestWaveNamed(readWaveLog(wavesFile), wave);
    if (started === void 0) throw new RefusedError("wave files", `no ${wave} was started`);
    const refusal = plannedFilesWideningRefusal(started, slice, files, workspacesDeclaredIn(checkoutRootOf(process.cwd()) ?? process.cwd()));
    if (refusal !== void 0) throw new RefusedError("wave files", refusal);
    if (!appendPlannedFilesWidening(wavesFile, { wave, change: started.change, slice, files, session: sessionId })) {
      throw new RefusedError("wave files", "the widened planned files could not be written");
    }
    return 0;
  });
}
function waveStartArgumentsOf(rest) {
  const generated = [];
  const pairs = [];
  let change = null;
  let narrowed = null;
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (!argument.startsWith("--")) {
      pairs.push(argument);
      continue;
    }
    const value = rest[index + 1];
    if (value === void 0) throw new UsageError();
    if (argument === "--generated") generated.push(value);
    else if (argument === "--change" && change === null) change = value;
    else if (argument === "--narrowed" && narrowed === null) narrowed = narrowingCauseOf(value);
    else throw new UsageError();
    index += 1;
  }
  return { generated, pairs, change, narrowed };
}
function narrowingCauseOf(value) {
  const cause = NARROWING_CAUSES.find((candidate) => candidate === value);
  if (cause === void 0) throw new RefusedError("wave start", `${value} is not a narrowing cause: ${NARROWING_CAUSES.join(", ")}`);
  return cause;
}
var WAVE_MEMBER_SHAPE = "<slice>=<low|high>[@<main|worktree>[:<file>,...]]";
function waveStartOf(wave, { generated, pairs, change }, knobs, workspaces) {
  if (!isNameToken(wave)) return { refusal: `${wave} is not a wave name` };
  if (change !== null && !isNameToken(change)) return { refusal: `${change} is not a change name` };
  if (pairs.length === 0) return { refusal: `a wave lists at least one ${WAVE_MEMBER_SHAPE}` };
  const parsed = pairs.map(waveMemberOf);
  const malformed = pairs[parsed.indexOf(void 0)];
  if (malformed !== void 0) return { refusal: `${malformed} is not ${WAVE_MEMBER_SHAPE}` };
  const members = parsed.flatMap((member) => member ?? []);
  const repeated = members.find(({ slice }, index) => members.findIndex((other) => other.slice === slice) !== index);
  if (repeated !== void 0) return { refusal: `slice ${repeated.slice} is listed twice` };
  const refusal = waveWidthRefusal(members.length, knobs) ?? mainMemberFilesRefusal(members) ?? placementRefusal(members, generated, workspaces);
  return refusal === void 0 ? { members } : { refusal };
}
function waveMemberOf(pair) {
  const [riskPair = "", placement] = pair.split(/@(.*)/s);
  const eq = riskPair.lastIndexOf("=");
  const slice = riskPair.slice(0, eq);
  const risk = SLICE_RISKS.find((value) => value === riskPair.slice(eq + 1));
  if (eq < 1 || risk === void 0 || !isSliceId(slice)) return void 0;
  if (placement === void 0) return { slice, risk, place: "main", files: [] };
  const placed = memberPlacementOf2(placement);
  return placed === void 0 ? void 0 : { slice, risk, ...placed };
}
function memberPlacementOf2(placement) {
  const [word, fileList] = placement.split(/:(.*)/s);
  const place = MEMBER_PLACES.find((value) => value === word);
  if (place === void 0) return void 0;
  if (fileList === void 0) return { place, files: [] };
  const files = fileList.split(",");
  return files.includes("") ? void 0 : { place, files: files.map((file) => path15.posix.normalize(file)) };
}
function runLaunchToken(sessionId, remaining) {
  const [wave, token, ...slices] = remaining;
  if (wave === void 0 || token === void 0) throw new UsageError();
  if (!isSliceId(token)) throw new RefusedError("launch-token", `${token} is not a token name`);
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const wavesFile = wavesFileFor(stateFile);
    const log = readWaveLog(wavesFile);
    const armed = newestWaveNamed(log, wave);
    if (armed === void 0) throw new RefusedError("launch-token", `no ${wave} was started`);
    const refusal = launchTokenRefusal(log, armed, token, slices);
    if (refusal !== void 0) throw new RefusedError("launch-token", refusal);
    if (!appendLaunchToken(wavesFile, { wave, token, slices, session: sessionId })) {
      throw new RefusedError("launch-token", "the token could not be written");
    }
    return 0;
  });
}
function runGate(sessionId, remaining) {
  if (remaining.length !== 3) throw new UsageError();
  const [wave, word, check] = remaining;
  const verdict = GATE_VERDICTS.find((value) => value === word);
  if (verdict === void 0) throw new RefusedError("gate", `${word} is not pass or fail`);
  if (verdict === "pass" && check !== NO_FAILING_CHECK) {
    throw new RefusedError("gate", `a passing gate names no failing check, only ${NO_FAILING_CHECK}`);
  }
  if (verdict === "fail" && (check === NO_FAILING_CHECK || check === "")) {
    throw new RefusedError("gate", "a failing gate names the check that failed");
  }
  const failingCheck = verdict === "fail" ? check : null;
  const stateFile = stateFileFor(process.cwd());
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const wavesFile = wavesFileFor(stateFile);
    if (newestWaveNamed(readWaveLog(wavesFile), wave) === void 0) throw new RefusedError("gate", `no ${wave} was started`);
    const written = appendJsonLine(wavesFile, sessionId, () => ({
      kind: "gate",
      wave,
      verdict,
      check: failingCheck,
      session: sessionId,
      time: isoTimestamp()
    }));
    if (!written) {
      throw new RefusedError("gate", "the gate verdict could not be written");
    }
    if (failingCheck !== null) logEvent({ event: INTEGRATION_RED, session: sessionId, command: failingCheck });
    return 0;
  });
}
var NO_FAILING_CHECK = "none";
function runApplierLaunch(session, remaining) {
  const { positional, files } = launchArgumentsOf(remaining);
  const [slice, model, effort, risk, route = DEFAULT_LAUNCH_ROUTE, child, ...rest] = positional;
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
  const entries = readVerdicts(verdictsFileFor(stateFile)).entries;
  const wave = newestWave(readWaveLog(wavesFileFor(stateFile)));
  const sinceWave = wave === void 0 ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  const routeRefusal = launchPath.route === "piece" ? pieceLaunchRefusal(entries, slice, sinceWave) : fixLaunchRefusal(log, entries, slice);
  if (routeRefusal !== void 0) throw new RefusedError("applier-launch", routeRefusal);
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const launch = { slice, model, effort: knownEffort, risk: knownRisk, files, change, session, ...launchPath };
  if (wave !== void 0) {
    const warnings = fileOverlapWarnings(overlapCandidates(log, sinceWave), wave, files);
    process.stderr.write(warnings.map((warning) => `oso-state: applier-launch ${slice}: ${warning}
`).join(""));
  }
  if (!appendLaunch(launchesFileFor(stateFile), launch)) {
    throw new RefusedError("applier-launch", "the launch could not be written");
  }
  return 0;
}
function launchArgumentsOf(remaining) {
  const flagAt = remaining.indexOf("--files");
  if (flagAt === -1) return { positional: remaining, files: [] };
  const files = remaining.slice(flagAt + 1);
  if (files.length === 0 || files.some((file) => file.startsWith("--") || file === "")) throw new UsageError();
  return { positional: remaining.slice(0, flagAt), files };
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
  const log = readLaunchLog(launchesFileFor(stateFile));
  const wave = newestWave(readWaveLog(wavesFileFor(stateFile))) ?? null;
  const launchesRead = {
    log,
    wave,
    integrationVerifierTier: wave === null ? null : integrationVerifierTierOfWave(process.cwd(), wave, log)
  };
  const metrics = verdictMetrics(
    readVerdicts(verdictsFileFor(stateFile)),
    readGreens(),
    activeSliceIn(stateFile),
    launchesRead,
    readUsage(usageFileFor(stateFile))
  );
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
    return held.kind !== "none" && held.approval === "approved" ? held.digest : void 0;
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
  return { kind: "read", greens: unreceiptedGreensIn(read.content), integrationReds: integrationRedsIn(read.content) };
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
  return withLock(stateFile, sessionId, () => {
    liveRunContent(stateFile, "resume", "take over");
    writeStatePairs(stateFile, [], sessionId);
    logEvent({ event: "resume", session: sessionId });
    return 0;
  });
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
    const receipt = receiptOfGreen(stateFile, `close-slice ${sliceId}`, { slice: sliceId, openWindow: void 0 }, new Map(Object.entries(patch)));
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
    writeFileAtomically(path15.dirname(patternsFile), patternsFile, content, ".patterns.");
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
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0];
  return runCapturePlan(process.cwd(), sessionId, digest, readStdin());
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
function readStdin() {
  return readFileSync4(0, "utf8");
}
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}

// core/src/bin/oso-state.ts
process.exit(main(process.argv.slice(2)));
