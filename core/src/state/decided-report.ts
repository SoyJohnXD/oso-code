import type { DecidedRow } from "./decided.ts";
import { approvedSliceText, decidedReadingOf, type HeldPlan, heldPlanOf, namesTheSameSlice, PlanFailure, sliceRepositoryOf } from "./plan.ts";
import { closedSlicesOf } from "./slice-ledger.ts";
import { gitTopLevelOf, readValue, stateFileFor } from "./store.ts";

type SliceDelivery = Readonly<{ slice: string; closed: boolean; note: string }>;

type RowDelivery = Readonly<{ state: "delivered" | "pending"; slices: readonly SliceDelivery[] }> | Readonly<{ state: "whole change" | "later" | "dropped" }>;

export type DecidedRowReport = DecidedRow & RowDelivery;

export type DecidedReport =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "unreadable"; reason: string }>
  | Readonly<{ kind: "rows"; rows: readonly DecidedRowReport[] }>;

type HeldDocument = Extract<HeldPlan, { kind: "held" }>;

export function decidedReportOf(cwd: string): DecidedReport {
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

function deliveryOf({ destination }: DecidedRow, held: HeldDocument, here: string): RowDelivery {
  if (destination.kind === "all") return { state: "whole change" };
  if (destination.kind !== "slices") return { state: destination.kind };
  const slices = destination.slices.map((slice) => sliceDeliveryOf(slice, held, here));
  return { state: slices.every(({ closed }) => closed) ? "delivered" : "pending", slices };
}

function sliceDeliveryOf(slice: string, held: HeldDocument, here: string): SliceDelivery {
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
  return closing === undefined ? { slice, closed: false, note: `open${place}` } : { slice, closed: true, note: `closed at ${closing.sha.slice(0, 8)}${place}` };
}

export function renderDecidedReport(report: DecidedReport): string {
  if (report.kind === "none") return "";
  if (report.kind === "unreadable") return `\ndecided rows  unreadable: ${report.reason}\n`;
  return `\ndecided rows\n${report.rows.map((row) => `  ${row.id}  ${standingOf(row)}  ${row.decided}\n`).join("")}`;
}

function standingOf(row: DecidedRowReport): string {
  if ("slices" in row) return `${row.state} (${row.slices.map(({ slice, note }) => `${slice} ${note}`).join(", ")})`;
  if (row.destination.kind === "later") return `later: ${row.destination.where}`;
  if (row.destination.kind === "dropped") return `dropped: "${row.destination.words}"`;
  return "whole change, judged at the final review";
}
