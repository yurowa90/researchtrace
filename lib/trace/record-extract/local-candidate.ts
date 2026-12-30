// Local unverified IR drafts. Not an operational extraction or ReviewDataV2.
export type LocalScope = { viewerId: string; studentId: string };
type Observation = {
  status: "observed" | "claimed_unverified" | "unknown";
  value: string | number | null;
};
export type LocalBlock = {
  id: string;
  page: number;
  type: string;
  support: "raw" | "unsupported";
  json: string;
};
export type LocalCandidate = {
  kind: "trace.local-candidate-draft";
  schemaVersion: "local-1";
  binding: LocalScope & { method: "user_selected"; identityVerified: false };
  provenance: {
    adapter: Observation;
    producerVersion: Observation;
    inputDigest: Observation;
    inputByteLength: Observation;
    sourcePdfDigest: Observation;
  };
  inputJson: string;
  blocks: LocalBlock[];
  contentDigest: string;
  seenBlocks: string[];
};
export type LocalSavedDraft = { revision: number; candidate: LocalCandidate };
const minted = new WeakSet<object>();
const MAX_BYTES = 1_048_576;
const fail = (code: string): never => {
  throw new Error("LOCAL_" + code);
};
const keyForm = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_\-\s\p{Cf}]/gu, "");
const reserved = new Set([
  "sourceref",
  "reviewdata",
  "identitymatched",
  "reviewed",
  "confirmedfields",
  "provenance",
  "studentid",
  "viewerid",
  "adapterid",
  "proto",
  "constructor",
  "prototype",
]);
function captureScope(scope: LocalScope): LocalScope {
  const snapshot = { viewerId: scope?.viewerId, studentId: scope?.studentId };
  if (
    ![snapshot.viewerId, snapshot.studentId].every(
      (v) => typeof v === "string" && v.length > 0 && v.length <= 200,
    )
  )
    fail("SCOPE");
  return snapshot;
}
function scopeKey(scope: LocalScope) {
  const captured = captureScope(scope);
  return JSON.stringify([captured.viewerId, captured.studentId]);
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("SHAPE");
  return value as Record<string, unknown>;
}
function depthCheck(text: string) {
  let depth = 0,
    quoted = false,
    escaped = false;
  for (const c of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{" || c === "[") {
      if (++depth > 32) fail("DEPTH");
    } else if (c === "}" || c === "]") {
      if (--depth < 0) fail("JSON");
    }
  }
}
function scan(value: unknown) {
  const stack: unknown[] = [value];
  let nodes = 0,
    cells = 0;
  while (stack.length) {
    const v = stack.pop();
    if (++nodes > 200_000) fail("NODES");
    if (typeof v === "string" && v.length > 100_000) fail("TEXT_LIMIT");
    if (typeof v === "number" && !Number.isFinite(v)) fail("NUMBER");
    if (!v || typeof v !== "object") continue;
    if (Array.isArray(v)) {
      for (const child of v) stack.push(child);
      continue;
    }
    for (const [key, child] of Object.entries(v)) {
      const k = keyForm(key);
      if (reserved.has(k) || k.startsWith("reviewdata") || key === "__proto__") fail("SPOOF");
      if (
        (k === "source" || k === "method") &&
        typeof child === "string" &&
        keyForm(child) === "pdftext"
      )
        fail("SPOOF");
      if (
        (k === "rowspan" || k === "colspan") &&
        (!Number.isSafeInteger(child) || (child as number) < 1 || (child as number) > 1000)
      )
        fail("SPAN");
      if (k === "cells" && Array.isArray(child))
        for (const row of child) {
          if (!Array.isArray(row)) fail("CELLS");
          cells += row.length;
          if (cells > 20_000) fail("CELL_LIMIT");
        }
      stack.push(key, child);
    }
  }
}
function parseJson(text: string): unknown {
  if (new TextEncoder().encode(text).byteLength > MAX_BYTES) fail("SIZE");
  depthCheck(text);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail("JSON");
  }
  scan(value);
  return value;
}
function block(value: unknown, index: number, pages: Set<number>): LocalBlock {
  const b = record(value);
  if (
    typeof b.type !== "string" ||
    !b.type.length ||
    b.type.length > 80 ||
    !Number.isSafeInteger(b.pageNumber) ||
    !pages.has(b.pageNumber as number)
  )
    fail("BLOCK");
  if (b.bbox !== undefined)
    for (const number of Object.values(record(b.bbox)))
      if (
        typeof number !== "number" ||
        !Number.isFinite(number) ||
        number < 0 ||
        number > 10_000_000
      )
        fail("BBOX");
  const known = ["paragraph", "heading", "table", "list"].includes(b.type as string);
  if (["paragraph", "heading"].includes(b.type as string) && typeof b.text !== "string")
    fail("BLOCK_TEXT");
  if (b.type === "table") {
    const t = record(b.table);
    if (
      !Array.isArray(t.cells) ||
      !Number.isSafeInteger(t.rows) ||
      !Number.isSafeInteger(t.cols) ||
      (t.rows as number) < 1 ||
      (t.cols as number) < 1 ||
      (t.rows as number) * (t.cols as number) > 20_000 ||
      t.cells.length !== t.rows
    )
      fail("TABLE");
    for (const row of t.cells as unknown[]) {
      if (!Array.isArray(row) || row.length !== t.cols) fail("TABLE");
      for (const c of row as unknown[]) if (typeof record(c).text !== "string") fail("CELL_TEXT");
    }
  }
  return {
    id: "p" + b.pageNumber + "-b" + index,
    page: b.pageNumber as number,
    type: b.type as string,
    support: known ? "raw" : "unsupported",
    json: JSON.stringify(value),
  };
}
async function sha(text: string | ArrayBuffer) {
  const data = typeof text === "string" ? new TextEncoder().encode(text) : text;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
const core = (c: LocalCandidate) =>
  JSON.stringify({
    kind: c.kind,
    schemaVersion: c.schemaVersion,
    binding: c.binding,
    provenance: c.provenance,
    inputJson: c.inputJson,
    blocks: c.blocks,
    seenBlocks: c.seenBlocks,
  });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
async function check(c: LocalCandidate): Promise<LocalCandidate> {
  if (!c || !minted.has(c)) fail("CANDIDATE");
  const snapshot = copy(c);
  if (
    snapshot.kind !== "trace.local-candidate-draft" ||
    snapshot.binding.identityVerified !== false ||
    snapshot.contentDigest !== (await sha(core(snapshot)))
  )
    fail("CANDIDATE");
  if (
    new Set(snapshot.seenBlocks).size !== snapshot.seenBlocks.length ||
    snapshot.seenBlocks.some((id) => !snapshot.blocks.some((b) => b.id === id))
  )
    fail("MARK");
  return snapshot;
}
async function mint(c: LocalCandidate) {
  c.contentDigest = await sha(core(c));
  minted.add(c);
  return c;
}
export async function adaptLocalKordoc(
  input: ArrayBuffer,
  scope: LocalScope,
): Promise<LocalCandidate> {
  scope = captureScope(scope);
  if (!(input instanceof ArrayBuffer) || input.byteLength > MAX_BYTES) fail("SIZE");
  const byteLength = input.byteLength;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    fail("UTF8");
  }
  if (text!.startsWith("\uFEFF")) text = text!.slice(1);
  const ir = record(parseJson(text!));
  const allowed = new Set([
    "success",
    "fileType",
    "markdown",
    "blocks",
    "metadata",
    "pageQuality",
    "qualitySummary",
    "pages",
    "pageCount",
    "outline",
    "warnings",
  ]);
  if (
    Object.keys(ir).some((k) => !allowed.has(k)) ||
    ir.success !== true ||
    ir.fileType !== "pdf" ||
    !Number.isSafeInteger(ir.pageCount) ||
    (ir.pageCount as number) < 1 ||
    (ir.pageCount as number) > 300 ||
    !Array.isArray(ir.pages) ||
    ir.pages.length !== ir.pageCount ||
    !Array.isArray(ir.blocks) ||
    ir.blocks.length > 2000
  )
    fail("ROOT");
  const pages = new Set<number>();
  for (const item of ir.pages as unknown[]) {
    const p = record(item);
    if (
      !Number.isSafeInteger(p.pageNumber) ||
      (p.pageNumber as number) < 1 ||
      (p.pageNumber as number) > (ir.pageCount as number) ||
      pages.has(p.pageNumber as number) ||
      typeof p.markdown !== "string"
    )
      fail("PAGES");
    pages.add(p.pageNumber as number);
  }
  const ids = new Set<unknown>();
  for (const value of ir.blocks as unknown[]) {
    const b = record(value);
    if (b.id !== undefined) {
      if (ids.has(b.id)) fail("DUPLICATE_ID");
      ids.add(b.id);
    }
  }
  const inputDigest = await sha(input);
  return mint({
    kind: "trace.local-candidate-draft",
    schemaVersion: "local-1",
    binding: {
      viewerId: scope.viewerId,
      studentId: scope.studentId,
      method: "user_selected",
      identityVerified: false,
    },
    provenance: {
      adapter: { status: "observed", value: "TRACE-local-kordoc-1" },
      producerVersion: { status: "claimed_unverified", value: "kordoc-4.21.31-user-selected" },
      inputDigest: { status: "observed", value: inputDigest },
      inputByteLength: { status: "observed", value: byteLength },
      sourcePdfDigest: { status: "unknown", value: null },
    },
    inputJson: JSON.stringify(ir),
    blocks: (ir.blocks as unknown[]).map((b, i) => block(b, i, pages)),
    contentDigest: "",
    seenBlocks: [],
  });
}
export async function readLocalKordocFile(
  file: { size: number; arrayBuffer(): Promise<ArrayBuffer> },
  scope: LocalScope,
) {
  scope = captureScope(scope);
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_BYTES) fail("SIZE");
  return adaptLocalKordoc(await file.arrayBuffer(), scope);
}
export async function editLocalBlock(c: LocalCandidate, id: string, json: string) {
  c = await check(c);
  const index = c.blocks.findIndex((b) => b.id === id);
  if (index < 0) fail("BLOCK_ID");
  const parsed = parseJson(json);
  const page = c.blocks[index].page;
  const updated = block(parsed, index, new Set([page]));
  const next = copy(c);
  next.blocks[index] = updated;
  next.seenBlocks = [];
  if (new TextEncoder().encode(core(next)).byteLength > 4 * MAX_BYTES) fail("SIZE");
  scan(next.blocks.map((b) => parseJson(b.json)));
  return mint(next);
}
export async function markLocalBlock(c: LocalCandidate, id: string) {
  c = await check(c);
  if (!c.blocks.some((b) => b.id === id)) fail("BLOCK_ID");
  const next = copy(c);
  next.seenBlocks = [...new Set([...next.seenBlocks, id])];
  return mint(next);
}
// Project current editable blocks without changing the immutable imported IR.
// This is an unverified analysis input, never an operational record.
export async function materializeLocalAnalysisInput(
  candidate: LocalCandidate,
  scope: LocalScope,
): Promise<string> {
  const requestedKey = scopeKey(scope);
  const snapshot = await check(candidate);
  if (scopeKey(snapshot.binding) !== requestedKey) fail("SCOPE");
  const ir = record(parseJson(snapshot.inputJson));
  if (
    ir.success !== true ||
    ir.fileType !== "pdf" ||
    !Number.isSafeInteger(ir.pageCount) ||
    (ir.pageCount as number) < 1 ||
    (ir.pageCount as number) > 300 ||
    !Array.isArray(ir.pages) ||
    ir.pages.length !== ir.pageCount ||
    !Array.isArray(ir.blocks) ||
    ir.blocks.length > 2000 ||
    ir.blocks.length !== snapshot.blocks.length
  )
    fail("ROOT");
  const pages = new Set<number>();
  for (const item of ir.pages as unknown[]) {
    const p = record(item);
    if (
      !Number.isSafeInteger(p.pageNumber) ||
      (p.pageNumber as number) < 1 ||
      (p.pageNumber as number) > (ir.pageCount as number) ||
      pages.has(p.pageNumber as number) ||
      typeof p.markdown !== "string"
    )
      fail("PAGES");
    pages.add(p.pageNumber as number);
  }
  const ids = new Set<unknown>();
  const originalBlocks = ir.blocks as unknown[];
  const blocks = snapshot.blocks.map((current, index) => {
    const original = block(originalBlocks[index], index, pages);
    const parsed = parseJson(current.json);
    const projected = block(parsed, index, new Set([original.page]));
    if (
      projected.id !== current.id ||
      projected.page !== current.page ||
      projected.type !== current.type ||
      projected.support !== current.support
    )
      fail("BLOCK");
    const raw = record(parsed);
    if (raw.id !== undefined) {
      if (ids.has(raw.id)) fail("DUPLICATE_ID");
      ids.add(raw.id);
    }
    return parsed;
  });
  const result = JSON.stringify({ ...ir, blocks });
  if (new TextEncoder().encode(result).byteLength > 4 * MAX_BYTES) fail("SIZE");
  depthCheck(result);
  scan(JSON.parse(result));
  return result;
}
export function localDisplayText(text: string) {
  return text.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069]/gu,
    (c) => "[U+" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + "]",
  );
}
export function createLocalDraftStore() {
  const data = new Map<string, LocalSavedDraft>();
  let disposed = false;
  return {
    read(scope: LocalScope): LocalSavedDraft | null {
      if (disposed) return null;
      const value = data.get(scopeKey(scope));
      if (!value) return null;
      const result = copy(value);
      minted.add(result.candidate);
      return result;
    },
    async save(
      scope: LocalScope,
      expectedRevision: number,
      candidate: LocalCandidate,
    ): Promise<LocalSavedDraft> {
      if (disposed) fail("DISPOSED");
      const key = scopeKey(scope);
      candidate = await check(candidate);
      if (disposed) fail("DISPOSED");
      if (scopeKey(candidate.binding) !== key) fail("SCOPE");
      const previous = data.get(key);
      if (expectedRevision !== (previous?.revision ?? 0)) fail("CONFLICT");
      const saved = { revision: expectedRevision + 1, candidate: copy(candidate) };
      data.set(key, saved);
      const result = copy(saved);
      minted.add(result.candidate);
      return result;
    },
    dispose() {
      disposed = true;
      data.clear();
    },
  };
}
