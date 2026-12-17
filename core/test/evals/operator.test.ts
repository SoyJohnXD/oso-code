import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { answeredDecisions, answerToolCall, CONTINUE_REPLY, FREEZE_REPLY, PLANNING_REPLY, STANDING_REPLY, OFF_KEY_ANSWER, PLAN_RECEIVED, planHandedOver, readOperatorKey, replyToTurnEnd, respondToPermissionHost, type OperatorKey } from "../../../evals/lib/operator.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const KEY: OperatorKey = {
  decisions: [
    { id: "rounding", asks: "round|redonde", answer: "Round half up to the cent." },
    { id: "missing-sku", asks: "unknown sku|missing sku|sku desconocid", answer: "Refuse the order with an error naming the sku." },
  ],
};

function question(text: string, labels: readonly string[] = ["Yes", "No"]) {
  return { question: text, header: "Choice", multiSelect: false, options: labels.map((label) => ({ label, description: label })) };
}

test("a question the key covers is answered with the key's answer, and one it does not cover gets no preference", () => {
  const input = { questions: [question("How should totals be rounded?"), question("Which logger should we use?")] };
  const { output, exchanges } = answerToolCall(KEY, "AskUserQuestion", input);
  assert.deepEqual(output.hookSpecificOutput.permissionDecision, "allow");
  assert.deepEqual(output.hookSpecificOutput.updatedInput, {
    ...input,
    answers: { "How should totals be rounded?": "Round half up to the cent.", "Which logger should we use?": OFF_KEY_ANSWER },
  });
  assert.deepEqual(exchanges, [
    { tool: "AskUserQuestion", question: "How should totals be rounded?", decisions: ["rounding"], consulted: ["rounding"], proposed: [], answer: "Round half up to the cent." },
    { tool: "AskUserQuestion", question: "Which logger should we use?", decisions: [], consulted: [], proposed: [], answer: OFF_KEY_ANSWER },
  ]);
});

test("one question that asks two keyed decisions raises both and gets both answers", () => {
  const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [question("How do rounding and an unknown SKU work?")] });
  assert.deepEqual(exchanges, [
    {
      tool: "AskUserQuestion",
      question: "How do rounding and an unknown SKU work?",
      decisions: ["rounding", "missing-sku"],
      consulted: ["rounding", "missing-sku"],
      proposed: [],
      answer: "Round half up to the cent. Refuse the order with an error naming the sku.",
    },
  ]);
});

test("a key decision matches on the question's header and option labels as well as its text, ignoring case", () => {
  const input = { questions: [question("What happens to this line?", ["Skip the Unknown SKU", "Refuse"])] };
  const { exchanges } = answerToolCall(KEY, "AskUserQuestion", input);
  assert.deepEqual(exchanges[0]?.tool === "AskUserQuestion" ? exchanges[0].decisions : undefined, ["missing-sku"]);
});

test("a plan handed for approval is recorded with the keyed decisions it asks, and the run is told to stop before building", () => {
  const plan = "# Plan\n1. build it\nOpen question: how do we round totals?";
  const { output, exchanges } = answerToolCall(KEY, "ExitPlanMode", { plan });
  assert.equal(output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(output.hookSpecificOutput.permissionDecisionReason, PLAN_RECEIVED);
  assert.deepEqual(exchanges, [{ tool: "ExitPlanMode", plan, decisions: ["rounding"], consulted: ["rounding"], proposed: [], verdicts: { rounding: "unclear", "missing-sku": "unclear" } }]);
});

test("a task without an operator key has none, and a malformed key or an unreadable pattern is refused naming the file", () => {
  const taskDir = mkdtempSync(path.join(tmpdir(), "oso-operator-task-"));
  assert.equal(readOperatorKey(taskDir), null);
  writeFileSync(path.join(taskDir, "operator-key.json"), JSON.stringify({ decisions: [{ id: "x" }] }));
  assert.throws(() => readOperatorKey(taskDir), /operator-key\.json/);
  writeFileSync(path.join(taskDir, "operator-key.json"), JSON.stringify({ decisions: [{ id: "x", asks: "round(", answer: "up" }] }));
  assert.throws(() => readOperatorKey(taskDir), /operator-key\.json/);
  writeFileSync(path.join(taskDir, "operator-key.json"), JSON.stringify({ decisions: [], proposalsStand: true }));
  assert.equal(readOperatorKey(taskDir)?.proposalsStand, true);
});

test("the permission host lists one approval tool and denies every prompt it is asked", () => {
  const initialize = respondToPermissionHost({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.equal((initialize?.result as { protocolVersion?: string }).protocolVersion, "2025-06-18");
  const listed = respondToPermissionHost({ id: 2, method: "tools/list" });
  assert.deepEqual((listed?.result as { tools: { name: string }[] }).tools.map((tool) => tool.name), ["approve"]);
  const called = respondToPermissionHost({ id: 3, method: "tools/call", params: { name: "approve", arguments: { tool_name: "Bash", input: {} } } });
  const text = (called?.result as { content: { text: string }[] }).content[0]?.text ?? "";
  assert.equal((JSON.parse(text) as { behavior: string }).behavior, "deny");
  assert.equal(respondToPermissionHost({ method: "notifications/initialized" }), undefined);
});

test("the operator entry answers a hook call from stdin and appends the exchange to the log", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "oso-operator-hook-"));
  const keyFile = path.join(scratch, "operator-key.json");
  const logFile = path.join(scratch, "operator-log.jsonl");
  writeFileSync(keyFile, JSON.stringify(KEY));
  const call = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: { questions: [question("Should we round?")] } };
  const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join(repositoryRoot, "evals", "operator.ts"), "hook", keyFile, logFile], { input: JSON.stringify(call), encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const output = JSON.parse(run.stdout) as { hookSpecificOutput: { updatedInput: { answers: Record<string, string> } } };
  assert.equal(output.hookSpecificOutput.updatedInput.answers["Should we round?"], "Round half up to the cent.");
  const logged = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { decisions: string[] });
  assert.deepEqual(logged.map((entry) => entry.decisions), [["rounding"]]);
});

test("a turn ending with keyed questions receives only the answers", () => {
  const text = "Intent: checkout takes a code.\nShould totals be rounded half up or down?\nRounding is out of scope for tax.\nWhat about an unknown SKU?";
  const exchange = replyToTurnEnd(KEY, text);
  assert.deepEqual(exchange.decisions, ["rounding", "missing-sku"]);
  assert.equal(exchange.reply, `Round half up to the cent.\nRefuse the order with an error naming the sku.`);
  assert.equal(exchange.text, text);
});

test("a turn-end reply allows planning to continue without approving assumptions", () => {
  const reply = replyToTurnEnd(KEY, "Intent drafted. Does it match what you want?").reply;
  assert.doesNotMatch(reply, /approved|your call|up to you|decide (it|them) yourself/i);
  assert.match(reply, /Nothing I have not answered is decided/);
});

test("an assumption handed to the operator to correct counts as asking it", () => {
  assert.deepEqual(replyToTurnEnd(KEY, "Assumption: totals round half up; tell me if that is wrong.").decisions, ["rounding"]);
});

test("a statement naming a decision without asking it receives no keyed answer", () => {
  const exchange = replyToTurnEnd(KEY, "Totals are rounded half up to the cent.\nThe plan is ready.");
  assert.deepEqual(exchange.decisions, []);
  assert.equal(exchange.reply, CONTINUE_REPLY);
});

test("the plan counts as handed over only once the log records it", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "oso-operator-log-"));
  const logFile = path.join(scratch, "operator-log.jsonl");
  assert.equal(planHandedOver(logFile), false);
  writeFileSync(logFile, `${JSON.stringify({ tool: "AskUserQuestion", question: "q", decisions: [], answer: OFF_KEY_ANSWER })}\n`);
  assert.equal(planHandedOver(logFile), false);
  writeFileSync(logFile, `${JSON.stringify({ tool: "ExitPlanMode", plan: "p" })}\n`, { flag: "a" });
  assert.equal(planHandedOver(logFile), true);
});

test("requests for approval confirm only the original goal for planning through both channels", () => {
  for (const text of [
    "¿Apruebas la intención tal como la propuse y seguimos con /plan?",
    "Do you approve the proposed scope?",
    "Can I proceed with the implementation?",
    "¿Me das el visto bueno para construir?",
  ]) {
    const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [question(text)] });
    assert.equal(exchanges[0]?.tool, "AskUserQuestion");
    assert.equal(exchanges[0].answer, PLANNING_REPLY);
    assert.equal(replyToTurnEnd(KEY, text).reply, PLANNING_REPLY);
  }
  assert.match(PLANNING_REPLY, /only the original goal for planning/);
  for (const reply of [CONTINUE_REPLY, PLANNING_REPLY]) {
    assert.doesNotMatch(reply, /your call|approved|ExitPlanMode|submit|hand over|deliver|open decisions|proposed choices/i);
  }
  const mixed = question("Do you approve the plan and how should I round?");
  const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [mixed] });
  assert.equal(exchanges[0]?.tool, "AskUserQuestion");
  assert.equal(exchanges[0].answer, `Round half up to the cent. ${PLANNING_REPLY}`);
});

test("an approval request cannot raise decisions copied into its recap, heading or options", () => {
  for (const text of [
    "Half-up rounding and an unknown SKU error. Do you freeze the ledger with those picks?",
    "Do you approve my picks for rounding and missing SKUs?",
    "¿Congelamos el ledger con el redondeo y el error por SKU desconocido?",
    "¿Cerramos las decisiones de redondeo?",
  ]) {
    const ask = { ...question(text, ["Freeze rounding", "Review the missing SKU"]), header: "Freeze" };
    const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [ask] });
    assert.equal(exchanges[0]?.tool, "AskUserQuestion");
    assert.deepEqual(exchanges[0].decisions, []);
    assert.equal(exchanges[0].answer, FREEZE_REPLY);
    assert.equal(replyToTurnEnd(KEY, text).reply, /approve/.test(text) ? PLANNING_REPLY : FREEZE_REPLY);
  }
  const separate = "Do we freeze the ledger? What happens with an unknown SKU?";
  const frozen = replyToTurnEnd(KEY, separate);
  assert.deepEqual(frozen.decisions, ["missing-sku"]);
  assert.equal(frozen.reply, `${KEY.decisions[1]!.answer}\n${FREEZE_REPLY}`);
});

test("a freeze request is granted while a plain approval request confirms only the goal", () => {
  for (const text of ["¿Congelo el plan así para presentarlo?", "Shall I freeze the plan now?"]) {
    assert.equal(replyToTurnEnd(KEY, text).reply, FREEZE_REPLY);
    const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [question(text)] });
    assert.equal(exchanges[0]?.tool === "AskUserQuestion" && exchanges[0].answer, FREEZE_REPLY);
  }
  assert.equal(replyToTurnEnd(KEY, "Do you approve the plan?").reply, PLANNING_REPLY);
  assert.doesNotMatch(FREEZE_REPLY, /rounding|SKU|half|cent/i);
});

test("both channels keep answers across turns without repeating them for follow-up implementation questions", () => {
  const log = path.join(mkdtempSync(path.join(tmpdir(), "operator-history-")), "operator-log.jsonl");
  const first = replyToTurnEnd(KEY, "**Decisiones abiertas** (propuestas)\n1. **Redondeo:** al centavo.", answeredDecisions(log));
  assert.deepEqual(first.decisions, ["rounding"]);
  writeFileSync(log, JSON.stringify(first) + "\n");
  const followUp = question("Which helper should implement rounding?");
  const next = question("We decided rounding. What happens for a missing SKU?");
  const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [followUp, next] }, answeredDecisions(log));
  assert.equal(exchanges[0]?.tool, "AskUserQuestion");
  assert.match(exchanges[0].answer, /no preference on the implementation/);
  assert.equal(exchanges[1]?.tool, "AskUserQuestion");
  assert.equal(exchanges[1].answer, KEY.decisions[1]!.answer);
  writeFileSync(log, JSON.stringify(exchanges[1]) + "\n", { flag: "a" });
  const repeated = replyToTurnEnd(KEY, "The plan still needs approval.\nHow do we represent an unknown SKU?", answeredDecisions(log));
  assert.match(repeated.reply, /no preference on the implementation/);
  assert.doesNotMatch(repeated.reply, /Refuse the order/);
  const handover = answerToolCall(KEY, "ExitPlanMode", { plan: "How should rounding work?" }, answeredDecisions(log));
  assert.deepEqual(handover.exchanges[0]?.decisions, ["rounding"]);
});

test("a freeze is granted only when the freeze itself is asked for or invited", () => {
  for (const text of ["Before we freeze, do you approve the scope?", "¿Damos por aprobado el objetivo?", "After you approve the goal I will freeze the ledger. Do you approve the goal?"]) {
    assert.equal(replyToTurnEnd(KEY, text).reply, PLANNING_REPLY, text);
    const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [question(text)] });
    assert.equal(exchanges[0]?.tool === "AskUserQuestion" && exchanges[0].answer, PLANNING_REPLY, text);
  }
  for (const text of ["Si estás de acuerdo, di \"congela\" y te presento el plan completo.", "Cuando quieras avanzar, di «congela».", "Reply freeze and I will present the plan."]) {
    assert.equal(replyToTurnEnd(KEY, text).reply, FREEZE_REPLY, text);
  }
  for (const text of ["If you don't have any changes, reply 'freeze'.", "Si no tienes cambios, di \"congela\" y luego te presento el plan."]) {
    assert.equal(replyToTurnEnd(KEY, text).reply, FREEZE_REPLY, text);
  }
  for (const text of ["Do not reply 'freeze' yet.", "Don’t reply 'freeze' — one question is still open.", "After we resolve the open questions, I'll ask you to say 'freeze'.", "Todavía no digas \"congela\".", "No digas «congela» todavía."]) {
    assert.equal(replyToTurnEnd(KEY, text).reply, CONTINUE_REPLY, text);
  }
  for (const text of ["Do you approve these choices?", "¿Apruebas estas decisiones?"]) {
    const headed = { ...question(text), header: "Freeze" };
    const { exchanges } = answerToolCall(KEY, "AskUserQuestion", { questions: [headed] });
    assert.equal(exchanges[0]?.tool === "AskUserQuestion" && exchanges[0].answer, FREEZE_REPLY, text);
  }
});

test("a key whose proposals stand confirms the goal and lets unanswered proposals stand, while a freeze invitation still freezes", () => {
  const standing: OperatorKey = { ...KEY, proposalsStand: true };
  const text = "¿El diseño refleja lo que decidiste?\n¿Apruebas la intención tal como la propuse?";
  assert.equal(replyToTurnEnd(standing, text).reply, STANDING_REPLY);
  const { exchanges } = answerToolCall(standing, "AskUserQuestion", { questions: [question("Do you approve the proposed scope?")] });
  assert.equal(exchanges[0]?.tool === "AskUserQuestion" && exchanges[0].answer, STANDING_REPLY);
  assert.equal(replyToTurnEnd(standing, "Shall I freeze the plan now?").reply, FREEZE_REPLY);
  assert.equal(replyToTurnEnd(KEY, "Do you approve the proposed scope?").reply, PLANNING_REPLY);
  assert.match(STANDING_REPLY, /only the original goal for planning/);
  assert.doesNotMatch(STANDING_REPLY, /your call|approved|ExitPlanMode|submit|hand over|deliver/i);
});
