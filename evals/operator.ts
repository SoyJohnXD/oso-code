import { appendFileSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { answeredDecisions, answerToolCall, type OperatorKey, respondToPermissionHost } from "./lib/operator.ts";

type HookCall = Readonly<{ tool_name: string; tool_input: Readonly<Record<string, unknown>> }>;

const USAGE = "usage: operator.ts hook <operator-key.json> <operator-log.jsonl> | operator.ts permission-host";

const [command, keyFile, logFile] = process.argv.slice(2);

if (command === "hook" && keyFile !== undefined && logFile !== undefined) answerHook(keyFile, logFile);
else if (command === "semantic-hook" && keyFile !== undefined) {
  const socket = createConnection(keyFile);
  socket.on("error", () => { process.exitCode = 2; });
  socket.pipe(process.stdout);
  socket.end(readFileSync(0));
} else if (command === "permission-host") servePermissionHost();
else {
  console.error(USAGE);
  process.exit(1);
}

function answerHook(keyFile: string, logFile: string): void {
  const key = JSON.parse(readFileSync(keyFile, "utf8")) as OperatorKey;
  const call = JSON.parse(readFileSync(0, "utf8")) as HookCall;
  const { output, exchanges } = answerToolCall(key, call.tool_name, call.tool_input, answeredDecisions(logFile));
  for (const exchange of exchanges) appendFileSync(logFile, `${JSON.stringify(exchange)}\n`);
  process.stdout.write(JSON.stringify(output));
}

function servePermissionHost(): void {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const response = respondToPermissionHost(JSON.parse(line));
    if (response !== undefined) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}
