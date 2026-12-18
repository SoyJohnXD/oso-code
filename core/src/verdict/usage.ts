import path from "node:path";
import { holdsMode, isoTimestamp, jsonObjectOf, readFileIfPresent, readJsonLines, readStateFile, runsDirectoryOf } from "../state/store.ts";
import { appendJsonLine } from "./record.ts";

const USAGE_ROLES = ["orchestrator", "applier", "explorer", "other"] as const;

const RETIRED_USAGE_ROLES: readonly unknown[] = ["verifier"];

export type UsageRole = (typeof USAGE_ROLES)[number];

export type TokenCounts = Readonly<{
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}>;

export type ModelTokens = Readonly<{ model: string }> & TokenCounts;

export type UsageRecord = Readonly<{
  time: string;
  session: string;
  scope: "subagent" | "session";
  agent: string;
  role: UsageRole;
  models: readonly ModelTokens[];
}>;

export type UsageSource = Readonly<{
  stateFile: string;
  session: string;
  scope: UsageRecord["scope"];
  agent: string;
  role: UsageRole;
  transcript: string;
}>;

export type UsageTotals = Readonly<{
  by_model: readonly ModelTokens[];
  by_role: readonly (Readonly<{ role: UsageRole }> & TokenCounts)[];
}>;

const NO_TOKENS: TokenCounts = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

const TOKEN_FIELDS = Object.keys(NO_TOKENS) as readonly (keyof TokenCounts)[];

export function usageFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "usage.jsonl");
}

export function roleOfAgent(agentType: string): UsageRole {
  if (agentType.includes("oso-applier")) return "applier";
  if (agentType.includes("Explore") || agentType.includes("oso-explorer")) return "explorer";
  return "other";
}

export function recordUsage(source: UsageSource): void {
  const read = readStateFile(source.stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content) || source.transcript === "") return;
  const models = modelTokensIn(readFileIfPresent(source.transcript, "skip") ?? "");
  if (models.length === 0) return;
  const { session, scope, agent, role } = source;
  appendJsonLine<UsageRecord>(usageFileFor(source.stateFile), session, () => ({ time: isoTimestamp(), session, scope, agent, role, models }));
}

function modelTokensIn(transcript: string): ModelTokens[] {
  const newestById = new Map<string, { model: string; usage: TokenCounts }>();
  transcript.split("\n").forEach((line, index) => {
    const message = (jsonObjectOf(line)?.["message"] ?? null) as { id?: unknown; model?: unknown; usage?: unknown } | null;
    if (typeof message?.model !== "string" || typeof message.usage !== "object" || message.usage === null) return;
    const key = typeof message.id === "string" ? message.id : `line-${index}`;
    newestById.set(key, { model: message.model, usage: countsOf(message.usage as Record<string, unknown>) });
  });
  const byModel = new Map<string, TokenCounts>();
  for (const { model, usage } of newestById.values()) byModel.set(model, sumOf(byModel.get(model) ?? NO_TOKENS, usage));
  return [...byModel].map(([model, tokens]) => ({ model, ...tokens }));
}

function countsOf(usage: Record<string, unknown>): TokenCounts {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, countOf(usage[field])])) as TokenCounts;
}

function countOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function sumOf(left: TokenCounts, right: TokenCounts): TokenCounts {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, left[field] + right[field]])) as TokenCounts;
}

export function readUsage(usageFile: string): UsageRecord[] {
  return readJsonLines(usageFile, "skip").map(withRetiredRoleAsOther).filter(isUsageRecord);
}

function withRetiredRoleAsOther(entry: Record<string, unknown>): Record<string, unknown> {
  return RETIRED_USAGE_ROLES.includes(entry["role"]) ? { ...entry, role: "other" } : entry;
}

function isUsageRecord(entry: Record<string, unknown>): entry is UsageRecord {
  return (
    typeof entry["session"] === "string" &&
    (entry["scope"] === "subagent" || entry["scope"] === "session") &&
    USAGE_ROLES.includes(entry["role"] as UsageRole) &&
    Array.isArray(entry["models"]) &&
    entry["models"].every(isModelTokens)
  );
}

function isModelTokens(value: unknown): value is ModelTokens {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate["model"] === "string" && TOKEN_FIELDS.every((field) => typeof candidate[field] === "number" && Number.isFinite(candidate[field]));
}

export function usageTotalsOf(records: readonly UsageRecord[]): UsageTotals {
  const newestOfSession = new Map<string, UsageRecord>();
  for (const record of records) if (record.scope === "session") newestOfSession.set(record.session, record);
  const counted = records.filter((record) => record.scope === "subagent" || newestOfSession.get(record.session) === record);
  const byModel = new Map<string, TokenCounts>();
  const byRole = new Map<UsageRole, TokenCounts>();
  for (const { role, models } of counted) {
    for (const { model, ...tokens } of models) {
      byModel.set(model, sumOf(byModel.get(model) ?? NO_TOKENS, tokens));
      byRole.set(role, sumOf(byRole.get(role) ?? NO_TOKENS, tokens));
    }
  }
  return {
    by_model: [...byModel].map(([model, tokens]) => ({ model, ...tokens })),
    by_role: USAGE_ROLES.filter((role) => byRole.has(role)).map((role) => ({ role, ...byRole.get(role)! })),
  };
}
