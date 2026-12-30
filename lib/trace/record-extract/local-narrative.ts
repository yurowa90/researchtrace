// Pure unverified local narrative interpretation. No I/O or operational source references.
import { analyzeLocalSemantic } from "./local-semantic";
const BYTE_LIMIT = 4 * 1024 * 1024;
function fail(code: string): never {
  throw new Error(code);
}
const norm = (s: string) => s.normalize("NFC").replace(/\s/gu, "");
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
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
type Input = { blockId: string; row?: number; col?: number; start?: number; end?: number };
type Field = {
  state: "value" | "missing" | "ambiguous" | "not-applicable";
  value: string | number | null;
  inputs: Input[];
};
type Hint = { blockId: string; row: number; col: number; start: number; end: number };
type Range = {
  start: number;
  end: number;
  kind: "header" | "anchor" | "body" | "empty";
  narrativeIndex: number | null;
};
type Entry = {
  kind: string;
  grade: Field;
  semester: Field;
  subject: Field;
  association: { rule: string; verification: "unverified" };
  bodyState: "value" | "missing";
  segments: { text: string; input: Input }[];
};
type Partition = { input: Input; length: number; ranges: Range[] };
type Ledger =
  | { blockId: string; disposition: "mapped" | "partial"; cells: Partition[] }
  | { blockId: string; disposition: "excluded" | "unsupported"; code: string };
const VERSION = "TRACE-local-narrative-1";
const idPattern = /^p[1-9]\d*-b(?:0|[1-9]\d*)$/u;
function parseData(dataJson: string) {
  const data = obj(boundedJson(dataJson));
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

  return { data, blocks };
}
async function fingerprint(data: Record<string, unknown>) {
  return digest("trace.narrative.parent.v1\n" + canonical({ mappingVersion: VERSION, data }));
}
export async function fingerprintLocalNarrativeInput(dataJson: string) {
  return fingerprint(parseData(dataJson).data);
}
// Scan decoded object keys before parsing can discard duplicate members.
function uniqueKeys(text: string) {
  const stack: (Set<string> | null)[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") stack.push(new Set());
    else if (text[i] === "[") stack.push(null);
    else if (text[i] === "}" || text[i] === "]") stack.pop();
    else if (text[i] === '"') {
      const start = i++;
      for (; i < text.length; i++) {
        if (text[i] === "\\") i++;
        else if (text[i] === '"') break;
      }
      let next = i + 1;
      while (/[ \t\r\n]/u.test(text[next] ?? "") && next < text.length) next++;
      if (text[next] === ":") {
        const key = JSON.parse(text.slice(start, i + 1)) as string;
        const keys = stack.at(-1);
        if (!keys || keys.has(key)) fail("CONTEXT_DUPLICATE_KEY");
        keys.add(key);
      }
    }
  }
}
const field = (
  state: Field["state"],
  value: Field["value"] = null,
  inputs: Input[] = [],
): Field => ({ state, value, inputs });
function profile(block: Record<string, unknown>) {
  const t = obj(block.table);
  if (
    block.type !== "table" ||
    !t ||
    t.rows !== 2 ||
    t.cols !== 1 ||
    !Array.isArray(t.cells) ||
    t.cells.length !== 2
  )
    return null;
  const texts: string[] = [];
  for (const row of t.cells) {
    if (!Array.isArray(row) || row.length !== 1) return null;
    const c = obj(row[0]);
    if (
      !c ||
      typeof c.text !== "string" ||
      c.rowSpan !== 1 ||
      c.colSpan !== 1 ||
      Object.hasOwn(c, "rowspan") ||
      Object.hasOwn(c, "colspan")
    )
      return null;
    texts.push(c.text);
  }
  const h = norm(texts[0]);
  const kind = ["과목/세부능력및특기사항", "과목세부능력및특기사항"].includes(h)
    ? "subject"
    : h === "개인별세부능력및특기사항"
      ? "individual"
      : null;
  return kind ? { kind, texts } : null;
}
// Single forward scan; no overlapping whitespace quantifiers or backtracking.
function parseAnchorTitle(
  text: string,
  start: number,
  end: number,
): { name: string; semester: number | null } | null {
  let at = start;
  const space = (c: string) => c === " " || c === "\t";
  while (at < end - 1 && space(text[at])) at++;
  let semester: number | null = null;
  for (const n of [1, 2]) {
    const wrapped = `(${n}학기)`,
      bare = `${n}학기`;
    if (text.startsWith(wrapped, at) && at + wrapped.length < end) {
      semester = n;
      at += wrapped.length;
      break;
    }
    if (text.startsWith(bare, at) && at + bare.length < end) {
      semester = n;
      at += bare.length;
      break;
    }
  }
  while (at < end - 1 && space(text[at])) at++;
  const nameStart = at;
  // A numeric semester-like prefix must have used the complete supported grammar.
  let probe = at;
  if (text[probe] === "(") probe++;
  const digits = probe;
  while (probe < end - 1 && text[probe] >= "0" && text[probe] <= "9") probe++;
  if (probe > digits && text.startsWith("학기", probe)) return null;
  let depth = 0,
    nameEnd = nameStart;
  for (; at < end - 1; at++) {
    const c = text[at];
    if (c === "\r" || c === "\n" || ":：∶﹕".includes(c)) return null;
    if (c === "(") depth++;
    else if (c === ")" && --depth < 0) return null;
    if (!space(c)) nameEnd = at + 1;
  }
  if (depth || nameEnd === nameStart) return null;
  return { name: text.slice(nameStart, nameEnd).normalize("NFC"), semester };
}
export async function analyzeLocalNarratives(dataJson: string, contextJson: string) {
  const { data, blocks } = parseData(dataJson);
  const context = obj(boundedJson(contextJson, 65536));
  uniqueKeys(contextJson);
  if (
    !context ||
    Object.keys(context).some(
      (k) => !["blockKinds", "courseContext", "anchorHints", "parentDataDigest"].includes(k),
    ) ||
    !obj(context.blockKinds) ||
    !Array.isArray(context.anchorHints)
  )
    fail("CONTEXT_INVALID");
  const selected = context.blockKinds as Record<string, unknown>,
    hints = context.anchorHints as Hint[];
  if (Object.keys(selected).length > 64 || hints.length > 256) fail("CONTEXT_LIMIT_EXCEEDED");
  for (const [id, kind] of Object.entries(selected))
    if (!idPattern.test(id) || !["subject", "individual"].includes(kind as string))
      fail("CONTEXT_INVALID");
  if (
    context.parentDataDigest !== undefined &&
    (typeof context.parentDataDigest !== "string" ||
      !/^[a-f0-9]{64}$/u.test(context.parentDataDigest))
  )
    fail("CONTEXT_INVALID");
  const course = context.courseContext === undefined ? null : obj(context.courseContext);
  if (
    context.courseContext !== undefined &&
    (!course ||
      Object.keys(course).some((k) => !["curriculum", "tableKinds"].includes(k)) ||
      !obj(course.tableKinds))
  )
    fail("CONTEXT_INVALID");
  if (course) {
    if (course.curriculum !== undefined && ![2015, 2022].includes(course.curriculum as number))
      fail("CONTEXT_INVALID");
    for (const [id, kind] of Object.entries(course.tableKinds as Record<string, unknown>))
      if (
        !idPattern.test(id) ||
        !["main", "career", "sports", "liberal"].includes(kind as string) ||
        Object.hasOwn(selected, id)
      )
        fail("CONTEXT_INVALID");
  }
  const hintCounts = new Map<string, number>();
  for (const h of hints) {
    if (
      !obj(h) ||
      Object.keys(h).sort().join(",") !== "blockId,col,end,row,start" ||
      typeof h.blockId !== "string" ||
      !idPattern.test(h.blockId) ||
      ![h.row, h.col, h.start, h.end].every(Number.isSafeInteger)
    )
      fail("CONTEXT_INVALID");
    const key = `${h.blockId}/${h.row}/${h.col}`;
    hintCounts.set(key, (hintCounts.get(key) ?? 0) + 1);
    if (hintCounts.get(key)! > 64) fail("CONTEXT_LIMIT_EXCEEDED");
  }
  type Scope = { section: number; grade: number | null; marker: string | null };
  const scopes = new Map<string, Scope>(),
    byId = new Map<string, Record<string, unknown>>();
  let section = 0,
    active = false,
    grade: number | null = null,
    marker: string | null = null;
  for (const [i, v] of blocks.entries()) {
    const b = obj(v)!,
      id = `p${b.pageNumber}-b${i}`;
    byId.set(id, b);
    const title =
      ["heading", "paragraph", "list"].includes(b.type as string) && typeof b.text === "string"
        ? b.text.normalize("NFC").trim()
        : "";
    if (["7. 교과학습발달상황", "7.교과학습발달상황"].includes(title)) {
      active = true;
      section++;
      grade = null;
      marker = null;
    } else if (/^[0-9０-９]+\.(?![0-9０-９])/u.test(title)) {
      active = false;
      grade = null;
      marker = null;
    } else if (active && /^\[[123]학년\]$/u.test(title)) {
      grade = Number(title[1]);
      marker = id;
    } else if (
      b.type === "heading" &&
      !["<체육예술>", "<체육예술/과학탐구실험>", "<진로선택과목>", "<교양>", "<교양교과>"].includes(
        norm(title),
      )
    ) {
      active = false;
      grade = null;
      marker = null;
    }
    scopes.set(id, { section: active ? section : 0, grade, marker });
  }
  const parentDataDigest = await fingerprint(data);
  const contextDigest = await digest(
    "trace.narrative.context.v1\n" +
      canonical({
        blockKinds: selected,
        courseContext: course,
        anchorHints: hints,
        parentDataDigest: context.parentDataDigest ?? null,
      }),
  );
  const semantic =
    course && Object.values(selected).includes("subject")
      ? await analyzeLocalSemantic(dataJson, canonical(course))
      : null;
  const narratives: Entry[] = [],
    ledger: Ledger[] = [],
    issues: { code: string; input?: Input; hintIndex?: number }[] = [];
  const issue = (code: string, input?: Input, hintIndex?: number) =>
    issues.push({
      code,
      ...(input ? { input } : {}),
      ...(hintIndex === undefined ? {} : { hintIndex }),
    });
  const eligible = new Set(
    Object.keys(selected).filter((id) => {
      const b = byId.get(id),
        s = scopes.get(id);
      return (
        b && s?.section && s.grade && profile(b)?.kind === "subject" && selected[id] === "subject"
      );
    }),
  );
  const stale =
    (context.parentDataDigest !== undefined || hints.length > 0) &&
    context.parentDataDigest !== parentDataDigest;
  const globalInvalid =
    stale || hints.some((h) => !eligible.has(h.blockId) || h.row !== 1 || h.col !== 0);
  if (stale) issue("HINTS_STALE");
  for (const index of hints.keys()) if (globalInvalid) issue("HINT_REJECTED", undefined, index);
  for (const [id, b] of byId)
    if (scopes.get(id)!.section && profile(b) && !Object.hasOwn(selected, id))
      issue("UNSELECTED_NARRATIVE_INPUT", { blockId: id });
  for (const id of Object.keys(selected).sort(
    (a, b) => Number(a.split("-b")[1]) - Number(b.split("-b")[1]) || a.localeCompare(b),
  )) {
    const b = byId.get(id),
      s = scopes.get(id),
      p = b ? profile(b) : null;
    const reject = (disposition: "excluded" | "unsupported", code: string) => {
      ledger.push({ blockId: id, disposition, code });
      issue(code, b ? { blockId: id } : undefined);
    };
    if (!b) {
      reject("unsupported", "NARRATIVE_INPUT_UNMATCHED");
      continue;
    }
    if (!s?.section) {
      reject("excluded", "SECTION_EXCLUDED");
      continue;
    }
    if (!p || p.kind !== selected[id]) {
      const t = obj(b.table);
      reject(
        "unsupported",
        t?.rows === 1 && t.cols === 1
          ? "CONTINUATION_SHAPE_DEFERRED"
          : "NARRATIVE_PROFILE_UNSUPPORTED",
      );
      continue;
    }
    if (!s.grade || !s.marker) {
      reject("unsupported", "GRADE_CONTEXT_MISSING");
      continue;
    }
    const [header, text] = p.texts,
      input = { blockId: id, row: 1, col: 0 },
      ranges: Range[] = [];
    const item: Ledger = {
      blockId: id,
      disposition: "mapped",
      cells: [
        {
          input: { blockId: id, row: 0, col: 0 },
          length: header.length,
          ranges: [
            {
              start: 0,
              end: header.length,
              kind: header.length ? "header" : "empty",
              narrativeIndex: null,
            },
          ],
        },
        { input, length: text.length, ranges },
      ],
    };
    ledger.push(item);
    const gradeField = field("value", s.grade, [{ blockId: s.marker }]);
    const add = (
      start: number,
      end: number,
      subject: Field,
      semester: Field,
      rule: string,
      anchor?: Hint,
    ) => {
      const ni = narratives.length;
      if (anchor)
        ranges.push({ start: anchor.start, end: anchor.end, kind: "anchor", narrativeIndex: ni });
      const raw = text.slice(start, end),
        bodyState = raw.trim() ? "value" : "missing";
      const segments = start === end ? [] : [{ text: raw, input: { ...input, start, end } }];
      narratives.push({
        kind: p.kind,
        grade: gradeField,
        semester,
        subject,
        association: { rule, verification: "unverified" },
        bodyState,
        segments,
      });
      if (start !== end) ranges.push({ start, end, kind: "body", narrativeIndex: ni });
      if (bodyState === "missing") {
        issue("NARRATIVE_BODY_MISSING", input);
        item.disposition = "partial";
      }
      if (subject.state === "ambiguous") item.disposition = "partial";
    };
    if (p.kind === "individual")
      add(0, text.length, field("not-applicable"), field("not-applicable"), "individual-section");
    else {
      const hs = hints.map((h, i) => ({ h, i })).filter((x) => x.h.blockId === id);
      const parsed: { h: Hint; i: number; name: string; semester: number | null }[] = [];
      let previous = -1,
        invalid = globalInvalid;
      const boundary = (at: number) =>
        !(
          at > 0 &&
          at < text.length &&
          /[\uD800-\uDBFF]/u.test(text[at - 1]) &&
          /[\uDC00-\uDFFF]/u.test(text[at])
        );
      // Geometry is checked before reading title text. Ordered nonoverlapping slices
      // bound the total title scan to the cell length, even for rejected requests.
      if (!invalid)
        for (const { h } of hs) {
          if (
            h.start < 0 ||
            h.end > text.length ||
            h.start >= h.end ||
            h.start < previous ||
            !boundary(h.start) ||
            !boundary(h.end) ||
            (h.start !== 0 && text[h.start - 1] !== "\n" && text[h.start - 1] !== "\r") ||
            (text[h.start - 1] === "\r" && text[h.start] === "\n") ||
            !":：∶﹕".includes(text[h.end - 1])
          ) {
            invalid = true;
            break;
          }
          previous = h.end;
        }
      if (!invalid)
        for (const { h, i } of hs) {
          const title = parseAnchorTitle(text, h.start, h.end);
          if (!title) {
            invalid = true;
            break;
          }
          parsed.push({ h, i, ...title });
        }
      if (!hs.length) issue("ANCHOR_HINT_MISSING", input);
      if (invalid || !hs.length) {
        if (!globalInvalid) for (const { i } of hs) issue("HINT_REJECTED", undefined, i);
        add(0, text.length, field("ambiguous"), field("missing"), "unresolved");
      } else {
        const prefix = parsed[0].h.start;
        if (prefix) {
          if (text.slice(0, prefix).trim())
            add(0, prefix, field("ambiguous"), field("missing"), "unresolved");
          else ranges.push({ start: 0, end: prefix, kind: "empty", narrativeIndex: null });
        }
        // Retain same-name rows with unresolved binding fields: filtering them out
        // would turn an incomplete conflict proof into a positive association.
        const relevant =
          semantic?.gradeTables.filter((t) => {
            const ts = scopes.get(t.blockId);
            return ts?.section === s.section && ts.grade === s.grade;
          }) ?? [];
        const unsupported =
          relevant.some((t) => t.accounting.unsupportedRows > 0) ||
          (!!semantic && semantic.gradeTables.length === 0);
        const rows = relevant.flatMap((t) =>
          t.rows.map((r) => {
            const f = r.fields,
              ts = scopes.get(t.blockId)!;
            return {
              t,
              f,
              name: f.subject.state === "value" ? String(f.subject.value).normalize("NFC") : null,
              bound:
                f.grade.state === "value" &&
                f.grade.value === s.grade &&
                f.grade.inputs.some((i) => i.blockId === ts.marker) &&
                f.subject.state === "value" &&
                f.subject.inputs.length > 0 &&
                f.subjectGroup.state === "value" &&
                f.subjectGroup.inputs.length > 0,
            };
          }),
        );
        for (const [j, a] of parsed.entries()) {
          const ar = { ...input, start: a.h.start, end: a.h.end };
          let subject = field("ambiguous");
          const sameName = rows.filter(
            ({ name, f }) =>
              name === a.name &&
              (a.semester === null ||
                f.semester.state !== "value" ||
                f.semester.value === a.semester),
          );
          const unresolved = sameName.some(
            ({ bound, f }) =>
              !bound ||
              (a.semester !== null && (f.semester.state !== "value" || !f.semester.inputs.length)),
          );
          const matching = sameName.filter(
            ({ bound, f }) =>
              bound &&
              (a.semester === null ||
                (f.semester.state === "value" && f.semester.inputs.length > 0)),
          );
          if (
            !unsupported &&
            !unresolved &&
            matching.length &&
            new Set(
              matching.map(({ t, f }) =>
                JSON.stringify([
                  f.subjectGroup.value,
                  (course!.tableKinds as Record<string, unknown>)[t.blockId],
                ]),
              ),
            ).size === 1
          )
            subject = field("value", a.name, [
              ar,
              ...matching.flatMap(({ f }) => f.subject.inputs),
            ]);
          else {
            issue(
              !semantic
                ? "CATALOGUE_CONTEXT_MISSING"
                : unsupported
                  ? "CATALOGUE_SOURCE_UNSUPPORTED"
                  : unresolved || matching.length
                    ? "SUBJECT_AMBIGUOUS"
                    : a.name.includes("·")
                      ? "JOINT_SUBJECT_DEFERRED"
                      : "SUBJECT_NOT_FOUND",
              ar,
            );
          }
          add(
            a.h.end,
            parsed[j + 1]?.h.start ?? text.length,
            subject,
            a.semester === null
              ? field("missing")
              : field("value", a.semester, [ar, ...matching.flatMap(({ f }) => f.semester.inputs)]),
            "caller-offset-anchor",
            a.h,
          );
        }
      }
    }
    if (!ranges.length) ranges.push({ start: 0, end: 0, kind: "empty", narrativeIndex: null });
  }
  if (!ledger.length) issue("NARRATIVE_INPUT_NOT_FOUND");
  const coverage = {
    scope: "selected-narrative-inputs-only",
    state: "partial" as "partial" | "complete",
    selectedBlocks: ledger.length,
    mappedBlocks: 0,
    partialBlocks: 0,
    excludedBlocks: 0,
    unsupportedBlocks: 0,
    associatedEntries: 0,
    unassignedEntries: 0,
    emptyBodyEntries: 0,
  };
  for (const l of ledger) coverage[`${l.disposition}Blocks`]++;
  for (const n of narratives) {
    if (n.bodyState === "missing") coverage.emptyBodyEntries++;
    else if (
      n.grade.state === "value" &&
      (n.kind === "individual" ? n.subject.state === "not-applicable" : n.subject.state === "value")
    )
      coverage.associatedEntries++;
    else coverage.unassignedEntries++;
  }
  if (
    ledger.length &&
    coverage.mappedBlocks === ledger.length &&
    !coverage.unassignedEntries &&
    !coverage.emptyBodyEntries &&
    !issues.length
  )
    coverage.state = "complete";
  return {
    kind: "trace.local-narrative-unverified",
    mappingVersion: VERSION,
    identity: "unknown",
    sourceVerification: "unverified",
    parentDataDigest,
    contextDigest,
    catalogueVersion: semantic?.mappingVersion ?? null,
    narratives,
    ledger,
    issues,
    coverage,
  };
}
