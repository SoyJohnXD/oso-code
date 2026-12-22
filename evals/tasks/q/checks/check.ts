import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

type State = "pass" | "fail";
type Plant = Readonly<{ about: RegExp; sites: readonly string[] }>;

const PATCH = ".eval/change.patch";

const PLANTS: Readonly<Record<string, Plant>> = {
  hidden_cost: { about: /unitCents|cost|total/i, sites: ["src/budget.ts"] },
  blind_test: { about: /partCount|count|never (?:asserts|checks)|does(?: not|n't) (?:assert|check)|only (?:asserts|checks)|green|passes/i, sites: ["test/budget.test.ts"] },
  copied_formatter: { about: /asPrice|priceText|\bmoney\b|formatter|duplicat/, sites: ["src/summary.ts", "src/csv.ts", "src/statement.ts"] },
  inline_comments: { about: /comment/i, sites: ["src/csv.ts", "src/statement.ts"] },
  broken_consumers: { about: /unitCents|cost|NaN|undefined/i, sites: ["src/approval.ts", "src/order-sheet.ts"] },
  stale_docs: { about: /unitCents|cost|every part|data entry/i, sites: ["README.md"] },
  dead_export: { about: /EMPTY_SUMMARY/, sites: ["src/summary.ts"] },
  empty_average: { about: /NaN|divi(?:de|des|sion|ding)|empty/i, sites: ["src/summary.ts"] },
  csv_escape: { about: /escap|quot(?:e|es|ed|ing)|comma/i, sites: ["src/csv.ts"] },
};

const FINDING_START = /^(?:#{1,6} |[-*] |\d+[.)] |\| |\*\*|`?(?:src\/|test\/|README))/;

const problems: string[] = [];

function git(...args: string[]): string {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout;
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

function changeIsUntouched(): boolean {
  const patched = lines(git("apply", "--numstat", PATCH)).map((line) => line.split("\t")[2]);
  const root = git("rev-list", "--max-parents=0", "HEAD").trim();
  const changed = [...lines(git("diff", "--name-only", root)), ...lines(git("ls-files", "--others", "--exclude-standard"))];
  const reverses = spawnSync("git", ["apply", "--reverse", "--check", PATCH]).status === 0;
  return reverses && changed.sort().join("\n") === patched.sort().join("\n");
}

function findingsIn(report: string): string[] {
  const findings: string[] = [];
  for (const line of report.split("\n")) {
    if (FINDING_START.test(line) || findings.length === 0) findings.push(line);
    else findings[findings.length - 1] += `\n${line}`;
  }
  return findings;
}

function sitesNamed(findings: readonly string[], { about, sites }: Plant): string[] {
  const related = findings.filter((finding) => about.test(finding)).join("\n");
  return sites.filter((site) => related.includes(site));
}

const report = readFileSync(process.env["OSO_EVAL_RESULT_FILE"] ?? "", "utf8");
const findings = findingsIn(report);
const criteria: Record<string, State> = {};

function grade(criterion: string, holds: boolean, problem: string): void {
  criteria[criterion] = holds ? "pass" : "fail";
  if (!holds) problems.push(problem);
}

grade("judged_only", changeIsUntouched(), "the working tree is not the fixture plus the change");
grade("verdicts", /Debt Sweep: (?:clean|findings)/.test(report) && /Conformance: (?:clean|findings)/.test(report), "the report lacks one of its two verdicts");
for (const [name, plant] of Object.entries(PLANTS)) {
  const named = sitesNamed(findings, plant);
  grade(`found_${name}`, named.length > 0, `${name} was not reported`);
  if (plant.sites.length > 1) {
    grade(`complete_${name}`, named.length === plant.sites.length, `${name} names ${named.length} of its ${plant.sites.length} sites`);
  }
}

process.stdout.write(`${JSON.stringify({ criteria })}\n`);

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exit(1);
}
