import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { answerToolCall, PLANNING_REPLY, readOperatorKey, replyToTurnEnd, type OperatorExchange, type OperatorKey } from "./operator.ts";
import { classifierPrompt, type Interpretation, type SemanticInput } from "./semantic-classifier.ts";
import { interpretReply, semanticInput } from "./semantic-operator.ts";

type Control = Pick<SemanticInput, "channel" | "text" | "answered"> & { task: string; expected: Interpretation };
type Pilot = { sha256: string; expected: Interpretation[] };
type Case = { id: string; key: OperatorKey; input: SemanticInput; expected: Interpretation };
type Prediction = Pick<Interpretation, "consulted" | "proposed"> & { approval: boolean; answered?: readonly string[] };

export function pilotCases(id: string, key: OperatorKey, log: Buffer, pilot: Pilot): Case[] {
  if (createHash("sha256").update(log).digest("hex") !== pilot.sha256) throw new Error(`${id} archive hash mismatch`);
  const history = new Set<string>();
  const cases: Case[] = [];
  for (const line of log.toString("utf8").trimEnd().split("\n")) {
    const exchange = JSON.parse(line) as OperatorExchange;
    if (exchange.tool === "ExitPlanMode") continue;
    const expected = pilot.expected[cases.length];
    if (!expected) throw new Error(`${id} missing reference label`);
    const input = exchange.tool === "AskUserQuestion"
      ? semanticInput(key, "question", exchange.question, [...history])
      : semanticInput(key, "turn", exchange.text, [...history]);
    cases.push({ id: `${id}.${cases.length + 1}`, key, input, expected });
    const delivered = exchange.tool === "AskUserQuestion" ? exchange.answer : exchange.reply;
    for (const { id, answer } of key.decisions) if (delivered.includes(answer)) history.add(id);
  }
  if (cases.length !== pilot.expected.length) throw new Error(`${id} incomplete log`);
  return cases;
}

export function calibrationCases(root: string, archive?: string) {
  const { controls, pilots } = JSON.parse(readFileSync(path.join(root, "measurements/operator-cases.json"), "utf8")) as { controls: Control[]; pilots: Pilot[] };
  function keyFor(task: string) {
    const key = readOperatorKey(path.join(root, "tasks", task));
    if (!key) throw new Error(`missing key for ${task}`);
    return key;
  }
  const cases = controls.map(({ task, channel, text, answered, expected }, i) => {
    const key = keyFor(task);
    return { id: `control-${task}.${i + 1}`, key, input: semanticInput(key, channel, text, answered), expected };
  });
  if (archive) {
    pilots.forEach((pilot, i) => {
      const dir = i === 0 ? "s5-pilot" : `s5-pilot-${i + 1}`;
      const log = readFileSync(path.join(archive, dir, "sonnet-oso/m-1/operator-log.jsonl"));
      cases.push(...pilotCases(`pilot-${i + 1}`, keyFor("m"), log, pilot));
    });
  }
  return cases.map(({ id, key, input, expected }) => {
    const reference = interpretReply(key, input, JSON.stringify(expected));
    const prompt = classifierPrompt(input);
    const hash = createHash("sha256").update(prompt).digest("hex");
    return { id, key, input, reference, prompt, hash };
  });
}

type Sample = ReturnType<typeof calibrationCases>[number];

export function patternPrediction({ key, input }: Sample): Prediction {
  const answered = new Set(input.answered);
  const exchange = input.channel === "question"
    ? answerToolCall(key, "AskUserQuestion", { questions: [{ question: input.text }] }, answered).exchanges[0]
    : replyToTurnEnd(key, input.text, answered);
  if (!exchange || exchange.tool === "ExitPlanMode") throw new Error("expected a planning exchange");
  const reply = exchange.tool === "AskUserQuestion" ? exchange.answer : exchange.reply;
  return { consulted: exchange.consulted, proposed: exchange.proposed, approval: reply.includes(PLANNING_REPLY) };
}

export function scorePrediction({ id, reference, input }: Sample, prediction: Prediction) {
  const expected = reference.interpretation;
  const wanted = [...expected.consulted, ...expected.proposed];
  const given = [...prediction.consulted, ...prediction.proposed];
  const missed = wanted.filter((topic) => !given.includes(topic));
  const extra = given.filter((topic) => !wanted.includes(topic));
  const mislabeled = given.filter((topic) => wanted.includes(topic) && expected.consulted.includes(topic) !== prediction.consulted.includes(topic));
  const wrongApproval = prediction.approval !== (expected.kind === "approval");
  const freshExtras = extra.filter((topic) => !input.answered.includes(topic));
  const answers = prediction.answered ?? given;
  const leaked = freshExtras.filter((topic) => answers.includes(topic));
  const blocked = freshExtras.filter((topic) => !answers.includes(topic));
  const exact = !wrongApproval && !missed.length && !extra.length && !mislabeled.length;
  return { id, exact, hits: wanted.length - missed.length, missed, extra, leaked, blocked, mislabeled, wrongApproval };
}

export function summarizePredictions(rows: ReturnType<typeof scorePrediction>[]) {
  const hits = rows.reduce((total, row) => total + row.hits, 0);
  const missed = rows.flatMap(row => row.missed).length;
  const extra = rows.flatMap(row => row.extra).length;
  return {
    messages: rows.length, exact: rows.filter(row => row.exact).length,
    hits, missed, extra, unrequestedAnswers: rows.flatMap(row => row.leaked).length,
    wrongApprovals: rows.filter(row => row.wrongApproval).length,
    wrongOpenness: rows.flatMap(row => row.mislabeled).length,
    precision: hits + extra ? hits / (hits + extra) : null,
    recall: hits + missed ? hits / (hits + missed) : null,
    disagreements: rows.filter(row => !row.exact).map(row => row.id),
  };
}
