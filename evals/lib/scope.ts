import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type ScopeSpec = Readonly<{ planned: readonly string[]; allowed: readonly string[]; units: number }>;

export type ScopeResult = Readonly<{
  scope: "pass" | "fail";
  unplanned: readonly string[];
  commits: number;
  units: number;
  commit_per_unit: "pass" | "fail";
}>;

const SCOPE_FILE = "scope.json";

const CHECKS_DIRECTORY = "checks";
const DEPENDENCIES_DIRECTORY = "node_modules";

export function readScopeSpec(taskDir: string): ScopeSpec | null {
  const file = path.join(taskDir, SCOPE_FILE);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as ScopeSpec;
}

function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] as string;
    if (char === "*" && glob[index + 1] === "*") {
      const slash = glob[index + 2] === "/";
      source += slash ? "(?:.*/)?" : ".*";
      index += slash ? 2 : 1;
    } else if (char === "*") source += "[^/]*";
    else source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

function matchesAny(file: string, globs: readonly string[]): boolean {
  return globs.some((glob) => globToRegExp(glob).test(file));
}

function isGraded(file: string): boolean {
  const segments = file.split("/");
  return segments[0] !== CHECKS_DIRECTORY && !segments.includes(DEPENDENCIES_DIRECTORY);
}

export function gradeScope(spec: ScopeSpec, touched: readonly string[], commits: number): ScopeResult {
  const unplanned = touched.filter((file) => !matchesAny(file, spec.planned) && !matchesAny(file, spec.allowed)).sort();
  return {
    scope: unplanned.length === 0 ? "pass" : "fail",
    unplanned,
    commits,
    units: spec.units,
    commit_per_unit: commits >= spec.units ? "pass" : "fail",
  };
}

function git(work: string, ...args: string[]): string {
  const run = spawnSync("git", args, { cwd: work, encoding: "utf8" });
  if (run.error !== undefined) throw new Error(`git ${args.join(" ")} could not start: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout;
}

function rootCommit(work: string): string {
  return git(work, "rev-list", "--max-parents=0", "HEAD").split("\n")[0] as string;
}

export function touchedFiles(work: string): string[] {
  const changed = git(work, "-c", "core.quotepath=off", "diff", "--no-renames", "--name-only", rootCommit(work));
  const untracked = git(work, "-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard");
  const files = `${changed}\n${untracked}`.split("\n").filter((file) => file !== "");
  return [...new Set(files)].filter(isGraded).sort();
}

function commitsAfterRoot(work: string): number {
  return Number(git(work, "rev-list", "--count", `${rootCommit(work)}..HEAD`).trim());
}

export function gradeScopeInRepo(work: string, spec: ScopeSpec): ScopeResult {
  return gradeScope(spec, touchedFiles(work), commitsAfterRoot(work));
}
