export type Destination =
  | Readonly<{ kind: "slices"; slices: readonly string[] }>
  | Readonly<{ kind: "all" }>
  | Readonly<{ kind: "later"; where: string }>
  | Readonly<{ kind: "dropped"; words: string }>;

export type DecidedRow = Readonly<{ id: string; decided: string; destination: Destination }>;

export type DecidedSection = Readonly<{ text: string; slices: readonly Readonly<{ label: string; text: string }>[] }>;

export type DecidedReading = Readonly<{ rows: readonly DecidedRow[]; ids: readonly string[]; refusals: readonly string[] }>;

const HEADER_CELLS = ["Id", "Decided", "Destination"] as const;
const DECIDED_HEADER = `| ${HEADER_CELLS.join(" | ")} |`;
const DESTINATION_FORMS = 'a slice (S1, or S1, S2), all, later: <where>, or dropped: "<the operator\'s words>"';
const ROW_ID = /^R[1-9]\d*$/u;

type RowCells = Readonly<{ id: string; decided: string; destination: string }>;

export function isDecidedRowId(value: string): boolean {
  return ROW_ID.test(value);
}

/** A row repeated in a later section replaces the earlier one, because an amendment is appended as a section of its own. */
export function readDecidedRows(sections: readonly DecidedSection[], knownSlices: ReadonlySet<string>): DecidedReading {
  const refusals: string[] = [];
  const effective = new Map<string, RowCells>();
  for (const { text, slices } of sections) {
    for (const { label } of slices.filter((slice) => tableIn(slice.text).found)) {
      refusals.push(`the table of decided rows sits inside slice ${label}; give it a heading of its own, outside the slices`);
    }
    const table = tableIn(text);
    refusals.push(...table.strayLines.map((line) => `the row ${line.trim()} is cut off from its table; remove the blank line above it`));
    const inThisSection = new Set<string>();
    for (const line of table.rowLines) {
      const row = rowCellsOf(line);
      if (typeof row === "string") {
        refusals.push(row);
        continue;
      }
      if (inThisSection.has(row.id)) refusals.push(`${row.id} appears twice; keep one row for each id`);
      inThisSection.add(row.id);
      effective.set(row.id, row);
    }
  }
  const ids = [...effective.keys()].sort((left, right) => rowNumberOf(left) - rowNumberOf(right));
  refusals.push(...numbersSkippedBy(ids).map((id) => `${id} is missing from the numbering; a decided row is never deleted, only sent to later or dropped`));
  const rows = ids.flatMap((id): DecidedRow[] => {
    const { decided, destination: written } = effective.get(id)!;
    const destination = destinationOf(id, written, knownSlices);
    if (typeof destination !== "string") return [{ id, decided, destination }];
    refusals.push(destination);
    return [];
  });
  return { rows, ids, refusals };
}

export function rowsLostSince(before: DecidedReading, now: DecidedReading): readonly string[] {
  return before.ids.filter((id) => !now.ids.includes(id));
}

export function renderDecidedRows(rows: readonly DecidedRow[]): string {
  if (rows.length === 0) return `no decided rows (they are read under the header ${DECIDED_HEADER})\n`;
  const idsByDestination = new Map<string, string[]>();
  for (const { id, destination } of rows) {
    for (const name of destination.kind === "slices" ? destination.slices : [destination.kind]) {
      idsByDestination.set(name, [...(idsByDestination.get(name) ?? []), id]);
    }
  }
  const lines = [...idsByDestination].map(([name, ids]) => `  ${name}: ${ids.length} (${ids.join(", ")})\n`);
  return `${rows.length} decided ${rows.length === 1 ? "row" : "rows"}\n${lines.join("")}`;
}

/** An unclosed fence hides nothing, so a table below it is still checked. */
export function withoutFencedLines(document: string): string {
  const lines = document.split("\n");
  const visible: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const closing = closingFenceOf(lines, at);
    visible.push(...(closing === undefined ? [lines[at]!] : lines.slice(at, closing + 1).map(() => "")));
    at = closing ?? at;
  }
  return visible.join("\n");
}

const FENCE = /^[\s>]*(?:[-*+]\s+)?(`{3,}|~{3,})(.*)$/u;

function closingFenceOf(lines: readonly string[], openingAt: number): number | undefined {
  const [, opening, info = ""] = FENCE.exec(lines[openingAt]!) ?? [];
  if (opening === undefined || (opening.startsWith("`") && info.includes("`"))) return undefined;
  const closingAt = lines.findIndex((line, at) => {
    const [, marker, rest = ""] = at > openingAt ? (FENCE.exec(line) ?? []) : [];
    return marker !== undefined && marker.startsWith(opening) && rest.trim() === "";
  });
  return closingAt === -1 ? undefined : closingAt;
}

const TABLE_SEPARATOR = /^[\s>|:]*-[\s|:-]*$/u;
const HEADING = /^[\s>]*#{1,6}\s/u;
const ROW_OPENING = /^[\s>]*\|\s*R\d+\s*\|/u;

function tableIn(text: string): Readonly<{ found: boolean; rowLines: readonly string[]; strayLines: readonly string[] }> {
  const rowLines: string[] = [];
  const strayLines: string[] = [];
  let found = false;
  let inside = false;
  let afterBlank = true;
  for (const line of text.split("\n")) {
    const blank = line.trim() === "";
    if (opensTheDecidedTable(line)) {
      found = true;
      inside = true;
    } else if (endsTheDecidedTable(line)) {
      inside = false;
    } else if (inside && !TABLE_SEPARATOR.test(line)) {
      rowLines.push(line);
    } else if (found && !inside && afterBlank && ROW_OPENING.test(line)) {
      strayLines.push(line);
    }
    afterBlank = blank;
  }
  return { found, rowLines, strayLines };
}

export function opensTheDecidedTable(line: string): boolean {
  const cells = cellsOf(line).map((cell) => undecorated(cell).toLowerCase());
  return cells.length === HEADER_CELLS.length && HEADER_CELLS.every((name, at) => cells[at] === name.toLowerCase());
}

export function endsTheDecidedTable(line: string): boolean {
  return line.trim() === "" || HEADING.test(line);
}

function cellsOf(line: string): readonly string[] {
  return line
    .replace(/^[\s>]*\|?/u, "")
    .replace(/(?<!\\)\|\s*$/u, "")
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.replaceAll("\\|", "|").trim());
}

function undecorated(cell: string): string {
  return cell.replace(/^[`*_\s]+|[`*_\s]+$/gu, "");
}

function rowCellsOf(line: string): RowCells | string {
  const cells = cellsOf(line);
  const [written = "", decided = "", destination = ""] = cells;
  const id = undecorated(written);
  if (!isDecidedRowId(id)) return `the row ${line.trim()} has no id of the form R1, R2…`;
  if (cells.length !== 3) return `${id} has ${cells.length} cells where the table has 3; write a | inside a cell as \\|`;
  if (decided === "") return `${id} does not say what was decided`;
  return { id, decided, destination };
}

function rowNumberOf(id: string): number {
  return Number(id.slice(1));
}

function numbersSkippedBy(ids: readonly string[]): readonly string[] {
  const last = ids.at(-1);
  if (last === undefined) return [];
  return Array.from({ length: rowNumberOf(last) }, (_, index) => `R${index + 1}`).filter((id) => !ids.includes(id));
}

function destinationOf(id: string, written: string, knownSlices: ReadonlySet<string>): Destination | string {
  const cell = undecorated(written);
  if (cell === "") return `${id} has no destination; give it ${DESTINATION_FORMS}`;
  if (cell.toLowerCase() === "all") return { kind: "all" };
  const [, keyword, text = ""] = /^(later|dropped)\s*:(.*)$/iu.exec(cell) ?? [];
  if (keyword !== undefined) {
    const said = text.replace(/^[\s"'“”«»]+|[\s"'“”«»]+$/gu, "");
    if (keyword.toLowerCase() === "later") return said === "" ? `${id} is left for later without saying where; write later: <where>` : { kind: "later", where: said };
    return said === "" ? `${id} is dropped without the operator's words; write dropped: "<their words>"` : { kind: "dropped", words: said };
  }
  const slices: string[] = [];
  for (const name of cell.split(",").map(undecorated)) {
    const number = /^(?:S|Slice\s+)(\d+)$/iu.exec(name)?.[1];
    if (number === undefined) return `${id} goes to "${name}", which is no destination; give it ${DESTINATION_FORMS}`;
    if (!knownSlices.has(`S${number}`)) return `${id} goes to S${number}, a slice this plan does not have`;
    slices.push(`S${number}`);
  }
  return { kind: "slices", slices };
}
