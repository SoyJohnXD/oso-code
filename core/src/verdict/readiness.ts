import { spawnSync } from "node:child_process";
import { preCommitHookRefusal } from "./green-receipt.ts";

export type Readiness =
  | Readonly<{ kind: "ready"; root: string; base: string }>
  | Readonly<{ kind: "refused"; reasons: readonly string[] }>;

export function readinessOf(cwd: string): Readiness {
  const root = gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
  if (root === undefined) return { kind: "refused", reasons: ["this directory is not inside a git repository"] };
  const reasons: string[] = [];
  const base = gitOutput(cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (base === undefined) reasons.push("the repository has no commit yet, so the change has no base ref; make its first commit");
  const status = gitOutput(cwd, ["status", "--porcelain", "--untracked-files=all"]);
  if (status === undefined) reasons.push("git status could not be read");
  else if (status !== "") reasons.push(`the working tree holds uncommitted or untracked work that a slice's commit would record (${changedPathsOf(status)}); commit or stash it first, never discard it`);
  const unhooked = preCommitHookRefusal(cwd);
  if (unhooked !== undefined) reasons.push(unhooked);
  if (reasons.length > 0 || base === undefined) return { kind: "refused", reasons };
  return { kind: "ready", root, base };
}

function changedPathsOf(status: string): string {
  const paths = status.split("\n").map((line) => line.slice(3));
  const shown = paths.slice(0, 5).join(", ");
  return paths.length > 5 ? `${shown} and ${paths.length - 5} more` : shown;
}

function gitOutput(cwd: string, argv: readonly string[]): string | undefined {
  const run = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.replace(/\n$/u, "") : undefined;
}
