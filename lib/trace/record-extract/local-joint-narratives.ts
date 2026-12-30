// Pure, conditional, unverified joint-subject proposals. No I/O or source approval.
import { analyzeLocalNarratives } from "./local-narrative";
import {
  analyzeLocalSemantic,
  type SemanticField,
  type SemanticGradeTable,
} from "./local-semantic";
const BYTE_LIMIT = 65536;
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
  uniqueKeys(text);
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

const VERSION = "TRACE-local-joint-narratives-1";
const idPattern = /^p[1-9]\d*-b(?:0|[1-9]\d*)$/u;
type Base = Awaited<ReturnType<typeof analyzeLocalNarratives>>;
type Input = Base["narratives"][number]["segments"][number]["input"];
type Field = Base["narratives"][number]["grade"];
type Anchor = Required<Input>;
type Scope = { section: number; grade: number | null; marker: string | null };
type JointContext = {
  parentDataDigest: string;
  narrativeContextDigest: string;
  excludedCatalogueTables: { blockId: string; reason: "caller-non-catalogue-unverified" }[];
};
type Candidate = { narrativeIndex: number; anchor: Anchor; scopeKey: string };
type Title = { text: string; input: Anchor; name: string };
type CatalogueRow = {
  table: SemanticGradeTable;
  fields: Record<string, SemanticField>;
  bound: boolean;
  tableKind: unknown;
};
type Catalogue = {
  names: Map<string, CatalogueRow[]>;
  tables: string[];
  exclusions: string[];
  collisionNames: Set<string>;
  foldedNames: Map<string, Set<string>>;
  nameUnresolved: boolean;
  unsupported: boolean;
  unaccounted: boolean;
};
type Joint = {
  narrativeIndex: number;
  anchor: Anchor;
  association: { rule: string; verification: "unverified" };
  grade: Field;
  semester: Field;
  segment: Base["narratives"][number]["segments"][number];
  subjects: {
    title: { text: string; input: Anchor };
    subject: Field;
    subjectGroup: SemanticField;
    tableKind: unknown;
  }[];
  relianceOnExclusions: string[];
};
const scopeKey = (s: Scope) => `${s.section}/${s.grade}`;
// Folding is used only to reject suspicious exclusions, never to associate names.
const collisionKey = (s: string) => s.normalize("NFC").replace(/\s/gu, "");
function parseContext(text: string): JointContext {
  const c = obj(boundedJson(text));
  if (
    !c ||
    Object.keys(c).sort().join(",") !==
      "excludedCatalogueTables,narrativeContextDigest,parentDataDigest" ||
    ![c.parentDataDigest, c.narrativeContextDigest].every(
      (v) => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v),
    ) ||
    !Array.isArray(c.excludedCatalogueTables) ||
    c.excludedCatalogueTables.length > 2000
  )
    fail("JOINT_CONTEXT_INVALID");
  for (const value of c.excludedCatalogueTables) {
    const e = obj(value);
    if (
      !e ||
      Object.keys(e).sort().join(",") !== "blockId,reason" ||
      typeof e.blockId !== "string" ||
      !idPattern.test(e.blockId) ||
      e.reason !== "caller-non-catalogue-unverified"
    )
      fail("JOINT_CONTEXT_INVALID");
  }
  return c as JointContext;
}
// Keep the base API's strict section/grade grammar, including heading resets.
function strictScopes(blocks: Record<string, unknown>[]) {
  const scopes = new Map<string, Scope>();
  let section = 0,
    active = false,
    grade: number | null = null,
    marker: string | null = null;
  for (const [i, b] of blocks.entries()) {
    const id = `p${b.pageNumber}-b${i}`;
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
  return scopes;
}
function sameInput(a: Input, b: Input) {
  return (
    a.blockId === b.blockId &&
    a.row === b.row &&
    a.col === b.col &&
    a.start === b.start &&
    a.end === b.end
  );
}
function rawTitle(text: string, anchor: Anchor): Title {
  let start = anchor.start,
    end = anchor.end - 1;
  while (start < end && /[ \t]/u.test(text[start])) start++;
  for (const prefix of ["(1학기)", "(2학기)", "1학기", "2학기"])
    if (text.startsWith(prefix, start)) {
      start += prefix.length;
      break;
    }
  while (start < end && /[ \t]/u.test(text[start])) start++;
  while (end > start && /[ \t]/u.test(text[end - 1])) end--;
  return titlePart(text, anchor, start, end);
}
function titlePart(text: string, anchor: Anchor, start: number, end: number): Title {
  while (start < end && /[ \t]/u.test(text[start])) start++;
  while (end > start && /[ \t]/u.test(text[end - 1])) end--;
  const raw = text.slice(start, end);
  return { text: raw, input: { ...anchor, start, end }, name: raw.normalize("NFC") };
}
function cuts(text: string, title: Title): [Title, Title][] {
  const result: [Title, Title][] = [];
  if (title.text.length > 256) return result;
  for (let at = title.input.start; at < title.input.end; at++) {
    if (text[at] !== "\u00B7") continue;
    const a = titlePart(text, title.input, title.input.start, at);
    const b = titlePart(text, title.input, at + 1, title.input.end);
    if (a.name && b.name && a.name.length <= 120 && b.name.length <= 120) result.push([a, b]);
  }
  return result;
}

export async function analyzeLocalJointNarratives(
  dataJson: string,
  narrativeContextJson: string,
  jointContextJson: string,
) {
  // The frozen API must throw first, using exactly the caller's original strings.
  const base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  const context = parseContext(jointContextJson);
  const issues: { code: string; narrativeIndex: number | null }[] = [];
  const issue = (code: string, narrativeIndex: number | null = null) => {
    if (!issues.some((i) => i.code === code && i.narrativeIndex === narrativeIndex))
      issues.push({ code, narrativeIndex });
  };
  const data = JSON.parse(dataJson) as { blocks: Record<string, unknown>[] };
  const request = JSON.parse(narrativeContextJson) as {
    blockKinds: Record<string, string>;
    anchorHints: Anchor[];
    courseContext?: { curriculum?: number; tableKinds: Record<string, string> };
  };
  const scopes = strictScopes(data.blocks);
  const byId = new Map(data.blocks.map((b, i) => [`p${b.pageNumber}-b${i}`, b]));
  const profiles = new Map<string, ReturnType<typeof profile>>();
  for (const [id, b] of byId) profiles.set(id, profile(b));
  const candidates: Candidate[] = [];
  for (const [narrativeIndex] of base.narratives.entries()) {
    for (const ledger of base.ledger) {
      if (!("cells" in ledger)) continue;
      for (const cell of ledger.cells)
        for (const range of cell.ranges) {
          if (range.narrativeIndex !== narrativeIndex || range.kind !== "anchor") continue;
          const anchor = { ...cell.input, start: range.start, end: range.end } as Anchor;
          if (
            !base.issues.some(
              (i) => i.code === "JOINT_SUBJECT_DEFERRED" && i.input && sameInput(i.input, anchor),
            )
          )
            continue;
          candidates.push({
            narrativeIndex,
            anchor,
            scopeKey: scopeKey(scopes.get(anchor.blockId)!),
          });
        }
    }
  }
  const jointContextDigest = await digest(
    "trace.narrative.joint.context.v1\n" + canonical(context),
  );
  const bound =
    context.parentDataDigest === base.parentDataDigest &&
    context.narrativeContextDigest === base.contextDigest;
  if (!bound) issue("JOINT_BINDING_MISMATCH");
  const semantic =
    bound && request.courseContext
      ? await analyzeLocalSemantic(dataJson, canonical(request.courseContext))
      : null;
  if (semantic && semantic.mappingVersion !== base.catalogueVersion)
    issue("CATALOGUE_VERSION_MISMATCH");
  const catalogues = new Map<string, Catalogue>();
  const catalogue = (key: string) => {
    let c = catalogues.get(key);
    if (!c) {
      c = {
        names: new Map(),
        tables: [],
        exclusions: [],
        collisionNames: new Set(),
        foldedNames: new Map(),
        nameUnresolved: false,
        unsupported: false,
        unaccounted: false,
      };
      catalogues.set(key, c);
    }
    return c;
  };
  const semanticTables = new Map(semantic?.gradeTables.map((t) => [t.blockId, t]) ?? []);
  for (const table of semanticTables.values()) {
    const s = scopes.get(table.blockId)!;
    if (!s.section || s.grade === null) issue("CATALOGUE_SCOPE_DIVERGENT");
    const c = catalogue(scopeKey(s));
    c.unsupported ||= table.profile === "unsupported" || table.accounting.unsupportedRows > 0;
    for (const row of table.rows) {
      const f = row.fields;
      // Index all value names before applying any semester or binding filters.
      if (f.subject.state !== "value" || typeof f.subject.value !== "string") {
        c.nameUnresolved = true;
        continue;
      }
      const name = f.subject.value.normalize("NFC");
      const rows = c.names.get(name) ?? [];
      rows.push({
        table,
        fields: f,
        tableKind: request.courseContext?.tableKinds[table.blockId],
        bound:
          f.grade.state === "value" &&
          f.grade.value === s.grade &&
          f.grade.inputs.some((i) => i.blockId === s.marker) &&
          f.subject.inputs.length > 0 &&
          f.subjectGroup.state === "value" &&
          f.subjectGroup.inputs.length > 0,
      });
      c.names.set(name, rows);
      c.collisionNames.add(collisionKey(name));
      const variants = c.foldedNames.get(collisionKey(name)) ?? new Set<string>();
      variants.add(name);
      c.foldedNames.set(collisionKey(name), variants);
    }
  }
  if (semantic?.issues.some((i) => i.code === "CONTEXT_TABLE_UNMATCHED"))
    issue("CATALOGUE_CONTEXT_INCONSISTENT");
  for (const [id, b] of byId)
    if (b.type === "table") catalogue(scopeKey(scopes.get(id)!)).tables.push(id);
  const titles = new Map<number, { title: Title; cuts: [Title, Title][] }>();
  const requestedScopes = new Set(candidates.map((c) => c.scopeKey));
  for (const candidate of candidates) {
    const text = profiles.get(candidate.anchor.blockId)!.texts[1];
    const title = rawTitle(text, candidate.anchor),
      parts = cuts(text, title);
    titles.set(candidate.narrativeIndex, { title, cuts: parts });
    const names = catalogue(candidate.scopeKey).collisionNames;
    names.add(collisionKey(title.name));
    for (const pair of parts) for (const p of pair) names.add(collisionKey(p.name));
  }
  const excluded = new Set<string>();
  const semanticIssues = new Map<string, string[]>();
  for (const i of semantic?.issues ?? [])
    if (i.blockId) {
      const codes = semanticIssues.get(i.blockId) ?? [];
      codes.push(i.code);
      semanticIssues.set(i.blockId, codes);
    }
  let previousIndex = -1;
  for (const e of context.excludedCatalogueTables) {
    const b = byId.get(e.blockId),
      s = scopes.get(e.blockId);
    const index = Number(e.blockId.split("-b")[1]);
    const codes = semanticIssues.get(e.blockId) ?? [];
    if (
      !b ||
      b.type !== "table" ||
      !s ||
      !requestedScopes.has(scopeKey(s)) ||
      index <= previousIndex ||
      excluded.has(e.blockId) ||
      semanticTables.has(e.blockId) ||
      Object.hasOwn(request.blockKinds, e.blockId) ||
      Object.hasOwn(request.courseContext?.tableKinds ?? {}, e.blockId) ||
      profiles.get(e.blockId) ||
      !codes.length ||
      codes.some((code) => code !== "SECTION_UNSUPPORTED")
    ) {
      issue("JOINT_EXCLUSION_INVALID");
    } else {
      const c = catalogue(scopeKey(s));
      excluded.add(e.blockId);
      c.exclusions.push(e.blockId);
      // SECTION_UNSUPPORTED alone is emitted only after semantic grid validation.
      const table = b.table as { cells: { text: string }[][] };
      for (const row of table.cells)
        for (const cell of row)
          if (c.collisionNames.has(collisionKey(cell.text))) issue("EXCLUSION_NAME_COLLISION");
    }
    previousIndex = index;
  }
  for (const c of catalogues.values())
    c.unaccounted = c.tables.some(
      (id) => !semanticTables.has(id) && !profiles.get(id) && !excluded.has(id),
    );
  const joints: Joint[] = [];
  // Binding/scope/exclusion defects invalidate the batch, including earlier candidates.
  const globallyInvalid = issues.length > 0;
  if (!globallyInvalid)
    for (const candidate of candidates) {
      const { narrativeIndex: ni, anchor } = candidate;
      const n = base.narratives[ni],
        s = scopes.get(anchor.blockId)!;
      const c = catalogue(candidate.scopeKey),
        parsed = titles.get(ni)!;
      const segment = n.segments[0];
      if (
        n.kind !== "subject" ||
        n.association.rule !== "caller-offset-anchor" ||
        n.bodyState !== "value" ||
        n.segments.length !== 1 ||
        !segment ||
        segment.input.blockId !== anchor.blockId ||
        segment.input.row !== anchor.row ||
        segment.input.col !== anchor.col ||
        segment.input.start !== anchor.end ||
        !request.anchorHints.some((h) => sameInput(h, anchor)) ||
        n.grade.state !== "value" ||
        n.grade.value !== s.grade ||
        !n.grade.inputs.some((i) => i.blockId === s.marker)
      ) {
        issue("JOINT_CANDIDATE_INVALID", ni);
        continue;
      }
      if (parsed.title.text.length > 256) {
        issue("JOINT_TITLE_LIMIT", ni);
        continue;
      }
      if (c.unaccounted) {
        issue("JOINT_CATALOGUE_UNACCOUNTED", ni);
        continue;
      }
      if (c.nameUnresolved) {
        issue("JOINT_CATALOGUE_NAME_UNRESOLVED", ni);
        continue;
      }
      if (c.foldedNames.has(collisionKey(parsed.title.name))) {
        issue("JOINT_FULL_NAME_REGISTERED", ni);
        continue;
      }
      // A possible folded alternative cannot disappear from the negative proof.
      // Folding only rejects ambiguity; positive associations still require exact NFC.
      if (
        parsed.cuts.some(([a, b]) => {
          const av = c.foldedNames.get(collisionKey(a.name));
          const bv = c.foldedNames.get(collisionKey(b.name));
          return av && bv && (av.size > 1 || !av.has(a.name) || bv.size > 1 || !bv.has(b.name));
        })
      ) {
        issue("JOINT_COMPONENT_VARIANT", ni);
        continue;
      }
      const decompositions = parsed.cuts.filter(
        ([a, b]) => a.name !== b.name && c.names.has(a.name) && c.names.has(b.name),
      );
      if (decompositions.length !== 1) {
        issue(
          decompositions.length ? "JOINT_DECOMPOSITION_MULTIPLE" : "JOINT_DECOMPOSITION_NONE",
          ni,
        );
        continue;
      }
      if (c.unsupported) {
        issue("JOINT_CATALOGUE_UNSUPPORTED", ni);
        continue;
      }
      const parts = decompositions[0];
      const allRows = parts.map((p) => c.names.get(p.name)!);
      const explicit = n.semester.state === "value";
      if (
        allRows.some((rows) =>
          rows.some(
            (r) =>
              !r.bound ||
              (explicit &&
                (r.fields.semester.state !== "value" || !r.fields.semester.inputs.length)),
          ),
        )
      ) {
        issue("JOINT_COMPONENT_UNRESOLVED", ni);
        continue;
      }
      const matching = allRows.map((rows) =>
        rows.filter((r) => !explicit || r.fields.semester.value === n.semester.value),
      );
      if (matching.some((rows) => !rows.length)) {
        issue("JOINT_COMPONENT_UNRESOLVED", ni);
        continue;
      }
      const groupKinds = new Set(
        matching.flatMap((rows) =>
          rows.map((r) => canonical([r.fields.subjectGroup.value, r.tableKind])),
        ),
      );
      if (groupKinds.size !== 1) {
        issue("JOINT_COMPONENT_GROUP_CONFLICT", ni);
        continue;
      }
      joints.push({
        narrativeIndex: ni,
        anchor,
        association: { rule: "joint-exact-catalogue", verification: "unverified" },
        grade: n.grade,
        semester: explicit
          ? {
              state: "value",
              value: n.semester.value,
              inputs: [
                anchor,
                ...matching.flatMap((rows) => rows.flatMap((r) => r.fields.semester.inputs)),
              ],
            }
          : n.semester,
        segment,
        subjects: parts.map((p, index) => ({
          title: { text: p.text, input: p.input },
          subject: {
            state: "value",
            value: p.name,
            inputs: [p.input, ...matching[index].flatMap((r) => r.fields.subject.inputs)],
          },
          subjectGroup: matching[index][0].fields.subjectGroup,
          tableKind: matching[index][0].tableKind,
        })),
        relianceOnExclusions: c.exclusions,
      });
    }
  const material = {
    mappingVersion: VERSION,
    baseMappingVersion: base.mappingVersion,
    catalogueVersion: semantic?.mappingVersion ?? base.catalogueVersion,
    parentDataDigest: base.parentDataDigest,
    contextDigest: base.contextDigest,
    catalogueParentDataDigest: semantic?.parentDataDigest ?? null,
    catalogueContextDigest: semantic?.contextDigest ?? null,
    jointContextDigest,
    joints,
    issues,
    coverage: {
      scope: "selected-joint-candidates-only",
      candidates: candidates.length,
      joined: joints.length,
      deferred: candidates.length - joints.length,
      state:
        candidates.length > 0 && joints.length === candidates.length && !issues.length
          ? "complete"
          : "partial",
    },
    excludedCatalogueInputs: context.excludedCatalogueTables.map((e) => ({ blockId: e.blockId })),
    assumptions: context.excludedCatalogueTables.length
      ? ["caller-declared-non-catalogue-unverified"]
      : [],
  };
  const jointDigest = await digest("trace.narrative.joint.v1\n" + canonical(material));
  return {
    kind: "trace.local-joint-narratives-unverified",
    identity: "unknown",
    sourceVerification: "unverified",
    ...material,
    jointDigest,
  };
}
