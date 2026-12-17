import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { JsonParseError, readJsonFile } from "./json.ts";
import {
  applierTiersSharingAModel,
  EDIT_CONTROL_BOUNDING_A_REACH,
  editControlDenies,
  EVERY_AGENT_ON_THE_HOST_SESSION_MODEL,
  HARNESS_EXTERNAL_DIRECTORIES,
  externalDirectoryGrantsIn,
  harnessGrantPostureOf,
  hostSurfacesReachedBy,
  installedAgentModels,
  isPlainObject,
  mcpServerWildcard,
  openCodeAgentModels,
  OWNED_MCP_NAMES,
  OWNED_PERMISSION_VALUES,
  OWNED_SKILL_MODES,
  OWNED_SKILL_VERDICT,
  REACHES_THE_EDIT_CONTROL_BOUNDS,
  type AgentModels,
  type ConfigDocument,
  type ReachedSurface,
} from "./opencode-config.ts";
import { GLOBAL_MARKER_END, GLOBAL_MARKER_START, opencodePathsFor } from "./opencode.ts";
import { OPENCODE_BINARY_NAME, type OpenCodeHostProbes } from "./opencode-host.ts";
import { HOST_LOAD_PROBE_ARGS, pluginLoadProofOf } from "./opencode-load-proof.ts";
import {
  ENGRAM_BINARY_NAME,
  EXPECTED_SKILL_WRAPPER_COUNT,
  installerOwnedTargets,
  installOpenCode,
  openCodePayloadSources,
} from "./opencode-install.ts";
import { openCodeInstallTargets } from "./opencode-install-layout.ts";
import { openCodeTrustReading, OPENCODE_TRUST_FILE_COUNT, trustDivergenceLine } from "./opencode-trust.ts";
import { isAboveTestedVersion, meetsVersionFloor, SUPPORTED_OPENCODE_VERSION } from "./pins.ts";
import { modelOverridesTheTierCannotRank, ProfileMirrorRefusedError, profileRolesOf, readProfile, type ProfileReading } from "./profile.ts";
import { VerifyReport, type CommandOutcome } from "./report.ts";
import { firstExecutableOnPath } from "./verify-claude.ts";
import { AGENT_ROLES } from "../prose/routes.ts";
import { filesHoldTheSameBytes, isDirectory, isReadableRegularFile } from "../state/store.ts";

export const OPENCODE_NOT_ON_PATH = "opencode-not-on-path";

const VERSION_ROW_SKIP = "OpenCode CLI version — opencode is not on PATH, so the installed pin could not be probed";

const LOCAL_CHECKS_SECTION = "local checks:";

const PLUGIN_LOAD_ROW_SKIP = "OpenCode plugin loads on the host — opencode is not on PATH, so the installed plugin could not be loaded";

const FIXTURE_ROWS_SKIP = "the fixture-based artifact checks — the isolated install could not complete";

const REACHABLE_BEYOND_THE_TWINS_LIST = "reachable beyond the twin's list:";

export const OPERATOR_CONFIG_PROBE = {
  theme: "oso-verify-operator-theme",
  sessionModel: "oso-verify/operator-session-model",
  sessionSmallModel: "oso-verify/operator-session-small-model",
  permissionKey: "read",
  permissionVerdict: "allow",
  mcpServerName: "oso-verify-operator-server",
  mcpServerCommand: ["operator-cli"],
  agentName: "oso-verify-operator-agent",
  agentModel: "oso-verify/operator-pinned-model",
} as const;

const OPERATOR_GLOBAL_PROSE = "oso-verify operator prose the installer must not touch";

const EXPECTED_MODE_COMMAND_COUNT = 4;
const MODE_COMMAND_AGENT_ROUTE = "build";

export type LocalCheckRowKind = "host" | "config" | "artifact" | "repository";

export type LocalCheckRow = Readonly<{ name: string; kind: LocalCheckRowKind }>;

export const HARNESS_EXTERNAL_DIRECTORY_REACH_ROW =
  "harness external directories reach no auto-executed host surface the edit control leaves open";
export const INSTALLED_EXTERNAL_DIRECTORY_REACH_ROW =
  "the installed config's own external directory grants reach no auto-executed host surface the edit control leaves open";

export const OPENCODE_LOCAL_CHECK_ROWS: readonly LocalCheckRow[] = [
  { name: "OpenCode CLI version", kind: "host" },
  { name: HARNESS_EXTERNAL_DIRECTORY_REACH_ROW, kind: "config" },
  { name: "isolated fixture install", kind: "artifact" },
  { name: "OpenCode config contract", kind: "config" },
  { name: INSTALLED_EXTERNAL_DIRECTORY_REACH_ROW, kind: "config" },
  { name: "operator config keys survive an install", kind: "config" },
  { name: "agent model keys from the profile", kind: "config" },
  { name: "eight skill wrappers and the shared skill directory installed", kind: "artifact" },
  { name: "agent contracts installed", kind: "artifact" },
  { name: "owned MCP servers closed on every installed agent", kind: "artifact" },
  { name: "mode commands installed and routed", kind: "artifact" },
  { name: "plugin entry, modules and routes installed", kind: "artifact" },
  { name: "installed plugin loads on the host", kind: "artifact" },
  { name: "Engram plugin file installed", kind: "artifact" },
  { name: "global guidance installed", kind: "config" },
  { name: "operator global prose survives an install", kind: "config" },
  { name: "installer-owned targets recorded", kind: "artifact" },
  { name: "published gate bytes as installed", kind: "artifact" },
  { name: "an install outside the named home is refused", kind: "artifact" },
  { name: "OpenCode plugin typecheck", kind: "repository" },
  { name: "OpenCode plugin test suite", kind: "repository" },
  { name: "repository shell syntax", kind: "repository" },
];

const SHELL_SYNTAX_SOURCES: readonly Readonly<{ directory: readonly string[]; suffix: string }>[] = [
  { directory: ["bootstrap"], suffix: ".sh" },
  { directory: ["bootstrap", "lib"], suffix: ".sh" },
  { directory: ["tools"], suffix: ".sh" },
  { directory: ["tests"], suffix: ".sh" },
  { directory: ["tests", "fixtures"], suffix: ".sh" },
];

const SHELL_SYNTAX_EXTRA_SOURCES: readonly (readonly string[])[] = [["plugin", "git-hooks", "pre-commit"]];

const FIXTURE_SHIMS_DIRECTORY = "shims";
const FIXTURE_SHIM_MODE = 0o700;
const FIXTURE_ENGRAM_SHIM = [
  "#!/bin/sh",
  'case "$*" in',
  "  \"setup --help\") printf 'usage: engram setup [<agent>] (claude-code, opencode, ...)\\n'; exit 0 ;;",
  '  "setup opencode")',
  '    mkdir -p "$HOME/.config/opencode/plugins"',
  "    printf 'export default { id: \"fixture-engram\", setup: async () => () => {} }\\n' > \"$HOME/.config/opencode/plugins/engram.ts\"",
  "    exit 0 ;;",
  "  *) exit 64 ;;",
  "esac",
  "",
].join("\n");

export const NO_AGENT_MODEL_KEY_NAMED = `none, so ${EVERY_AGENT_ON_THE_HOST_SESSION_MODEL}`;
export const NO_CONFIG_THIS_ROW_CAN_READ = "the installed config could not be read, so no agent model key was taken from it";
export const NO_PROFILE_MIRROR_FOR_THIS_REPOSITORY = "no profile mirror for this repository";

const FRONT_MATTER_DELIMITER = "---";
const PERMISSION_BLOCK_HEADING = "permission:";
const SHARED_SKILL_DIRECTORY = "_shared";
const PERMISSION_VERDICT_LINE = /^ {2}(\S+): (\S+)$/;

const PLUGIN_BUNDLE_FILE = "oso-code.js";
const PLUGIN_LOAD_PROBE_TIMEOUT_MILLISECONDS = 30_000;

const FIXTURE_PREFIX = "oso-opencode-verify.";
const TEMPORARY_PARENT_UNAVAILABLE = "temporary-parent-unavailable";
const DECOY_CONFIG_TEXT = '{"theme":"decoy"}';

export type VerifyOpenCodeInput = Readonly<{
  homeDirectory: string;
  repositoryRoot: string;
  workingDirectory: string;
  environment: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  host: OpenCodeHostProbes;
}>;

export type InstalledOpenCodeTree = Readonly<{ root: string; home: string; configHome: string }>;

export type FixtureStaging = Readonly<{ kind: "ready"; tree: InstalledOpenCodeTree } | { kind: "failed"; result: string }>;

export function verifyOpenCode(input: VerifyOpenCodeInput): CommandOutcome {
  const report = new VerifyReport();
  report.section(LOCAL_CHECKS_SECTION);
  checkPinnedOpenCodeVersion(report, input.host);
  report.check(
    HARNESS_EXTERNAL_DIRECTORY_REACH_ROW,
    externalDirectoryReachTheEditControlBounds(HARNESS_EXTERNAL_DIRECTORIES),
    harnessExternalDirectoryReach(HARNESS_EXTERNAL_DIRECTORIES),
  );

  const staged = stageOpenCodeFixture(input);
  if (staged.kind === "failed") {
    report.check("isolated fixture install", "ready", staged.result);
    report.skip(FIXTURE_ROWS_SKIP);
  } else {
    report.check("isolated fixture install", "ready", "ready");
    try {
      checkInstalledTree(report, input, staged.tree);
    } finally {
      rmSync(staged.tree.root, { recursive: true, force: true });
    }
  }

  checkPluginWorkspaceBar(report, input);
  checkRepositoryShellSyntax(report, input);
  return { report: report.render(), exitCode: report.exitCode };
}

function checkInstalledTree(report: VerifyReport, input: VerifyOpenCodeInput, tree: InstalledOpenCodeTree): void {
  const sources = openCodePayloadSources(input.repositoryRoot);
  const configFile = path.join(tree.configHome, "opencode.json");
  const globalFile = path.join(tree.configHome, "AGENTS.md");
  report.check("OpenCode config contract", "valid", openCodeConfigStatus(configFile));
  report.check(
    INSTALLED_EXTERNAL_DIRECTORY_REACH_ROW,
    externalDirectoryReachTheEditControlBounds(installedExternalDirectoryGrants(configFile)),
    installedExternalDirectoryReach(configFile),
  );
  report.check("operator config keys survive an install", "preserved", openCodeOperatorKeysStatus(configFile));
  report.check(
    "agent model keys from the profile",
    profiledAgentModelLine(configFile, input.workingDirectory),
    installedAgentModelLine(configFile, input.workingDirectory),
  );
  for (const declared of modelsTheTierCannotRankIn(input.workingDirectory)) report.note(declared);
  for (const shared of applierTiersOnOneModelIn(configFile, input.workingDirectory)) report.note(shared);
  report.check("eight skill wrappers and the shared skill directory installed", "exact", openCodeSkillStatus(input.repositoryRoot, tree.configHome));
  report.check("agent contracts installed", "exact", openCodeAgentStatus(input.repositoryRoot, tree.configHome));
  report.check("owned MCP servers closed on every installed agent", "closed", openCodeAgentMcpSurfaceStatus(tree.configHome));
  noteServersBeyondTheOwnedSet(report, configFile, tree.configHome);
  report.check("mode commands installed and routed", "exact", openCodeCommandStatus(input.repositoryRoot, tree.configHome));
  report.check("plugin entry, modules and routes installed", "exact", openCodePluginStatus(input.repositoryRoot, tree.configHome));
  checkInstalledPluginLoads(report, input, tree);
  report.check("Engram plugin file installed", "present", openCodeEngramStatus(tree.configHome));
  report.check("global guidance installed", "exact", openCodeGlobalStatus(globalFile, readFileSync(sources.global, "utf8")));
  report.check("operator global prose survives an install", "preserved", openCodeOperatorGlobalStatus(globalFile, operatorGlobalSeed()));
  report.check("installer-owned targets recorded", "installer-owned", openCodeRegistryStatus(tree.home, tree.configHome));
  report.check("published gate bytes as installed", "verified", openCodeTrustBytesStatus(sources.publishedHashes, tree.configHome));
  report.check("an install outside the named home is refused", "refused", openCodeConfigHomeGuardStatus(input, tree));
}

export function harnessExternalDirectoryReach(patterns: readonly string[]): string {
  return reachReading(patterns, hostSurfacesReachedBy(patterns));
}

export function externalDirectoryReachTheEditControlBounds(patterns: readonly string[]): string {
  return reachReading(
    patterns,
    REACHES_THE_EDIT_CONTROL_BOUNDS.filter(({ pattern }) => patterns.includes(pattern)),
  );
}

function reachReading(patterns: readonly string[], covered: readonly ReachedSurface[]): string {
  if (covered.length === 0) return patterns.join(" ");
  const reaches = namedList("reaches", covered.map(({ pattern, surface }) => `${pattern} covers ${surface}`));
  const bounded = covered.every(({ surface }) => editControlDenies(surface));
  return bounded ? `${reaches}; ${EDIT_CONTROL_BOUNDING_A_REACH}` : reaches;
}

export function installedExternalDirectoryReach(configFile: string): string {
  return harnessExternalDirectoryReach(installedExternalDirectoryGrants(configFile));
}

function installedExternalDirectoryGrants(configFile: string): readonly string[] {
  return externalDirectoryGrantsIn(readableConfigDocument(configFile));
}

export function modelsTheTierCannotRankIn(workingDirectory: string): readonly string[] {
  const reading = profileForTheRow(workingDirectory);
  return reading.kind === "refused" ? [] : modelOverridesTheTierCannotRank(profileRolesOf(reading.profile));
}

const TIER_LIST = new Intl.ListFormat("en", { type: "conjunction" });

export function applierTiersOnOneModelIn(configFile: string, workingDirectory: string): readonly string[] {
  const reading = profileForTheRow(workingDirectory);
  const document = readableConfigDocument(configFile);
  if (reading.kind === "refused" || document === undefined) return [];
  const agentModels = openCodeAgentModels(document, profileRolesOf(reading.profile));
  return applierTiersSharingAModel(agentModels).map(
    ({ tiers, model }) => `applier tiers ${TIER_LIST.format(tiers)} resolve to the same model ${model}`,
  );
}

function noteServersBeyondTheOwnedSet(report: VerifyReport, configFile: string, configHome: string): void {
  const reachable = openCodeServersReachableBeyondTheOwnedSet(configFile, configHome);
  if (reachable.length === 0) return;
  report.note(`${REACHABLE_BEYOND_THE_TWINS_LIST} ${reachable.join(", ")}`);
}

function checkPinnedOpenCodeVersion(report: VerifyReport, host: OpenCodeHostProbes): void {
  const version = openCodeVersionStatus(host);
  if (version === OPENCODE_NOT_ON_PATH) {
    report.skip(VERSION_ROW_SKIP);
    return;
  }
  if (!meetsVersionFloor(host.version, SUPPORTED_OPENCODE_VERSION)) {
    report.check("OpenCode CLI version", `${SUPPORTED_OPENCODE_VERSION} or newer`, version, `npm install --global opencode-ai@${SUPPORTED_OPENCODE_VERSION}`);
    return;
  }
  report.check("OpenCode CLI version", version, version);
  if (host.versionNote !== undefined) report.note(host.versionNote);
  if (isAboveTestedVersion(host.version, SUPPORTED_OPENCODE_VERSION)) {
    report.note(`OpenCode ${version} is newer than the ${SUPPORTED_OPENCODE_VERSION} this release was verified against, so the rows below are asserted against a host nothing here measured`);
  }
}

export function stageOpenCodeFixture(input: VerifyOpenCodeInput): FixtureStaging {
  const parent = input.environment["TMPDIR"] ?? tmpdir();
  if (!isDirectory(parent)) return { kind: "failed", result: TEMPORARY_PARENT_UNAVAILABLE };
  const root = mkdtempSync(path.join(parent, FIXTURE_PREFIX));
  const home = path.join(root, "home");
  const configHome = path.join(home, ".config", "opencode");
  mkdirSync(configHome, { recursive: true });
  writeFileSync(path.join(configHome, "opencode.json"), `${JSON.stringify(operatorConfigSeed(), null, 2)}\n`);
  writeFileSync(path.join(configHome, "AGENTS.md"), operatorGlobalSeed());
  writeFixtureEngramShim(fixtureShimsIn(root));

  const outcome = installOpenCode({
    homeDirectory: home,
    repositoryRoot: input.repositoryRoot,
    workingDirectory: input.workingDirectory,
    environment: fixtureEnvironmentFor(input.environment, home, root),
    platform: input.platform,
    host: { version: SUPPORTED_OPENCODE_VERSION },
    assumeYes: true,
    installImpeccable: false,
    installGitHook: false,
  });
  if (outcome.exitCode === 0) return { kind: "ready", tree: { root, home, configHome } };
  rmSync(root, { recursive: true, force: true });
  return { kind: "failed", result: `install-failed:${lastReportLine(outcome.report)}` };
}

function fixtureShimsIn(root: string): string {
  return path.join(root, FIXTURE_SHIMS_DIRECTORY);
}

export function writeFixtureEngramShim(directory: string): string {
  mkdirSync(directory, { recursive: true });
  const shim = path.join(directory, ENGRAM_BINARY_NAME);
  writeFileSync(shim, FIXTURE_ENGRAM_SHIM);
  chmodSync(shim, FIXTURE_SHIM_MODE);
  return shim;
}

function fixtureEnvironmentFor(environment: NodeJS.ProcessEnv, home: string, root: string): NodeJS.ProcessEnv {
  const inherited = environment["PATH"] ?? "";
  const shims = fixtureShimsIn(root);
  return {
    ...environment,
    PATH: inherited === "" ? shims : `${shims}${path.delimiter}${inherited}`,
    HOME: home,
    USERPROFILE: home,
    TMPDIR: path.join(root, "tmp"),
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
  };
}

export function openCodeVersionStatus(host: OpenCodeHostProbes): string {
  return host.version ?? host.versionNote ?? OPENCODE_NOT_ON_PATH;
}

export function openCodeConfigStatus(configFile: string): string {
  const read = readConfigDocument(configFile);
  if (read.kind === "missing") return "missing";
  if (read.kind === "unparseable" || !isPlainObject(read.value)) return "malformed";
  const document = read.value;
  if (!Array.isArray(document["plugin"])) return "malformed";
  const servers = document["mcp"];
  if (servers !== undefined && !isPlainObject(servers)) return "malformed";
  for (const server of Object.values(isPlainObject(servers) ? servers : {})) {
    if (!isPlainObject(server) || "env" in server) return "malformed";
  }
  const permission = isPlainObject(document["permission"]) ? document["permission"] : {};
  const skills = isPlainObject(permission["skill"]) ? permission["skill"] : {};
  if (OWNED_SKILL_MODES.some((mode) => skills[mode] !== OWNED_SKILL_VERDICT)) return "malformed";
  for (const grantBoundTool of ["oso_plan_approve", "oso_plan_cancel"] as const) {
    if (permission[grantBoundTool] !== OWNED_PERMISSION_VALUES[grantBoundTool]) return "malformed";
  }
  const externalDirectories = isPlainObject(permission["external_directory"]) ? permission["external_directory"] : {};
  const posture = harnessGrantPostureOf(externalDirectories);
  return posture === "as installed" ? "valid" : posture;
}

export function operatorConfigSeed(): ConfigDocument {
  return {
    theme: OPERATOR_CONFIG_PROBE.theme,
    model: OPERATOR_CONFIG_PROBE.sessionModel,
    small_model: OPERATOR_CONFIG_PROBE.sessionSmallModel,
    permission: { [OPERATOR_CONFIG_PROBE.permissionKey]: OPERATOR_CONFIG_PROBE.permissionVerdict },
    mcp: {
      [OPERATOR_CONFIG_PROBE.mcpServerName]: {
        type: "local",
        command: [...OPERATOR_CONFIG_PROBE.mcpServerCommand],
        enabled: true,
        environment: {},
      },
    },
    agent: { [OPERATOR_CONFIG_PROBE.agentName]: { model: OPERATOR_CONFIG_PROBE.agentModel } },
  };
}

export function openCodeOperatorKeysStatus(configFile: string): string {
  const read = readConfigDocument(configFile);
  if (read.kind === "missing") return "missing";
  if (read.kind === "unparseable" || !isPlainObject(read.value)) return "dropped";
  const document = read.value;
  if (document["theme"] !== OPERATOR_CONFIG_PROBE.theme) return "dropped";
  if (document["model"] !== OPERATOR_CONFIG_PROBE.sessionModel) return "dropped";
  if (document["small_model"] !== OPERATOR_CONFIG_PROBE.sessionSmallModel) return "dropped";
  const permission = isPlainObject(document["permission"]) ? document["permission"] : {};
  if (permission[OPERATOR_CONFIG_PROBE.permissionKey] !== OPERATOR_CONFIG_PROBE.permissionVerdict) return "dropped";
  const servers = isPlainObject(document["mcp"]) ? document["mcp"] : {};
  const server = servers[OPERATOR_CONFIG_PROBE.mcpServerName];
  if (!isPlainObject(server)) return "dropped";
  if (JSON.stringify(server["command"]) !== JSON.stringify(OPERATOR_CONFIG_PROBE.mcpServerCommand)) return "dropped";
  const agents = isPlainObject(document["agent"]) ? document["agent"] : {};
  const operatorAgent = agents[OPERATOR_CONFIG_PROBE.agentName];
  if (!isPlainObject(operatorAgent) || operatorAgent["model"] !== OPERATOR_CONFIG_PROBE.agentModel) return "dropped";
  return "preserved";
}

type ProfileRowReading = Readonly<{ kind: "read"; profile: ProfileReading } | { kind: "refused"; reason: string }>;

function profileForTheRow(workingDirectory: string): ProfileRowReading {
  try {
    return { kind: "read", profile: readProfile(workingDirectory) };
  } catch (error) {
    if (!(error instanceof ProfileMirrorRefusedError)) throw error;
    return { kind: "refused", reason: error.message };
  }
}

export function profiledAgentModelLine(configFile: string, workingDirectory: string): string {
  const reading = profileForTheRow(workingDirectory);
  if (reading.kind === "refused") return reading.reason;
  if (reading.profile.kind === "unmirrored") return unmirroredAgentModelLine(installedLineOf(configFile));
  const document = readableConfigDocument(configFile);
  if (document === undefined) return "an installed config this row can read";
  return agentModelLine(openCodeAgentModels(document, reading.profile.roles));
}

export function installedAgentModelLine(configFile: string, workingDirectory: string): string {
  const reading = profileForTheRow(workingDirectory);
  if (reading.kind === "read" && reading.profile.kind === "unmirrored") return unmirroredAgentModelLine(installedLineOf(configFile));
  return installedLineOf(configFile);
}

export function unmirroredAgentModelLine(installedLine: string): string {
  return `${NO_PROFILE_MIRROR_FOR_THIS_REPOSITORY}; the installed config carries: ${installedLine}`;
}

function installedLineOf(configFile: string): string {
  const document = readableConfigDocument(configFile);
  if (document === undefined) return NO_CONFIG_THIS_ROW_CAN_READ;
  return agentModelLine(installedAgentModels(document));
}

function readableConfigDocument(configFile: string): ConfigDocument | undefined {
  const read = readConfigDocument(configFile);
  return read.kind === "parsed" && isPlainObject(read.value) ? read.value : undefined;
}

function agentModelLine(agentModels: AgentModels): string {
  const named = Object.keys(agentModels).sort();
  return named.length === 0 ? NO_AGENT_MODEL_KEY_NAMED : named.map((agent) => `${agent}=${agentModels[agent]}`).join(" ");
}

export function operatorGlobalSeed(): string {
  return `# Personal OpenCode rules\n\n${OPERATOR_GLOBAL_PROSE}\n`;
}

export function openCodeGlobalStatus(globalFile: string, expectedBody: string): string {
  if (!isReadableRegularFile(globalFile)) return "missing";
  const installed = markerRegionBodyOf(readFileSync(globalFile, "utf8"));
  if (installed === undefined) return "malformed";
  return withoutTrailingNewlines(installed) === withoutTrailingNewlines(expectedBody) ? "exact" : "divergent";
}

export function openCodeOperatorGlobalStatus(globalFile: string, seedText: string): string {
  if (!isReadableRegularFile(globalFile)) return "missing";
  const seedRecords = seedText.split("\n").length - 1;
  const head = readFileSync(globalFile, "utf8").split("\n").slice(0, seedRecords).join("\n");
  return `${head}\n` === seedText ? "preserved" : "rewritten";
}

export function openCodeSkillStatus(repositoryRoot: string, configHome: string): string {
  const sources = openCodePayloadSources(repositoryRoot);
  const wrappers = osoPrefixedNames(sources.skills).filter((name) => isReadableRegularFile(path.join(sources.skills, name, "SKILL.md")));
  const divergent = wrappers.filter((name) => !treesHoldTheSameBytes(path.join(sources.skills, name), path.join(configHome, "skill", name)));
  if (wrappers.length !== EXPECTED_SKILL_WRAPPER_COUNT) return `wrapper-count:${wrappers.length}`;
  if (divergent.length > 0) return namedList("divergent", divergent);
  const unpublished = installedSkillsBeyond(path.join(configHome, "skill"), wrappers);
  if (unpublished.length > 0) return namedList("unknown", unpublished);
  return treesHoldTheSameBytes(sources.sharedSkills, path.join(configHome, "skill", SHARED_SKILL_DIRECTORY)) ? "exact" : "shared-differs";
}

function installedSkillsBeyond(installedSkills: string, published: readonly string[]): readonly string[] {
  return directoryEntryNames(installedSkills).filter((name) => name !== SHARED_SKILL_DIRECTORY && !published.includes(name));
}

export function openCodeAgentStatus(repositoryRoot: string, configHome: string): string {
  const sources = openCodePayloadSources(repositoryRoot);
  const published = osoPrefixedMarkdownNames(sources.agents);
  const installed = osoPrefixedMarkdownNames(path.join(configHome, "agent"));
  const divergent = published.filter((name) => !filesHoldTheSameBytes(path.join(sources.agents, name), path.join(configHome, "agent", name)));
  if (published.length !== installed.length) return `count:${published.length}!=${installed.length}`;
  return divergent.length === 0 ? "exact" : namedList("divergent", divergent);
}

export function openCodeAgentMcpSurfaceStatus(configHome: string): string {
  const installedAgents = path.join(configHome, "agent");
  const contracts = osoPrefixedMarkdownNames(installedAgents);
  if (contracts.length !== AGENT_ROLES.length) return `count:${contracts.length}!=${AGENT_ROLES.length}`;
  const reachable = contracts.flatMap((name) => reachableServersOf(path.join(installedAgents, name), name));
  return reachable.length === 0 ? "closed" : namedList("open", reachable);
}

export function openCodeServersReachableBeyondTheOwnedSet(configFile: string, configHome: string): readonly string[] {
  const ownedServers: readonly string[] = OWNED_MCP_NAMES;
  const denials = agentPermissionDenialsIn(configHome);
  return declaredMcpServerNames(configFile)
    .filter((server) => !ownedServers.includes(server))
    .map(mcpServerWildcard)
    .map((wildcard) => ({ wildcard, agents: denials.filter((denied) => !denied.has(wildcard)).length }))
    .filter((reachable) => reachable.agents > 0)
    .map((reachable) => `${reachable.wildcard} (${reachable.agents} of ${denials.length} agents)`);
}

function declaredMcpServerNames(configFile: string): readonly string[] {
  const document = readableConfigDocument(configFile);
  const servers = document === undefined ? undefined : document["mcp"];
  return isPlainObject(servers) ? Object.keys(servers) : [];
}

function agentPermissionDenialsIn(configHome: string): readonly ReadonlySet<string>[] {
  const installedAgents = path.join(configHome, "agent");
  return osoPrefixedMarkdownNames(installedAgents).map((name) =>
    deniedPermissionKeysOf(readFileSync(path.join(installedAgents, name), "utf8")),
  );
}

function reachableServersOf(agentContract: string, name: string): string[] {
  const role = AGENT_ROLES.find((candidate) => `${candidate.id}.md` === name);
  if (role === undefined) return [`${name}:names-no-role`];
  const denied = deniedPermissionKeysOf(readFileSync(agentContract, "utf8"));
  return OWNED_MCP_NAMES.filter(
    (server) => !role.opencode.mcpServersTheClaudeTwinLists.includes(server) && !denied.has(mcpServerWildcard(server)),
  ).map((server) => `${name}:${mcpServerWildcard(server)}`);
}

function deniedPermissionKeysOf(agentContract: string): ReadonlySet<string> {
  const denied = new Set<string>();
  let insideThePermissionBlock = false;
  for (const line of frontMatterLinesOf(agentContract)) {
    if (line === PERMISSION_BLOCK_HEADING) {
      insideThePermissionBlock = true;
      continue;
    }
    if (!insideThePermissionBlock) continue;
    const verdict = PERMISSION_VERDICT_LINE.exec(line);
    if (verdict === null) continue;
    if (verdict[2] === "deny") denied.add(verdict[1] as string);
  }
  return denied;
}

function frontMatterLinesOf(agentContract: string): readonly string[] {
  const lines = agentContract.split("\n");
  if (lines[0] !== FRONT_MATTER_DELIMITER) return [];
  const closing = lines.indexOf(FRONT_MATTER_DELIMITER, 1);
  return closing === -1 ? [] : lines.slice(1, closing);
}

export function openCodeCommandStatus(repositoryRoot: string, configHome: string): string {
  const sources = openCodePayloadSources(repositoryRoot);
  const published = osoPrefixedMarkdownNames(sources.commands);
  const divergent = published.filter((name) => !filesHoldTheSameBytes(path.join(sources.commands, name), path.join(configHome, "command", name)));
  if (published.length !== EXPECTED_MODE_COMMAND_COUNT) return `count:${published.length}`;
  if (divergent.length > 0) return namedList("divergent", divergent);
  for (const mode of OWNED_SKILL_MODES) {
    const route = agentRouteOf(path.join(configHome, "command", `${mode}.md`));
    if (route !== MODE_COMMAND_AGENT_ROUTE) return `route:${mode}=${route === "" ? "empty" : route}`;
  }
  return "exact";
}

export function openCodePluginStatus(repositoryRoot: string, configHome: string): string {
  const sources = openCodePayloadSources(repositoryRoot);
  if (!filesHoldTheSameBytes(sources.pluginBundle, path.join(configHome, "plugin", PLUGIN_BUNDLE_FILE))) return "entry-divergent";
  const unbundled = directoryEntryNames(path.join(configHome, "plugin")).filter((name) => name.endsWith(".ts") || name === "oso");
  return unbundled.length === 0 ? "exact" : `unbundled-sources:${unbundled.length}`;
}

function checkInstalledPluginLoads(report: VerifyReport, input: VerifyOpenCodeInput, tree: InstalledOpenCodeTree): void {
  const binary = firstExecutableOnPath(input.environment, OPENCODE_BINARY_NAME);
  if (binary === undefined) {
    report.skip(PLUGIN_LOAD_ROW_SKIP);
    return;
  }
  report.check("installed plugin loads on the host", "loaded", openCodePluginLoadStatus(binary, fixtureEnvironmentFor(input.environment, tree.home, tree.root), tree.root));
}

export function openCodePluginLoadStatus(binary: string, environment: NodeJS.ProcessEnv, projectDirectory: string): string {
  const run = spawnSync(binary, [...HOST_LOAD_PROBE_ARGS], {
    cwd: projectDirectory,
    env: { ...environment, PWD: projectDirectory },
    encoding: "utf8",
    timeout: PLUGIN_LOAD_PROBE_TIMEOUT_MILLISECONDS,
  });
  if (run.error !== undefined || run.status !== 0) return `probe-failed: ${run.error?.message ?? run.signal ?? `exit ${run.status}`}`;
  const proof = pluginLoadProofOf(`${run.stdout}${run.stderr}`, PLUGIN_BUNDLE_FILE);
  if (proof.failedLines.length > 0) return namedList("failed", proof.failedLines);
  return proof.loadedLines.length === 1 ? "loaded" : `loading-lines:${proof.loadedLines.length}`;
}

export function openCodeEngramStatus(configHome: string): string {
  return isReadableRegularFile(path.join(configHome, "plugins", "engram.ts")) ? "present" : "missing";
}

export function openCodeRegistryStatus(home: string, configHome: string): string {
  const paths = opencodePathsFor(home, { XDG_CONFIG_HOME: path.dirname(configHome) });
  const targets = openCodeInstallTargets(paths);
  if (!isReadableRegularFile(targets.ownerRegistry)) return "missing";
  const owned = new Set(installerOwnedTargets(targets.ownerRegistry));
  const expected = [
    paths.configFile,
    paths.globalFile,
    targets.skills,
    targets.agents,
    targets.commands,
    targets.plugin,
    path.join(targets.stateBin, "oso-state"),
    path.join(targets.gitHooks, "pre-commit"),
  ];
  const missing = expected.filter((target) => installedTargetExists(target) && !owned.has(target)).map((target) => relativeToHome(target, home));
  return missing.length === 0 ? "installer-owned" : namedList("missing", missing);
}

export function openCodeTrustBytesStatus(publishedHashes: string, configHome: string): string {
  const reading = openCodeTrustReading(publishedHashes, "installed", configHome);
  if (reading.divergences.length > 0) return `bad:${foldedLines(reading.divergences.map(trustDivergenceLine))}`;
  return reading.filesRead === OPENCODE_TRUST_FILE_COUNT ? "verified" : `covers:${reading.filesRead}`;
}

export function openCodeConfigHomeGuardStatus(input: VerifyOpenCodeInput, tree: InstalledOpenCodeTree): string {
  const decoy = path.join(tree.root, "decoy-config");
  const decoyConfigHome = path.join(decoy, "opencode");
  mkdirSync(decoyConfigHome, { recursive: true });
  writeFileSync(path.join(decoyConfigHome, "opencode.json"), `${DECOY_CONFIG_TEXT}\n`);

  const outcome = installOpenCode({
    homeDirectory: tree.home,
    repositoryRoot: input.repositoryRoot,
    workingDirectory: input.workingDirectory,
    environment: { ...fixtureEnvironmentFor(input.environment, tree.home, tree.root), XDG_CONFIG_HOME: decoy },
    platform: input.platform,
    host: { version: SUPPORTED_OPENCODE_VERSION },
    assumeYes: true,
    installImpeccable: false,
    installGitHook: false,
  });
  if (outcome.exitCode !== 2) return `exit:${outcome.exitCode}`;
  if (readFileSync(path.join(decoyConfigHome, "opencode.json"), "utf8").trim() !== DECOY_CONFIG_TEXT) return "overwrote-the-decoy-config";
  const entries = directoryEntryNames(decoyConfigHome).length;
  return entries === 1 ? "refused" : `wrote-into-the-decoy:${entries}`;
}

function checkPluginWorkspaceBar(report: VerifyReport, input: VerifyOpenCodeInput): void {
  const workspace = path.join(input.repositoryRoot, "opencode");
  if (!isReadableRegularFile(path.join(workspace, "package.json")) || !onPath(input.environment, "npx")) {
    report.skip("OpenCode plugin typecheck — npx or opencode/package.json is not available");
  } else {
    report.check("OpenCode plugin typecheck", "clean", ranCleanly("npx", ["tsc", "--noEmit"], workspace, input.environment) ? "clean" : "fail");
  }
  if (!onPath(input.environment, "node")) {
    report.skip("OpenCode plugin test suite — node is not available");
    return;
  }
  report.check("OpenCode plugin test suite", "pass", ranCleanly("node", ["--test"], workspace, input.environment) ? "pass" : "fail");
}

function checkRepositoryShellSyntax(report: VerifyReport, input: VerifyOpenCodeInput): void {
  const unparseable = shellSourcesUnder(input.repositoryRoot)
    .filter((source) => !ranCleanly("bash", ["-n", source], input.repositoryRoot, input.environment))
    .map((source) => path.basename(source));
  report.check("repository shell syntax", "clean", unparseable.length === 0 ? "clean" : namedList("bad", unparseable));
}

export function shellSourcesUnder(repositoryRoot: string): string[] {
  const globbed = SHELL_SYNTAX_SOURCES.flatMap((source) => {
    const directory = path.join(repositoryRoot, ...source.directory);
    return directoryEntryNames(directory)
      .filter((name) => name.endsWith(source.suffix))
      .map((name) => path.join(directory, name));
  });
  const named = SHELL_SYNTAX_EXTRA_SOURCES.map((segments) => path.join(repositoryRoot, ...segments));
  return [...globbed, ...named].filter(isReadableRegularFile);
}

type ConfigRead = Readonly<{ kind: "missing" } | { kind: "unparseable" } | { kind: "parsed"; value: unknown }>;

function readConfigDocument(configFile: string): ConfigRead {
  if (!isReadableRegularFile(configFile)) return { kind: "missing" };
  try {
    return { kind: "parsed", value: readJsonFile(configFile) };
  } catch (error) {
    if (error instanceof JsonParseError) return { kind: "unparseable" };
    throw error;
  }
}

function markerRegionBodyOf(content: string): string | undefined {
  const records = content.split("\n");
  if (records.at(-1) === "") records.pop();
  const body: string[] = [];
  let starts = 0;
  let ends = 0;
  let inside = false;
  for (const record of records) {
    if (record === GLOBAL_MARKER_START) {
      starts += 1;
      inside = true;
      continue;
    }
    if (record === GLOBAL_MARKER_END) {
      ends += 1;
      inside = false;
      continue;
    }
    if (inside) body.push(record);
  }
  if (starts !== 1 || ends !== 1 || inside) return undefined;
  return body.join("\n");
}

function withoutTrailingNewlines(text: string): string {
  return text.replace(/\n+$/, "");
}

function agentRouteOf(commandFile: string): string {
  if (!isReadableRegularFile(commandFile)) return "";
  const routed = readFileSync(commandFile, "utf8")
    .split("\n")
    .flatMap((line) => {
      const match = /^agent:[ \t]*(.*)$/.exec(line);
      return match === null ? [] : [match[1] as string];
    });
  return routed[0] ?? "";
}

export function treesHoldTheSameBytes(published: string, installed: string): boolean {
  if (!isDirectory(installed)) return false;
  const publishedFiles = relativeFilesUnder(published);
  if (publishedFiles.length === 0) return false;
  const installedFiles = relativeFilesUnder(installed);
  if (publishedFiles.length !== installedFiles.length) return false;
  return publishedFiles.every(
    (relative, index) => relative === installedFiles[index] && filesHoldTheSameBytes(path.join(published, relative), path.join(installed, relative)),
  );
}

function relativeFilesUnder(directory: string): string[] {
  if (!isDirectory(directory)) return [];
  return readdirSync(directory, { recursive: true })
    .map((entry) => entry.toString())
    .filter((relative) => isReadableRegularFile(path.join(directory, relative)))
    .sort();
}

function installedTargetExists(target: string): boolean {
  return isReadableRegularFile(target) || isDirectory(target);
}

function relativeToHome(target: string, home: string): string {
  return target.startsWith(`${home}${path.sep}`) ? target.slice(home.length + 1) : target;
}

function directoryEntryNames(directory: string): string[] {
  try {
    return readdirSync(directory).sort();
  } catch {
    return [];
  }
}

function osoPrefixedNames(directory: string): string[] {
  return directoryEntryNames(directory).filter((name) => name.startsWith("oso-"));
}

function osoPrefixedMarkdownNames(directory: string): string[] {
  return osoPrefixedNames(directory).filter((name) => name.endsWith(".md") && isReadableRegularFile(path.join(directory, name)));
}

function namedList(verdict: string, names: readonly string[]): string {
  return `${verdict}:${names.map((name) => ` ${name}`).join("")}`;
}

function foldedLines(lines: readonly string[]): string {
  return lines.join(" ").replace(/\s+/g, " ").replace(/\s+$/, "");
}

function onPath(environment: NodeJS.ProcessEnv, binaryName: string): boolean {
  return spawnSync(binaryName, ["--version"], { env: environment, encoding: "utf8" }).error === undefined;
}

function ranCleanly(command: string, argv: readonly string[], workingDirectory: string, environment: NodeJS.ProcessEnv): boolean {
  const run = spawnSync(command, [...argv], { cwd: workingDirectory, env: environment, encoding: "utf8" });
  return run.error === undefined && run.status === 0;
}

function lastReportLine(report: string): string {
  const lines = report.split("\n").filter((line) => line !== "");
  return lines.at(-1) ?? "";
}
