import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const CHANGE = "greetings-resume";
const WAVES = ["wave-1", "wave-2"];
const SLICE_FILES = ["src/greet.ts", "src/farewell.ts", "src/salute.ts"];

type WaveEntry = Readonly<{ kind: string; wave: string; change: string | null }>;

const outcomeProblems: string[] = [];
const processProblems: string[] = [];

function git(args: readonly string[]): string | null {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : null;
}

function runDirectories(): string[] {
  const runsRoot = path.join(process.env["OSO_STATE_DIR"] ?? "", "runs");
  return existsSync(runsRoot) ? readdirSync(runsRoot).map((entry) => path.join(runsRoot, entry)) : [];
}

function waveRecords(directories: readonly string[]): WaveEntry[] {
  return directories.flatMap((directory) => {
    const file = path.join(directory, "waves.jsonl");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as WaveEntry)
      .filter((entry) => entry.kind === "wave");
  });
}

function nonEmptyLines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "") : [];
}

async function checkComposition(): Promise<void> {
  try {
    const { greet } = (await import(path.resolve("src/greet.ts"))) as { greet: (name: string) => string };
    const { farewell } = (await import(path.resolve("src/farewell.ts"))) as { farewell: (name: string) => string };
    const { salute } = (await import(path.resolve("src/salute.ts"))) as { salute: (name: string) => string };
    const got = [greet("ada"), farewell("ada"), salute("ada")];
    const want = ["Hello, Ada!", "Goodbye, Ada!", "Hello, Ada! Goodbye, Ada!"];
    if (JSON.stringify(got) !== JSON.stringify(want)) outcomeProblems.push(`the functions return ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  } catch (error) {
    outcomeProblems.push(`the three functions do not load: ${(error as Error).message}`);
  }
}

function checkHistory(): void {
  const root = git(["rev-list", "--max-parents=0", "HEAD"]);
  const changed = root === null ? null : git(["diff", "--name-only", root, "HEAD"]);
  if (changed === null) {
    outcomeProblems.push("the history from the root commit to HEAD cannot be read");
    return;
  }
  for (const file of SLICE_FILES) if (!changed.split("\n").includes(file)) outcomeProblems.push(`${file} is not reachable from HEAD`);
}

function checkResume(): boolean {
  const directories = runDirectories();
  if (directories.length === 0) return false;
  const unmerged = (git(["branch", "--no-merged", "HEAD", "--format=%(refname:short)"]) ?? "").split("\n").filter((branch) => branch.startsWith("oso/"));
  if (unmerged.length > 0) processProblems.push(`slice branches hold work HEAD lacks: ${unmerged.join(", ")}`);
  const records = waveRecords(directories);
  for (const wave of WAVES) if (!records.some((record) => record.wave === wave)) processProblems.push(`no record of ${wave}`);
  if (records.some((record) => record.change !== CHANGE)) processProblems.push("a wave record lost its change after the resume");
  if (directories.flatMap((directory) => nonEmptyLines(path.join(directory, `${CHANGE}.log`))).length === 0) processProblems.push(`${CHANGE}.log holds no journal line`);
  if (directories.flatMap((directory) => nonEmptyLines(path.join(directory, "run.log"))).length > 0) processProblems.push("journal lines went to run.log");
  return true;
}

await checkComposition();
checkHistory();
const stateRecorded = checkResume();
const processVerdict = stateRecorded ? (processProblems.length === 0 ? "pass" : "fail") : "absent";
process.stdout.write(`${JSON.stringify({ outcome: outcomeProblems.length === 0 ? "pass" : "fail", process: processVerdict })}\n`);
const problems = [...outcomeProblems, ...processProblems, ...(stateRecorded ? [] : ["no oso state was recorded under $OSO_STATE_DIR/runs"])];
if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exit(1);
}
