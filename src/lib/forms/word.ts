// Finding and filling the tables of a blank company form. The forms are plain
// Word tables (one paragraph per cell, no merged rows, no tables inside
// tables), so each cell is filled with a careful text edit and every other
// part of the form stays exactly as it was.

const TABLE_TAG = /<w:tbl(?:\s[^>]*)?>|<\/w:tbl>/g;
const ROW = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
const CELL = /<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g;
const TEXT = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;

export const EMPTY_BOX = "☐";
export const TICKED_BOX = "☒";

/** Drops the control codes XML 1.0 can't hold; tabs and line breaks stay. */
function xmlSafe(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    out += ch;
  }
  return out;
}

export function escapeXml(text: string): string {
  return xmlSafe(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Text as it is compared: spaces collapsed, ends trimmed. */
export function norm(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

interface Parts {
  head: string;
  items: string[];
  tail: string;
}

/** Splits xml into the matches of `re` and what surrounds them; the matches must sit side by side. */
function split(xml: string, re: RegExp, what: string): Parts {
  const items: string[] = [];
  let first = -1;
  let last = 0;
  for (const m of xml.matchAll(re)) {
    if (first < 0) first = m.index;
    else if (m.index !== last) throw new Error(`Couldn't read a ${what} on the blank form.`);
    items.push(m[0]);
    last = m.index + m[0].length;
  }
  if (first < 0) return { head: xml, items: [], tail: "" };
  return { head: xml.slice(0, first), items, tail: xml.slice(last) };
}

export function cellText(cell: string): string {
  return Array.from(cell.matchAll(TEXT), (m) => unescapeXml(m[1])).join("");
}

/** Writes text into a cell, one paragraph per line, in the cell's own fonts and spacing. */
export function setCellText(cell: string, text: string): string {
  const open = /^<w:tc(?:\s[^>]*)?>/.exec(cell)?.[0] ?? "<w:tc>";
  const tcPr = /<w:tcPr>[\s\S]*?<\/w:tcPr>/.exec(cell)?.[0] ?? "";
  const paragraph = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/.exec(cell)?.[0] ?? "<w:p></w:p>";
  const pOpen = /^<w:p(?:\s[^>]*)?>/.exec(paragraph)?.[0] ?? "<w:p>";
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(paragraph)?.[0] ?? "";
  const afterPPr = pPr ? paragraph.slice(paragraph.indexOf(pPr) + pPr.length) : paragraph.slice(pOpen.length);
  const rPr = /<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(afterPPr)?.[1] ?? "";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const body = lines
    .map((line, i) => {
      // The first paragraph keeps the form's own ids; Word needs added ones to have none.
      const start = i === 0 ? pOpen : "<w:p>";
      const run = line === "" ? "" : `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
      return `${start}${pPr}${run}</w:p>`;
    })
    .join("");
  return `${open}${tcPr}${body}</w:tc>`;
}

/** Ticks the cell's box: ☐ becomes ☒. A tick cell someone has typed in gets a ☒ in place of the text. */
export function tickCell(cell: string): string {
  if (cell.includes(EMPTY_BOX)) return cell.replace(EMPTY_BOX, TICKED_BOX);
  return cell.includes(TICKED_BOX) ? cell : setCellText(cell, TICKED_BOX);
}

/** A copy of a row with the form's paragraph ids taken out, since ids must not repeat. */
function copyRow(row: string): string {
  return row.replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g, "");
}

interface Table {
  start: number;
  end: number;
  head: string;
  rows: string[];
  tail: string;
}

/** A blank form's body, with its tables open for filling. */
export class WordForm {
  private readonly tables: Table[] = [];
  /** Boxes to tick on lines printed outside the tables ("Result: ☐ Worked  ☐ Partly worked"). */
  private readonly lineTicks: string[] = [];

  constructor(private readonly xml: string) {
    let depth = 0;
    let start = -1;
    for (const m of xml.matchAll(TABLE_TAG)) {
      if (!m[0].startsWith("</")) {
        if (depth === 0) start = m.index;
        depth += 1;
        if (depth > 1) throw new Error("Couldn't read the blank form: it has a table inside a table.");
      } else {
        depth -= 1;
        if (depth === 0) {
          const end = m.index + m[0].length;
          const parts = split(xml.slice(start, end), ROW, "table");
          this.tables.push({ start, end, head: parts.head, rows: parts.items, tail: parts.tail });
        }
      }
    }
  }

  get count(): number {
    return this.tables.length;
  }

  /** Each row of a table as the text of its cells. */
  texts(table: number): string[][] {
    return this.tables[table].rows.map((row) => split(row, CELL, "row").items.map((c) => norm(cellText(c))));
  }

  /** The first table whose first row starts with these labels. */
  find(...labels: string[]): number {
    for (let t = 0; t < this.tables.length; t += 1) {
      const first = this.texts(t)[0] ?? [];
      if (labels.every((label, i) => first[i] === label)) return t;
    }
    return -1;
  }

  /** Every table whose first row starts with these labels. */
  findAll(...labels: string[]): number[] {
    const out: number[] = [];
    for (let t = 0; t < this.tables.length; t += 1) {
      const first = this.texts(t)[0] ?? [];
      if (labels.every((label, i) => first[i] === label)) out.push(t);
    }
    return out;
  }

  private editCell(table: number, row: number, col: number, edit: (cell: string) => string): void {
    const t = this.tables[table];
    const parts = split(t.rows[row], CELL, "row");
    if (col < 0 || col >= parts.items.length) return;
    parts.items[col] = edit(parts.items[col]);
    t.rows[row] = parts.head + parts.items.join("") + parts.tail;
  }

  setText(table: number, row: number, col: number, text: string | undefined): void {
    if (text === undefined || text === "") return;
    this.editCell(table, row, col, (cell) => setCellText(cell, text));
  }

  tick(table: number, row: number, col: number): void {
    this.editCell(table, row, col, tickCell);
  }

  /** Writes text even when it is empty: used to clear a box. */
  put(table: number, row: number, col: number, text: string): void {
    this.editCell(table, row, col, (cell) => setCellText(cell, text));
  }

  /** The number of cells in a row. */
  width(table: number, row: number): number {
    return split(this.tables[table].rows[row], CELL, "row").items.length;
  }

  /**
   * Fills a list table's blank rows in order, adding copies of the last blank
   * row when there are more entries than the form has lines.
   */
  fillList(table: number, entries: (string | undefined)[][]): void {
    if (table < 0 || entries.length === 0) return;
    const t = this.tables[table];
    const blank = this.texts(table)
      .map((cells, i) => (i > 0 && cells.every((c) => c === "") ? i : -1))
      .filter((i) => i >= 0);
    if (blank.length === 0) return;
    const pattern = t.rows[blank[blank.length - 1]];
    while (blank.length < entries.length) {
      const at = blank[blank.length - 1] + 1;
      t.rows.splice(at, 0, copyRow(pattern));
      blank.push(at);
    }
    entries.forEach((cells, i) => cells.forEach((text, col) => this.setText(table, blank[i], col, text)));
  }

  /**
   * Fills rows the blank form numbers itself (T-01, W-01, C-01, A-01, G-01)
   * in order, writing the app's own reference in the first cell. More rows
   * are copied from the last numbered one; spare numbers are cleared so the
   * paper never shows a reference the app didn't give.
   */
  fillNumbered(table: number, entries: (string | undefined)[][]): void {
    if (table < 0) return;
    const t = this.tables[table];
    const slots = this.texts(table)
      .map((cells, i) => (i > 0 && /^[A-Z]{1,2}-\d+$/.test(cells[0] ?? "") && cells.slice(1).every((c) => c === "") ? i : -1))
      .filter((i) => i >= 0);
    if (slots.length === 0) {
      this.fillList(table, entries);
      return;
    }
    const pattern = t.rows[slots[slots.length - 1]];
    while (slots.length < entries.length) {
      const at = slots[slots.length - 1] + 1;
      t.rows.splice(at, 0, copyRow(pattern));
      slots.push(at);
    }
    slots.forEach((r, i) => {
      const cells = entries[i];
      if (!cells) {
        this.put(table, r, 0, "");
        return;
      }
      cells.forEach((text, col) => (col === 0 ? this.put(table, r, 0, text ?? "") : this.setText(table, r, col, text)));
    });
  }

  /** Adds rows after the last one, copied from it, for entries the form has no line for. */
  appendRows(table: number, entries: (string | undefined)[][]): void {
    if (table < 0 || entries.length === 0) return;
    const t = this.tables[table];
    const pattern = t.rows[t.rows.length - 1];
    for (const cells of entries) {
      t.rows.push(copyRow(pattern));
      const r = t.rows.length - 1;
      const width = this.width(table, r);
      for (let col = 0; col < width; col += 1) this.put(table, r, col, cells[col] ?? "");
    }
  }

  /** Ticks the box printed before a label on a line outside the tables: "☐ Partly worked" becomes "☒ Partly worked". */
  tickLine(label: string): void {
    this.lineTicks.push(label);
  }

  /** The filled body. */
  toXml(): string {
    const pending = [...this.lineTicks];
    const outside = (text: string): string => {
      let out = text;
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        // The label must end where the box's words end, so "Worked" never ticks "Partly worked".
        const box = new RegExp(`${EMPTY_BOX} (${escapeRegExp(escapeXml(pending[i]))})(?=\\s|<)`);
        if (box.test(out)) {
          out = out.replace(box, `${TICKED_BOX} $1`);
          pending.splice(i, 1);
        }
      }
      return out;
    };
    let out = "";
    let at = 0;
    for (const t of this.tables) {
      out += outside(this.xml.slice(at, t.start)) + t.head + t.rows.join("") + t.tail;
      at = t.end;
    }
    return out + outside(this.xml.slice(at));
  }
}
