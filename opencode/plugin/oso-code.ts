import type { Plugin } from "@opencode/plugin";
import { planApprovalTool, planCancelTool } from "./oso/approval.ts";
import {
  continueUnattendedRun,
  releaseHeldRuns,
  trackSessionEvent,
  type SessionEvent,
} from "./oso/continuation-rail.ts";
import {
  assertGateRoutesCompile,
  firstToolGateRefusal,
  routeForGate,
  routes,
  runAdvisoryGate,
  runCreatedSessionAnchor,
  type LifecycleGateInput,
} from "./oso/gates.ts";
import { commonDirOf, publishIdentity } from "./oso/identity.ts";
import { holdIfChangedSinceCheckpoint, HELD_CHANGES_NOTICE, readValue, stateFileFor, takeCheckpoint, takeStepNotice } from "@oso-code/core";
import { stateBinPath } from "./oso/installed-tree.ts";
import {
  buildStaleAdvice,
  dropSystemAdvice,
  listStale,
  queuedSystemAdvice,
  queueSystemAdvice,
  sweepStale,
  touchMarker,
  type PendingSystemAdvice,
} from "./oso/lifecycle.ts";
import { isForeignToPlan, recordSessionParent } from "./oso/ownership.ts";
import type { ToolHost } from "./oso/tool.ts";
import { recordTrace } from "./oso/trace.ts";
import { messageOf } from "./oso/tool.ts";

const advisedSessions = new Set<string>();

const busSessions = new Set<string>();

const pendingAdvice: PendingSystemAdvice = new Map();

let orphanAdviceValue: string | undefined;

function orphanWorktreeAdviceOnce(directory: string): string {
  if (orphanAdviceValue === undefined) {
    try {
      orphanAdviceValue = buildStaleAdvice(listStale(commonDirOf(directory)));
    } catch (err) {
      orphanAdviceValue = "";
      recordTrace({ origin: "lifecycle.orphan-advice", detail: messageOf(err), severity: "advisory" });
    }
  }
  return orphanAdviceValue;
}

function runLifecycleGate(
  gate: string,
  input: LifecycleGateInput,
): string {
  const route = routeForGate(routes, gate);
  if (route === undefined) {
    return "";
  }
  const outcome = runAdvisoryGate(route, input);
  if (outcome.kind === "failed") {
    recordTrace({
      origin: `gate.${gate}`,
      detail: outcome.detail,
      severity: "advisory",
      sessionID: input.sessionID,
    });
    return "";
  }
  return outcome.kind === "context" ? outcome.text : "";
}

function armSessionAdvice(sessionID: string, directory: string): void {
  if (sessionID === "" || advisedSessions.has(sessionID)) {
    return;
  }
  advisedSessions.add(sessionID);
  queueSystemAdvice(pendingAdvice, sessionID, orphanWorktreeAdviceOnce(directory));
  queueSystemAdvice(
    pendingAdvice,
    sessionID,
    runLifecycleGate("stale", { sessionID, directory, moment: "startup" }),
  );
  queueSystemAdvice(
    pendingAdvice,
    sessionID,
    runLifecycleGate("version", { sessionID, directory, moment: "startup" }),
  );
}

function markSessionLive(sessionID: string, directory: string): void {
  if (sessionID === "") {
    return;
  }
  try {
    touchMarker(commonDirOf(directory), sessionID, {
      pid: process.pid,
      worktrees: [],
    });
  } catch (err) {
    recordTrace({ origin: "experimental.idle", detail: messageOf(err), severity: "advisory", sessionID });
  }
}

function checkGateRoutes(): void {
  try {
    assertGateRoutesCompile(routes);
  } catch (err) {
    recordTrace({ origin: "gate-routes", detail: messageOf(err), severity: "enforcement" });
  }
}

function identityEnvFor(cwd: string, sessionID: string): Record<string, string> {
  return { ...publishIdentity(cwd), OSO_STATE_BIN: stateBinPath(), ...(sessionID === "" ? {} : { OSO_HOST_SESSION: sessionID }) };
}

const shellCallers = new Map<string, { directory: string; sessionID: string }>();

function rememberShellCaller(args: Record<string, unknown>, directory: string, sessionID: string): void {
  if (typeof args.command === "string") shellCallers.set(args.command, { directory, sessionID });
}

function shellCallerOf(command: string, cwd: string): { directory: string; sessionID: string } {
  const caller = shellCallers.get(command);
  shellCallers.delete(command);
  return caller ?? { directory: cwd, sessionID: "" };
}

type HostSessionID = Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"];

interface KnownSession {
  directory: string;
  primary: boolean;
}

async function sessionOf(
  ctx: Plugin.Context,
  sessions: Map<string, KnownSession>,
  sessionID: HostSessionID,
): Promise<KnownSession> {
  const known = sessions.get(sessionID);
  if (known !== undefined) {
    return known;
  }
  try {
    const { location, parentID } = await ctx.session.get({ sessionID });
    recordSessionParent(sessionID, parentID);
    const session = { directory: location.directory, primary: parentID === undefined };
    sessions.set(sessionID, session);
    return session;
  } catch (err) {
    recordTrace({ origin: "session.directory", detail: messageOf(err), severity: "advisory", sessionID });
    return { directory: ctx.location.directory, primary: true };
  }
}

function systemPartOf(text: string): { type: "text"; text: string } {
  return { type: "text", text };
}

function sweepStaleWorktrees(directory: string): void {
  try {
    sweepStale(commonDirOf(directory));
  } catch (err) {
    recordTrace({ origin: "lifecycle.sweep", detail: messageOf(err), severity: "advisory" });
  }
}

function endSessions(directory: string): void {
  for (const sessionID of busSessions) {
    if (isForeignToPlan(sessionID, directory)) continue;
    runLifecycleGate("teardown", { sessionID, directory, moment: "end" });
  }
  busSessions.clear();
  releaseHeldRuns();
  sweepStaleWorktrees(directory);
}

function anchorCreatedSession(event: SessionEvent, directory: string): void {
  const sessionID = event.data?.sessionID ?? "";
  if (isForeignToPlan(sessionID, directory)) return;
  const anchor = runCreatedSessionAnchor(event, directory);
  if (event.type === "session.created" && sessionID !== "" && event.data?.parentID === undefined) {
    queueSystemAdvice(pendingAdvice, sessionID, heldChangesAdviceOf(directory));
  }
  if (anchor?.kind === "context") {
    queueSystemAdvice(pendingAdvice, sessionID, anchor.text);
  } else if (anchor?.kind === "failed") {
    recordTrace({ origin: "gate.reanchor", detail: anchor.detail, severity: "advisory", sessionID });
  }
}

function followSessionEvents(ctx: Plugin.Context): () => void {
  const closing = new AbortController();
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({ signal: closing.signal })) {
        const sessionEvent = event as SessionEvent;
        const sessionID = sessionEvent.data?.sessionID ?? "";
        if (sessionID !== "") {
          busSessions.add(sessionID);
        }
        trackSessionEvent(sessionEvent);
        if (sessionEvent.type === "session.created") recordSessionParent(sessionID, sessionEvent.data?.parentID);
        anchorCreatedSession(sessionEvent, ctx.location.directory);
      }
    } catch (err) {
      if (!closing.signal.aborted) {
        recordTrace({ origin: "events.subscribe", detail: messageOf(err), severity: "advisory" });
      }
    }
  })();
  return () => closing.abort();
}

function ownRepositoryOf(directory: string): string {
  return readValue(stateFileFor(directory), "repo_path") || directory;
}

function ownerOf(directory: string): string {
  return publishIdentity(directory).OSO_AGENT;
}

function heldChangesAdviceOf(directory: string): string {
  try {
    const held = holdIfChangedSinceCheckpoint(stateFileFor(directory), ownerOf(directory), ownRepositoryOf(directory));
    return held === undefined ? "" : HELD_CHANGES_NOTICE;
  } catch (err) {
    recordTrace({ origin: "checkpoint.resume", detail: messageOf(err), severity: "advisory" });
    return "";
  }
}

function checkpointTheTurn(directory: string): void {
  try {
    takeCheckpoint(stateFileFor(directory), ownerOf(directory), ownRepositoryOf(directory));
  } catch (err) {
    recordTrace({ origin: "checkpoint.idle", detail: messageOf(err), severity: "advisory" });
  }
}

async function continueOnIdle(
  ctx: Plugin.Context,
  sessions: Map<string, KnownSession>,
  sessionID: HostSessionID,
): Promise<void> {
  const { directory, primary } = await sessionOf(ctx, sessions, sessionID);
  markSessionLive(sessionID, directory);
  if (isForeignToPlan(sessionID, directory)) {
    return;
  }
  checkpointTheTurn(directory);
  dropSystemAdvice(pendingAdvice, sessionID);
  trackSessionEvent({ type: "session.idle", data: { sessionID } });
  if (primary) {
    await continueUnattendedRun({
      sessionID,
      directory,
      lastReply: await lastReplyOf(ctx, sessionID),
      admitTurn: async (order) => {
        await ctx.session.prompt({ sessionID, text: order });
      },
    });
  }
}

async function lastReplyOf(ctx: Plugin.Context, sessionID: HostSessionID): Promise<string | Readonly<{ unreadable: string }>> {
  try {
    const messages = await ctx.session.context({ sessionID });
    const reply = [...messages].reverse().find((message) => message.type === "assistant");
    const parts: readonly { type?: string; text?: string }[] = reply?.type === "assistant" ? reply.content : [];
    return parts.flatMap((part) => (part.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n");
  } catch (error) {
    return { unreadable: messageOf(error) };
  }
}

/** Shown inside the turn in flight: any other delivery opens a model turn of its own per notice. */
async function announceStep(ctx: Plugin.Context, { directory, primary }: KnownSession, sessionID: HostSessionID): Promise<void> {
  try {
    if (!primary || isForeignToPlan(sessionID, directory)) {
      return;
    }
    const notice = takeStepNotice(publishIdentity(directory).OSO_AGENT);
    if (notice !== undefined) {
      await ctx.session.synthetic({ sessionID, text: notice, description: notice, resume: false, delivery: "steer" });
    }
  } catch (err) {
    recordTrace({ origin: "step-notice", detail: messageOf(err), severity: "advisory", sessionID });
  }
}

async function setup(ctx: Plugin.Context): Promise<() => void> {
  sweepStaleWorktrees(ctx.location.directory);
  checkGateRoutes();
  const sessions = new Map<string, KnownSession>();
  const host: ToolHost = {
    session: ctx.session,
    permission: ctx.permission,
    directoryOf: async (sessionID) => (await sessionOf(ctx, sessions, sessionID)).directory,
  };
  await ctx.tool.transform((editor) => {
    editor.add(planApprovalTool(host));
    editor.add(planCancelTool(host));
  });
  await ctx.tool.hook("execute.before", async (call) => {
    const session = await sessionOf(ctx, sessions, call.sessionID);
    const { directory } = session;
    rememberShellCaller((call.input ?? {}) as Record<string, unknown>, directory, call.sessionID);
    const refusal = firstToolGateRefusal(
      { tool: call.tool, sessionID: call.sessionID, callID: call.id, cwd: directory },
      { args: (call.input ?? {}) as Record<string, unknown> },
    );
    if (refusal !== undefined) {
      throw new Error(refusal);
    }
    await announceStep(ctx, session, call.sessionID);
  });
  await ctx.shell.hook("create.before", (creation) => {
    try {
      const caller = shellCallerOf(creation.command, creation.cwd);
      Object.assign(creation.env, identityEnvFor(caller.directory, caller.sessionID));
    } catch (err) {
      recordTrace({ origin: "create.before", detail: messageOf(err), severity: "advisory" });
    }
  });
  await ctx.session.hook("experimental.idle", async ({ sessionID }) => {
    try {
      await continueOnIdle(ctx, sessions, sessionID);
    } catch (err) {
      recordTrace({ origin: "experimental.idle", detail: messageOf(err), severity: "advisory", sessionID });
    }
  });
  await ctx.session.hook("context", async ({ sessionID, system }) => {
    try {
      const { directory, primary } = await sessionOf(ctx, sessions, sessionID);
      if (!primary) {
        return;
      }
      armSessionAdvice(sessionID, directory);
      system.push(...queuedSystemAdvice(pendingAdvice, sessionID).map(systemPartOf));
    } catch (err) {
      recordTrace({ origin: "context", detail: messageOf(err), severity: "advisory", sessionID });
    }
  });
  await ctx.session.hook("compaction", async ({ sessionID, system }) => {
    const { directory } = await sessionOf(ctx, sessions, sessionID);
    const anchor = runLifecycleGate("reanchor", { sessionID, directory, moment: "compact" });
    if (anchor !== "") {
      system.push(systemPartOf(anchor));
    }
  });
  const closeEvents = followSessionEvents(ctx);
  return () => {
    closeEvents();
    endSessions(ctx.location.directory);
  };
}

export default { id: "oso-code", setup } satisfies Plugin.Plugin;
