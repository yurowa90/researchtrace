// Pure unverified local attendance interpretation. No I/O, approvals or operational DTOs.
import { parseNumericCell } from "./contracts";
import type { SemanticField, SemanticIssue } from "./local-semantic";
type Counts = {
  totalRows: number;
  headerRows: number;
  candidateRows: number;
  unsupportedRows: number;
  emptyRows: number;
  summaryRows: number;
};
type Ledger = {
  row: number;
  disposition: "header" | "candidate" | "unsupported" | "empty" | "summary";
  code?: string;
};
type Cell = { text: string; rowSpan: number; colSpan: number };
export type LocalAttendanceTable = {
  blockId: string;
  profile: "neis-attendance-12-reasons";
  rows: { row: number; fields: Record<string, SemanticField> }[];
  accounting: Counts;
  ledger: Ledger[];
};
export type LocalAttendanceEnvelope = {
  kind: "trace.local-attendance-unverified";
  mappingVersion: "TRACE-local-attendance-1";
  identity: "unknown";
  sourceVerification: "unverified";
  parentDataDigest: string;
  contextDigest: string;
  attendanceTables: LocalAttendanceTable[];
  issues: SemanticIssue[];
  coverage: Counts & { scope: "attendance-tables-only"; state: "partial" | "complete" };
};
const BYTE_LIMIT = 4 * 1024 * 1024;
// Isolated copy of the reviewed primitive JSON budget helpers; the grade candidate stays frozen.
function fail(code: string): never {
  throw new Error(code);
}
const norm = (s: string) => s.normalize("NFC").replace(/\s/gu, "");
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const counts = (): Counts => ({
  totalRows: 0,
  headerRows: 0,
  candidateRows: 0,
  unsupportedRows: 0,
  emptyRows: 0,
  summaryRows: 0,
});
const countKeys = [
  "totalRows",
  "headerRows",
  "candidateRows",
  "unsupportedRows",
  "emptyRows",
  "summaryRows",
] as const;

// Token budgets precede JSON.parse, including decoded string length and surrogate checks.
function boundedJson(text: string, bytes = BYTE_LIMIT): unknown {
  if (typeof text !== "string") throw new TypeError("INPUT_STRING");
  if (
    text.length > bytes ||
    !text.isWellFormed() ||
    new TextEncoder().encode(text).byteLength > bytes
  )
    fail("ROOT_LIMIT_EXCEEDED");
  let nodes = 0;
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/[ \t\r\n]/u.test(c) || c === "," || c === ":") continue;
    if (c === "{" || c === "[") {
      stack.push(c === "{" ? "}" : "]");
      if (stack.length > 32 || ++nodes > 200000) fail("ROOT_LIMIT_EXCEEDED");
      continue;
    }
    if (c === "}" || c === "]") {
      if (stack.pop() !== c) fail("JSON_INVALID");
      continue;
    }
    if (++nodes > 200000) fail("ROOT_LIMIT_EXCEEDED");
    if (c === '"') {
      let length = 0,
        high = false,
        closed = false;
      for (i++; i < text.length; i++) {
        if (text[i] === '"') {
          if (high) fail("UNICODE_INVALID");
          closed = true;
          break;
        }
        let code = text.charCodeAt(i);
        if (text[i] === "\\") {
          i++;
          const escape = text[i];
          if (escape === "u") {
            const h = text.slice(i + 1, i + 5);
            if (!/^[a-fA-F0-9]{4}$/u.test(h)) fail("JSON_INVALID");
            code = Number.parseInt(h, 16);
            i += 4;
          } else {
            if (!escape || !'"\\/bfnrt'.includes(escape)) fail("JSON_INVALID");
            code = 0; // These escapes cannot be surrogates.
          }
        } else if (code < 32) fail("JSON_INVALID");
        if (code >= 0xd800 && code <= 0xdbff) {
          if (high) fail("UNICODE_INVALID");
          high = true;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
          if (!high) fail("UNICODE_INVALID");
          high = false;
        } else {
          if (high) fail("UNICODE_INVALID");
          high = false;
        }
        if (++length > 100000) fail("ROOT_LIMIT_EXCEEDED");
      }
      if (!closed) fail("JSON_INVALID");
    } else {
      const start = i;
      while (i < text.length && !/[\s,\]}:]/u.test(text[i])) i++;
      const token = text.slice(start, i);
      i--;
      if (!/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/u.test(token))
        fail("JSON_INVALID");
    }
  }
  if (stack.length) fail("JSON_INVALID");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("JSON_INVALID");
  }
  const todo: unknown[] = [parsed];
  while (todo.length) {
    const v = todo.pop();
    if (
      typeof v === "string" &&
      (!v.isWellFormed() || v.length > 100000 || v.normalize("NFC").length > 100000)
    )
      fail("ROOT_LIMIT_EXCEEDED");
    if (typeof v === "number" && !Number.isFinite(v)) fail("JSON_INVALID");
    if (Array.isArray(v)) {
      for (const child of v) todo.push(child);
    } else if (obj(v))
      for (const [key, child] of Object.entries(v as Record<string, unknown>)) {
        if (["__proto__", "constructor", "prototype"].includes(key)) fail("INPUT_INVALID");
        todo.push(key, child);
      }
  }
  return parsed;
}
function canonical(value: unknown) {
  return JSON.stringify(value, (_key, child) => {
    if (!obj(child)) return child;
    const ordered: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(child).sort()) ordered[key] = child[key];
    return ordered;
  });
}
async function digest(text: string) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(raw))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
const VERSION = "TRACE-local-attendance-1" as const;
const kinds = ["absence", "late", "early", "missed"] as const;
const reasons = ["illness", "unexcused", "other"] as const;
function grid(t: Record<string, unknown>): Cell[][] | null {
  if (
    !Number.isSafeInteger(t.rows) ||
    !Number.isSafeInteger(t.cols) ||
    (t.rows as number) < 1 ||
    (t.cols as number) < 1 ||
    !Array.isArray(t.cells) ||
    t.cells.length !== t.rows
  )
    return null;
  for (const row of t.cells) {
    if (!Array.isArray(row) || row.length !== t.cols) return null;
    for (const v of row) {
      const c = obj(v);
      if (
        !c ||
        typeof c.text !== "string" ||
        Object.hasOwn(c, "rowspan") ||
        Object.hasOwn(c, "colspan") ||
        !Number.isSafeInteger(c.rowSpan) ||
        !Number.isSafeInteger(c.colSpan) ||
        (c.rowSpan as number) < 1 ||
        (c.colSpan as number) < 1
      )
        return null;
    }
  }
  return t.cells as Cell[][];
}
function header(c: Cell[][]): boolean {
  if (c.length < 2 || c[0].length !== 15) return false;
  const top = [
    "학년",
    "수업일수",
    "결석일수",
    "",
    "",
    "지각",
    "",
    "",
    "조퇴",
    "",
    "",
    "결과",
    "",
    "",
    "특기사항",
  ];
  for (let r = 0; r < 2; r++)
    for (let col = 0; col < 15; col++) {
      const text =
        r === 0 ? top[col] : col >= 2 && col < 14 ? ["질병", "미인정", "기타"][(col - 2) % 3] : "";
      const rs = r === 0 && [0, 1, 14].includes(col) ? 2 : 1;
      const cs = r === 0 && [2, 5, 8, 11].includes(col) ? 3 : 1;
      if (norm(c[r][col].text) !== text || c[r][col].rowSpan !== rs || c[r][col].colSpan !== cs)
        return false;
    }
  return true;
}
export async function analyzeLocalAttendance(
  dataJson: string,
  contextJson: string,
): Promise<LocalAttendanceEnvelope> {
  if (typeof dataJson !== "string" || typeof contextJson !== "string")
    throw new TypeError("INPUT_STRING");
  const data = obj(boundedJson(dataJson)),
    context = obj(boundedJson(contextJson, 65536));
  if (
    !data ||
    data.kind !== undefined ||
    data.success !== true ||
    data.fileType !== "pdf" ||
    !Number.isSafeInteger(data.pageCount) ||
    (data.pageCount as number) < 1 ||
    (data.pageCount as number) > 300 ||
    !Array.isArray(data.pages) ||
    data.pages.length !== data.pageCount ||
    !Array.isArray(data.blocks) ||
    data.blocks.length > 2000
  )
    fail("ROOT_INVALID");
  if (
    !context ||
    Object.keys(context).length !== 1 ||
    !Object.hasOwn(context, "tableKinds") ||
    !obj(context.tableKinds)
  )
    fail("CONTEXT_INVALID");
  const ctx = context.tableKinds as Record<string, unknown>;
  for (const [id, kind] of Object.entries(ctx))
    if (!/^p[1-9]\d*-b(?:0|[1-9]\d*)$/u.test(id) || kind !== "attendance") fail("CONTEXT_INVALID");
  const pages = new Set<number>();
  for (const v of data.pages) {
    const p = obj(v);
    if (
      !p ||
      !Number.isSafeInteger(p.pageNumber) ||
      (p.pageNumber as number) < 1 ||
      (p.pageNumber as number) > (data.pageCount as number) ||
      pages.has(p.pageNumber as number)
    )
      fail("ROOT_INVALID");
    pages.add(p.pageNumber as number);
  }
  const blocks = data.blocks as unknown[];
  let budget = 0;
  for (const v of blocks) {
    const b = obj(v);
    if (
      !b ||
      typeof b.type !== "string" ||
      !Number.isSafeInteger(b.pageNumber) ||
      !pages.has(b.pageNumber as number)
    )
      fail("ROOT_INVALID");
    if (b.type !== "table") continue;
    const t = obj(b.table);
    if (!t) continue;
    const observed = Array.isArray(t.cells)
      ? t.cells.reduce((n: number, row: unknown) => n + (Array.isArray(row) ? row.length : 0), 0)
      : 0;
    let declared = 0;
    if (
      Number.isSafeInteger(t.rows) &&
      Number.isSafeInteger(t.cols) &&
      (t.rows as number) > 0 &&
      (t.cols as number) > 0
    ) {
      declared = (t.rows as number) * (t.cols as number);
      if (!Number.isSafeInteger(declared)) fail("ROOT_LIMIT_EXCEEDED");
    }
    budget += Math.max(observed, declared);
    if (budget > 20000) fail("ROOT_LIMIT_EXCEEDED");
  }
  const out: LocalAttendanceEnvelope = {
    kind: "trace.local-attendance-unverified",
    mappingVersion: VERSION,
    identity: "unknown",
    sourceVerification: "unverified",
    parentDataDigest: "",
    contextDigest: "",
    attendanceTables: [],
    issues: [],
    coverage: { ...counts(), scope: "attendance-tables-only", state: "partial" },
  };
  const issue = (code: string, blockId?: string, row?: number, col?: number) => {
    const x: SemanticIssue = { code };
    if (blockId !== undefined) x.blockId = blockId;
    if (row !== undefined) x.row = row;
    if (col !== undefined) x.col = col;
    out.issues.push(x);
  };
  const matched = new Set<string>(),
    grades = new Set<number>();
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = obj(blocks[bi])!,
      id = "p" + b.pageNumber + "-b" + bi;
    if (!Object.hasOwn(ctx, id) || b.type !== "table") continue;
    matched.add(id);
    const source = obj(b.table),
      rawCells = source?.cells;
    const t: LocalAttendanceTable = {
      blockId: id,
      profile: "neis-attendance-12-reasons",
      rows: [],
      accounting: { ...counts(), totalRows: Array.isArray(rawCells) ? rawCells.length : 0 },
      ledger: [],
    };
    out.attendanceTables.push(t);
    const ledger = (row: number, disposition: Ledger["disposition"], code?: string) => {
      t.ledger.push(code ? { row, disposition, code } : { row, disposition });
      const k =
        disposition === "header"
          ? "headerRows"
          : disposition === "candidate"
            ? "candidateRows"
            : disposition === "empty"
              ? "emptyRows"
              : disposition === "summary"
                ? "summaryRows"
                : "unsupportedRows";
      t.accounting[k]++;
    };
    const reject = (code: string) => {
      issue(code, id);
      for (let row = 0; row < t.accounting.totalRows; row++) ledger(row, "unsupported", code);
    };
    const cells = source ? grid(source) : null;
    if (!cells) {
      reject("GRID_INVALID");
      continue;
    }
    if (!header(cells)) {
      reject("TABLE_UNRECOGNIZED");
      continue;
    }
    if (cells.slice(2).some((row) => row.some((c) => c.rowSpan !== 1 || c.colSpan !== 1))) {
      reject("GRID_INVALID");
      continue;
    }
    ledger(0, "header");
    ledger(1, "header");
    for (let row = 2; row < cells.length; row++) {
      const c = cells[row];
      if (c.slice(0, 14).every((x) => !x.text.trim())) {
        ledger(row, "empty");
        continue;
      }
      if (["합계", "학년"].includes(norm(c[0].text))) {
        ledger(row, "unsupported", "ROW_UNSUPPORTED");
        issue("ROW_UNSUPPORTED", id, row);
        continue;
      }
      const fields: Record<string, SemanticField> = {};
      const read = (col: number, isGrade = false): SemanticField => {
        const raw = c[col].text,
          rule = isGrade ? "attendance-grade" : "attendance-count",
          inputs = [{ blockId: id, row, col }];
        const token = raw.normalize("NFC").trim();
        const special = !token || [".", "·", "･"].includes(token);
        const numericToken = /^[+-]?[0-9０-９]+(?:\.[0-9０-９]+)?(?:[eE][+-]?[0-9０-９]+)?$/u.test(
          token,
        );
        if (raw.length > 100 || (!special && !numericToken)) {
          issue("RAW_REDACTED", id, row, col);
          return { state: "invalid", value: null, raw: "", rule, inputs };
        }
        const parsed =
          !isGrade && raw.trim() === "."
            ? { state: "missing" as const, value: null }
            : parseNumericCell(raw, {
                integer: true,
                min: isGrade ? 1 : 0,
                max: isGrade ? 3 : 400,
                dotMeansNotCalculated: false,
              });
        // Counts are bounded by 400. Retain small diagnostic numeric errors, not long identifiers.
        const shortNumericError =
          /^[+-]?[0-9０-９]{1,3}(?:\.[0-9０-９]{1,3})?(?:[eE][+-]?[0-9０-９]{1,3})?$/u.test(token);
        if (parsed.state === "invalid" && !special && !shortNumericError) {
          issue("RAW_REDACTED", id, row, col);
          return { state: "invalid", value: null, raw: "", rule, inputs };
        }
        return { ...parsed, raw, rule, inputs };
      };
      fields.grade = read(0, true);
      fields.schoolDays = read(1);
      for (let k = 0; k < 4; k++) {
        const group = reasons.map((reason, r) => {
          const f = read(2 + k * 3 + r);
          fields[kinds[k] + "." + reason] = f;
          return f;
        });
        const state = group.some((x) => x.state === "invalid")
          ? "invalid"
          : group.some((x) => x.state !== "value")
            ? "missing"
            : "value";
        const sum = group.reduce((n, x) => n + (typeof x.value === "number" ? x.value : 0), 0);
        fields[kinds[k]] = {
          state,
          value: state === "value" ? sum : null,
          raw: "",
          rule: "attendance-reason-sum",
          inputs: group.flatMap((x) => x.inputs),
        };
        if (
          sum > 400 ||
          (k === 0 &&
            fields.schoolDays.state === "value" &&
            sum > (fields.schoolDays.value as number))
        )
          issue("INCONSISTENT_TOTAL", id, row, 2 + k * 3);
      }
      if (fields.grade.state === "value") {
        const grade = fields.grade.value as number;
        if (grades.has(grade)) issue("DUPLICATE_ATTENDANCE_GRADE", id, row, 0);
        grades.add(grade);
      }
      if (Object.values(fields).some((x) => x.state !== "value"))
        issue("ATTENDANCE_INCOMPLETE", id, row);
      t.rows.push({ row, fields });
      ledger(row, "candidate");
    }
  }
  for (const id of Object.keys(ctx)) if (!matched.has(id)) issue("CONTEXT_TABLE_UNMATCHED");
  for (const key of countKeys)
    out.coverage[key] = out.attendanceTables.reduce((n, t) => n + t.accounting[key], 0);
  if (!out.attendanceTables.length) issue("ATTENDANCE_TABLE_NOT_FOUND");
  else if (!out.coverage.candidateRows) issue("ATTENDANCE_ROWS_NOT_FOUND");
  out.coverage.state = out.issues.length ? "partial" : "complete";
  [out.parentDataDigest, out.contextDigest] = await Promise.all([
    digest("trace.attendance.parent.v1\n" + canonical({ mappingVersion: VERSION, data })),
    digest("trace.attendance.context.v1\n" + canonical(context)),
  ]);
  return out;
}
