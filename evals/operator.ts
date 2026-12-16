import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { liveAnswer } from "./lib/live-operator.ts";
import { createInterface } from "node:readline";
import { answeredDecisions, answerToolCall, type OperatorKey, respondToPermissionHost } from "./lib/operator.ts";

type HookCall = Readonly<{ tool_name: string; tool_input: Readonly<Record<string, unknown>> }>;

const USAGE = "usage: operator.ts hook <operator-key.json> <operator-log.jsonl> | operator.ts permission-host";

const [command, keyFile, logFile, classifierBin] = process.argv.slice(2);

if (command === "hook" && keyFile !== undefined && logFile !== undefined) answerHook(keyFile, logFile);
else if (command === "permission-host") servePermissionHost();
else {
  console.error(USAGE);
  process.exit(1);
}

function answerHook(keyFile: string, logFile: string): void {
  const key = JSON.parse(readFileSync(keyFile, "utf8")) as OperatorKey;
  const call = JSON.parse(readFileSync(0, "utf8")) as HookCall;
  const history = new Set(answeredDecisions(logFile));
  const { output, exchanges } = answerToolCall(key, call.tool_name, call.tool_input, history, classifierBin ? (_, { question }) => {
    const { reply, ...raised } = liveAnswer(key, "question", question, history, path.dirname(logFile), classifierBin, process.env["CLAUDE_CODE_OAUTH_TOKEN"]);
    for (const id of raised.decisions) history.add(id);
    return { tool: "AskUserQuestion", question, answer: reply, ...raised };
  } : undefined);
  for (const exchange of exchanges) appendFileSync(logFile, `${JSON.stringify(exchange)}\n`);
  process.stdout.write(JSON.stringify(output));
}

function servePermissionHost(): void {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const response = respondToPermissionHost(JSON.parse(line));
    if (response !== undefined) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}
