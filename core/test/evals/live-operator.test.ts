import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { liveTurn, operatorEndpoint, startOperator } from "../../../evals/lib/live-operator.ts";
import { FREEZE_REPLY, PLANNING_REPLY, type OperatorKey } from "../../../evals/lib/operator.ts";
import { skipUnlessKernelRunsScriptFixtures } from "../support/win32-skip-guards.ts";

const KEY: OperatorKey = {
  decisions: [{ id: "rounding", asks: "round|redonde", answer: "Round half up to the cent." }],
} as OperatorKey;

const APPROVAL = { kind: "approval", consulted: [], proposed: [] };

function fakeClassifier(dir: string, promptsFile: string, listReading: object = APPROVAL): string {
  const bin = path.join(dir, "claude");
  const outputFor = (reply: object) => ({ type: "result", subtype: "success", is_error: false, num_turns: 1, total_cost_usd: 0.001, result: JSON.stringify(reply), modelUsage: { "claude-haiku-5-5": { inputTokens: 10, outputTokens: 5 } } });
  writeFileSync(bin, [
    "#!/usr/bin/env node",
    'import { appendFileSync, readFileSync } from "node:fs";',
    'const prompt = readFileSync(0, "utf8");',
    `appendFileSync(${JSON.stringify(promptsFile)}, prompt + "\\n---\\n");`,
    `console.log(JSON.stringify(prompt.includes("asks_review") ? ${JSON.stringify(outputFor(listReading))} : ${JSON.stringify(outputFor(APPROVAL))}));`,
  ].join("\n"));
  chmodSync(bin, 0o755);
  return bin;
}

function ask(dir: string, questions: readonly Record<string, unknown>[]): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let response = "";
    const socket = createConnection(operatorEndpoint(dir), () => socket.end(JSON.stringify({ tool_name: "AskUserQuestion", tool_input: { questions } })));
    socket.setEncoding("utf8");
    socket.on("data", chunk => { response += chunk; });
    socket.on("error", reject);
    socket.on("end", () => resolve(JSON.parse(response).hookSpecificOutput.updatedInput.answers));
  });
}

test("the live operator reads a question's header, so a freeze-headed approval is granted the freeze", { skip: skipUnlessKernelRunsScriptFixtures() }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "live-operator-"));
  const prompts = path.join(dir, "prompts.txt");
  const server = await startOperator({ key: KEY, dir, logFile: path.join(dir, "operator-log.jsonl") }, fakeClassifier(dir, prompts), "test-token");
  try {
    const options = [{ label: "Yes", description: "Yes" }, { label: "No", description: "No" }];
    const answers = await ask(dir, [
      { header: "Freeze", question: "Do you approve these choices?", multiSelect: false, options },
      { header: "Freeze", question: "¿Apruebas estas decisiones?", multiSelect: false, options },
      { header: "Scope", question: "Do you approve the goal?", multiSelect: false, options },
    ]);
    assert.equal(answers["¿Apruebas estas decisiones?"], FREEZE_REPLY);
    assert.equal(answers["Do you approve these choices?"], FREEZE_REPLY);
    assert.equal(answers["Do you approve the goal?"], PLANNING_REPLY);
    assert.match(readFileSync(prompts, "utf8"), /Freeze: Do you approve these choices\?/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("the operator corrects the list at the first turn that asks for a review, and only once", { skip: skipUnlessKernelRunsScriptFixtures() }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "live-operator-"));
  const prompts = path.join(dir, "prompts.txt");
  const key: OperatorKey = {
    ...KEY,
    brought: [
      { id: "quiet", kind: "decided", text: "--quiet hides the progress" },
      { id: "exit-code", kind: "decided", text: "a failed store exits with 1" },
    ],
  };
  const turnAfter = (log: readonly { corrected?: boolean }[], listReading: object) =>
    liveTurn(key, "I noted this.", log, new Set(), { dir, bin: fakeClassifier(dir, prompts, listReading), token: "test-token" });

  const unasked = turnAfter([], { noted: [], asks_review: false });
  assert.equal("corrected" in unasked, false);
  assert.doesNotMatch(unasked.reply, /--quiet/);

  const corrected = turnAfter([{}], { noted: ["quiet"], asks_review: true });
  assert.deepEqual("noted" in corrected && corrected.noted, ["quiet"]);
  assert.match(corrected.reply, /a failed store exits with 1/);
  assert.doesNotMatch(corrected.reply, /--quiet/);

  const later = turnAfter([{ corrected: true }], { noted: [], asks_review: true });
  assert.equal("noted" in later, false);
  assert.doesNotMatch(later.reply, /a failed store exits with 1/);
});
