import path from "node:path";
import { isoTimestamp, jsonObjectOf, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { filesBetween, workingTreeOf } from "./green-receipt.ts";
import { appendJsonLine } from "./record.ts";

const COUNTED = ["functional", "blocker", "structural", "nit", "conformance"] as const;

export type FindingCounts = Readonly<Record<(typeof COUNTED)[number], number>>;

type Verdicts = Readonly<{ debt: "clean" | "findings" | "blocked"; conformance: "clean" | "findings" | "skipped" | null }>;

type Stamp = Readonly<{ session: string; plan_digest: string; tree: string; time: string }>;

type ReviewRecord = Stamp & Verdicts & Readonly<{ kind: "review"; counts: FindingCounts | null; report: string }>;

type OpenFindingRecord = Stamp & Readonly<{ kind: "left" | "settled"; finding: string }>;

export type ReviewRound = Verdicts & Readonly<{ counts: FindingCounts | null; time: string }>;

export type ReviewStanding =
  | Readonly<{ state: "not-recorded"; blocked: number; left: readonly string[] }>
  | Readonly<{ state: "recorded"; rounds: readonly ReviewRound[]; blocked: number; left: readonly string[]; changed_since: readonly string[] | null }>;

export type RecordPlace = Readonly<{ cwd: string; stateFile: string; session: string; planDigest: string }>;

const DEBT_VERDICT = /^[^\p{L}\n]*Debt Sweep:[*` ]*(clean|findings|blocked)\b/gmu;
const CONFORMANCE_VERDICT = /^[^\p{L}\n]*Conformance:[*` ]*(clean|findings|skipped)\b/gmu;
const COUNTS_LINE = /^[^\p{L}\n]*Counts:[*` ]*functional (\d+), blocker (\d+), structural (\d+), nit (\d+), conformance (\d+)/gmu;

function reviewsFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "reviews.jsonl");
}

function lastMatchOf(pattern: RegExp, text: string): RegExpExecArray | undefined {
  return [...text.matchAll(pattern)].at(-1);
}

type ReviewReading = (Verdicts & Readonly<{ counts: FindingCounts | null }>) | Readonly<{ missing: string }>;

function readReview(report: string): ReviewReading {
  const debt = lastMatchOf(DEBT_VERDICT, report)?.[1] as Verdicts["debt"] | undefined;
  const conformance = (lastMatchOf(CONFORMANCE_VERDICT, report)?.[1] ?? null) as Verdicts["conformance"];
  if (debt === "blocked") return { debt, conformance: null, counts: null };
  const missing = [debt === undefined ? "Debt Sweep:" : "", conformance === null ? "Conformance:" : ""].filter((name) => name !== "");
  if (debt === undefined || missing.length > 0) return { missing: missing.join(" and ") };
  const counts = countsIn(report);
  return { debt, conformance, counts: counts !== null && agree(counts, debt, conformance) ? counts : null };
}

function countsIn(report: string): FindingCounts | null {
  const stated = lastMatchOf(COUNTS_LINE, report);
  if (stated === undefined) return null;
  return Object.fromEntries(COUNTED.map((name, index) => [name, Number(stated[index + 1])])) as FindingCounts;
}

function agree(counts: FindingCounts, debt: Verdicts["debt"], conformance: Verdicts["conformance"]): boolean {
  const debtFindings = counts.functional + counts.blocker + counts.structural + counts.nit;
  return debtFindings > 0 === (debt === "findings") && counts.conformance > 0 === (conformance === "findings");
}

function importantIn(counts: FindingCounts): number {
  return counts.functional + counts.blocker + counts.structural + counts.conformance;
}

function stampAt({ cwd, session, planDigest }: RecordPlace): Stamp | undefined {
  const tree = workingTreeOf(cwd);
  return tree === undefined ? undefined : { session, plan_digest: planDigest, tree, time: isoTimestamp() };
}

export function recordReview(place: RecordPlace, report: string): Readonly<{ round: number }> | Readonly<{ refusal: string }> {
  const read = readReview(report);
  if ("missing" in read) return { refusal: `the report carries no ${read.missing} verdict; pass the judge's report whole, word for word` };
  const stamp = stampAt(place);
  if (stamp === undefined) return { refusal: "git could not read the files that were reviewed" };
  const record: ReviewRecord = { kind: "review", ...stamp, ...read, report };
  if (!appendJsonLine(reviewsFileFor(place.stateFile), place.session, () => record)) return { refusal: "the review could not be written" };
  return { round: roundsOf(reviewsIn(place.stateFile, place.planDigest)).length };
}

export function recordLeft(place: RecordPlace, finding: string): string | undefined {
  return recordOpenFinding(place, "left", finding);
}

export function recordSettled(place: RecordPlace, finding: string): string | undefined {
  const open = findingsLeftIn(recordsIn(place.stateFile, place.planDigest));
  if (!open.includes(finding)) return `no finding is left open with that text; open: ${open.join(" | ") || "none"}`;
  return recordOpenFinding(place, "settled", finding);
}

function recordOpenFinding(place: RecordPlace, kind: OpenFindingRecord["kind"], finding: string): string | undefined {
  const stamp = stampAt(place);
  if (stamp === undefined) return "git could not read the working files";
  const record: OpenFindingRecord = { kind, ...stamp, finding };
  return appendJsonLine(reviewsFileFor(place.stateFile), place.session, () => record) ? undefined : "the finding could not be written";
}

function recordsIn(stateFile: string, planDigest: string): readonly (ReviewRecord | OpenFindingRecord)[] {
  const lines = (readFileIfPresent(reviewsFileFor(stateFile), "skip") ?? "").split("\n");
  return lines.flatMap<ReviewRecord | OpenFindingRecord>((line) => {
    const record = jsonObjectOf(line);
    if (record === undefined || record["plan_digest"] !== planDigest) return [];
    if ((record["kind"] === "left" || record["kind"] === "settled") && typeof record["finding"] === "string") return [record as OpenFindingRecord];
    return record["kind"] === "review" && typeof record["report"] === "string" ? [record as ReviewRecord] : [];
  });
}

function findingsLeftIn(records: readonly (ReviewRecord | OpenFindingRecord)[]): readonly string[] {
  const open = new Set<string>();
  for (const record of records) {
    if (record.kind === "left") open.add(record.finding);
    else if (record.kind === "settled") open.delete(record.finding);
  }
  return [...open];
}

function reviewsIn(stateFile: string, planDigest: string): readonly ReviewRecord[] {
  return recordsIn(stateFile, planDigest).filter((record) => record.kind === "review");
}

function roundsOf(reviews: readonly ReviewRecord[]): readonly ReviewRecord[] {
  const seen = new Set<string>();
  return reviews.filter(({ debt, tree, report }) => {
    const identity = `${tree} ${report}`;
    if (debt === "blocked" || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export function reviewStandingOf(cwd: string, stateFile: string, planDigest: string): ReviewStanding {
  const records = recordsIn(stateFile, planDigest);
  const reviews = records.filter((record) => record.kind === "review");
  const blocked = reviews.filter(({ debt }) => debt === "blocked").length;
  const rounds = roundsOf(reviews);
  const last = rounds.at(-1);
  const left = findingsLeftIn(records);
  if (last === undefined) return { state: "not-recorded", blocked, left };
  const now = workingTreeOf(cwd);
  return {
    state: "recorded",
    rounds: rounds.map(({ debt, conformance, counts, time }) => ({ debt, conformance, counts, time })),
    blocked,
    left,
    changed_since: now === undefined ? null : (filesBetween(cwd, last.tree, now) ?? null),
  };
}

export function renderReviewReports(stateFile: string, planDigest: string | undefined): string {
  const rounds = planDigest === undefined ? [] : roundsOf(reviewsIn(stateFile, planDigest));
  if (rounds.length === 0) return "review  not recorded\n";
  return rounds.map(({ report, time }, index) => `review round ${index + 1}, ${time}\n\n${report.trim()}\n`).join("\n");
}

export function renderReviewStanding(standing: ReviewStanding | undefined): string {
  if (standing === undefined) return "";
  const blocked = standing.blocked === 0 ? [] : [`blocked  ${standing.blocked}, never counted as a round`];
  const left = standing.left.map((finding) => `left open  ${finding}`);
  if (standing.state === "not-recorded") return `\nreview\n${indented([...left, "not recorded", ...blocked])}`;
  const { rounds, changed_since } = standing;
  const lines = [
    ...left,
    ...rounds.map((round, index) => `round ${index + 1}  ${roundText(round)}`),
    ...blocked,
    `changed after the last review  ${changedText(changed_since)}`,
  ];
  return `\nreview\n${indented(lines)}`;
}

function indented(lines: readonly string[]): string {
  return lines.map((line) => `  ${line}\n`).join("");
}

function roundText({ debt, conformance, counts }: ReviewRound): string {
  const verdicts = `Debt Sweep: ${debt}, Conformance: ${conformance}`;
  if (counts === null) return `${verdicts}, with no count that matches them; read oso-state report --reviews`;
  return `${verdicts}, ${importantIn(counts)} important, ${counts.nit} minor`;
}

function changedText(files: readonly string[] | null): string {
  if (files === null) return "unknown, git could not compare the files";
  return files.length === 0 ? "nothing" : files.join(", ");
}
