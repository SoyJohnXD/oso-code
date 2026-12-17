import type { Plugin } from "@opencode/plugin";

type ToolEditor = Parameters<Parameters<Plugin.Context["tool"]["transform"]>[0]>[0];

export type OsoTool = Parameters<ToolEditor["add"]>[0];

export type OsoToolContext = Parameters<OsoTool["execute"]>[1];

export interface ToolHost {
  session: Plugin.Context["session"];
  permission: Plugin.Context["permission"];
  directoryOf: (sessionID: OsoToolContext["sessionID"]) => Promise<string>;
}

export const DIRECT_CALL = { codemode: false } as const;

export function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string" && error !== "") {
    return error;
  }
  const record = error as { message?: unknown; name?: unknown; data?: { message?: unknown } } | null | undefined;
  return nonEmptyText(record?.message)
    ?? nonEmptyText(record?.data?.message)
    ?? nonEmptyText(record?.name)
    ?? `an unnamed failure: ${JSON.stringify(error)}`;
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
