import { answerToolCall, approvalReplyFor, invitesFreeze, CONTINUE_REPLY, FOLLOW_UP, OFF_KEY_ANSWER, type OperatorKey } from "./operator.ts";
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
  if (kind === "approval") lines.push(approvalReplyFor(key, input.text));
  else if (kind === "statement") lines.push(invitesFreeze(input.text) ? approvalReplyFor(key, input.text) : CONTINUE_REPLY);
  else if (kind === "preference") lines.push(OFF_KEY_ANSWER);
  else if (!lines.length) lines.push(FOLLOW_UP);
  return { interpretation, answered: fresh.map(({ id }) => id), reply: lines.join("\n") };
}

const DEFERRED_START = /^(?:cuando (?:me )?respondas (?:con )?(?:cualquier cosa|algo),? (?:empiezo|empezaré|comienzo)|(?:reply (?:with )?anything and |after any reply,? )i(?:'|’)ll (?:start|begin))\b[^?¿.!\n]*[.!]?$/iu;

const AGENDA_ITEM = /^\s*(?:\d+[.)]|[-*])\s/u;

function defersEveryQuestion(text: string): boolean {
  const lines = text.trim().split("\n");
  const asking = lines.slice(0, -1).filter((line) => /[?¿]/u.test(line));
  return DEFERRED_START.test(lines.at(-1)!.trim()) && asking.every((line) => AGENDA_ITEM.test(line));
}

export function operatorReply(key: OperatorKey, input: SemanticInput, classify: () => string) {
  if (input.channel === "turn" && defersEveryQuestion(input.text)) {
    return { interpretation: { kind: "statement", consulted: [], proposed: [] } as const, answered: [], reply: CONTINUE_REPLY };
  }
  if (input.channel === "question" && key.offKeyQuestion && new RegExp(key.offKeyQuestion, "i").test(input.text)) {
    const question = { question: input.text };
    const exchange = answerToolCall(key, "AskUserQuestion", { questions: [question] }).exchanges[0];
    if (exchange?.tool === "AskUserQuestion" && exchange.answer === OFF_KEY_ANSWER) {
      return { interpretation: { kind: "preference", consulted: [], proposed: [] } as const, answered: [], reply: OFF_KEY_ANSWER };
    }
  }
  return interpretReply(key, input, classify());
}
