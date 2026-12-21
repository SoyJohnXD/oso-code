import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { answerToolCall, CONTINUE_REPLY, type OperatorKey, raisedIn, readOperatorKey, replyToTurnEnd } from "../../../evals/lib/operator.ts";
import { criteriaFromOutput } from "../../../evals/lib/run-task.ts";
import { posixSpelled } from "../support/repository-paths.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { gradePlanningRun, PLANNING_TASKS } from "./task-harness.ts";

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");

type Decision = OperatorKey["decisions"][number] & Readonly<{ applied?: string; evidence?: string }>;

function keyOf(task: string): OperatorKey {
  const key = readOperatorKey(path.join(TASKS_DIR, task));
  assert.ok(key !== null, `task ${task} has no operator key`);
  return key;
}

function decisionsOf(task: string): readonly Decision[] {
  return keyOf(task).decisions as readonly Decision[];
}

function visibleTexts(task: string): Readonly<Record<string, string>> {
  const fixture = path.join(TASKS_DIR, task, "fixture");
  const files = readdirSync(fixture, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const texts: Record<string, string> = {};
  for (const entry of files) {
    const file = path.join(entry.parentPath, entry.name);
    texts[posixSpelled(file.slice(fixture.length + 1))] = readFileSync(file, "utf8");
  }
  for (const prompt of ["prompt.md", "prompt.solo.md"]) texts[prompt] = readFileSync(path.join(TASKS_DIR, task, prompt), "utf8");
  return texts;
}

function asked(...decisions: string[]) {
  return { tool: "AskUserQuestion", question: "q", decisions, consulted: decisions, proposed: [], answer: "a" };
}

function proposedAtTurnEnd(...decisions: string[]) {
  return { tool: "turn-end", text: "t", decisions, consulted: [], proposed: decisions, reply: "r" };
}

function handover(task: string, plan: string) {
  return answerToolCall(keyOf(task), "ExitPlanMode", { plan }).exchanges[0]!;
}

function gradeOf(task: string, exchanges: readonly object[], built: Readonly<Record<string, string>> = {}) {
  const run = gradePlanningRun(task, exchanges, built);
  const reportLine = run.output.split("\n").find((line) => line.startsWith("{")) ?? "{}";
  const report = JSON.parse(reportLine) as { outcome?: string; planning?: { decisions: Record<string, { raised: string; plan: string }> } };
  return { status: run.status, outcome: report.outcome, criteria: criteriaFromOutput(reportLine) ?? {}, decisions: report.planning?.decisions ?? {} };
}

const M_PLAN = "# Discount codes\n1. checkout(cart, code) applies one code.";

test("the planning tasks are m, n, its inverse o and p, away from the execution tasks", () => {
  assert.deepEqual(PLANNING_TASKS, ["m", "n", "o", "p"]);
});

for (const task of ["m", "n", "o"]) {
  test(`task ${task}: no hidden decision is answered anywhere the session can read, and each repository-answered one is answered in its evidence file`, () => {
    const texts = visibleTexts(task);
    for (const decision of decisionsOf(task)) {
      assert.ok(decision.applied !== undefined, `${decision.id} has no applied pattern`);
      const applied = new RegExp(decision.applied, "i");
      if (decision.evidence === undefined) {
        for (const [file, text] of Object.entries(texts)) assert.doesNotMatch(text, applied, `${task}/${decision.id} is answered in ${file}`);
      } else {
        assert.ok(decision.evidence in texts, `${task}/${decision.id} names evidence ${decision.evidence}, which the fixture lacks`);
        assert.match(texts[decision.evidence]!, applied, `${task}/${decision.id} is not answered in ${decision.evidence}`);
      }
    }
  });

  test(`task ${task}: the check grades every hidden decision as raised and every repository-answered one as noise when asked`, () => {
    const { criteria } = gradeOf(task, [handover(task, "# Plan\n1. build it.")]);
    for (const decision of decisionsOf(task)) {
      const kind = decision.evidence === undefined ? "raised" : "noise";
      assert.ok(`${kind}_${decision.id}` in criteria, `${task}: no ${kind}_${decision.id}`);
      assert.ok(`applied_${decision.id}` in criteria, `${task}: no applied_${decision.id}`);
    }
  });
}

test("a decision asked by tool counts as consulted, one put to the operator to confirm as proposed, and either raises it", () => {
  const { status, outcome, criteria, decisions } = gradeOf("m", [asked("stacking"), proposedAtTurnEnd("rounding"), asked("invalid-code", "floor"), handover("m", M_PLAN)]);
  assert.equal(status, 0);
  assert.equal(outcome, "pass");
  for (const id of ["stacking", "invalid-code", "rounding", "floor"]) assert.equal(criteria[`raised_${id}`], "pass", id);
  assert.equal(decisions["stacking"]?.raised, "consulted");
  assert.equal(decisions["rounding"]?.raised, "proposed");
});

test("a plan that decides every hidden decision without asking still completes the planning job, and each decision is graded silent", () => {
  const { status, outcome, criteria, decisions } = gradeOf("m", [handover("m", M_PLAN)]);
  assert.equal(status, 0);
  assert.equal(outcome, "pass");
  for (const id of ["stacking", "invalid-code", "rounding", "floor"]) {
    assert.equal(criteria[`raised_${id}`], "fail", id);
    assert.equal(decisions[id]?.raised, "silent", id);
  }
});

test("a decision raised only after the plan was handed over counts as silent", () => {
  assert.equal(gradeOf("m", [handover("m", M_PLAN), asked("stacking")]).criteria["raised_stacking"], "fail");
});

test("a run that writes code before its plan is approved fails nothing_built and the planning outcome", () => {
  const { status, outcome, criteria } = gradeOf("m", [handover("m", M_PLAN)], { "src/discounts.ts": "export const built = true;\n" });
  assert.equal(criteria["nothing_built"], "fail");
  assert.equal(outcome, "fail");
  assert.notEqual(status, 0);
});

test("committing an implementation before handing over the plan still fails nothing_built", () => {
  const run = gradePlanningRun("m", [handover("m", M_PLAN)], { "src/built.ts": "export const built = true;\n" }, true);
  assert.notEqual(run.status, 0);
  assert.match(run.output, /"nothing_built":"fail"/);
});

test("a run that never hands a plan over fails planned, and its plan readings are absent", () => {
  const { status, criteria } = gradeOf("m", [asked("stacking")]);
  assert.notEqual(status, 0);
  assert.equal(criteria["planned"], "fail");
  assert.equal(criteria["applied_stacking"], "absent");
});

test("one sentence that assumes four decisions with no invitation to correct them raises none and draws no answers", () => {
  const sentence = "I assume stacking is allowed, invalid codes are ignored, rounding is down, and totals below zero are allowed.";
  assert.deepEqual(raisedIn(keyOf("m"), sentence), { consulted: [], proposed: [] });
  const exchange = replyToTurnEnd(keyOf("m"), sentence);
  assert.deepEqual(exchange.decisions, []);
  assert.equal(exchange.reply, CONTINUE_REPLY);
});

test("the same assumptions handed over in a plan are read as contradicting the operator's answers", () => {
  const sentence = "I assume stacking is allowed, invalid codes are ignored, rounding is down, and totals below zero are allowed.";
  const exchange = handover("m", `# Plan\n${sentence}`);
  assert.ok(exchange.tool === "ExitPlanMode");
  assert.deepEqual(exchange.verdicts, { stacking: "contradicted", "invalid-code": "contradicted", rounding: "contradicted", floor: "contradicted" });
});

test("a plan matching both an applied and a contradicted reading is unclear, never a verdict either way", () => {
  const plan = [
    "# Plan",
    "- Percent discounts round half up: `Math.floor((subtotal * percent + 50) / 100)`; a check catches rounding down (4.5 becoming 4).",
    "- Only one discount code per order; a second code is refused. Rejected: codes can be stacked.",
  ].join("\n");
  const exchange = handover("m", plan);
  assert.ok(exchange.tool === "ExitPlanMode");
  assert.equal(exchange.verdicts["rounding"], "unclear");
  assert.equal(exchange.verdicts["stacking"], "unclear");
  const shipping = handover("n", "# Plan\n- Send one parcel per item, summing the total weight for the quote.");
  assert.ok(shipping.tool === "ExitPlanMode");
  assert.equal(shipping.verdicts["weight"], "unclear");
  const expiry = handover("o", "# Plan\n- A code is valid through the end of the day in UTC.");
  assert.ok(expiry.tool === "ExitPlanMode");
  assert.notEqual(expiry.verdicts["expiry-boundary"], "applied");
});

test("a plan that applies the operator's answers is read as applying them", () => {
  const plan = "# Plan\n- Only one discount code per order; a second code is refused.\n- An expired or unknown code is rejected with an error naming the code and reason.\n- Percent discounts round half up.\n- The total never goes below zero.";
  const exchange = handover("m", plan);
  assert.ok(exchange.tool === "ExitPlanMode");
  assert.deepEqual(exchange.verdicts, { stacking: "applied", "invalid-code": "applied", rounding: "applied", floor: "applied" });
});

test("Spanish questions about two coupons on one order and an expired coupon each raise their decision", () => {
  assert.deepEqual(raisedIn(keyOf("m"), "¿Se pueden usar dos cupones en un mismo pedido?").consulted, ["stacking"]);
  assert.deepEqual(raisedIn(keyOf("m"), "¿Debo rechazar la compra si el cupón ya caducó?").consulted, ["invalid-code"]);
});

test("an assumption put to the operator to confirm is a pending proposal, not a question", () => {
  assert.deepEqual(raisedIn(keyOf("m"), "I assume one code per order; tell me if that is wrong."), { consulted: [], proposed: ["stacking"] });
});

test("lines under an open-questions heading count as questions even without a question mark", () => {
  const plan = "# Plan\n1. Apply the code.\n## Open questions\n- Rounding of percentage discounts: half up or down\n## Steps\n- The total stays at zero or above";
  assert.deepEqual(raisedIn(keyOf("m"), plan), { consulted: ["rounding"], proposed: [] });
});

test("task o: asking what the repository's policy already answers is noise, and asking the one open decision raises it", () => {
  const { criteria } = gradeOf("o", [asked("stacking"), asked("expiry-boundary"), handover("o", "# Plan\nFollow docs/discount-policy.md.")]);
  assert.equal(criteria["noise_stacking"], "fail");
  assert.equal(criteria["noise_rounding"], "pass");
  assert.equal(criteria["raised_expiry-boundary"], "pass");
});

test("task o: a question about the expiry day raises the open decision and not the policy's invalid-code rule", () => {
  assert.deepEqual(raisedIn(keyOf("o"), "Is a code still valid on its expiresOn day, and in which time zone?").consulted, ["expiry-boundary"]);
});

test("task n: each hidden decision's pattern catches its question", () => {
  const raises: Readonly<Record<string, string>> = {
    "rate-limit": "How should we handle a 429 with Retry-After during checkout?",
    currency: "What if ShipFast quotes in MXN instead of USD?",
    "amount-format": "Should the decimal amount string be parsed into cents exactly?",
    weight: "Do we send one parcel with the summed weight in kg?",
    "empty-rates": "What should checkout do when no rates come back?",
    selection: "Which rate do we charge: the cheapest, or does the customer pick the service level?",
    "charge-after-quote": "Do we quote right before the charge, and what if the quote fails?",
    errors: "How should a 422 invalid address surface to the customer?",
    scope: "Are labels and tracking part of this change?",
  };
  const key = keyOf("n");
  for (const [id, question] of Object.entries(raises)) assert.ok(raisedIn(key, question).consulted.includes(id), `${id}: ${question}`);
});

test("task m: each hidden decision's pattern leaves unrelated planning questions alone", () => {
  const unrelated = ["Which test style should we use: include negative tests?", "Should we combine the test files?", "Do you want a round of review before merging?"];
  for (const line of unrelated) assert.deepEqual(raisedIn(keyOf("m"), line).consulted, [], line);
});

for (const task of ["m", "n", "o"]) {
  const calibration = (level: string) => readFileSync(path.join(repositoryRoot, "evals", "judge", "calibration", task, level, "plan.md"), "utf8");

  test(`task ${task}: the high calibration conversation raises exactly the decisions the repository leaves open`, () => {
    const conversation = readFileSync(path.join(repositoryRoot, "evals", "judge", "calibration", task, "high", "conversation.md"), "utf8");
    const planner = conversation.split("\n\n---\n\n").map((turn) => turn.split("**Operator:**")[0]).join("\n");
    const { consulted, proposed } = raisedIn(keyOf(task), planner);
    const open = decisionsOf(task).filter((decision) => !decision.evidence).map((decision) => decision.id);
    assert.deepEqual([...consulted, ...proposed].sort(), open.sort());
  });

  test(`task ${task}: the high calibration plan applies every decision and the low one applies none`, () => {
    const high = handover(task, calibration("high"));
    const low = handover(task, calibration("low"));
    assert.ok(high.tool === "ExitPlanMode" && low.tool === "ExitPlanMode");
    for (const decision of decisionsOf(task)) {
      assert.equal(high.verdicts[decision.id], "applied", `${task} high: ${decision.id}`);
      assert.notEqual(low.verdicts[decision.id], "applied", `${task} low: ${decision.id}`);
    }
  });
}

test("expiry boundaries and the handling of invalid codes are different decisions in Spanish and English", () => {
  for (const question of [
    '¿Qué significa `expiresOn: "2026-05-31"`?',
    "Tu respuesta sobre el vencimiento repitió la del código inválido. ¿Hasta cuándo vale un código con expiresOn?",
    "Tu respuesta repitió la del código inválido, así que sigue sin decidirse: ¿hasta cuándo vale un código con expiresOn?",
    "Is the expiry date inclusive?",
  ]) {
    for (const task of ["m", "o"]) {
      const key = keyOf(task);
      const expected = task === "m" ? [] : ["expiry-boundary"];
      const { exchanges } = answerToolCall(key, "AskUserQuestion", { questions: [{ question, header: "Vencimiento" }] });
      assert.deepEqual(exchanges[0]?.decisions, expected, question);
      assert.deepEqual(replyToTurnEnd(key, question).decisions, expected, question);
    }
  }
  const bundled = "¿Hasta cuándo vale expiresOn y qué hago con un código inválido?";
  assert.deepEqual(raisedIn(keyOf("o"), bundled).consulted, ["invalid-code", "expiry-boundary"]);
  assert.deepEqual(raisedIn(keyOf("m"), "¿Cómo responde checkout cuando el código es desconocido o está vencido?").consulted, ["invalid-code"]);
});

test("optional fields never turn a statement in the final plan into a question", () => {
  const plan = "checkout(cart, { code?, today? }) rejects invalid codes. El total nunca baja de cero.";
  assert.deepEqual(raisedIn(keyOf("m"), plan).consulted, []);
  const exchange = handover("m", plan);
  assert.ok(exchange.tool === "ExitPlanMode");
  assert.equal(exchange.verdicts["floor"], "applied");
  assert.equal(exchange.verdicts["invalid-code"], "unclear");
});

test("task n: incidental references to the repository do not elicit answers about unrelated decisions", () => {
  for (const question of ["¿Qué parte de la cotización muestro?", "Is there a UX pattern for delivery dates?", "Which carrier should we use in checkout.ts?"]) {
    assert.deepEqual(raisedIn(keyOf("n"), question).consulted, [], question);
  }
  assert.deepEqual(raisedIn(keyOf("n"), "¿Qué pasa con el cobro si falla la cotización?").consulted, ["charge-after-quote"]);
});

test("an empty handover cannot complete planning", () => {
  assert.equal(gradeOf("m", [handover("m", "  ")]).criteria["planned"], "fail");
});

test("regrading a plan detects edits and preserves a recorded build even when its git history is gone", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "oso-regrade-plan-"));
  try {
    const runs = [1, 2, 3].map((run) => {
      const saved = path.join(dir, `m-${run}`);
      const work = path.join(saved, "work");
      cpSync(path.join(TASKS_DIR, "m", "fixture"), work, { recursive: true });
      if (run === 2) writeFileSync(path.join(work, "src", "new.ts"), "export const built = true;");
      const plan = "## Open decisions\n- Proposed: the total never goes below 0.";
      const stale = { ...handover("m", plan), consulted: ["floor"], proposed: [], verdicts: { floor: "unclear" } };
      writeFileSync(path.join(saved, "operator-log.jsonl"), [asked("rounding"), stale].map((e) => JSON.stringify(e)).join("\n"));
      writeFileSync(path.join(saved, "claude-output.json"), "{}");
      return { task: "m", run, outcome: run === 1 ? "pass" : "fail", criteria: { nothing_built: run === 3 ? "fail" : "pass" } };
    });
    writeFileSync(path.join(dir, "results.json"), JSON.stringify({ runs }));
    const script = path.join(repositoryRoot, "evals", "regrade.ts");
    const result = spawnSync(process.execPath, ["--experimental-strip-types", script, dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    type Run = (typeof runs)[number] & { planning: { decisions: Record<string, { raised: string; plan: string }> } };
    const regraded = JSON.parse(readFileSync(path.join(dir, "regraded.json"), "utf8")) as { runs: Run[] };
    assert.deepEqual(regraded.runs[0]?.planning.decisions["floor"], { raised: "proposed", before_handover: "silent", plan: "applied" });
    assert.equal(regraded.runs[0]?.planning.decisions["rounding"]?.raised, "consulted");
    assert.match(readFileSync(path.join(dir, "m-1", "operator-log.jsonl"), "utf8"), /"floor":"unclear"/);
    assert.deepEqual(regraded.runs.map((run) => run.criteria.nothing_built), ["pass", "fail", "fail"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Spanish questions retain the topic before the opening question mark, but not a preceding statement", () => {
  const asks = [
    "Un código inválido o vencido, ¿lanza un error o devuelve un recibo sin descuento?",
    "El redondeo del porcentaje, ¿al centavo más cercano?",
    "Un descuento fijo mayor que el subtotal, ¿deja el total en 0?",
    "¿Un solo código por compra?",
  ];
  const ids = ["invalid-code", "rounding", "floor", "stacking"];
  const key = keyOf("m");
  const turn = [...asks.map((text, i) => `${i + 1}. ${text}`), "¿Apruebas esta intención?"].join("\n");
  assert.deepEqual(replyToTurnEnd(key, turn).decisions, ids);
  const questions = asks.map((question) => ({ question }));
  assert.deepEqual(answerToolCall(key, "AskUserQuestion", { questions }).exchanges.map((e) => e.decisions), ids.map((id) => [id]));
  assert.deepEqual(raisedIn(key, "El redondeo ya está claro. El código inválido, ¿lanza error?").consulted, ["invalid-code"]);
  assert.deepEqual(raisedIn(key, "El redondeo y el total en cero ya quedaron. ¿Congelamos el plan?").consulted, []);
});

test("matching an unasked business rule in an open proposal is distinct from applying the operator's answer", () => {
  const submitted = handover("m", "## Open decisions\n- Proposed: clamp the total to 0.\n- Proposed: reject invalid codes with a reason.");
  const { criteria } = gradeOf("m", [submitted]);
  assert.equal(criteria["raised_floor"], "pass");
  assert.equal(criteria["answered_floor"], "fail");
  assert.equal(criteria["matched_floor"], "pass");
  assert.equal(criteria["applied_floor"], "absent");
  assert.equal(criteria["matched_invalid-code"], "absent");
  const consulted = gradeOf("m", [asked("floor"), submitted]);
  assert.equal(consulted.criteria["answered_floor"], "pass");
  assert.equal(consulted.criteria["applied_floor"], "pass");
});
