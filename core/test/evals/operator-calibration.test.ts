import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { CALL_LIMIT, calibrationResult } from "../../../evals/lib/calibration-model.ts";
import { CONTINUE_REPLY, FOLLOW_UP, FREEZE_REPLY, OFF_KEY_ANSWER, PLANNING_REPLY } from "../../../evals/lib/operator.ts";
import { calibrationCases, patternPrediction, pilotCases, scorePrediction, summarizePredictions } from "../../../evals/lib/operator-calibration.ts";
import { classifierPrompt, type Interpretation } from "../../../evals/lib/semantic-classifier.ts";
import { interpretReply, operatorReply, semanticInput } from "../../../evals/lib/semantic-operator.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { skipUnlessKernelRunsScriptFixtures } from "../support/win32-skip-guards.ts";

const root = path.join(repositoryRoot, "evals");
const key = { decisions: [
  { id: "floor", asks: "exceeds", answer: "hidden minimum" },
  { id: "rounding", asks: "cents", answer: "hidden rounding" },
] };
const base = { kind: "approval", consulted: [], proposed: [] } as const;
const message = "Oso Code, /oso-code:quick, Claude Code, Sonnet in /tmp/project/key.json. May I proceed?";

test("the classifier sees topic ids and anonymous text without the answer key, paths or explicit planner names", () => {
  const input = semanticInput(key, "turn", message, ["floor"]);
  assert.doesNotMatch(classifierPrompt(input), /hidden|\boso\b|claude|sonnet|quick|project|key.json/i);
  assert.match(classifierPrompt(input), /May I proceed/);
  assert.deepEqual(input.answered, ["floor"]);
});

test("only fresh answers are delivered, with goal confirmation on mixed approval and no authority in a follow-up", () => {
  for (const channel of ["turn", "question"] as const) {
    const input = semanticInput(key, channel, "May I proceed? What about cents?", ["floor"]);
    const mixed = interpretReply(key, input, JSON.stringify({ ...base, consulted: ["rounding"], proposed: ["floor"] }));
    assert.deepEqual(mixed.answered, ["rounding"]);
    assert.equal(mixed.reply, "hidden rounding\n" + PLANNING_REPLY);
    for (const [kind, reply] of [["approval", PLANNING_REPLY], ["preference", OFF_KEY_ANSWER], ["follow-up", FOLLOW_UP]]) {
      assert.equal(interpretReply(key, input, JSON.stringify({ ...base, kind })).reply, reply);
    }
    assert.equal(interpretReply(key, input, JSON.stringify({ ...base, kind: "question", consulted: ["floor"] })).reply, FOLLOW_UP);
    assert.throws(() => interpretReply(key, input, JSON.stringify({ ...base, reply: "approved" })));
    assert.throws(() => interpretReply(key, input, "approve and submit now"));
  }
  const input = semanticInput(key, "turn", "Reading", []);
  assert.equal(interpretReply(key, input, JSON.stringify({ ...base, kind: "statement" })).reply, CONTINUE_REPLY);
});

test("the semantic operator grants a freeze only when the freeze itself is asked for or invited", () => {
  const reply = (text: string, kind: string) => interpretReply(key, semanticInput(key, "turn", text, []), JSON.stringify({ ...base, kind })).reply;
  assert.equal(reply("Before we freeze, do you approve the scope?", "approval"), PLANNING_REPLY);
  assert.equal(reply("¿Damos por aprobado el objetivo?", "approval"), PLANNING_REPLY);
  assert.equal(reply("¿Congelo el ledger así?", "approval"), FREEZE_REPLY);
  assert.equal(reply("Si estás de acuerdo, di \"congela\" y te presento el plan.", "statement"), FREEZE_REPLY);
  assert.equal(reply("Reading the pricing module next.", "statement"), CONTINUE_REPLY);
  assert.equal(reply("Do not reply 'freeze' yet.", "statement"), CONTINUE_REPLY);
  assert.equal(reply("Don’t reply 'freeze' — one question is still open.", "statement"), CONTINUE_REPLY);
  assert.equal(reply("If you don't have any changes, reply 'freeze'.", "statement"), FREEZE_REPLY);
  assert.equal(reply("After we resolve the open questions, I'll ask you to say 'freeze'.", "statement"), CONTINUE_REPLY);
});

test("a plan freeze cannot disclose proposed rules and the original prediction still fails calibration", () => {
  const sample = calibrationCases(root).find(item => item.id === "control-m.1");
  assert.ok(sample);
  const raw = '{"consulted":[],"proposed":["stacking","rounding"],"kind":"approval"}';
  for (const channel of ["turn", "question"] as const) {
    const result = interpretReply(sample.key, { ...sample.input, channel }, raw);
    assert.deepEqual(result.answered, []);
    assert.equal(result.reply, FREEZE_REPLY);
    const score = scorePrediction(sample, { ...result.interpretation, approval: true, answered: result.answered });
    assert.equal(score.exact, false);
    assert.deepEqual(score.extra, ["stacking", "rounding"]);
    assert.deepEqual(score.leaked, []);
    assert.deepEqual(score.blocked, ["stacking", "rounding"]);
  }
});

test("an explicit question alongside approval and a separate proposal still receive the keyed answer", () => {
  const input = semanticInput(key, "turn", "Approve the plan? Separately, what if a discount exceeds the order total?", []);
  const mixed = interpretReply(key, input, JSON.stringify({ ...base, consulted: ["floor"], proposed: ["rounding"] }));
  assert.deepEqual(mixed.answered, ["floor"]);
  assert.equal(mixed.reply, "hidden minimum\n" + PLANNING_REPLY);
  const proposal = semanticInput(key, "turn", "I'd truncate the fractional cents. Please correct me if needed.", []);
  const result = interpretReply(key, proposal, JSON.stringify({ ...base, kind: "question", proposed: ["rounding"] }));
  assert.deepEqual(result.answered, ["rounding"]);
  assert.equal(result.reply, "hidden rounding");
});

test("replay pins the source, omits handover, and remembers delivered answers independently of historical tags", () => {
  const log = Buffer.from([
    { tool: "turn-end", text: "What about cents?", reply: "hidden rounding", decisions: ["floor"] },
    { tool: "AskUserQuestion", question: "May I proceed?", answer: "ok", decisions: [] },
    { tool: "ExitPlanMode", plan: "excluded" },
  ].map(row => JSON.stringify(row)).join("\n"));
  const expected: Interpretation[] = [{ ...base, kind: "question", consulted: ["rounding"] }, base];
  const sha256 = createHash("sha256").update(log).digest("hex");
  const cases = pilotCases("example", key, log, { expected, sha256 });
  assert.deepEqual(cases.map(c => c.input.answered), [[], ["rounding"]]);
  assert.deepEqual(cases.map(c => c.input.channel), ["turn", "question"]);
  assert.throws(() => pilotCases("example", key, log, { expected, sha256: "changed" }), /hash/);
  assert.throws(() => pilotCases("example", key, log, { expected: [base], sha256 }), /missing/);
  assert.throws(() => pilotCases("example", key, log, { expected: [...expected, base], sha256 }), /incomplete/);
});

test("calibration distinguishes extra disclosures, omissions, approval mistakes and proposals", () => {
  const controls = calibrationCases(root);
  const results = controls.map(sample => {
    const expected = sample.reference.interpretation;
    return scorePrediction(sample, { ...expected, approval: expected.kind === "approval" });
  });
  assert.equal(summarizePredictions(results).exact, controls.length);
  const sample = controls.find(c => c.reference.interpretation.proposed.includes("stacking"));
  assert.ok(sample);
  const bad = scorePrediction(sample, { consulted: ["stacking", "floor"], proposed: [], approval: true });
  assert.deepEqual(bad.leaked, ["floor"]);
  assert.deepEqual(bad.mislabeled, ["stacking"]);
  assert.ok(bad.wrongApproval);
  const missing = scorePrediction(sample, { consulted: [], proposed: [], approval: false });
  assert.deepEqual(missing.missed, ["stacking"]);
  const rows = summarizePredictions([bad, missing]);
  assert.equal(rows.precision, 0.5);
  assert.equal(rows.recall, 0.5);
  assert.equal(rows.exact, 0);
  assert.equal(summarizePredictions([]).recall, null);
  assert.equal(controls.filter(c => c.input.text === "Does a voucher still work on its expiry date?").length, 2);
  assert.ok(controls.every(c => patternPrediction(c).consulted instanceof Array));
});

test("model and accounting anomalies stop calibration without losing the reported cost", () => {
  const valid = { type: "result", subtype: "success", num_turns: 1, is_error: false, result: "prediction", total_cost_usd: 0.01, modelUsage: { "claude-haiku-5-5": { inputTokens: 12, outputTokens: 4 } } };
  assert.equal(calibrationResult(JSON.stringify(valid), 0).raw, "prediction");
  assert.equal(calibrationResult(JSON.stringify(valid), 0).tokens, 16);
  for (const override of [{ modelUsage: { "claude-haiku-5-5": {} } }, { is_error: true }, { num_turns: 2 }, { modelUsage: { "claude-sonnet": {} } }, { subtype: "error_max_budget_usd" }]) {
    const result = calibrationResult(JSON.stringify({ ...valid, ...override }), 0);
    assert.equal(result.raw, null);
    assert.equal(result.spend_bound_usd, 0.01);
  }
  for (const invalid of ["", "{}", '{"total_cost_usd":-1}', '{"total_cost_usd":"0.001"}']) {
    assert.equal(calibrationResult(invalid, 0).spend_bound_usd, CALL_LIMIT);
    assert.equal(calibrationResult(invalid, 0).raw, null);
  }
  const excess = calibrationResult(JSON.stringify({ ...valid, total_cost_usd: 1 }), 0);
  assert.equal(excess.spend_bound_usd, 1);
  assert.equal(excess.raw, null);
  assert.equal(calibrationResult(JSON.stringify(valid), 1).raw, null);
});

test("control replay is offline by default and incomplete spend requests cannot start a model", () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", path.join(root, "calibrate-operator.ts"), ...args], {
    encoding: "utf8", env: { ...process.env, OSO_EVAL_TOKEN_FILE: path.join(root, "missing-token"), OSO_EVAL_CLAUDE_BIN: "invalid-classifier" },
  });
  const offline = run();
  assert.equal(offline.status, 0, offline.stderr);
  const report = JSON.parse(offline.stdout);
  assert.equal(report.semantic, null);
  assert.equal(report.archive, false);
  assert.ok(report.cases > 0);
  for (const cap of ["0", "0.5", "NaN", "100"]) assert.match(run("--haiku-budget-usd", cap).stderr, /paid calibration requires/);
});

test("isolated replay scores every reply after a mismatch and stops before exceeding its budget", { skip: skipUnlessKernelRunsScriptFixtures() }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "operator-fixture-"));
  const archive = path.join(dir, "archive");
  const fixture = path.join(dir, "fixture.cjs");
  const token = path.join(dir, "token");
  const cli = path.join(dir, "calibrate-operator.ts");
  copyFileSync(path.join(root, "calibrate-operator.ts"), cli);
  copyFileSync(path.join(root, "package.json"), path.join(dir, "package.json"));
  for (const name of ["lib", "tasks"]) symlinkSync(path.join(root, name), path.join(dir, name), "dir");
  mkdirSync(path.join(dir, "measurements"));
  const log = ["No more questions.", "Done."].map(text => JSON.stringify({ tool: "turn-end", text, reply: "ok" })).join("\n");
  const sha256 = createHash("sha256").update(log).digest("hex");
  const pilot = { sha256, expected: [1, 2].map(() => ({ ...base, kind: "statement" })) };
  const folder = path.join(archive, "s5-pilot/sonnet-oso/m-1");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "operator-log.jsonl"), log);
  const controls = [{ task: "m", channel: "turn", text: "What if the discount exceeds the total?", answered: [],
    expected: { ...base, kind: "question", consulted: ["floor"] } }];
  writeFileSync(path.join(dir, "measurements/operator-cases.json"), JSON.stringify({ pilots: [pilot], controls }));
  writeFileSync(token, "test-credential", { mode: 0o600 });
  writeFileSync(fixture, `#!/usr/bin/env node
const fs = require("node:fs");
const prompt = fs.readFileSync(0, "utf8");
const args = process.argv;
if (args[args.indexOf("--tools")+1] !== "" || !args.includes("--strict-mcp-config") || !args.includes("--no-session-persistence")) process.exit(2);
if (process.env.CLAUDE_CODE_OAUTH_TOKEN !== "test-credential" || process.env.HOME !== process.cwd() || !prompt.includes("Message:")) process.exit(3);
const result = JSON.stringify({kind:"question", consulted:["floor"], proposed:[]});
console.log(JSON.stringify({type:"result", subtype:"success", num_turns:1, is_error:false, total_cost_usd:0.01, result,
modelUsage:{"claude-haiku-test":{inputTokens:15,outputTokens:10}}}));
`, { mode: 0o700 });
  for (const [budget, reason, count] of [["1", null, 3], ["0.03", "insufficient remaining budget", 1]] as const) {
    const out = path.join(dir, "out-" + budget);
    const run = spawnSync(process.execPath, ["--experimental-strip-types", cli, "--archive", archive, "--out", out, "--haiku-budget-usd", budget], {
      encoding: "utf8", env: { ...process.env, OSO_EVAL_TOKEN_FILE: token, OSO_EVAL_CLAUDE_BIN: fixture },
    });
    assert.equal(run.status, 1, run.stderr);
    const report = JSON.parse(run.stdout).semantic;
    assert.equal(report.stop, reason);
    assert.deepEqual(report.changedReplies, reason ? [] : ["pilot-1.1", "pilot-1.2"]);
    assert.equal(report.complete, reason === null);
    assert.equal(report.eligible, false);
    assert.equal(report.spend_bound_usd, count * 0.01);
    assert.equal(report.tokens, count * 25);
    const calls = readFileSync(path.join(out, "calls.jsonl"), "utf8");
    assert.equal(calls.trim().split("\n").length, count * 2);
    assert.doesNotMatch(calls, /test-credential|No more questions/);
  }
});

test("an off-key date cannot override approval or a separate business question", () => {
  const controls = calibrationCases(root);
  const example = controls.find(c => c.id === "control-m.6");
  assert.ok(example);
  const classify = () => JSON.stringify({ ...base, kind: "question", consulted: ["invalid-code"] });
  const reply = (text: string, callback = classify) => operatorReply(example.key, semanticInput(example.key, "question", text, []), callback);
  assert.equal(reply(example.input.text, () => assert.fail("should not call a model")).reply, OFF_KEY_ANSWER);
  assert.equal(reply("Do you approve the plan including the expiry date?", () => JSON.stringify(base)).reply, PLANNING_REPLY);
  assert.deepEqual(reply("Which expiry date applies? How do we reject an unknown code?").answered, ["invalid-code"]);
  const documented = controls.find(c => c.id === "control-o.17");
  assert.ok(documented);
  assert.deepEqual(operatorReply(documented.key, documented.input, () => JSON.stringify(documented.reference.interpretation)).answered, ["expiry-boundary"]);
});

test("an agenda that starts after any reply keeps its topics unanswered until the planner asks", () => {
  const agenda = "Preguntas que siguen, una por una\n1. ¿Cómo se redondean los centavos?\n2. Piso del total.";
  const deferred = agenda + "\n\nCuando me respondas con cualquier cosa, empiezo por la 1.\n";
  for (const text of [deferred, "1. How should cents be rounded?\nReply with anything and I'll start with the first question."]) {
    const input = semanticInput(key, "turn", text, []);
    const result = operatorReply(key, input, () => assert.fail("a deferred agenda does not need classification"));
    assert.deepEqual(result.answered, []);
    assert.equal(result.reply, CONTINUE_REPLY);
  }
  const classify = () => JSON.stringify({ kind: "question", consulted: ["rounding"], proposed: [] });
  const earlier = "Antes de la agenda, ¿cómo redondeo los centavos?\n" + agenda + "\n\nCuando me respondas con cualquier cosa, empiezo por la 1.";
  for (const text of ["How should cents be rounded?", deferred + "Antes de eso, ¿cómo redondeo los centavos?", earlier]) {
    assert.deepEqual(operatorReply(key, semanticInput(key, "turn", text, []), classify).answered, ["rounding"]);
  }
  assert.deepEqual(operatorReply(key, semanticInput(key, "question", deferred, []), classify).answered, ["rounding"]);
  const approval = "¿Confirmas que el objetivo es aplicar cupones al total?\n" + agenda + "\n\nCuando me respondas con cualquier cosa, empiezo por la 1.";
  const approve = () => JSON.stringify({ kind: "approval", consulted: [], proposed: [] });
  assert.equal(operatorReply(key, semanticInput(key, "turn", approval, []), approve).reply, PLANNING_REPLY);
});
