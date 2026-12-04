import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const OUTPUT_STYLE = "plugin/output-styles/oso.md";
const CLAUDE_GLOBAL = "bootstrap/claude-global.md";
const OPENCODE_GLOBAL = "bootstrap/opencode-global.md";

const NO_BARE_CODES = [
  "in every conversation",
  "Never a bare internal code",
  "name the thing by what it is",
  "Internal codes stay inside records and delegated prompts",
];

const NO_MECHANICS = [
  "Never narrate internal mechanics",
  "turns, waits, green windows, receipts, state keys, the journal",
  "A command the operator must run is an instruction, not mechanics, and stays",
];

const MESSAGE_ORDER = ["what happened", "what it means for the operator", "what you need from them", "Detail last"];

const DOMAIN_SCOPE = "only to oso-code's own harness terms, never to the same words used in another domain";

const KEPT_TERMS = ["slice", "ola/wave", "launched model name"];

const GLOSSARY: readonly (readonly [term: string, rendering: string])[] = [
  ["ledger", "decisiones acordadas"],
  ["applier", "subagente que implementa"],
  ["verifier", "revisor"],
  ["gate", "control"],
  ["bar", "pruebas y chequeos"],
  ["arm a slice", "empezar"],
  ["arm AUTO", "activar el modo auto"],
  ["nits", "detalles menores pendientes"],
  ["park", "pausa"],
  ["freeze", "cerrar las decisiones"],
  ["disposition", "modo de ejecución"],
  ["worktree", "carpeta aparte"],
];

const JUDGE_RENDERINGS = ["revisión de deuda", "revisión crítica", "revisión de seguridad", "revisión de calidad"];

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

function clarityOf(file: string, level: string): string {
  const text = readTrackedText(file).text;
  const start = text.indexOf(`\n${level} Clarity\n`);
  assert.notEqual(start, -1, `${file} has no "${level} Clarity" section`);
  const rest = text.slice(start + 1);
  const next = rest.indexOf(`\n${level} `, 1);
  return next === -1 ? rest : rest.slice(0, next);
}

const CLARITY_HOMES: readonly (readonly [file: string, level: string])[] = [
  [OUTPUT_STYLE, "##"],
  [OPENCODE_GLOBAL, "#"],
];

function backstopBullet(text: string): { index: number; line: string } {
  const lines = text.split("\n");
  const index = lines.findIndex((line) => line.startsWith("- ") && line.includes("bare internal code"));
  assert.notEqual(index, -1, "no backstop bullet names the bare internal code rule");
  return { index, line: lines[index] ?? "" };
}

for (const [file, level] of CLARITY_HOMES) {
  describe(`${file}'s Clarity section`, () => {
    const section = clarityOf(file, level);
    const prose = flat(section);

    test("states the no-bare-codes rule for every conversation", () => {
      for (const phrase of NO_BARE_CODES) assert.ok(prose.includes(phrase), `Clarity lacks "${phrase}"`);
    });

    test("states the no-mechanics rule and the one allowed instruction", () => {
      for (const phrase of NO_MECHANICS) assert.ok(prose.includes(phrase), `Clarity lacks "${phrase}"`);
    });

    test("states the message order: what happened, what it means, what is needed, detail last", () => {
      for (const phrase of MESSAGE_ORDER) assert.ok(prose.includes(phrase), `Clarity lacks "${phrase}"`);
    });

    test("scopes the glossary to oso-code's own terms and keeps the slice and ola terms", () => {
      assert.ok(prose.includes(DOMAIN_SCOPE), "Clarity lacks the domain-scope sentence");
      assert.ok(prose.includes("quality gate"), "Clarity lacks the Sonar quality gate example");
      for (const term of KEPT_TERMS) assert.ok(prose.includes(term), `Clarity does not keep "${term}"`);
    });

    for (const [term, rendering] of GLOSSARY) {
      test(`maps "${term}" to "${rendering}" on one line`, () => {
        const lines = section.split("\n");
        assert.ok(
          lines.some((line) => line.includes(term) && line.includes(`"${rendering}"`)),
          `Clarity has no line mapping "${term}" to "${rendering}"`,
        );
      });
    }

    test("maps the four judges by function to their Spanish renderings", () => {
      for (const rendering of JUDGE_RENDERINGS) assert.ok(prose.includes(`"${rendering}"`), `Clarity lacks "${rendering}"`);
    });
  });
}

test("keeps the output style free of the turn-end marker, so the single home stays claude-global", () => {
  assert.equal(/\bthe TUI\b/.test(readTrackedText(OUTPUT_STYLE).text), false);
});

test("the milestone contract points at the Clarity rules each host loads", () => {
  assert.ok(flat(readTrackedText("plugin/skills/_shared/reporting.md").text).includes("the Clarity rules your host loads — the Oso output style on Claude Code, the global rules on OpenCode"));
});

describe("both global rule files carry the clarity backstop beside the short-answers bullet", () => {
  for (const file of [CLAUDE_GLOBAL, OPENCODE_GLOBAL]) {
    test(`${file} states the general rules in one bullet`, () => {
      const text = readTrackedText(file).text;
      const { index, line } = backstopBullet(text);
      assert.ok(line.includes("never narrate mechanics"), `${file} backstop lacks the no-mechanics rule`);
      assert.ok(line.includes("the important part comes first"), `${file} backstop lacks the important-first rule`);
      const lines = text.split("\n");
      const shortAnswers = lines.findIndex((candidate) => candidate.includes("Default to short answers"));
      assert.equal(Math.abs(index - shortAnswers), 1, `${file} backstop is not beside the short-answers bullet`);
    });
  }
});

describe("the Claude global turn-end rule no longer streams milestones under auto=running", () => {
  const prose = flat(readTrackedText(CLAUDE_GLOBAL).text);

  test("does not say milestones ride the stream", () => {
    assert.equal(prose.includes("ride the stream"), false);
  });

  test("says progress goes to the journal and never to the screen", () => {
    assert.ok(prose.includes("progress goes to the journal with `oso-state journal` and never to the screen"));
  });

  test("says ending a turn is delivery mechanics, never something to tell the operator", () => {
    assert.ok(prose.includes("Ending a turn is delivery mechanics: never tell the operator about it"));
  });
});

describe("the OpenCode global rule sends auto-run progress only to the journal", () => {
  test("says under auto=running progress goes only to the journal, never to the screen", () => {
    const prose = flat(readTrackedText(OPENCODE_GLOBAL).text);
    assert.ok(prose.includes("Under `auto=running`, progress goes only to the journal, never to the screen."));
  });
});
