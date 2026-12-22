import { stillRuns } from "../state/process-identity.ts";
import { fullBarOf, heldPlanOf } from "../state/plan.ts";
import { closingReceiptOf, type CommandRun, type GreenReceiptRecord, receiptsOfPlan, workingTreeOf } from "./green-receipt.ts";

export type FullBarStanding =
  | Readonly<{ state: "unchecked"; reason: string }>
  | Readonly<{ state: "not-run" }>
  | Readonly<{ state: "running" }>
  | Readonly<{ state: "failed"; commands: readonly CommandRun[] }>
  | Readonly<{ state: "stale"; reason: string }>
  | Readonly<{ state: "passed" }>;

export type ClosingEvidence = Readonly<{ full_bar: FullBarStanding; unstable: readonly string[] }>;

export function closingEvidenceOf(cwd: string, stateFile: string, planDigest: string | undefined): ClosingEvidence | undefined {
  if (planDigest === undefined) return undefined;
  return { full_bar: fullBarStandingOf(cwd, stateFile, planDigest), unstable: unstableCommandsOf(receiptsOfPlan(stateFile, planDigest)) };
}

function fullBarStandingOf(cwd: string, stateFile: string, planDigest: string): FullBarStanding {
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
  if (receipt.running !== undefined && stillRuns(receipt.running.process)) return { state: "running" };
  return receipt.passed ? { state: "stale", reason } : { state: "failed", commands: receipt.commands.filter(({ exit }) => exit !== 0) };
}

function unstableCommandsOf(receipts: readonly GreenReceiptRecord[]): readonly string[] {
  const failed = new Set<string>();
  const unstable = new Set<string>();
  for (const { tree, commands } of receipts) {
    for (const { command, exit } of commands) {
      const run = `${tree} ${command}`;
      if (exit !== 0) failed.add(run);
      else if (failed.has(run)) unstable.add(command);
    }
  }
  return [...unstable];
}

export function renderClosingEvidence(evidence: ClosingEvidence | undefined): string {
  if (evidence === undefined) return "";
  const unstable = evidence.unstable.map((command) => `unstable  ${command} failed and then passed on the same files\n`);
  return `\nfull bar  ${standingText(evidence.full_bar)}\n${unstable.join("")}`;
}

function standingText(standing: FullBarStanding): string {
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
