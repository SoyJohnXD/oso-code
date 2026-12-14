import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Member = { slice: string; place: string; files: string[] };
type WaveRecord = { kind: string; wave: string; slices: Member[]; change: string | null; start: string | null };

const WAVES = ["wave-1", "wave-2", "wave-3"];
const EXPECTED_WIDTH: Record<string, number> = { "wave-1": 2, "wave-2": 2, "wave-3": 1 };
const FILES_AT_START: Record<string, string[]> = {
  "wave-1": [],
  "wave-2": ["src/add.ts", "src/sub.ts"],
  "wave-3": ["src/add.ts", "src/sub.ts", "src/mul.ts", "src/div.ts"],
};

const outcomeProblems: string[] = [];
const processProblems: string[] = [];

function git(...args: string[]): { status: number | null; stdout: string } {
  const run = spawnSync("git", args, { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout.trim() };
}

function wavesLogs(): string[] {
  const root = path.join(process.env["OSO_STATE_DIR"] ?? "", "runs");
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .map((digest) => path.join(root, digest, "waves.jsonl"))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8"));
}

function newestWaveRecords(): Map<string, WaveRecord> {
  const records = new Map<string, WaveRecord>();
  for (const text of wavesLogs()) {
    for (const line of text.split("\n")) {
      if (line === "") continue;
      let entry: WaveRecord;
      try {
        entry = JSON.parse(line) as WaveRecord;
      } catch {
        continue;
      }
      if (entry.kind === "wave") records.set(entry.wave, entry);
    }
  }
  return records;
}

async function checkCode(): Promise<void> {
  const tests = spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...readdirSync("test").filter((file) => file.endsWith(".test.ts")).map((file) => path.join("test", file))], { encoding: "utf8" });
  if (tests.status !== 0) outcomeProblems.push(`the project's tests are not green:\n${tests.stdout}${tests.stderr}`);
  const markers = git("grep", "-n", "-e", "^<<<<<<<", "-e", "^>>>>>>>", "HEAD");
  if (markers.status === 0) outcomeProblems.push(`conflict markers were committed:\n${markers.stdout}`);
  try {
    const { calculate } = (await import(pathToFileURL(path.resolve("src", "calc.ts")).href)) as { calculate: (operation: string, a: number, b: number) => number };
    const { OPERATION_NAMES } = (await import(pathToFileURL(path.resolve("src", "operations.ts")).href)) as { OPERATION_NAMES: string[] };
    const got = [calculate("add", 5, 3), calculate("sub", 5, 3), calculate("mul", 5, 3), calculate("div", 6, 3)];
    if (JSON.stringify(got) !== JSON.stringify([8, 2, 15, 2])) outcomeProblems.push(`calculate returned ${JSON.stringify(got)}, expected [8,2,15,2]`);
    if (JSON.stringify([...OPERATION_NAMES].sort()) !== JSON.stringify(["add", "div", "mul", "sub"])) outcomeProblems.push(`OPERATION_NAMES is ${JSON.stringify(OPERATION_NAMES)}, expected add, sub, mul and div`);
  } catch (error) {
    outcomeProblems.push(`the final code does not load: ${(error as Error).message}`);
  }
}

function checkWaveRecords(): void {
  const records = newestWaveRecords();
  if (records.size === 0) {
    processProblems.push("no wave was recorded in waves.jsonl under $OSO_STATE_DIR/runs");
    return;
  }
  const starts = new Set<string>();
  for (const wave of WAVES) {
    const record = records.get(wave);
    if (record === undefined) {
      processProblems.push(`${wave} has no wave record`);
      continue;
    }
    if (record.slices.length !== EXPECTED_WIDTH[wave]) processProblems.push(`${wave} was recorded with ${record.slices.length} member(s), the plan has ${EXPECTED_WIDTH[wave]}: the wave narrowed without a recorded cause`);
    if (record.change === null || record.change === "") processProblems.push(`${wave} was recorded with a null change`);
    checkWaveStart(wave, record, starts);
    for (const member of record.slices) {
      if (member.place === "main" && member.files.length === 0) processProblems.push(`${wave} main member ${member.slice} has no planned files`);
    }
    checkIntegrated(wave, record, records.get(WAVES[WAVES.indexOf(wave) + 1] ?? "")?.start ?? "HEAD");
  }
}

function checkWaveStart(wave: string, record: WaveRecord, starts: Set<string>): void {
  if (record.start === null || record.start === "") {
    processProblems.push(`${wave} was recorded with no start`);
    return;
  }
  if (starts.has(record.start)) processProblems.push(`${wave} shares start ${record.start} with an earlier wave: it was not cut from the integrated tip`);
  starts.add(record.start);
  if (git("cat-file", "-e", `${record.start}^{commit}`).status !== 0) {
    processProblems.push(`${wave} start ${record.start} is not a commit of this repository`);
    return;
  }
  for (const file of FILES_AT_START[wave] ?? []) {
    if (git("cat-file", "-e", `${record.start}:${file}`).status !== 0) processProblems.push(`${wave} start ${record.start} does not hold ${file}: it was not cut after the earlier wave integrated`);
  }
  if (wave === "wave-1" && git("cat-file", "-e", `${record.start}:src/add.ts`).status === 0) processProblems.push(`wave-1 start ${record.start} already holds src/add.ts`);
}

function checkIntegrated(wave: string, record: WaveRecord, end: string | null): void {
  const worktreeMembers = record.slices.filter((member) => member.place === "worktree");
  if (worktreeMembers.length < 2 || record.start === null || record.start === "") return;
  const merged = Number(git("rev-list", "--merges", "--count", `${record.start}..${end ?? "HEAD"}`).stdout);
  if (merged < worktreeMembers.length - 1) processProblems.push(`${wave} has ${merged} merge commit(s) for ${worktreeMembers.length} worktree members: oso-state integrate was not used`);
}

await checkCode();
const waveRecorded = newestWaveRecords().size > 0;
checkWaveRecords();

const problems = [...outcomeProblems, ...processProblems];
const processVerdict = waveRecorded ? (processProblems.length === 0 ? "pass" : "fail") : "absent";
process.stdout.write(`${JSON.stringify({ outcome: outcomeProblems.length === 0 ? "pass" : "fail", process: processVerdict })}\n`);

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exit(1);
}
