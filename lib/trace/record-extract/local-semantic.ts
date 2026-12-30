// Pure local interpretation only. No operational model, identity approval or I/O.
import { parseNumericCell, resolveRowScale } from "./contracts";
export type SemanticState =
  "value" | "missing" | "not-calculated" | "not-applicable" | "invalid" | "ambiguous";
export type SemanticInput = { blockId: string; row?: number; col?: number };
export type SemanticField = {
  state: SemanticState;
  value: string | number | Record<string, number> | null;
  raw: string;
  rule: string;
  inputs: SemanticInput[];
};
export type SemanticIssue = { code: string; blockId?: string; row?: number; col?: number };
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
export type SemanticGradeTable = {
  blockId: string;
  profile: string;
  rawCaptions: string[];
  creditUnitCaption: string;
  rows: { row: number; fields: Record<string, SemanticField> }[];
  accounting: Counts;
  ledger: Ledger[];
  summary?: { credits: SemanticField };
};
export type LocalSemanticEnvelope = {
  kind: "trace.local-semantic-unverified";
  mappingVersion: string;
  identity: "unknown";
  sourceVerification: "unverified";
  parentDataDigest: string;
  contextDigest: string;
  gradeTables: SemanticGradeTable[];
  issues: SemanticIssue[];
  coverage: Counts & { scope: "grade-tables-only"; state: "complete" | "partial" };
};
const VERSION = "TRACE-local-semantic-1";
const BYTE_LIMIT = 4 * 1024 * 1024;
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
const HEADERS = {
  main2015: [
    "학기",
    "교과",
    "과목",
    "단위수",
    "원점수/과목평균(표준편차)",
    "성취도(수강자수)",
    "석차등급",
    "비고",
  ],
  main2022: [
    "학기",
    "교과",
    "과목",
    "학점",
    "원점수/과목평균",
    "성취도",
    "성취도별분포비율",
    "석차등급",
    "수강자수",
    "비고",
  ],
  career2015: [
    "학기",
    "교과",
    "과목",
    "단위수",
    "원점수/과목평균",
    "성취도(수강자수)",
    "성취도별분포비율",
    "비고",
  ],
  simple: ["학기", "교과", "과목", "학점", "성취도", "비고"],
};
type TableKind = "main" | "career" | "sports" | "liberal";
type Cell = { text: string; rowSpan: number; colSpan: number };
const numeric = (
  raw: string,
  integer: boolean,
  min: number,
  max: number,
  inputs: SemanticInput[],
  rule = "parseNumericCell",
  dot = false,
): SemanticField => ({
  ...parseNumericCell(raw, { integer, min, max, dotMeansNotCalculated: dot }),
  raw,
  rule,
  inputs,
});
const field = (
  state: SemanticState,
  value: SemanticField["value"],
  raw: string,
  rule: string,
  inputs: SemanticInput[],
): SemanticField => ({ state, value: state === "value" ? value : null, raw, rule, inputs });
function grid(table: Record<string, unknown>): Cell[][] | null {
  const rows = table.rows,
    cols = table.cols;
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(cols) ||
    (rows as number) < 1 ||
    (cols as number) < 1 ||
    !Array.isArray(table.cells) ||
    table.cells.length !== rows
  )
    return null;
  for (const row of table.cells) {
    if (!Array.isArray(row) || row.length !== cols) return null;
    for (const cell of row) {
      const c = obj(cell);
      if (
        !c ||
        typeof c.text !== "string" ||
        Object.hasOwn(c, "rowspan") ||
        Object.hasOwn(c, "colspan") ||
        !Number.isSafeInteger(c.rowSpan) ||
        !Number.isSafeInteger(c.colSpan) ||
        (c.rowSpan as number) < 1 ||
        (c.colSpan as number) < 1 ||
        (c.rowSpan as number) > 2000 ||
        (c.colSpan as number) > 2000
      )
        return null;
    }
  }
  return table.cells as Cell[][];
}
function knownSummary(row: Cell[]) {
  return (
    row.length >= 4 &&
    ["이수학점합계", "이수단위합계"].includes(norm(row[0].text)) &&
    row[0].rowSpan === 1 &&
    row[0].colSpan === 3 &&
    row.slice(1, 3).every((c) => c.text.trim() === "" && c.rowSpan === 1 && c.colSpan === 1) &&
    row.slice(4).every((c) => c.text.trim() === "" && c.rowSpan === 1)
  );
}
function ownership(cells: Cell[][], headers: Set<number>): number[] | null {
  const width = cells[0].length,
    owners = new Array<number>(cells.length * width).fill(-1);
  for (let r = 0; r < cells.length; r++)
    for (let c = 0; c < width; c++) {
      const item = cells[r][c],
        at = r * width + c;
      if (owners[at] >= 0) {
        if (item.text.trim() || item.rowSpan !== 1 || item.colSpan !== 1) return null;
        continue;
      }
      if (r + item.rowSpan > cells.length || c + item.colSpan > width) return null;
      const structural = headers.has(r) || knownSummary(cells[r]);
      if (structural && item.rowSpan > 1) return null;
      if (!structural && (item.colSpan > 1 || (item.rowSpan > 1 && c !== 0 && c !== 1)))
        return null;
      for (let dr = 0; dr < item.rowSpan; dr++) {
        if (dr && headers.has(r + dr)) return null;
        for (let dc = 0; dc < item.colSpan; dc++) {
          const target = (r + dr) * width + c + dc;
          if (owners[target] >= 0) return null;
          if (dr || dc) {
            const covered = cells[r + dr][c + dc];
            if (covered.text.trim() || covered.rowSpan !== 1 || covered.colSpan !== 1) return null;
          }
          owners[target] = at;
        }
      }
    }
  return owners;
}
function headerProfile(row: Cell[], kind: TableKind, curriculum: number) {
  const raw = row.map((c) => c.text),
    keys = raw.map(norm);
  let expected: string[], profile: string;
  if (kind === "main") {
    expected = curriculum === 2022 ? HEADERS.main2022 : HEADERS.main2015;
    profile = curriculum === 2022 ? "main2022" : "main2015";
  } else if (kind === "career") {
    if (curriculum !== 2015) return null;
    expected = HEADERS.career2015;
    profile = "career2015";
  } else {
    if (kind === "liberal" && curriculum !== 2022) return null;
    expected = HEADERS.simple;
    profile = kind === "liberal" && keys[4] === "이수여부" ? "completion2022" : "achievement";
  }
  const normalized = keys.map((k, i) =>
    i === 3 && ["학점수", "학점", "단위수"].includes(k)
      ? expected[3]
      : kind === "liberal" && curriculum === 2022 && i === 4 && k === "이수여부"
        ? "성취도"
        : k,
  );
  return normalized.length === expected.length && normalized.every((v, i) => v === expected[i])
    ? { profile, raw }
    : null;
}
export async function analyzeLocalSemantic(
  dataJson: string,
  contextJson: string,
): Promise<LocalSemanticEnvelope> {
  // Primitives are immutable; no caller objects or callbacks are inspected.
  if (typeof dataJson !== "string" || typeof contextJson !== "string")
    throw new TypeError("INPUT_STRING");
  const data = obj(boundedJson(dataJson)),
    context = obj(boundedJson(contextJson, 65536));
  if (
    !data ||
    data.kind !== undefined ||
    data.success !== true ||
    data.fileType !== "pdf" ||
    !Array.isArray(data.blocks) ||
    data.blocks.length > 2000 ||
    !Array.isArray(data.pages) ||
    !Number.isSafeInteger(data.pageCount) ||
    (data.pageCount as number) < 1 ||
    (data.pageCount as number) > 300 ||
    data.pages.length !== data.pageCount ||
    !context ||
    Object.keys(context).some((k) => !["curriculum", "tableKinds"].includes(k)) ||
    !obj(context.tableKinds)
  )
    fail("ROOT_INVALID");
  const pageSet = new Set<number>();
  for (const value of data.pages) {
    const p = obj(value);
    if (
      !p ||
      !Number.isSafeInteger(p.pageNumber) ||
      (p.pageNumber as number) < 1 ||
      (p.pageNumber as number) > (data.pageCount as number) ||
      pageSet.has(p.pageNumber as number)
    )
      fail("ROOT_INVALID");
    pageSet.add(p.pageNumber as number);
  }
  const blocks = data.blocks as unknown[];
  const ctx = context.tableKinds as Record<string, unknown>;
  const curriculum =
    context.curriculum === 2015 || context.curriculum === 2022 ? context.curriculum : null;
  const envelope: LocalSemanticEnvelope = {
    kind: "trace.local-semantic-unverified",
    mappingVersion: VERSION,
    identity: "unknown",
    sourceVerification: "unverified",
    parentDataDigest: "",
    contextDigest: "",
    gradeTables: [],
    issues: [],
    coverage: { ...counts(), scope: "grade-tables-only", state: "partial" },
  };
  let badGrades = false,
    budget = 0;
  const issue = (
    code: string,
    blockId?: string,
    row?: number,
    col?: number,
    affectsGrade = true,
  ) => {
    const value: SemanticIssue = { code };
    if (blockId !== undefined) value.blockId = blockId;
    if (row !== undefined) value.row = row;
    if (col !== undefined) value.col = col;
    envelope.issues.push(value);
    if (affectsGrade) badGrades = true;
  };
  for (const value of blocks) {
    const b = obj(value);
    if (
      !b ||
      typeof b.type !== "string" ||
      !Number.isSafeInteger(b.pageNumber) ||
      !pageSet.has(b.pageNumber as number)
    )
      fail("ROOT_INVALID");
    if (b.type !== "table") continue;
    const t = obj(b.table);
    if (!t) continue;
    const observed = Array.isArray(t.cells)
      ? t.cells.reduce(
          (count: number, row: unknown) => count + (Array.isArray(row) ? row.length : 0),
          0,
        )
      : 0;
    let declared = 0;
    if (
      Number.isSafeInteger(t.rows) &&
      Number.isSafeInteger(t.cols) &&
      (t.rows as number) > 0 &&
      (t.cols as number) > 0
    ) {
      const area = (t.rows as number) * (t.cols as number);
      declared = area;
      if (!Number.isSafeInteger(area)) {
        issue("ROOT_LIMIT_EXCEEDED");
        return envelope;
      }
    }
    budget += Math.max(observed, declared);
    if (budget > 20000) {
      issue("ROOT_LIMIT_EXCEEDED");
      return envelope;
    }
  }
  const projection = blocks.map((value) => {
    const b = obj(value)!;
    const projected: Record<string, unknown> = { type: b.type, pageNumber: b.pageNumber };
    if (typeof b.text === "string") projected.text = b.text;
    if (b.type === "table") {
      const t = obj(b.table);
      if (t)
        projected.table = {
          rows: t.rows,
          cols: t.cols,
          cells: Array.isArray(t.cells)
            ? t.cells.map((row) =>
                Array.isArray(row)
                  ? row.map((value) => {
                      const c = obj(value);
                      return c ? { text: c.text, rowSpan: c.rowSpan, colSpan: c.colSpan } : null;
                    })
                  : null,
              )
            : null,
        };
    }
    return projected;
  });
  const dataMaterial =
    "trace.semantic.parent.v1\n" + canonical({ mappingVersion: VERSION, blocks: projection });
  const contextMaterial =
    "trace.semantic.context.v1\n" +
    canonical({ curriculum: context.curriculum ?? null, tableKinds: ctx });
  if (new TextEncoder().encode(dataMaterial).byteLength > BYTE_LIMIT) fail("ROOT_LIMIT_EXCEEDED");
  const processedTables = new Set<string>();
  let allowed = false;
  let grade: { value: number; raw: string; input: SemanticInput } | null = null;
  if (curriculum === null) issue("CONTEXT_CURRICULUM_MISSING");
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = obj(blocks[bi])!,
      id = "p" + b.pageNumber + "-b" + bi;
    const title =
      typeof b.text === "string" && ["heading", "paragraph", "list"].includes(b.type as string)
        ? norm(b.text)
        : "";
    if (["7.교과학습발달상황", "교과학습발달상황"].includes(title)) {
      allowed = true;
      grade = null;
      continue;
    }
    if (/^\d+\.(?!\d)/u.test(title)) {
      allowed = false;
      grade = null;
      issue("SECTION_UNSUPPORTED", id, undefined, undefined, false);
      continue;
    }
    const gradeMarker = /^\[([123])학년\]$/u.exec(title);
    if (allowed && gradeMarker) {
      grade = { value: Number(gradeMarker[1]), raw: b.text as string, input: { blockId: id } };
      continue;
    }
    if (
      b.type === "heading" &&
      !["<체육예술>", "<체육예술/과학탐구실험>", "<진로선택과목>", "<교양>", "<교양교과>"].includes(
        title,
      )
    ) {
      allowed = false;
      grade = null;
      issue("SECTION_UNSUPPORTED", id, undefined, undefined, false);
      continue;
    }
    if (b.type !== "table") continue;
    processedTables.add(id);
    if (!allowed) {
      if (Object.hasOwn(ctx, id)) issue("SECTION_EXCLUDED", id);
      continue;
    }
    const t = obj(b.table);
    if (!t || !Array.isArray(t.cells)) {
      if (allowed) issue("GRID_INVALID", id);
      continue;
    }
    const cells = grid(t);
    if (!cells && !Object.hasOwn(ctx, id)) {
      issue("GRID_INVALID", id);
      continue;
    }
    const looksGrade = t.cells
      .slice(0, 4)
      .some(
        (row) =>
          Array.isArray(row) &&
          ["학기", "교과"].every((label) =>
            row.some(
              (c) => typeof obj(c)?.text === "string" && norm(obj(c)!.text as string) === label,
            ),
          ),
      );
    if (!looksGrade && !Object.hasOwn(ctx, id)) {
      issue("SECTION_UNSUPPORTED", id, undefined, undefined, false);
      continue;
    }
    const table: SemanticGradeTable = {
      blockId: id,
      profile: "unsupported",
      rawCaptions: [],
      creditUnitCaption: "",
      rows: [],
      accounting: { ...counts(), totalRows: t.cells.length },
      ledger: [],
    };
    envelope.gradeTables.push(table);
    const addLedger = (row: number, disposition: Ledger["disposition"], code?: string) => {
      table.ledger.push(code ? { row, disposition, code } : { row, disposition });
      const key =
        disposition === "header"
          ? "headerRows"
          : disposition === "candidate"
            ? "candidateRows"
            : disposition === "empty"
              ? "emptyRows"
              : disposition === "summary"
                ? "summaryRows"
                : "unsupportedRows";
      table.accounting[key]++;
    };
    const rejectTable = (code: string) => {
      issue(code, id);
      for (let r = 0; r < table.accounting.totalRows; r++) addLedger(r, "unsupported", code);
    };
    const kind = ctx[id];
    if (!["main", "career", "sports", "liberal"].includes(kind as string)) {
      rejectTable("CONTEXT_TABLE_KIND_MISSING");
      continue;
    }
    if (curriculum === null) {
      rejectTable("CONTEXT_CURRICULUM_MISSING");
      continue;
    }
    if (!cells) {
      rejectTable("GRID_INVALID");
      continue;
    }
    const matches = cells.map((row) => headerProfile(row, kind as TableKind, curriculum));
    const hi = matches.findIndex(Boolean);
    if (hi < 0 || hi > 0) {
      rejectTable("TABLE_UNRECOGNIZED");
      continue;
    }
    const headers = new Set(matches.flatMap((p, i) => (p ? [i] : [])));
    const owners = ownership(cells, headers);
    if (!owners) {
      rejectTable("GRID_INVALID");
      continue;
    }
    table.profile = matches[hi]!.profile;
    table.rawCaptions = matches[hi]!.raw;
    table.creditUnitCaption = table.rawCaptions[3];
    const width = cells[0].length;
    for (let r = 0; r < cells.length; r++) {
      const input = (col: number): SemanticInput => ({ blockId: id, row: r, col });
      if (headers.has(r)) {
        addLedger(r, "header");
        continue;
      }
      if (knownSummary(cells[r])) {
        if (table.summary) {
          addLedger(r, "unsupported", "DUPLICATE_SUMMARY");
          issue("DUPLICATE_SUMMARY", id, r);
          continue;
        }
        table.summary = { credits: numeric(cells[r][3].text, false, 0, 6000, [input(3)]) };
        addLedger(r, "summary");
        if (table.summary.credits.state !== "value") issue("NUMERIC_INVALID", id, r, 3);
        continue;
      }
      if (cells[r].every((c) => c.text.trim() === "")) {
        addLedger(r, "empty");
        continue;
      }
      const resolved = cells[r].map((_c, c) => {
        const owner = owners[r * width + c],
          or = Math.floor(owner / width),
          oc = owner % width;
        return {
          raw: cells[or][oc].text,
          inputs: or === r && oc === c ? [input(c)] : [{ blockId: id, row: or, col: oc }, input(c)],
          inherited: or !== r || oc !== c,
        };
      });
      if (resolved.some((c, i) => c.raw.length > (i === 1 || i === 2 ? 120 : 100))) {
        addLedger(r, "unsupported", "ROW_TEXT_UNSUPPORTED");
        issue("ROW_TEXT_UNSUPPORTED", id, r);
        continue;
      }
      const read = (c: number) => resolved[c];
      const textField = (c: number) =>
        field(
          read(c).raw.trim() ? "value" : "missing",
          read(c).raw.trim(),
          read(c).raw,
          read(c).inherited ? "rowspan-inherit" : "cell-text",
          read(c).inputs,
        );
      const semester = numeric(
        read(0).raw,
        true,
        1,
        2,
        read(0).inputs,
        read(0).inherited ? "rowspan-inherit" : "parseNumericCell",
      );
      const subject = textField(2),
        subjectGroup = textField(1);
      const hasScore = kind === "main" || kind === "career";
      const scoreRaw = hasScore ? read(4).raw : "";
      const score = /^(\d+)\s*\/\s*(\d+(?:\.\d+)?)(?:\s*\((\d+(?:\.\d+)?)\))?$/u.exec(scoreRaw);
      const ai = hasScore ? 5 : 4,
        achievementRaw = read(ai).raw;
      const achievement = /^([A-E]|P)(?:\s*\((\d+)\))?$/u.exec(achievementRaw);
      if (table.profile === "completion2022" && !achievement) {
        addLedger(r, "unsupported", "COMPLETION_VALUE_UNSUPPORTED");
        issue("COMPLETION_VALUE_UNSUPPORTED", id, r, ai);
        continue;
      }
      const rankCol = kind === "main" ? (curriculum === 2022 ? 7 : 6) : null;
      const rankRaw = rankCol === null ? "" : read(rankCol).raw;
      const enrollmentCol = kind === "main" && curriculum === 2022 ? 8 : ai;
      const enrollmentRaw =
        kind === "main" && curriculum === 2022 ? read(8).raw : (achievement?.[2] ?? "");
      if (achievement?.[2] !== undefined && !["main2015", "career2015"].includes(table.profile))
        issue("UNEXPECTED_INLINE_ENROLLMENT", id, r, ai);
      const liberalPass =
        subjectGroup.value === "교양" &&
        achievement?.[1] === "P" &&
        achievement?.[2] === undefined &&
        rankRaw === "P" &&
        !scoreRaw &&
        !enrollmentRaw;
      const note = norm(read(width - 1).raw);
      const scale = resolveRowScale({
        curriculum,
        table: kind as TableKind,
        subject: String(subject.value ?? ""),
        subjectGroup: String(subjectGroup.value ?? ""),
        remarkCodes: note === "복학" ? ["RETURNED"] : [],
        hasStdDev: !!score?.[3],
        rankToken: rankRaw,
      });
      const fields: Record<string, SemanticField> = {
        grade: grade
          ? field("value", grade.value, grade.raw, "exact-grade-heading", [grade.input])
          : field("ambiguous", null, "", "grade-heading-missing", []),
        semester,
        subject,
        subjectGroup,
        credits: numeric(read(3).raw, false, 0, 30, read(3).inputs),
        creditUnit: field(
          "value",
          norm(table.creditUnitCaption) === "단위수" ? "unit" : "credit",
          table.creditUnitCaption,
          "raw-credit-caption",
          [{ blockId: id, row: hi, col: 3 }],
        ),
        scale: field(
          scale.state === "resolved" ? "value" : "ambiguous",
          scale.scale,
          rankRaw,
          "resolveRowScale",
          rankCol === null ? [] : read(rankCol).inputs,
        ),
        rank:
          rankCol === null
            ? field(
                "not-applicable",
                null,
                rankRaw,
                "achievement-profile",
                rankCol === null ? [] : read(rankCol).inputs,
              )
            : numeric(
                rankRaw,
                true,
                1,
                curriculum === 2015 || note === "복학" ? 9 : 5,
                rankCol === null ? [] : read(rankCol).inputs,
                "parseNumericCell",
                true,
              ),
        achievement: field(
          achievement ? "value" : achievementRaw.trim() ? "invalid" : "missing",
          achievement?.[1] ?? null,
          achievementRaw,
          "achievement-token",
          read(ai).inputs,
        ),
        rawScore: hasScore
          ? score
            ? numeric(score[1], true, 0, 100, read(4).inputs, "score-cell")
            : field(scoreRaw ? "invalid" : "missing", null, scoreRaw, "score-cell", read(4).inputs)
          : field("not-applicable", null, "", "column-absent", []),
        subjectMean: hasScore
          ? score
            ? numeric(score[2], false, 0, 100, read(4).inputs, "score-cell")
            : field(scoreRaw ? "invalid" : "missing", null, scoreRaw, "score-cell", read(4).inputs)
          : field("not-applicable", null, "", "column-absent", []),
        stdDev:
          hasScore && (!!score?.[3] || (curriculum === 2015 && kind === "main") || note === "복학")
            ? numeric(score?.[3] ?? "", false, 0, 100, read(4).inputs, "score-cell")
            : field("not-applicable", null, "", "profile-without-stddev", []),
        enrollmentCount: hasScore
          ? numeric(enrollmentRaw, true, 1, 10000, read(enrollmentCol).inputs, "enrollment-token")
          : field("not-applicable", null, "", "column-absent", []),
        achievementDistribution: field("not-applicable", null, "", "column-absent", []),
      };
      if (liberalPass) {
        for (const [name, col] of [
          ["rank", rankCol!],
          ["rawScore", 4],
          ["subjectMean", 4],
          ["stdDev", 4],
          ["enrollmentCount", enrollmentCol],
        ] as const) {
          fields[name] = field(
            "not-applicable",
            null,
            read(col).raw,
            "liberal-pass-row",
            read(col).inputs,
          );
        }
      }
      if (kind === "career" || (kind === "main" && curriculum === 2022)) {
        const raw = read(6).raw,
          entries = [...raw.matchAll(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu)],
          required = kind === "career" ? ["A", "B", "C"] : ["A", "B", "C", "D", "E"];
        const valid =
          !raw.replace(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu, "").trim() &&
          entries.length === required.length &&
          entries.every(
            (e, i) =>
              e[1] === required[i] &&
              parseNumericCell(e[2], {
                integer: false,
                min: 0,
                max: 100,
                dotMeansNotCalculated: false,
              }).state === "value",
          ) &&
          Math.abs(entries.reduce((n, e) => n + Number(e[2]), 0) - 100) <= 0.3;
        fields.achievementDistribution = field(
          valid ? "value" : raw.trim() ? "invalid" : "missing",
          valid ? Object.fromEntries(entries.map((e) => [e[1], Number(e[2])])) : null,
          raw,
          "distribution-token",
          read(6).inputs,
        );
      }
      if ((kind === "liberal" || subjectGroup.value === "교양") && achievement?.[1] !== "P") {
        fields.scale = field(
          "ambiguous",
          null,
          rankRaw,
          "liberal-grade-conflict",
          fields.scale.inputs,
        );
        issue("SCALE_CONFLICT", id, r);
      }
      if (note === "미이수") issue("NONCOMPLETION_UNRESOLVED", id, r, width - 1);
      if (note && note !== "복학" && note !== "미이수")
        issue("REMARK_UNRESOLVED", id, r, width - 1);
      if (liberalPass && curriculum === 2022 && !read(6).raw) {
        fields.achievementDistribution = field(
          "not-applicable",
          null,
          "",
          "liberal-pass-row",
          read(6).inputs,
        );
      }
      for (const f of Object.values(fields))
        if (["missing", "invalid", "ambiguous"].includes(f.state)) {
          issue("FIELD_UNRESOLVED", id, r);
          break;
        }
      table.rows.push({ row: r, fields });
      addLedger(r, "candidate");
    }
    if (table.summary?.credits.state === "value" && table.rows.length === 0)
      issue("SUMMARY_WITHOUT_COURSE_ROWS", id);
    else if (table.summary?.credits.state === "value") {
      const values = table.rows.map((r) => r.fields.credits);
      if (
        values.every((v) => v.state === "value") &&
        Math.abs(
          values.reduce((n, v) => n + (v.value as number), 0) -
            (table.summary.credits.value as number),
        ) > 1e-6
      )
        issue("INCONSISTENT_TOTAL", id);
    }
    for (const key of countKeys) envelope.coverage[key] += table.accounting[key];
  }
  for (const key of Object.keys(ctx))
    if (!processedTables.has(key)) issue("CONTEXT_TABLE_UNMATCHED");
  // Rejected tables also contribute their complete row ledger.
  for (const key of countKeys)
    envelope.coverage[key] = envelope.gradeTables.reduce((n, t) => n + t.accounting[key], 0);
  if (!envelope.gradeTables.length) issue("GRADE_TABLE_NOT_FOUND");
  envelope.coverage.state =
    badGrades || envelope.coverage.unsupportedRows > 0 ? "partial" : "complete";
  [envelope.parentDataDigest, envelope.contextDigest] = await Promise.all([
    digest(dataMaterial),
    digest(contextMaterial),
  ]);
  return envelope;
}
