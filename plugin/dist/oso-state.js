// core/src/state/cli.ts
import { mkdirSync as mkdirSync8, readFileSync as readFileSync5 } from "node:fs";
import path17 from "node:path";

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
var KEYS_CLOSE_REMOVES = [...GATE_STATE_KEYS, "auto_wait", "worktree", "settings_id", CLOSED_SLICES_KEY, STARTED_SLICES_KEY, ANNOUNCED_STEP_KEY, RESUME_HOLD_KEY, "checkpoint_tree", "checkpoint_index", "host_session", "adopted_from", "owner_ended", DELTA_CANDIDATE_KEY];
var ENUM_VALUES = {
  mode: ["plan"],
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
  return pairs.some((pair) => gateKeys.has(keyOf(pair)));
}
function pairsArm(pairs) {
  return pairs.some((pair) => gateKeys.has(keyOf(pair)) || keyOf(pair) === "auto");
}
function keyOf(pair) {
  return pair.slice(0, pair.indexOf("="));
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
function stateFilesOfSession(sessionId) {
  if (sessionId === "") return [];
  return stateFilesWhere((content) => stateValue(content, "session") === sessionId);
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
function runsRootDirectory() {
  return path.join(stateRootDirectory(), "runs");
}
function parkedRootDirectory() {
  return path.join(stateRootDirectory(), "parked");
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
function watchPidFileOf(stateFile, sessionId) {
  return sessionRunEntryOf(stateFile, sessionId, "watch.pid");
}
function sessionRunEntryOf(stateFile, sessionId, entry) {
  return path.join(sessionRunDirectoryOf(repositoryIdFor(stateFile), sessionId), entry);
}
function denyPatternsFileOf(settingsId) {
  return path.join(stateRootDirectory(), "deploy-deny", `${settingsId}.patterns`);
}
function denyPatternsFileIn(cwd) {
  return denyPatternsFileOf(repositorySettingsIdFor(cwd));
}
function profileFileFor(cwd) {
  return path.join(stateRootDirectory(), "profiles", `${repositorySettingsIdFor(cwd)}.profile`);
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
function refuseADisplacedSession(stateFile, sessionId) {
  const read = readStateFile(stateFile);
  const owner = read.kind === "ok" ? displacingSession(read.content, sessionId) : void 0;
  if (owner !== void 0) throw new GatesOwnedElsewhereError(owner);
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

// core/src/verdict/launch.ts
import path3 from "node:path";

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
var TELEMETRY_WRITE_FAILED = "telemetry-write-failed";
var SLICE_MARKS = ["diagnosed", "escalated", "empty-result"];
var MARKER_KINDS = ["arm", ...SLICE_MARKS];
var RETIRED_ENTRY_KINDS = ["risk-high", "batch-blocked", "verify-recheck-pass", "recheck-pass"];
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
function switchedSliceOf(preWriteSlice, written) {
  const slice = written.get("active_slice");
  return slice === void 0 || slice === "none" || slice === preWriteSlice ? void 0 : slice;
}
function newlyArmedSliceOf(preWriteSlice, written) {
  const slice = switchedSliceOf(preWriteSlice, written);
  return written.get("verify_green") === "false" ? slice : void 0;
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
  return path3.join(runsDirectoryOf(stateFile), "launches.jsonl");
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
function launchKnobRefusal(launch2, knobs) {
  if (launch2.route === "inline" && launch2.risk === "high" && knobs.inline_high === "off") {
    return `${knobRecord("inline_high")}=off in the model profile sends every high-risk slice to an applier \u2014 launch ${launch2.slice} fresh`;
  }
  if (launch2.route === "continued" && knobs.continue_fixes === "off") {
    const fresh = `launch ${launch2.slice} fresh rather than continuing ${launch2.child}`;
    return `${knobRecord("continue_fixes")}=off in the model profile makes every fix round a fresh launch \u2014 ${fresh}`;
  }
  return void 0;
}
function appendLaunch(launchesFile, launch2) {
  return appendJsonLine(launchesFile, launch2.session ?? "", () => ({ kind: "launch", ...launch2, time: isoTimestamp() }));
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
    (launch2) => launch2.slice === read.slice && (launch2.change === null || read.change === null || launch2.change === read.change)
  );
  const ownChild = readable.filter((launch2) => launch2.child === read.child).at(-1);
  return ownChild ?? readable.filter((launch2) => launch2.child === null).at(-1);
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

// core/src/install/profile.ts
var EFFORTS = LAUNCH_EFFORTS.filter((effort) => effort !== "default");
var ProfileMirrorRefusedError = class extends Error {
  constructor(mirror, reason) {
    super(`the profile mirror at ${mirror} is refused: ${reason}`);
    this.name = "ProfileMirrorRefusedError";
  }
};
function readProfileKnobs(workingDirectory) {
  const file = profileFileFor(workingDirectory);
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

// core/src/verdict/green-receipt.ts
import { spawnSync as spawnSync4 } from "node:child_process";
import { copyFileSync, existsSync as existsSync3, mkdtempSync, rmSync as rmSync3, statSync as statSync2, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path7 from "node:path";

// core/src/state/plan.ts
import { chmodSync, existsSync as existsSync2, mkdirSync as mkdirSync3, readFileSync as readFileSync3, realpathSync as realpathSync3, renameSync as renameSync2, rmSync as rmSync2 } from "node:fs";
import path6 from "node:path";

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
function renderDecidedRows(rows) {
  if (rows.length === 0) return `no decided rows (they are read under the header ${DECIDED_HEADER})
`;
  const idsByDestination = /* @__PURE__ */ new Map();
  for (const { id, destination } of rows) {
    for (const name of destination.kind === "slices" ? destination.slices : [destination.kind]) {
      idsByDestination.set(name, [...idsByDestination.get(name) ?? [], id]);
    }
  }
  const lines = [...idsByDestination].map(([name, ids]) => `  ${name}: ${ids.length} (${ids.join(", ")})
`);
  return `${rows.length} decided ${rows.length === 1 ? "row" : "rows"}
${lines.join("")}`;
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
function closingFenceOf(lines, openingAt2) {
  const [, opening, info = ""] = FENCE.exec(lines[openingAt2]) ?? [];
  if (opening === void 0 || opening.startsWith("`") && info.includes("`")) return void 0;
  const closingAt = lines.findIndex((line, at) => {
    const [, marker, rest = ""] = at > openingAt2 ? FENCE.exec(line) ?? [] : [];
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
import { spawnSync as spawnSync2 } from "node:child_process";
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
function startedValueWith(stateFile, slice) {
  const started = startedSlicesOf(stateFile);
  return (started.includes(slice) ? started : [...started, slice]).join(LIST_SEPARATOR);
}
function startedValueWithout(stateFile, slice) {
  return startedSlicesOf(stateFile).filter((entry) => entry !== slice).join(LIST_SEPARATOR);
}
function closedValueWith(stateFile, slice, sha) {
  const kept = closedSlicesOf(stateFile).filter((entry) => entry.slice !== slice);
  return [...kept.map(({ slice: id, sha: at }) => `${id}${SHA_SEPARATOR}${at}`), `${slice}${SHA_SEPARATOR}${sha}`].join(LIST_SEPARATOR);
}
function headCommitOf(cwd) {
  const run = spawnSync2("git", ["-C", cwd, "rev-parse", "--verify", "-q", "HEAD"], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : "";
}
function isAncestorOfHead(cwd, sha) {
  return spawnSync2("git", ["-C", cwd, "merge-base", "--is-ancestor", sha, "HEAD"], { stdio: "ignore" }).status === 0;
}

// core/src/state/transitions.ts
function closeSlice() {
  return { active_slice: "none", verify_green: "true", auto_wait: "none" };
}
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
  const stateFile = armableStateFileFor(cwd);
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
    const held = readFileSync3(paths.currentFile, "utf8");
    refuseRedefiningAStartedOrClosedSlice(stateFile, "amend-plan", document, held, sliceId);
    const amended = `${held}

## ${shape.heading} \u2014 ${sliceId}

- Added-at: ${isoTimestamp()}
- Requested-by: operator
- Classification: ${shape.classification}

${document}
`;
    refuseALostDecision("amend-plan", amended, held);
    if (namesAFullBar(document)) refuseAnUnreadableFullBar("amend-plan", amended, readValue(stateFile, "plan_root"));
    const planRoot = readValue(stateFile, "plan_root");
    const child = readValue(stateFile, "plan_child_digest");
    refuseARepeatedWholeSuite("amend-plan", amended, planRoot, earlierPlanOf({ stateFile, planRoot, document: amended, held, child }));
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
  refuseALostDecision("child-plan", document);
  refuseArmingOutsideARepository(cwd);
  const planning = from === void 0 ? cwd : path6.resolve(cwd, from);
  if (!isInsideGitRepository(planning)) {
    throw new PlanFailure(`child-plan is refused: ${planning} is no git repository, so it holds no roadmap; publish the roadmap into each repository with --root`);
  }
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
  const planRoot = readValue(roadmapState, "plan_root") ?? planRootOf(planning);
  refuseASliceOutsideItsRepository("child-plan", document, planRoot);
  refuseAnUnreadableFullBar("child-plan", document, planRoot);
  refuseARepeatedWholeSuite("child-plan", document, planRoot);
  const stateFile = stateFileFor(cwd);
  return withLock(stateFile, sessionId, () => {
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "child-plan");
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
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
        ...planRootPairOf(planRoot),
        `roadmap=${roadmap}`
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, ...FIRST_PLAN_KEYS_TO_DROP]
    );
    logEvent({ event: "plan-child-published", session: sessionId, command: digest });
    return 0;
  });
}
function planRootOf(cwd, root) {
  const named = root === void 0 ? cwd : path6.resolve(cwd, root);
  const top = gitTopLevelOf(named);
  if (top !== void 0) return top;
  if (root === void 0) return void 0;
  if (!isDirectory(named)) throw new PlanFailure(`the planning root ${named} is no directory`);
  return realpathSync3(named);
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
  const repository = gitTopLevelOf(path6.resolve(base, named));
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
  if (path6.isAbsolute(named)) return true;
  const relative = path6.relative(folder, path6.resolve(folder, named));
  return relative === ".." || relative.startsWith(`..${path6.sep}`) || path6.isAbsolute(relative);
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
function namesAFullBar(document) {
  const { lines: bars, refusals } = fullBarReadingOf(document);
  return bars.length > 0 || refusals.length > 0;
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
  const theirs = readFileSync3(currentFile, "utf8");
  const isKept = (slice) => definesTheSameSlice(approvedSliceText(theirs, slice), approvedSliceText(document, slice));
  if (!sliceBlocksIn(theirs).some(({ label }) => isKept(label.replace(/^\D+/u, "S")))) return [];
  return [{ document: theirs, settledSlices: ledgerSlicesOf(other).filter(isKept) }];
}
function definesTheSameSlice(theirs, ours) {
  if (theirs === void 0 || ours === void 0) return false;
  return sliceTitleIn(theirs) === sliceTitleIn(ours) && sliceFieldOf(theirs, "Verify") === sliceFieldOf(ours, "Verify");
}
function repositoriesWithoutAFullBar(cwd, document) {
  const root = planRootOf(cwd);
  if (root === void 0) return [];
  const resolvedOf = (named) => named.kind === "resolved" ? [named.repository] : [];
  const covered = new Set(fullBarReadingOf(document).lines.flatMap(({ repository }) => resolvedOf(repositoryNamedBy(root, repository))));
  const touched = new Set(sliceBlocksIn(document).flatMap(({ text }) => resolvedOf(namedRepositoryOf(root, text))));
  return [...touched].filter((repository) => !covered.has(repository));
}
function runRestorePlan(cwd, sessionId, digest, root) {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("restore-plan requires one lowercase SHA-256 digest");
  const stateFile = armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  const planRoot = planRootOf(cwd, root);
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
    const approval = readValue(stateFile, "plan_approval");
    if (approval === "approved" || approval === "pending") throw new PlanFailure("restore-plan is refused: this repository already holds a plan");
    if (approval === "cancelled" || existsSync2(paths.cancelledFile)) {
      throw new PlanFailure("restore-plan is refused: the operator abandoned this plan; publish it again through the approval gate");
    }
    if (!isPrivateRegularFile(paths.approvedFile)) {
      throw new PlanFailure("restore-plan is refused: no plan with this digest was ever approved here; publish it through the approval gate");
    }
    const snapshot = privatePlanText(paths.approvedFile, "the approved snapshot");
    if (sha256Hex(snapshot) !== digest) throw new PlanFailure("restore-plan is refused: the approved snapshot no longer hashes to its digest");
    refuseASliceOutsideItsRepository("restore-plan", snapshot, planRoot);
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
        ...planRootPairOf(planRoot)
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
  if (!existsSync2(paths.presentedFile)) {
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
var AMENDMENT_SECTION_START = new RegExp(`^(?=## (?:${EXECUTION_AMENDMENT_HEADING}|${PLAN_MODE_FEEDBACK_HEADING}) \u2014 \\S+$)`, "mu");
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
var FIRST_PLAN_KEYS_TO_DROP = [...SLICE_LEDGER_KEYS, ANNOUNCED_STEP_KEY];
function checkPlan(cwd, document) {
  if (document.length === 0) throw new PlanFailure("check-plan requires a non-empty plan document");
  refuseASliceNamingNoCheck("check-plan", document);
  refuseASliceOutsideItsRepository("check-plan", document, planRootOf(cwd));
  refuseAnUnreadableFullBar("check-plan", document, planRootOf(cwd));
  const stateFile = stateFileFor(cwd);
  const underARoadmap = (readValue(stateFile, "roadmap") ?? "none") !== "none";
  const comparable = holdsAPlan(stateFile) && !underARoadmap;
  if (comparable && sliceLedgerHoldsAnySlice(stateFile)) {
    const held = heldPlanOf(cwd);
    if (held.kind === "held") refuseRedefiningAStartedOrClosedSlice(stateFile, "check-plan", document, held.current);
  }
  const { currentFile } = planPaths(stateFile, readValue(stateFile, "plan_approval_digest") ?? "");
  const earlier = comparable ? versionToKeep(stateFile, currentFile) : void 0;
  const planRoot = planRootOf(cwd, ".");
  refuseARepeatedWholeSuite("check-plan", document, planRoot, earlierPlanOf({ stateFile, planRoot, document, held: earlier }));
  return refuseALostDecision("check-plan", document, earlier);
}
function versionToKeep(stateFile, currentFile) {
  const holdsAChildPlan = readValue(stateFile, "plan_child_digest") !== void 0;
  return holdsAChildPlan || !isPrivateRegularFile(currentFile) ? void 0 : readFileSync3(currentFile, "utf8");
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
function plannedSliceCountOf(cwd) {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return 0;
  return plannedStepsIn(held.current).length;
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
import { spawnSync as spawnSync3 } from "node:child_process";
var START_TIME_FIELD_AFTER_COMMAND = 19;
function currentProcess() {
  return { pid: process.pid, start: startOnAnySystem(process.pid) ?? "" };
}
function stillRuns({ pid, start }, startOf = startOnAnySystem) {
  if (!processLives(pid)) return false;
  const found = startOf(pid);
  return found === void 0 || found === start;
}
function startOnAnySystem(pid) {
  return processStartOf(pid) ?? startToldByPs(pid) ?? startToldByWindows(pid);
}
function startToldByPs(pid) {
  const { stdout } = spawnSync3("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  const started = Date.parse((stdout ?? "").trim());
  return Number.isNaN(started) ? void 0 : String(started);
}
function startToldByWindows(pid) {
  const query = `(Get-Process -Id ${pid}).StartTime.ToFileTimeUtc()`;
  const { stdout } = spawnSync3("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", query], { encoding: "utf8", windowsHide: true });
  return /^\d+$/u.exec((stdout ?? "").trim())?.[0];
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
function processStartOf(pid) {
  const stat = readFileIfPresent(`/proc/${pid}/stat`);
  if (stat === void 0) return void 0;
  const fieldsAfterCommand = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fieldsAfterCommand[START_TIME_FIELD_AFTER_COMMAND];
}

// core/src/verdict/green-receipt.ts
var GREEN_RECEIPT = "green-receipt";
var LAUNCH_FAILED_EXIT = 127;
var WORD2 = /[\p{L}\p{N}]/u;
function receiptsFileFor(stateFile) {
  return path7.join(runsDirectoryOf(stateFile), "receipts.jsonl");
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
  if (slice === CLOSING_SLICE) return fullBarOf(held, cwd).kind === "commands";
  return approvedSliceText(held.current, slice) !== void 0;
}
function workingTreeOf(cwd) {
  const indexPath = gitOutput2(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === void 0) return void 0;
  const scratch = mkdtempSync(path7.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path7.join(scratch, "index");
    if (existsSync3(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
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
function stagedTreeOf(cwd) {
  return gitOutput2(cwd, ["write-tree"]);
}
function committedTreeOf(cwd) {
  return gitOutput2(cwd, ["rev-parse", "HEAD^{tree}"]);
}
function filesBetween(cwd, before, after) {
  return rawGitOutput(cwd, ["diff-tree", "-r", "--name-only", "-z", before, after])?.split("\0").filter((entry) => entry !== "");
}
function gitOutput2(cwd, argv, env = process.env) {
  return rawGitOutput(cwd, argv, env)?.trim();
}
function rawGitOutput(cwd, argv, env = process.env) {
  const run = spawnSync4("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout : void 0;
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
function verifySlice({ cwd, stateFile, session, slice, announce }) {
  const approved = approvedSliceOf(cwd, slice);
  if ("refusal" in approved) return { kind: "refused", reason: approved.refusal };
  const { digest, revision, verify } = approved;
  if (verify.kind === "missing") return { kind: "refused", reason: `slice ${slice} cannot be receipted: ${verify.reason}` };
  const commands = verify.kind === "commands" ? verify.commands : [];
  const runner = currentProcess();
  const runningAt = (index) => {
    const command = commands[index];
    return command === void 0 ? void 0 : { command, position: index + 1, total: commands.length, started: isoTimestamp(), process: runner };
  };
  const recordAttempt = (runs2, tree, running) => {
    const attempt = { kind: GREEN_RECEIPT, slice, session, plan_digest: digest, plan_revision: revision, commands: runs2, exception: null, tree, passed: false, time: isoTimestamp(), ...running !== void 0 && { running } };
    return appendJsonLine(receiptsFileFor(stateFile), session, () => attempt);
  };
  if (!recordAttempt([], "", runningAt(0))) {
    return { kind: "refused", reason: "the attempt could not be recorded, so nothing ran and no receipt changed" };
  }
  const top = checkoutRootOf(cwd);
  const before = top === void 0 ? void 0 : workingTreeOf(top);
  if (top === void 0 || before === void 0) return { kind: "refused", reason: "git could not read the working tree" };
  const runs = [];
  for (const [index, command] of commands.entries()) {
    const running = runningAt(index);
    if (running !== void 0) announce(running);
    if (index > 0 && !recordAttempt(runs, before, running)) return { kind: "refused", reason: `${command} could not be recorded, so it did not run` };
    const startedAt = performance.now();
    const exit = exitOf(command, top);
    runs.push({ command, exit, seconds: Math.round((performance.now() - startedAt) / 1e3) });
  }
  const after = workingTreeOf(top);
  const passed = runs.every(({ exit }) => exit === 0) && after === before;
  const receipt = {
    kind: GREEN_RECEIPT,
    slice,
    session,
    plan_digest: digest,
    plan_revision: revision,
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
function receiptsOfPlan(stateFile, planDigest) {
  return receiptsIn(stateFile).filter((receipt) => receipt.plan_digest === planDigest);
}
function receiptsIn(stateFile) {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  return content.split("\n").flatMap((line) => parsedReceipt(line) ?? []).map(withReadableCommands);
}
function withReadableCommands(receipt) {
  return { ...receipt, commands: Array.isArray(receipt.commands) ? receipt.commands.filter(isCommandRun) : [] };
}
function verifyExceptionsOf(stateFile, planDigest) {
  const reasons = /* @__PURE__ */ new Map();
  for (const receipt of receiptsOfPlan(stateFile, planDigest)) {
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
function closingReceiptOf(cwd, stateFile) {
  return judgedReceiptOf(cwd, CLOSING_SLICE, newestReceiptOf(stateFile, CLOSING_SLICE, () => true));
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
function acceptHeldChanges(stateFile, session, repository) {
  const content = readFileIfPresent(stateFile, "skip") ?? "";
  if (stateValue(content, RESUME_HOLD_KEY) === "") return "nothing-held";
  writeStatePairs(stateFile, checkpointPairsOf(repository) ?? [], session, [RESUME_HOLD_KEY]);
  logEvent({ event: "changes-accepted", session });
  return "accepted";
}
function changedPathsVsHead(repository) {
  const working = workingTreeOf(repository);
  const head = committedTreeOf(repository);
  return working === void 0 || head === void 0 ? void 0 : filesBetween(repository, head, working);
}

// core/src/verdict/followed-verify.ts
import { spawnSync as spawnSync5 } from "node:child_process";
import { closeSync, mkdirSync as mkdirSync4, openSync, readSync, rmSync as rmSync4, writeSync } from "node:fs";
import path8 from "node:path";
var DETACHED_ENV = "OSO_VERIFY_DETACHED";
var OPENING = /^oso-state: verify (\S+): runs as (\d+):(\d*)\n/u;
var POLL_MS = 250;
var LAUNCH_LIMIT_MS = 3e4;
var READ_BYTES = 64 * 1024;
var LONGEST_ENDING = 80;
var FULL_PIPE_PAUSE_MS = 10;
var DETACH = `
const { spawn } = require("node:child_process");
const { openSync } = require("node:fs");
const [log, cwd, ...argv] = process.argv.slice(1);
const out = openSync(log, "a");
spawn(process.execPath, argv, { cwd, detached: true, windowsHide: true, stdio: ["ignore", out, out] }).unref();
`;
function announceIfDetached(slice) {
  if (process.env[DETACHED_ENV] === void 0) return;
  delete process.env[DETACHED_ENV];
  const { pid, start } = currentProcess();
  writeSync(1, `oso-state: verify ${slice}: runs as ${pid}:${start}
`);
  process.on("exit", (code) => writeSync(1, `
${endingStartOf(pid)}${code}
`));
}
function liveVerifyRefusal(stateFile) {
  const live = liveRunOf(stateFile);
  return live && `a verify of ${live.slice} is already running here as process ${live.process.pid}; wait for it with oso-state verify --follow, or stop that process`;
}
function followVerify(place) {
  const { cwd, stateFile, session, slice } = place;
  const log = logFileOf(stateFile);
  const joined = withLock(stateFile, session, () => {
    const live = liveRunOf(stateFile);
    if (live !== void 0) return live;
    if (thinCommitRefusal(cwd, { stateFile, session, slice, tree: workingTreeOf(cwd) }) === void 0) return "passed";
    return launch(place, log);
  });
  if (joined === "passed") {
    writeWhole(`oso-state: verify ${slice}: already green on these files, so nothing ran
`);
    return { kind: "ended", exit: 0 };
  }
  if (joined === void 0) return { kind: "refused", reason: `the run could not start; see ${log}` };
  if (joined.slice !== slice) return { kind: "refused", reason: `a verify of ${joined.slice} is still running here as process ${joined.process.pid}; wait for it before verifying ${slice}` };
  if (openingIn(readFileIfPresent(log) ?? "")?.process.pid !== joined.process.pid) {
    return { kind: "refused", reason: `process ${joined.process.pid} runs this verify and was not started with --follow, so only its own terminal sees its output; oso-state report says where it is` };
  }
  writeWhole(`oso-state: verify ${slice}: following process ${joined.process.pid}, which goes on if this wait ends; its output stays in ${log}
`);
  return { kind: "ended", exit: copyUntilItEnds(log, joined.process) };
}
function logFileOf(stateFile) {
  return path8.join(runsDirectoryOf(stateFile), "verify.log");
}
function liveRunOf(stateFile) {
  const log = readFileIfPresent(logFileOf(stateFile)) ?? "";
  const opened = openingIn(log);
  if (opened !== void 0 && exitIn(log, opened.process.pid) === void 0 && stillRuns(opened.process)) return opened;
  const newest = receiptsIn(stateFile).at(-1);
  return newest?.running !== void 0 && stillRuns(newest.running.process) ? { slice: newest.slice, process: newest.running.process } : void 0;
}
function openingIn(log) {
  const opening = OPENING.exec(log);
  return opening === null ? void 0 : { slice: opening[1] ?? "", process: { pid: Number(opening[2]), start: opening[3] ?? "" } };
}
function launch({ cwd, session }, log) {
  withOwnerOnlyUmask(() => {
    mkdirSync4(path8.dirname(log), { recursive: true });
    rmSync4(log, { force: true });
    closeSync(openSync(log, "w"));
  });
  const verify = [...process.execArgv, process.argv[1] ?? "", "--session", session, "verify"];
  const launched = spawnSync5(process.execPath, ["-e", DETACH, "--", log, cwd, ...verify], { env: { ...process.env, [DETACHED_ENV]: "1" }, stdio: "ignore" });
  if (launched.status !== 0) return void 0;
  for (let waited = 0; waited < LAUNCH_LIMIT_MS; waited += POLL_MS) {
    const opened = openingIn(readFileIfPresent(log) ?? "");
    if (opened !== void 0) return opened;
    sleepSync(POLL_MS);
  }
  return void 0;
}
function copyUntilItEnds(log, runner) {
  const file = openSync(log, "r");
  const chunk = Buffer.alloc(READ_BYTES);
  let tail = "";
  try {
    for (; ; ) {
      const alive = processLives(runner.pid);
      for (let read = readSync(file, chunk); read > 0; read = readSync(file, chunk)) {
        writeWhole(chunk.subarray(0, read));
        const seen = tail + chunk.toString("latin1", 0, read);
        const exit = exitIn(seen, runner.pid);
        if (exit !== void 0) return exit;
        tail = seen.slice(-LONGEST_ENDING);
      }
      if (!alive) break;
      sleepSync(POLL_MS);
    }
  } finally {
    closeSync(file);
  }
  process.stderr.write("oso-state: verify was cut short, so it does not count as passed\n");
  return 1;
}
function endingStartOf(pid) {
  return `oso-state: verify of process ${pid} ended with `;
}
function exitIn(output, pid) {
  const start = endingStartOf(pid);
  const ending = output.split("\n").slice(0, -1).find((line) => line.startsWith(start));
  return ending === void 0 ? void 0 : Number(ending.slice(start.length));
}
function writeWhole(output) {
  const bytes = Buffer.from(output);
  for (let written = 0; written < bytes.length; ) {
    try {
      written += writeSync(1, bytes, written);
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EAGAIN") throw error;
      sleepSync(FULL_PIPE_PAUSE_MS);
    }
  }
}

// core/src/verdict/verify-status.ts
function verifyStatusOf(stateFile, planDigest) {
  const newest = planDigest === void 0 ? void 0 : receiptsOfPlan(stateFile, planDigest).at(-1);
  if (newest === void 0) return void 0;
  const { slice, commands: done, running: at, tree, passed } = newest;
  if (at === void 0) return { state: passed ? "passed" : "failed", slice, tree, done };
  if (!stillRuns(at.process)) return { state: "cut-short", slice, done, at };
  const elapsed = Math.max(0, Math.round((Date.now() - Date.parse(at.started)) / 1e3));
  return { state: "running", slice, done, at, elapsed_seconds: elapsed, last_seconds: lastPassingSecondsOf(receiptsIn(stateFile), at.command) ?? null };
}
function startNoticeOf(stateFile, slice, { command, position, total }) {
  const last = lastPassingSecondsOf(receiptsIn(stateFile), command);
  return `oso-state: verify ${slice}: ${position} of ${total}, ${command}${last === void 0 ? "" : `, ${durationText(last)} last time`}
`;
}
function lastPassingSecondsOf(receipts, command) {
  return receipts.flatMap(({ commands }) => commands).filter((run) => run.command === command && run.exit === 0 && run.seconds !== void 0).at(-1)?.seconds;
}
function renderVerifyStatus(status) {
  if (status === void 0) return "";
  return `verify  ${status.slice} ${headlineOf2(status)}
${status.done.map((run) => `  ${runText(run)}
`).join("")}`;
}
function headlineOf2(status) {
  switch (status.state) {
    case "running": {
      const last = status.last_seconds === null ? "" : `, ${durationText(status.last_seconds)} last time`;
      return `is running ${placeOf(status.at)}: ${durationText(status.elapsed_seconds)} so far${last}`;
    }
    case "cut-short":
      return `was cut short at ${placeOf(status.at)}; it does not count as passed`;
    case "passed":
    case "failed":
      return `${status.state}${status.tree === "" ? "" : ` on tree ${status.tree}`}`;
  }
}
function placeOf({ command, position, total }) {
  return `${position} of ${total}, ${command}`;
}
function runText({ command, exit, seconds }) {
  return `${command} exited ${exit}${seconds === void 0 ? "" : ` in ${durationText(seconds)}`}`;
}
function durationText(seconds) {
  if (seconds < 60) return `${seconds} s`;
  const minutes2 = Math.floor(seconds / 60);
  return minutes2 < 60 ? `${minutes2} min ${seconds % 60} s` : `${Math.floor(minutes2 / 60)} h ${minutes2 % 60} min`;
}

// core/src/verdict/full-bar-report.ts
function closingEvidenceOf(cwd, stateFile, planDigest) {
  if (planDigest === void 0) return void 0;
  return { full_bar: fullBarStandingOf(cwd, stateFile, planDigest), unstable: unstableCommandsOf(receiptsOfPlan(stateFile, planDigest)) };
}
function fullBarStandingOf(cwd, stateFile, planDigest) {
  const bar = fullBarOf(heldPlanOf(cwd), cwd);
  if (bar.kind === "absent") return { state: "unchecked", reason: bar.reason };
  const newest = closingReceiptOf(cwd, stateFile);
  if (newest.kind === "none") return { state: "not-run" };
  if (newest.kind === "unreadable") return { state: "stale", reason: "a later receipt record is unreadable" };
  if (newest.kind === "valid") {
    return newest.tree === workingTreeOf(cwd) ? { state: "passed" } : { state: "stale", reason: "files changed after it passed" };
  }
  const { receipt, reason } = newest;
  if (receipt.plan_digest !== planDigest) return { state: "not-run" };
  if (receipt.running !== void 0 && stillRuns(receipt.running.process)) return { state: "running" };
  return receipt.passed ? { state: "stale", reason } : { state: "failed", commands: receipt.commands.filter(({ exit }) => exit !== 0) };
}
function unstableCommandsOf(receipts) {
  const failed = /* @__PURE__ */ new Set();
  const unstable = /* @__PURE__ */ new Set();
  for (const { tree, commands } of receipts) {
    for (const { command, exit } of commands) {
      const run = `${tree} ${command}`;
      if (exit !== 0) failed.add(run);
      else if (failed.has(run)) unstable.add(command);
    }
  }
  return [...unstable];
}
function renderClosingEvidence(evidence) {
  if (evidence === void 0) return "";
  const unstable = evidence.unstable.map((command) => `unstable  ${command} failed and then passed on the same files
`);
  return `
full bar  ${standingText(evidence.full_bar)}
${unstable.join("")}`;
}
function standingText(standing) {
  switch (standing.state) {
    case "unchecked":
      return `not checked by oso: ${standing.reason}`;
    case "not-run":
      return "not run yet";
    case "running":
      return "running now";
    case "failed":
      return `failed: ${standing.commands.map(({ command, exit }) => `${command} exited ${exit}`).join(", ") || "it did not finish, or its commands changed the files"}`;
    case "stale":
      return `no longer valid: ${standing.reason}; run oso-state verify again`;
    case "passed":
      return "passed on the current files";
  }
}

// core/src/verdict/readiness.ts
import { spawnSync as spawnSync6 } from "node:child_process";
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
  const run = spawnSync6("git", ["-C", cwd, ...argv], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.replace(/\n$/u, "") : void 0;
}

// core/src/verdict/scope.ts
import path9 from "node:path";
var OUT_OF_PLAN = "out-of-plan";
function scopeFileFor(stateFile) {
  return path9.join(runsDirectoryOf(stateFile), "scope.jsonl");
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

// core/src/verdict/usage.ts
import path10 from "node:path";
var USAGE_ROLES = ["orchestrator", "applier", "explorer", "other"];
var RETIRED_USAGE_ROLES = ["verifier"];
var NO_TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
var TOKEN_FIELDS = Object.keys(NO_TOKENS);
function usageFileFor(stateFile) {
  return path10.join(runsDirectoryOf(stateFile), "usage.jsonl");
}
function sumOf(left, right) {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, left[field] + right[field]]));
}
function readUsage(usageFile) {
  return readJsonLines(usageFile, "skip").map(withRetiredRoleAsOther).filter(isUsageRecord);
}
function withRetiredRoleAsOther(entry) {
  return RETIRED_USAGE_ROLES.includes(entry["role"]) ? { ...entry, role: "other" } : entry;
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
import path11 from "node:path";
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
  return path11.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
}
function recordStrongLaunchReason(file, reason) {
  return appendJsonLine(file, reason.session, () => ({ kind: "reason", ...reason, time: isoTimestamp() }));
}

// core/src/verdict/report.ts
function verdictMetrics(log, armedSlice, launchesRead, usageRecords = []) {
  const { everyArming } = armingsOf(log.entries);
  const launches = launchesRead.log.filter((entry) => entry.kind === "launch");
  return {
    active_slice: armedSlice,
    escalated_slices: everyArming.filter((arming) => arming.some((entry) => isMarkerOf("escalated", entry))).length,
    launches_by_route: routeRowsOf(launches),
    usage: { ...usageTotalsOf(usageRecords), inline_share: inlineShareOf(launches) },
    pending_launches: pendingLaunchesOf(launchesRead),
    skipped_lines: log.skippedLines
  };
}
function renderReportTable(metrics) {
  const rows = [
    ["active slice", [metrics.active_slice ?? "none \u2014 no slice is armed"]],
    ["escalated slices", [String(metrics.escalated_slices)]],
    ["launches by route", metrics.launches_by_route.map(routeRowText)],
    ["tokens by model", usageRowsText(metrics.usage.by_model.map((row) => [row.model, row]))],
    ["tokens by role", usageRowsText(metrics.usage.by_role.map((row) => [row.role, row]))],
    ["inline-written share", [inlineShareText(metrics.usage.inline_share)]],
    ["pending launches", pendingLaunchesText(metrics.pending_launches)],
    ["skipped lines", [String(metrics.skipped_lines)]]
  ];
  const labelWidth = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows.flatMap(([label, values]) => values.map((value, index) => `${(index === 0 ? label : "").padEnd(labelWidth)}${value}`)).map((line) => `${line}
`).join("");
}
function oneDecimal(value) {
  return Math.round(value * 10) / 10;
}
function routeRowsOf(launches) {
  return LAUNCH_ROUTES.map((route) => ({ route, launches: launches.filter((launch2) => launch2.route === route).length }));
}
function inlineShareOf(launches) {
  const inline = launches.filter((launch2) => launch2.route === "inline").length;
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
function routeRowText(row) {
  return `${row.route}: ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`;
}
function pendingLaunchesText(pending) {
  if (pending.length === 0) return ["none"];
  return pending.map(({ slice, route, child, model, time }) => {
    const childText = child === null ? "no child id" : `child ${child}`;
    return `${slice}: ${route}, ${childText}, ${model}, launched ${time}`;
  });
}

// core/src/verdict/review.ts
import path12 from "node:path";
var COUNTED = ["functional", "blocker", "structural", "nit", "conformance"];
var DEBT_VERDICT = /^[^\p{L}\n]*Debt Sweep:[*` ]*(clean|findings|blocked)\b/gmu;
var CONFORMANCE_VERDICT = /^[^\p{L}\n]*Conformance:[*` ]*(clean|findings|skipped)\b/gmu;
var COUNTS_LINE = /^[^\p{L}\n]*Counts:[*` ]*functional (\d+), blocker (\d+), structural (\d+), nit (\d+), conformance (\d+)/gmu;
function reviewsFileFor(stateFile) {
  return path12.join(runsDirectoryOf(stateFile), "reviews.jsonl");
}
function lastMatchOf(pattern, text) {
  return [...text.matchAll(pattern)].at(-1);
}
function readReview(report2) {
  const debt = lastMatchOf(DEBT_VERDICT, report2)?.[1];
  const conformance = lastMatchOf(CONFORMANCE_VERDICT, report2)?.[1] ?? null;
  if (debt === "blocked") return { debt, conformance: null, counts: null };
  const missing = [debt === void 0 ? "Debt Sweep:" : "", conformance === null ? "Conformance:" : ""].filter((name) => name !== "");
  if (debt === void 0 || missing.length > 0) return { missing: missing.join(" and ") };
  const counts = countsIn(report2);
  return { debt, conformance, counts: counts !== null && agree(counts, debt, conformance) ? counts : null };
}
function countsIn(report2) {
  const stated = lastMatchOf(COUNTS_LINE, report2);
  if (stated === void 0) return null;
  return Object.fromEntries(COUNTED.map((name, index) => [name, Number(stated[index + 1])]));
}
function agree(counts, debt, conformance) {
  const debtFindings = counts.functional + counts.blocker + counts.structural + counts.nit;
  return debtFindings > 0 === (debt === "findings") && counts.conformance > 0 === (conformance === "findings");
}
function importantIn(counts) {
  return counts.functional + counts.blocker + counts.structural + counts.conformance;
}
function stampAt({ cwd, session, planDigest }) {
  const tree = workingTreeOf(cwd);
  return tree === void 0 ? void 0 : { session, plan_digest: planDigest, tree, time: isoTimestamp() };
}
function recordReview(place, report2) {
  const read = readReview(report2);
  if ("missing" in read) return { refusal: `the report carries no ${read.missing} verdict; pass the judge's report whole, word for word` };
  const stamp = stampAt(place);
  if (stamp === void 0) return { refusal: "git could not read the files that were reviewed" };
  const record = { kind: "review", ...stamp, ...read, report: report2 };
  if (!appendJsonLine(reviewsFileFor(place.stateFile), place.session, () => record)) return { refusal: "the review could not be written" };
  return { round: roundsOf(reviewsIn(place.stateFile, place.planDigest)).length };
}
function recordLeft(place, finding) {
  return recordOpenFinding(place, "left", finding);
}
function recordSettled(place, finding) {
  const open = findingsLeftIn(recordsIn(place.stateFile, place.planDigest));
  if (!open.includes(finding)) return `no finding is left open with that text; open: ${open.join(" | ") || "none"}`;
  return recordOpenFinding(place, "settled", finding);
}
function recordOpenFinding(place, kind, finding) {
  const stamp = stampAt(place);
  if (stamp === void 0) return "git could not read the working files";
  const record = { kind, ...stamp, finding };
  return appendJsonLine(reviewsFileFor(place.stateFile), place.session, () => record) ? void 0 : "the finding could not be written";
}
function recordsIn(stateFile, planDigest) {
  const lines = (readFileIfPresent(reviewsFileFor(stateFile), "skip") ?? "").split("\n");
  return lines.flatMap((line) => {
    const record = jsonObjectOf(line);
    if (record === void 0 || record["plan_digest"] !== planDigest) return [];
    if ((record["kind"] === "left" || record["kind"] === "settled") && typeof record["finding"] === "string") return [record];
    return record["kind"] === "review" && typeof record["report"] === "string" ? [record] : [];
  });
}
function findingsLeftIn(records) {
  const open = /* @__PURE__ */ new Set();
  for (const record of records) {
    if (record.kind === "left") open.add(record.finding);
    else if (record.kind === "settled") open.delete(record.finding);
  }
  return [...open];
}
function reviewsIn(stateFile, planDigest) {
  return recordsIn(stateFile, planDigest).filter((record) => record.kind === "review");
}
function roundsOf(reviews) {
  const seen = /* @__PURE__ */ new Set();
  return reviews.filter(({ debt, tree, report: report2 }) => {
    const identity = `${tree} ${report2}`;
    if (debt === "blocked" || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}
function reviewStandingOf(cwd, stateFile, planDigest) {
  const records = recordsIn(stateFile, planDigest);
  const reviews = records.filter((record) => record.kind === "review");
  const blocked = reviews.filter(({ debt }) => debt === "blocked").length;
  const rounds = roundsOf(reviews);
  const last = rounds.at(-1);
  const left = findingsLeftIn(records);
  if (last === void 0) return { state: "not-recorded", blocked, left };
  const now = workingTreeOf(cwd);
  return {
    state: "recorded",
    rounds: rounds.map(({ debt, conformance, counts, time }) => ({ debt, conformance, counts, time })),
    blocked,
    left,
    changed_since: now === void 0 ? null : filesBetween(cwd, last.tree, now) ?? null
  };
}
function renderReviewReports(stateFile, planDigest) {
  const rounds = planDigest === void 0 ? [] : roundsOf(reviewsIn(stateFile, planDigest));
  if (rounds.length === 0) return "review  not recorded\n";
  return rounds.map(({ report: report2, time }, index) => `review round ${index + 1}, ${time}

${report2.trim()}
`).join("\n");
}
function renderReviewStanding(standing) {
  if (standing === void 0) return "";
  const blocked = standing.blocked === 0 ? [] : [`blocked  ${standing.blocked}, never counted as a round`];
  const left = standing.left.map((finding) => `left open  ${finding}`);
  if (standing.state === "not-recorded") return `
review
${indented([...left, "not recorded", ...blocked])}`;
  const { rounds, changed_since } = standing;
  const lines = [
    ...left,
    ...rounds.map((round, index) => `round ${index + 1}  ${roundText(round)}`),
    ...blocked,
    `changed after the last review  ${changedText(changed_since)}`
  ];
  return `
review
${indented(lines)}`;
}
function indented(lines) {
  return lines.map((line) => `  ${line}
`).join("");
}
function roundText({ debt, conformance, counts }) {
  const verdicts = `Debt Sweep: ${debt}, Conformance: ${conformance}`;
  if (counts === null) return `${verdicts}, with no count that matches them; read oso-state report --reviews`;
  return `${verdicts}, ${importantIn(counts)} important, ${counts.nit} minor`;
}
function changedText(files) {
  if (files === null) return "unknown, git could not compare the files";
  return files.length === 0 ? "nothing" : files.join(", ");
}

// core/src/state/plan-delta.ts
import { mkdirSync as mkdirSync5, readFileSync as readFileSync4 } from "node:fs";
import path13 from "node:path";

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

// core/src/state/plan-delta.ts
function planDeltaReport(cwd, sessionId, file) {
  const stateFile = armableStateFileFor(cwd);
  const candidate = documentText("plan-delta", cwd, file);
  if (candidate.length === 0) throw new PlanFailure("plan-delta requires a non-empty candidate document");
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = heldPlanOf(cwd);
    if (held.kind !== "held" || held.approval !== "approved") throw new PlanFailure("plan-delta requires an approved plan");
    const pending = readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "";
    if (pending !== "") {
      throw new PlanFailure(`a delta candidate (${pending}) is already pending; publish it or run oso-state cancel-delta first`);
    }
    refuseALostDecision("plan-delta", candidate, held.current);
    const report2 = renderPlanDelta(planDeltaOf({ base: held.document, next: candidate, current: held.current }));
    writeStatePairs(stateFile, [`${DELTA_CANDIDATE_KEY}=${sha256Hex(candidate)}`], sessionId);
    logEvent({ event: "plan-delta-candidate", session: sessionId, command: sha256Hex(candidate) });
    return report2;
  });
}
function checkPlanReport(cwd, file) {
  const document = documentText("check-plan", cwd, file);
  return {
    rows: renderDecidedRows(checkPlan(cwd, document)),
    notices: repositoriesWithoutAFullBar(cwd, document).map(
      (repository) => `no Full bar line for ${repository}, so its closing commit will rest on verify_green and not on a recorded run`
    )
  };
}
function documentText(verb, cwd, file) {
  try {
    return readFileSync4(path13.resolve(cwd, file), "utf8");
  } catch (cause) {
    throw new PlanFailure(`${verb} cannot read ${file}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
function runCancelDelta(cwd, sessionId) {
  const stateFile = armableStateFileFor(cwd);
  mkdirSync5(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    if ((readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "") === "") throw new PlanFailure("cancel-delta found no pending delta candidate");
    writeStatePairs(stateFile, [], sessionId, [DELTA_CANDIDATE_KEY]);
    logEvent({ event: "plan-delta-cancelled", session: sessionId });
    return 0;
  });
}

// core/src/state/decided-report.ts
function decidedReportOf(cwd) {
  try {
    const held = heldPlanOf(cwd);
    if (held.kind === "none") return held;
    const { rows, refusals } = decidedReadingOf(held.current);
    if (refusals.length > 0) return { kind: "unreadable", reason: refusals.join("; ") };
    if (rows.length === 0) return { kind: "none" };
    const here = gitTopLevelOf(cwd) ?? cwd;
    return { kind: "rows", rows: rows.map((row) => ({ ...row, ...deliveryOf(row, held, here) })) };
  } catch (error) {
    if (error instanceof PlanFailure) return { kind: "unreadable", reason: error.message };
    throw error;
  }
}
function deliveryOf({ destination }, held, here) {
  if (destination.kind === "all") return { state: "whole change" };
  if (destination.kind !== "slices") return { state: destination.kind };
  const slices = destination.slices.map((slice) => sliceDeliveryOf(slice, held, here));
  return { state: slices.every(({ closed }) => closed) ? "delivered" : "pending", slices };
}
function sliceDeliveryOf(slice, held, here) {
  const home = sliceRepositoryOf(held.root, approvedSliceText(held.current, slice) ?? "", here);
  if (home.kind === "unresolved") return { slice, closed: false, note: `unknown, ${home.reason}` };
  const repository = home.kind === "here" ? here : home.repository;
  const stateFile = stateFileFor(repository);
  const place = home.kind === "here" ? "" : ` in ${repository}`;
  const planThere = readValue(stateFile, "plan_child_digest") ?? readValue(stateFile, "plan_approval_digest");
  if (planThere !== held.identity) {
    return { slice, closed: false, note: `unknown, ${repository} does not hold this plan` };
  }
  const closing = closedSlicesOf(stateFile).find((entry) => namesTheSameSlice(entry.slice, slice));
  return closing === void 0 ? { slice, closed: false, note: `open${place}` } : { slice, closed: true, note: `closed at ${closing.sha.slice(0, 8)}${place}` };
}
function renderDecidedReport(report2) {
  if (report2.kind === "none") return "";
  if (report2.kind === "unreadable") return `
decided rows  unreadable: ${report2.reason}
`;
  return `
decided rows
${report2.rows.map((row) => `  ${row.id}  ${standingOf(row)}  ${row.decided}
`).join("")}`;
}
function standingOf(row) {
  if ("slices" in row) return `${row.state} (${row.slices.map(({ slice, note }) => `${slice} ${note}`).join(", ")})`;
  if (row.destination.kind === "later") return `later: ${row.destination.where}`;
  if (row.destination.kind === "dropped") return `dropped: "${row.destination.words}"`;
  return "whole change, judged at the final review";
}

// core/src/state/adopt.ts
import { mkdirSync as mkdirSync6, renameSync as renameSync3, rmSync as rmSync5 } from "node:fs";
import path14 from "node:path";
function adoptState(request) {
  const { cwd, session } = request;
  const stateFile = armableStateFileFor(cwd);
  mkdirSync6(stateRootDirectory(), { recursive: true });
  const taken = withLock(stateFile, session, () => takeOver(stateFile, request));
  if (taken.kind === "refused") return taken;
  const repository = readValue(stateFile, "repo_path") || cwd;
  const held = holdIfChangedSinceCheckpoint(stateFile, session, repository);
  return { kind: "adopted", from: taken.from, stateFile, held };
}
function takeOver(stateFile, request) {
  const live = readStateFile(stateFile);
  if (live.kind === "unreadable") throw new StateFileUnreadableError(stateFile, live.cause);
  if (live.kind === "ok" && holdsMode(live.content)) return takeOverLive(stateFile, live.content, request);
  return takeOverParked(stateFile, request);
}
function takeOverLive(stateFile, content, request) {
  const { session, from, ownerGone, hostSession } = request;
  const owner = stateValue(content, "session");
  if (owner === session) return takeOverHostSession(stateFile, stateValue(content, "host_session"), request);
  if (from !== void 0 && from !== owner) return { kind: "refused", reason: `this worktree's plan belongs to session ${owner}, not ${from}` };
  if (!ownerGone) {
    return {
      kind: "refused",
      reason: `session ${owner} still holds this worktree's plan and nothing shows that it ended; if the operator confirms it no longer runs, adopt again with --owner-gone`
    };
  }
  recordTakeover(stateFile, content, session, owner, hostSession);
  logEvent({ event: "adopt", session, command: owner });
  return { kind: "taken", from: owner };
}
function takeOverParked(stateFile, { session, from, hostSession }) {
  const parked = parkedPlansFor(stateFile, session);
  if (parked.length === 0) return { kind: "refused", reason: "no ended session left a plan parked for this worktree" };
  const chosen = from === void 0 ? parked : parked.filter((entry) => entry.session === from);
  if (chosen.length === 0) return { kind: "refused", reason: `session ${from} left no plan parked for this worktree` };
  const [first] = chosen;
  if (chosen.length > 1 || first === void 0) {
    return { kind: "refused", reason: `several sessions left a plan parked here (${chosen.map((entry) => entry.session).join(", ")}); name one with --from` };
  }
  renameSync3(first.file, stateFile);
  const parkedDirectory = path14.dirname(first.file);
  if (entriesOfDirectory(parkedDirectory).length === 0) rmSync5(parkedDirectory, { recursive: true, force: true });
  recordTakeover(stateFile, readFileIfPresent(stateFile) ?? "", session, first.session, hostSession);
  logEvent({ event: "adopt", session, command: first.session });
  return { kind: "taken", from: first.session };
}
function takeOverHostSession(stateFile, holder, { session, ownerGone, hostSession }) {
  if (hostSession === void 0 || holder === "" || holder === hostSession) {
    return { kind: "refused", reason: "this worktree's plan is already this session's" };
  }
  if (!ownerGone) {
    return {
      kind: "refused",
      reason: `session ${holder} still holds this worktree's plan and nothing shows that it ended; if the operator confirms it no longer runs, adopt again with --owner-gone`
    };
  }
  writeStatePairs(stateFile, [`host_session=${hostSession}`], session);
  logEvent({ event: "adopt", session, command: holder });
  return { kind: "taken", from: holder };
}
function recordTakeover(stateFile, content, session, previous, hostSession) {
  const earlier = adoptedFromOf(content).filter((entry) => entry !== session && entry !== previous);
  const pairs = [`adopted_from=${[...earlier, previous].join(",")}`];
  if (stateValue(content, "plan_approval_session") !== "") pairs.push(`plan_approval_session=${session}`);
  if (hostSession !== void 0) pairs.push(`host_session=${hostSession}`);
  writeStatePairs(stateFile, pairs, session, ["owner_ended"]);
}

// core/src/state/watch.ts
import { rmSync as rmSync7, statSync as statSync3 } from "node:fs";
import path16 from "node:path";

// core/src/state/in-flight-registry.ts
import { appendFileSync as appendFileSync3, closeSync as closeSync2, constants as constants2, mkdirSync as mkdirSync7, openSync as openSync2, rmSync as rmSync6, writeSync as writeSync2 } from "node:fs";
import path15 from "node:path";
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
  const entryFile = path15.join(registry, agentId);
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
    entry = openSync2(path15.join(registry, agentId), APPEND_WITHOUT_CREATING);
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") return;
    throw error;
  }
  try {
    writeSync2(entry, `${mark}=${MARK_SET}
`);
  } finally {
    closeSync2(entry);
  }
}
function forgetAgent(registry, agentId) {
  rmSync6(path15.join(registry, agentId), { recursive: true, force: true });
}

// core/src/state/watch.ts
var MINUTE_MS = 6e4;
var DEFAULT_POLL_MS = 3e4;
var SILENCE_LIMIT_MS = 60 * MINUTE_MS;
var LONG_RUNNING_LIMIT_MS = 180 * MINUTE_MS;
var WATCHDOG_LIMITS = { silenceMs: SILENCE_LIMIT_MS, longRunningMs: LONG_RUNNING_LIMIT_MS };
var DELEGATION_NEEDS_ATTENTION_EXIT = 3;
var POSITIVE_INTEGER = /^[1-9]\d*$/;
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
    rmSync7(pidFile, { force: true });
  }
}
function watchdogRecordOf(pid) {
  return `watch=${pid}:${processStartOf(pid) ?? ""}
`;
}
function heartbeat(pidFile) {
  const record = watchdogRecordOf(process.pid);
  withOwnerOnlyUmask(() => writeFileAtomically(path16.dirname(pidFile), pidFile, record, ".watch-"));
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

// core/src/state/cli.ts
var USAGE = `usage: oso-state --session <id> set key=value [key=value ...]
       oso-state --session <id> get key
       oso-state --session <id> show
       oso-state --session <id> clear [--force]
       oso-state --session <id> resume [--owner-gone]
       oso-state --session <id> close
       oso-state --session <id> close-slice <n>
       oso-state --session <id> reopen-slice <n>
       oso-state --session <id> accept-changes
       oso-state --session <id> adopt [--from <session>] [--owner-gone]
       oso-state --session <id> check-plan <file>
       oso-state --session <id> plan-delta <file>
       oso-state --session <id> cancel-delta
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
       oso-state --session <id> verify [--follow]
       oso-state --session <id> ready
       oso-state --session <id> review record
       oso-state --session <id> review left <finding and why it stays open>
       oso-state --session <id> review settled <the same text>
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state --session <id> --repo <path> <any verb above>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]
       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>
       oso-state report [--json|--reviews]

verify runs the armed slice's approved Verify commands (the backticked commands
before failing-check: in the approved plan) under thin execution
(mode=plan execution=thin), each with its own exit status, and records a green
receipt bound to the plan digest and the exact files; any later change makes
the commit refuse until verify runs again. A Verify-exception slice is
receipted without commands and stays visible. With active_slice=close it runs
the plan's "Full bar:" line for this repository instead, and the closing commit
needs that receipt; a plan with no such line closes on verify_green.
verify says before each command which one starts and how long it took the last
time it passed here, and records how long each one takes.
--follow runs the same verify apart from this process and waits for it: when the
wait is cut, the run goes on, and the same command waits for it again instead of
starting another. It starts nothing when the slice is already green on the same
files. A second verify is refused while one runs in the same worktree.

review record stores the final reviewer's report, read whole from stdin, with
the files it reviewed; a report without its Debt Sweep and Conformance verdicts
is refused by name, a blocked one is stored and never counted as a round. review
left notes one finding that stays open, and why; it is shown until review settled
names it with the same text. All need an approved plan, and none ever blocks a
commit or a close.

check-plan reads a plan document before the operator approves it and writes
nothing: it refuses what publishing would refuse, and prints how many decided
rows (the table headed | Id | Decided | Destination |) go to each destination.
A row without a destination, sent to a slice the plan lacks, repeated, skipped
in the numbering or dropped since the plan held here is refused by name.
So is a "Full bar:" line that is empty, repeated for a repository or not all
backticked commands; a repository the plan changes without one gets a notice.
A "Close-only:" line names the full bar's commands that test the whole system,
or none with its reason; a plan with a full bar and no such line is refused, and
so is a low-risk slice that runs one of them before the last slice of its
repository. A plan approved without the line is still amended without it.

--repo runs the verb in the git repository <path> names, as if started there.
A folder that is no git repository is never armed: there, set of mode,
active_slice, verify_green, execution or auto, capture-plan, approve-plan,
amend-plan, child-plan, restore-plan, verify and close-slice are refused; run
them for each repository with --repo <path>.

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
(low, medium, high, xhigh, max or default) and its risk (low, high or none). Its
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

report reads this repository's slice records and prints the armed slice, the
escalated slices, launches by route, tokens by model and by role, the
inline-written share and the launches since the armed slice's arming that no
applier-done answers; --json prints the same fields as one JSON object. A plan
with decided rows adds each row, its destination and whether every slice it goes
to is closed, read in that slice's own repository. An approved plan adds whether
its full bar passed on the current files, and each command that failed and then
passed on the same files; then the final review: what was left open, each round
with its verdicts and its important and minor findings, and the files changed
after the last one, or not recorded when nobody stored a report. --reviews
prints the stored reports whole. It also names the newest verify: the command it
is running, its place, the time so far and the last time; that it was cut short;
or how long each command took and on which files.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed.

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
  return argv[verbIndexOf(argv)] ?? "";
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
  if (error instanceof GatesOwnedElsewhereError || error instanceof FolderNeverArmedError || error instanceof StateClaimedByAnotherWorktreeError || error instanceof ParkedPlanOfAnotherSessionError) {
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
  const verbAt = verbIndexOf(argv);
  if (argv[2] === REPO_FLAG) enterRepository(argv[3], argv[verbAt]);
  const action = argv[verbAt] ?? "";
  const remaining = argv.slice(verbAt + 1);
  switch (action) {
    case "set":
      return runSet(sessionId, remaining);
    case "get":
      return runGet(remaining);
    case "show":
      return runShow();
    case "clear":
      return runClear(sessionId, remaining);
    case "resume":
      return runResume(sessionId, remaining);
    case "close":
      return runClose(sessionId);
    case "close-slice":
      return runCloseSlice(sessionId, remaining);
    case "reopen-slice":
      return runReopenSlice(sessionId, remaining);
    case "accept-changes":
      return runAcceptChanges(sessionId, remaining);
    case "adopt":
      return runAdopt(sessionId, remaining);
    case "check-plan":
      return runCheckPlan(remaining);
    case "plan-delta":
      return runPlanDelta(sessionId, remaining);
    case "cancel-delta":
      return runCancelDeltaVerb(sessionId, remaining);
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
    case "review":
      return runReview(sessionId, remaining);
    case "ready":
      return runReady(remaining);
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
var REPO_FLAG = "--repo";
function verbIndexOf(argv) {
  return argv[2] === REPO_FLAG ? 4 : 2;
}
function enterRepository(named, verb) {
  if (named === void 0 || named === "") throw new UsageError();
  const repository = path17.resolve(named);
  if (!isInsideGitRepository(repository)) throw new RefusedError(verb ?? REPO_FLAG, `${REPO_FLAG} ${named} is no git repository`);
  process.chdir(repository);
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
  if (pairsArm(pairs)) refuseArmingOutsideARepository(process.cwd());
  const stateFile = stateFileFor(process.cwd());
  if (pairsArm(pairs)) {
    refuseAStateClaimedByAnotherWorktree(stateFile, process.cwd());
    refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
  }
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const owner = foreignGateOwner(stateFile, sessionId);
    if (owner !== void 0 && pairsTouchAGateKey(pairs)) throw new GatesOwnedElsewhereError(owner);
    refuseADisplacedSession(stateFile, sessionId);
    const written = new Map(pairs.map(splitPair));
    refuseAutoWithoutAChange(stateFile, written);
    const preWriteSlice = readValue(stateFile, "active_slice") ?? "none";
    const armed = newlyArmedSliceOf(preWriteSlice, written);
    const switched = switchedSliceOf(preWriteSlice, written);
    const tracking = switched === void 0 ? [] : trackedArmingOf(stateFile, written, switched);
    const content = writeStatePairs(stateFile, [...pairs, ...runRepositoryPairOf(written), ...tracking], owner ?? sessionId);
    syncLiveAutoMarker(stateFile, content);
    logSet(sessionId, pairs);
    markArming(stateFile, sessionId, armed, content);
    process.stdout.write(content);
    return 0;
  });
}
function thinExecutionOf(stateFile, written) {
  return (written.get("execution") ?? readValue(stateFile, "execution")) === "thin";
}
function trackedArmingOf(stateFile, written, slice) {
  if (slice === CLOSING_SLICE || !thinExecutionOf(stateFile, written)) return [];
  const closed = closedSlicesOf(stateFile);
  if (closed.some((entry) => namesTheSameSlice(entry.slice, slice))) {
    throw new RefusedError("set", `slice ${slice} is closed; a closed slice is never armed again`);
  }
  const lost = closed.find((entry) => entry.sha !== "" && !isAncestorOfHead(process.cwd(), entry.sha));
  if (lost !== void 0) {
    throw new RefusedError("set", `slice ${lost.slice} was closed at ${lost.sha}, which is no longer in this branch; explain the difference before arming another slice`);
  }
  return [`started_slices=${startedValueWith(stateFile, slice)}`];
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
  const [flag, ...rest] = remaining;
  if (rest.length > 0 || flag !== void 0 && flag !== "--follow") throw new UsageError();
  const stateFile = armableStateFileFor(process.cwd());
  if (readValue(stateFile, "mode") !== "plan" || readValue(stateFile, "execution") !== "thin") {
    throw new RefusedError("verify", "verify receipts a slice of plan mode's thin execution; set mode=plan execution=thin first");
  }
  refuseGateWritesByAForeignSession(stateFile, sessionId);
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("verify", "no slice is armed");
  const held = resumeHoldRefusal(stateFile);
  if (held !== void 0) throw new RefusedError("verify", held);
  const stagedTree = stagedTreeOf(process.cwd());
  if (stagedTree !== void 0 && committedTreeOf(process.cwd()) !== void 0 && stagedTree !== committedTreeOf(process.cwd())) {
    throw new RefusedError("verify", "the git index holds staged changes (git add); verify records the working files, so ask the operator to commit or unstage what they staged first");
  }
  const unhooked = preCommitHookRefusal(process.cwd());
  if (unhooked !== void 0) throw new RefusedError("verify", unhooked);
  if (flag === "--follow") {
    const end = followVerify({ cwd: process.cwd(), stateFile, session: sessionId, slice });
    if (end.kind === "refused") throw new RefusedError("verify", end.reason);
    return end.exit;
  }
  const live = liveVerifyRefusal(stateFile);
  if (live !== void 0) throw new RefusedError("verify", live);
  announceIfDetached(slice);
  const outcome = verifySlice({
    cwd: process.cwd(),
    stateFile,
    session: sessionId,
    slice,
    announce: (running) => process.stderr.write(startNoticeOf(stateFile, slice, running))
  });
  if (outcome.kind === "refused") throw new RefusedError("verify", outcome.reason);
  const report2 = outcome.kind === "failed" ? outcome.runs : outcome.receipt.commands;
  process.stdout.write(report2.map(({ command, exit }) => `oso-state: verify ${slice}: ${command} exited ${exit}
`).join(""));
  if (outcome.kind === "failed") return 1;
  const exception = outcome.receipt.exception;
  process.stdout.write(exception === null ? `oso-state: verify ${slice}: green receipt recorded for tree ${outcome.receipt.tree}
` : `oso-state: verify ${slice}: Verify-exception receipted (${exception}) for tree ${outcome.receipt.tree}
`);
  const changed = changedPathsVsHead(process.cwd());
  if (changed === void 0) process.stdout.write(`oso-state: verify ${slice}: the files changed against HEAD could not be listed; review git status before committing
`);
  else if (changed.length > 0) process.stdout.write(`oso-state: verify ${slice}: files changed against HEAD, review each before committing and stop at any change you did not make:
${changed.map((file) => `  ${file}
`).join("")}`);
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
  const refusal = launchKnobRefusal({ slice, risk: knownRisk, ...launchPath }, readProfileKnobs(process.cwd()));
  if (refusal !== void 0) throw new RefusedError("applier-launch", refusal);
  const log = readLaunchLog(launchesFileFor(stateFile));
  const capRefusal = fixLaunchRefusal(log, readVerdicts(verdictsFileFor(stateFile)).entries, slice);
  if (capRefusal !== void 0) throw new RefusedError("applier-launch", capRefusal);
  const change = recordedStateValue(readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const launch2 = { slice, model, effort: knownEffort, risk: knownRisk, change, session, ...launchPath };
  if (!appendLaunch(launchesFileFor(stateFile), launch2)) {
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
  if (rest.length > 0 || flag !== void 0 && flag !== "--json" && flag !== "--reviews") throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  const planDigest = approvedPlanDigestOf(process.cwd());
  if (flag === "--reviews") {
    process.stdout.write(renderReviewReports(stateFile, planDigest));
    return 0;
  }
  const verdicts = readVerdicts(verdictsFileFor(stateFile));
  const activeSlice = activeSliceIn(stateFile);
  const launchesRead = { log: readLaunchLog(launchesFileFor(stateFile)), windowStart: launchWindowStartOf(verdicts.entries, activeSlice) };
  const metrics = verdictMetrics(verdicts, activeSlice, launchesRead, readUsage(usageFileFor(stateFile)));
  const thin = thinFindingsOf(stateFile, planDigest);
  const closing = closingEvidenceOf(process.cwd(), stateFile, planDigest);
  const review = planDigest === void 0 ? void 0 : reviewStandingOf(process.cwd(), stateFile, planDigest);
  const anyThin = thin.verify_exceptions.length > 0 || thin.out_of_plan.length > 0;
  const progress = sliceProgressOf(stateFile);
  const withProgress = progress === void 0 ? metrics : { ...metrics, closed_slices: progress.closed, planned_slices: progress.planned };
  const decided = decidedReportOf(process.cwd());
  const verify = verifyStatusOf(stateFile, planDigest);
  const fields = { ...withProgress, ...verify !== void 0 && { verify }, ...anyThin && { thin }, ...closing !== void 0 && { closing }, ...review !== void 0 && { review }, ...decided.kind !== "none" && { decided } };
  if (flag === "--json") process.stdout.write(`${JSON.stringify(fields)}
`);
  else process.stdout.write(renderSliceProgress(progress) + renderVerifyStatus(verify) + renderReportTable(metrics) + renderThinFindings(thin) + renderClosingEvidence(closing) + renderReviewStanding(review) + renderDecidedReport(decided));
  return 0;
}
function runReview(sessionId, remaining) {
  const [subject, finding, ...rest] = remaining;
  const recording = subject === "record" && finding === void 0;
  const recordFinding = subject === "left" ? recordLeft : subject === "settled" ? recordSettled : void 0;
  const text = rest.length > 0 ? "" : (finding ?? "").trim().replace(/\s+/gu, " ");
  if (!recording && (recordFinding === void 0 || text === "")) throw new UsageError();
  const planDigest = approvedPlanDigestOf(process.cwd());
  if (planDigest === void 0) throw new RefusedError("review", "no approved plan is held here, so there is nothing to store the review against");
  const place = { cwd: process.cwd(), stateFile: stateFileFor(process.cwd()), session: sessionId, planDigest };
  if (recordFinding !== void 0) {
    const refusal = recordFinding(place, text);
    if (refusal !== void 0) throw new RefusedError(`review ${subject}`, refusal);
    return 0;
  }
  const recorded = recordReview(place, readStdin());
  if ("refusal" in recorded) throw new RefusedError("review record", recorded.refusal);
  process.stdout.write(`oso-state: review stored; rounds counted for this plan: ${recorded.round}
`);
  return 0;
}
function sliceProgressOf(stateFile) {
  const closed = closedSlicesOf(stateFile).length;
  if (closed === 0 && startedSlicesOf(stateFile).length === 0) return void 0;
  return { closed, planned: plannedSlicesOf() };
}
function plannedSlicesOf() {
  try {
    return plannedSliceCountOf(process.cwd());
  } catch (error) {
    if (error instanceof PlanFailure) return 0;
    throw error;
  }
}
function renderSliceProgress(progress) {
  if (progress === void 0) return "";
  return `closed slices  ${progress.closed} of ${progress.planned === 0 ? "?" : progress.planned}
`;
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
function runClear(sessionId, remaining) {
  if (remaining.length > 1 || remaining[0] !== void 0 && remaining[0] !== "--force") throw new UsageError();
  const stateFile = stateFileFor(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const owner = foreignGateOwner(stateFile, sessionId);
    if (owner !== void 0 && remaining[0] !== "--force") {
      throw new RefusedError(
        "clear",
        `the state belongs to session ${owner}; \`oso-state --session <id> adopt\` takes its plan over, and clear with --force drops it only after the operator confirms that session no longer runs`
      );
    }
    clearStateFile(stateFile);
    clearLiveAutoMarker(stateFile);
    logEvent({ event: "clear", session: sessionId });
    return 0;
  });
}
function runResume(sessionId, remaining) {
  if (remaining.length > 1 || remaining[0] !== void 0 && remaining[0] !== "--owner-gone") throw new UsageError();
  const ownerGone = remaining[0] === "--owner-gone";
  const stateFile = stateFileFor(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
  const taken = [];
  withLock(stateFile, sessionId, () => {
    const content = liveRunContent(stateFile, "resume", "take over");
    const previous = stateValue(content, "session");
    if (previous !== sessionId && stateValue(content, "owner_ended") !== "true" && !ownerGone) {
      throw new RefusedError(
        "resume",
        `session ${previous} may still be running this unattended run and did not end; if the operator confirms it is gone, resume with --owner-gone`
      );
    }
    if (previous !== sessionId) {
      for (const sibling of stateFilesOfSession(previous).filter((one) => one !== stateFile)) {
        withLock(sibling, sessionId, () => {
          const read = readStateFile(sibling);
          if (read.kind === "ok" && stateValue(read.content, "session") === previous) {
            takeOverState(sibling, read.content, sessionId);
            taken.push(sibling);
          }
        });
      }
    }
    takeOverState(stateFile, content, sessionId);
    taken.push(stateFile);
  });
  for (const file of taken) holdIfChangedSinceCheckpoint(file, sessionId, readValue(file, "repo_path") || process.cwd());
  return 0;
}
function takeOverState(stateFile, content, sessionId) {
  const previous = stateValue(content, "session");
  if (previous !== sessionId) recordTakeover(stateFile, content, sessionId, previous);
  else {
    const approval = stateValue(content, "plan_approval");
    writeStatePairs(stateFile, approval === "approved" || approval === "pending" ? [`plan_approval_session=${sessionId}`] : [], sessionId, ["owner_ended"]);
  }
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
  mkdirSync8(stateRootDirectory(), { recursive: true });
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
  const stateFile = armableStateFileFor(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    const activeSlice = readValue(stateFile, "active_slice") ?? "none";
    if (activeSlice !== sliceId) {
      throw new RefusedError(`close-slice ${sliceId}`, `active_slice is ${activeSlice}, not ${sliceId}`);
    }
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = resumeHoldRefusal(stateFile);
    if (held !== void 0) throw new RefusedError(`close-slice ${sliceId}`, held);
    const thin = readValue(stateFile, "mode") === "plan" && readValue(stateFile, "execution") === "thin";
    if (thin && receiptGovernsSlice(process.cwd(), sliceId)) refuseClosingAnUncommittedThinSlice(stateFile, sessionId, sliceId);
    const patch = closeSlice();
    const head = headCommitOf(process.cwd());
    if (thin && head === "") throw new RefusedError(`close-slice ${sliceId}`, "this repository has no commit to record the slice against");
    const closedRecord = thin ? [`closed_slices=${closedValueWith(stateFile, sliceId, head)}`] : [];
    writeStatePairs(
      stateFile,
      [...Object.entries(patch).map(([key, value]) => `${key}=${value}`), ...closedRecord],
      sessionId
    );
    logEvent({ event: "close-slice", session: sessionId, command: sliceId });
    return 0;
  });
}
function runReopenSlice(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0];
  const stateFile = armableStateFileFor(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    if (closedSlicesOf(stateFile).some((entry) => namesTheSameSlice(entry.slice, sliceId))) {
      throw new RefusedError(`reopen-slice ${sliceId}`, "a closed slice is never reopened; add a new slice instead");
    }
    const started = startedSlicesOf(stateFile).find((entry) => namesTheSameSlice(entry, sliceId));
    if (started === void 0) throw new RefusedError(`reopen-slice ${sliceId}`, "that slice was never started, so nothing needs reopening");
    const revision = readValue(stateFile, "plan_revision") ?? "";
    if (!/^[0-9]+$/.test(revision)) throw new RefusedError(`reopen-slice ${sliceId}`, "no plan is held");
    const disarm = readValue(stateFile, "active_slice") === started ? ["active_slice=none"] : [];
    writeStatePairs(stateFile, [`started_slices=${startedValueWithout(stateFile, started)}`, `plan_revision=${Number(revision) + 1}`, "verify_green=false", ...disarm], sessionId);
    logEvent({ event: "slice-reopened", session: sessionId, command: sliceId });
    return 0;
  });
}
function runAcceptChanges(sessionId, remaining) {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = armableStateFileFor(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    refuseGateWritesByAForeignSession(stateFile, sessionId);
    if (acceptHeldChanges(stateFile, sessionId, process.cwd()) === "nothing-held") {
      throw new RefusedError("accept-changes", "no changes are held");
    }
    return 0;
  });
}
function runCheckPlan(remaining) {
  if (remaining.length !== 1) throw new UsageError();
  const { rows, notices } = checkPlanReport(process.cwd(), remaining[0]);
  process.stdout.write(`oso-state: check-plan: ${rows}`);
  process.stderr.write(notices.map((notice) => `oso-state: check-plan: ${notice}
`).join(""));
  return 0;
}
function runPlanDelta(sessionId, remaining) {
  if (remaining.length !== 1) throw new UsageError();
  process.stdout.write(planDeltaReport(process.cwd(), sessionId, remaining[0]));
  return 0;
}
function runCancelDeltaVerb(sessionId, remaining) {
  if (remaining.length > 0) throw new UsageError();
  return runCancelDelta(process.cwd(), sessionId);
}
function runAdopt(sessionId, remaining) {
  let from;
  let ownerGone = false;
  for (let index = 0; index < remaining.length; index += 1) {
    const argument = remaining[index];
    if (argument === "--owner-gone" && !ownerGone) ownerGone = true;
    else if (argument === "--from" && from === void 0 && remaining[index + 1] !== void 0) from = sanitizeSession(remaining[index += 1]);
    else throw new UsageError();
  }
  if (from === "") throw new UsageError();
  const hostSession = sanitizeHostSession(process.env["OSO_HOST_SESSION"] ?? "") || void 0;
  const outcome = adoptState({ cwd: process.cwd(), session: sessionId, from, ownerGone, hostSession });
  if (outcome.kind === "refused") throw new RefusedError("adopt", outcome.reason);
  process.stdout.write(`oso-state: adopt: took over the plan of session ${outcome.from}
`);
  if (outcome.held !== void 0) {
    process.stdout.write(`oso-state: adopt: ${resumeHoldRefusal(outcome.stateFile) ?? outcome.held}
`);
  }
  return 0;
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
  const patternsFile = denyPatternsFileIn(process.cwd());
  mkdirSync8(stateRootDirectory(), { recursive: true });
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
    writeFileAtomically(path17.dirname(patternsFile), patternsFile, content, ".patterns.");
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
  mkdirSync8(stateRootDirectory(), { recursive: true });
  return withLock(stateFile, sessionId, () => {
    if (park) parkLiveRun(stateFile, sessionId);
    appendJournal(journalFileFor(process.cwd()), `env-report: ${text}`);
    logEvent({ event: "env-report", session: sessionId, command: text });
    return 0;
  });
}
function parkLiveRun(stateFile, sessionId) {
  refuseADisplacedSession(stateFile, sessionId);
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
  return readFileSync5(0, "utf8");
}
function sanitizeSession(raw) {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}
function sanitizeHostSession(raw) {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

// core/src/bin/oso-state.ts
process.exit(main(process.argv.slice(2)));
