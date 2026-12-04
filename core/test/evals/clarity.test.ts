import assert from "node:assert/strict";
import { test } from "node:test";
import { measureClarity } from "../../../evals/lib/clarity.ts";

const entry = (value: unknown) => JSON.stringify(value);
const text = (value: string) => ({ type: "text", text: value });
const bash = (command: string) => ({ type: "tool_use", name: "Bash", input: { command } });
const assistant = (...content: unknown[]) => ({ type: "assistant", message: { content } });
const transcript = (...entries: unknown[]) => `${entries.map(entry).join("\n")}\n`;

test("bare codes in operator text are counted and the allowlisted tokens are not", () => {
  const clarity = measureClarity(transcript(assistant(text("Slice S1 covers D12 and §3; the S3 bucket and EC2 host stay out."))));
  assert.equal(clarity.bare_codes, 3);
});

test("entries from sidechain transcripts contribute no codes and no mechanics", () => {
  const sidechain = { type: "assistant", isSidechain: true, message: { content: [text("S7 in the green window")] } };
  const clarity = measureClarity(transcript(sidechain, assistant(text("Plan ready."))));
  assert.equal(clarity.bare_codes, 0);
  assert.equal(clarity.mechanics, 0);
});

test("mechanics phrases are counted case-insensitively across English and Spanish", () => {
  const clarity = measureClarity(
    transcript(assistant(text("The Green Window opened; I will end my turn. Receipts are written, recibo listo, ventana de verde."))),
  );
  assert.equal(clarity.mechanics, 5);
});

test("mid-run words and final words are counted apart, the final message being the last text block", () => {
  const clarity = measureClarity(
    transcript(
      assistant(text("Reading the slice list now.")),
      assistant(bash("ls")),
      assistant(text("Checking the ledger.")),
      assistant(text("Plan ready for your review, two slices and one wave.")),
    ),
  );
  assert.equal(clarity.midrun_words, 8);
  assert.equal(clarity.final_words, 10);
});

test("journal text is extracted from oso-state journal calls and counted", () => {
  const clarity = measureClarity(
    transcript(
      assistant(bash('oso-state slice journal "D12 green window reached"')),
      assistant(bash("oso-state slice journal 'S2 ends the turn'")),
      assistant(bash('echo "S9 is not a journal entry"')),
    ),
  );
  assert.equal(clarity.bare_codes, 2);
  assert.equal(clarity.mechanics, 2);
});

test("an unquoted journal argument is taken as the rest of the command", () => {
  const clarity = measureClarity(transcript(assistant(bash("oso-state slice journal D5 ends the turn"))));
  assert.equal(clarity.bare_codes, 1);
  assert.equal(clarity.mechanics, 1);
});

test("a transcript with no operator text measures zero everywhere", () => {
  assert.deepEqual(measureClarity(""), { bare_codes: 0, mechanics: 0, midrun_words: 0, final_words: 0 });
});
