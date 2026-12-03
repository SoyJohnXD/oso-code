import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox } from "./state-sandbox.ts";

export type Repository = Readonly<{ directory: string; stateFile: string; verdictsFile: string; wavesFile: string }>;

export function repositoryIn(sandbox: StateSandbox): Repository {
  const directory = sandbox.seedGitRepository("project");
  const commonDirectory = spawnSync("git", ["-C", directory, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).stdout.trim();
  const key = createHash("sha256").update(commonDirectory).digest("hex");
  return {
    directory,
    stateFile: `${STATE_ROOT_THESE_TESTS_SPELL}/${key}.state`,
    verdictsFile: `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}/verdicts.jsonl`,
    wavesFile: `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}/waves.jsonl`,
  };
}
