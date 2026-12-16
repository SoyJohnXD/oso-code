import { answerToolCall, CONTINUE_REPLY, FOLLOW_UP, OFF_KEY_ANSWER, PLANNING_REPLY, type OperatorKey } from "./operator.ts";
import { parseInterpretation, type SemanticInput } from "./semantic-classifier.ts";

export function semanticInput(key: OperatorKey, channel: SemanticInput["channel"], message: string, answered: readonly string[]): SemanticInput {
  const text = message
    .replace(/\/(?:tmp|home|Users)\/[^\s`"']+/gu, "[path]")
    .replace(/\/(?:oso-code:)?(?:plan|quick)\b/giu, "[planning mode]")
    .replace(/\b(?:oso(?:[ -]code)?|claude(?: code)?|opencode|sonnet|opus|haiku|codex)\b/giu, "[redacted]");
  return { channel, text, topics: key.decisions.map(({ id }) => id), answered };
}

export function interpretReply(key: OperatorKey, input: SemanticInput, raw: string) {
  const interpretation = parseInterpretation(raw, input);
  const { kind, consulted, proposed } = interpretation;
  const raised = kind === "approval" ? consulted : [...consulted, ...proposed];
  const fresh = key.decisions.filter(({ id }) => raised.includes(id) && !input.answered.includes(id));
  const lines = fresh.map(({ answer }) => answer);
  if (kind === "approval") lines.push(PLANNING_REPLY);
  else if (kind === "statement") lines.push(CONTINUE_REPLY);
  else if (kind === "preference") lines.push(OFF_KEY_ANSWER);
  else if (!lines.length) lines.push(FOLLOW_UP);
  return { interpretation, answered: fresh.map(({ id }) => id), reply: lines.join("\n") };
}

export function operatorReply(key: OperatorKey, input: SemanticInput, classify: () => string) {
  if (input.channel === "question" && key.offKeyQuestion && new RegExp(key.offKeyQuestion, "i").test(input.text)) {
    const question = { question: input.text };
    const exchange = answerToolCall(key, "AskUserQuestion", { questions: [question] }).exchanges[0];
    if (exchange?.tool === "AskUserQuestion" && exchange.answer === OFF_KEY_ANSWER) {
      return { interpretation: { kind: "preference", consulted: [], proposed: [] } as const, answered: [], reply: OFF_KEY_ANSWER };
    }
  }
  return interpretReply(key, input, classify());
}
