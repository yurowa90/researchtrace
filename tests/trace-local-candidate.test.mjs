import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
const modulePath = "../lib/trace/record-extract/local-candidate.ts";
const scope = { viewerId: "synthetic-teacher", studentId: "synthetic-student" };
const fixture = () => ({
  success: true,
  fileType: "pdf",
  pageCount: 1,
  pages: [{ pageNumber: 1, markdown: "가상 내용" }],
  blocks: [
    {
      type: "paragraph",
      pageNumber: 1,
      text: "가상 세특",
      bbox: { page: 1, x: 1, y: 2, width: 3, height: 4 },
    },
    {
      type: "table",
      pageNumber: 1,
      table: {
        rows: 1,
        cols: 2,
        cells: [
          [
            { text: "0", rowSpan: 1, colSpan: 1 },
            { text: "", rowSpan: 1, colSpan: 1 },
          ],
        ],
        hasHeader: false,
      },
    },
    { type: "image", pageNumber: 1, src: "https://invalid.example/private.png" },
  ],
  metadata: {},
  outline: [],
  warnings: [],
});
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).buffer;
test("local candidate keeps raw values and unknown source without operational provenance", async () => {
  const m = await import(modulePath);
  const input = bytes(fixture());
  const c = await m.adaptLocalKordoc(input, scope);
  assert.equal(c.kind, "trace.local-candidate-draft");
  assert.equal(c.binding.identityVerified, false);
  assert.equal(c.provenance.sourcePdfDigest.status, "unknown");
  assert.equal(c.provenance.sourcePdfDigest.value, null);
  assert.equal(
    c.provenance.inputDigest.value,
    createHash("sha256").update(new Uint8Array(input)).digest("hex"),
  );
  assert.equal(c.blocks.length, 3);
  assert.equal(c.blocks[2].support, "unsupported");
  assert.deepEqual(
    JSON.parse(c.blocks[1].json).table.cells[0].map((x) => x.text),
    ["0", ""],
  );
  assert.equal(reviewDataSchema.safeParse(c).success, false);
  assert.equal(reviewDataSchema.safeParse(JSON.parse(c.blocks[0].json)).success, false);
});
test("local candidate rejects normalized spoof keys at every depth and prototype keys", async () => {
  const m = await import(modulePath);
  for (const key of [
    "sourceRef",
    "SOURCE_REF",
    "ＳｏｕｒｃｅＲｅｆ",
    "source\u200b-ref",
    "identityMatched",
    "reviewed",
    "studentId",
    "__proto__",
    "constructor",
    "provenance",
  ]) {
    const f = fixture();
    f.metadata = JSON.parse('{"nested":{' + JSON.stringify(key) + ":null}}");
    await assert.rejects(m.adaptLocalKordoc(bytes(f), scope), /LOCAL_/);
  }
  const f = fixture();
  f.metadata = { method: "PDF_Text" };
  await assert.rejects(m.adaptLocalKordoc(bytes(f), scope), /LOCAL_/);
  assert.equal({}.reviewed, undefined);
});
test("local candidate bounds before parse and handles fatal UTF8, depth and shape", async () => {
  const m = await import(modulePath);
  for (const data of [
    new Uint8Array(1048577).buffer,
    new Uint8Array([0xc3, 0x28]).buffer,
    new TextEncoder().encode("[".repeat(10000)).buffer,
  ])
    await assert.rejects(m.adaptLocalKordoc(data, scope), /LOCAL_/);
  for (const patch of [
    { success: false },
    { fileType: "docx" },
    { pageCount: 2 },
    { pages: [{ pageNumber: 0, markdown: "" }] },
    { extra: "not allowed" },
  ]) {
    await assert.rejects(m.adaptLocalKordoc(bytes({ ...fixture(), ...patch }), scope), /LOCAL_/);
  }
});
test("local file rejects oversized input before invoking arrayBuffer", async () => {
  const m = await import(modulePath);
  let reads = 0;
  await assert.rejects(
    m.readLocalKordocFile(
      {
        size: 1048577,
        arrayBuffer() {
          reads++;
          throw Error("read");
        },
      },
      scope,
    ),
    /LOCAL_/,
  );
  assert.equal(reads, 0);
});
test("local candidate rejects per-string, block and page overlimits", async () => {
  const m = await import(modulePath);
  for (const f of [
    { ...fixture(), blocks: [{ type: "paragraph", pageNumber: 1, text: "x".repeat(100001) }] },
    {
      ...fixture(),
      blocks: Array.from({ length: 2001 }, () => ({ type: "paragraph", pageNumber: 1, text: "" })),
    },
    {
      ...fixture(),
      pageCount: 301,
      pages: Array.from({ length: 301 }, (_, i) => ({ pageNumber: i + 1, markdown: "" })),
    },
  ])
    await assert.rejects(m.adaptLocalKordoc(bytes(f), scope), /LOCAL_/);
});
test("local candidate canonicalizes benign duplicate JSON text and preserves hostile text inertly", async () => {
  const m = await import(modulePath);
  const f = fixture();
  f.blocks[0].text = "<img src=x onerror=alert(1)>\u202e";
  const c = await m.adaptLocalKordoc(bytes(f), scope);
  assert.equal(JSON.parse(c.blocks[0].json).text, f.blocks[0].text);
  assert.match(m.localDisplayText(c.blocks[0].json), /U\+202E/);
  const duplicate = JSON.stringify(f).replace('"success":true', '"success":false,"success":true');
  assert.equal(
    (await m.adaptLocalKordoc(new TextEncoder().encode(duplicate).buffer, scope)).blocks.length,
    3,
  );
});
test("local store roundtrip is clone isolated, revision bound, and scope isolated", async () => {
  const m = await import(modulePath);
  const c = await m.adaptLocalKordoc(bytes(fixture()), scope),
    store = m.createLocalDraftStore();
  const saved = await store.save(scope, 0, c);
  assert.equal(saved.revision, 1);
  saved.candidate.blocks[0].json = "mutated";
  assert.notEqual(store.read(scope).candidate.blocks[0].json, "mutated");
  assert.equal(store.read({ ...scope, viewerId: "other" }), null);
  await assert.rejects(store.save(scope, 0, c), /LOCAL_CONFLICT/);
  assert.equal(store.read(scope).revision, 1);
  store.dispose();
  assert.equal(store.read(scope), null);
  await assert.rejects(store.save(scope, 0, c), /LOCAL_DISPOSED/);
});
test("local edit invalidates seen marks and changed candidate digest", async () => {
  const m = await import(modulePath);
  let c = await m.adaptLocalKordoc(bytes(fixture()), scope);
  c = await m.markLocalBlock(c, c.blocks[0].id);
  assert.equal(c.seenBlocks.length, 1);
  const edited = await m.editLocalBlock(
    c,
    c.blocks[0].id,
    JSON.stringify({ type: "paragraph", pageNumber: 1, text: "수정 가상 내용" }),
  );
  assert.equal(edited.seenBlocks.length, 0);
  assert.notEqual(edited.contentDigest, c.contentDigest);
  assert.equal(c.seenBlocks.length, 1);
  assert.equal(JSON.parse(c.blocks[0].json).text, "가상 세특");
  await assert.rejects(
    m.editLocalBlock(c, c.blocks[0].id, '{"type":"paragraph","pageNumber":2,"text":"bad"}'),
    /LOCAL_/,
  );
});
test("local store rejects forged, mutated and cross-scope candidate before write", async () => {
  const m = await import(modulePath);
  const c = await m.adaptLocalKordoc(bytes(fixture()), scope),
    store = m.createLocalDraftStore();
  await assert.rejects(store.save(scope, 0, JSON.parse(JSON.stringify(c))), /LOCAL_/);
  await assert.rejects(store.save({ ...scope, studentId: "other" }, 0, c), /LOCAL_/);
  c.blocks[0].json = '{"text":"mutated"}';
  await assert.rejects(store.save(scope, 0, c), /LOCAL_/);
  assert.equal(store.read(scope), null);
});
test("local concurrent saves recheck revision after async hashing", async () => {
  const m = await import(modulePath);
  const c = await m.adaptLocalKordoc(bytes(fixture()), scope),
    store = m.createLocalDraftStore();
  const out = await Promise.allSettled([store.save(scope, 0, c), store.save(scope, 0, c)]);
  assert.equal(out.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(store.read(scope).revision, 1);
});
test("local edit rechecks the total candidate cell budget", async () => {
  const m = await import(modulePath),
    f = fixture();
  f.blocks = [
    {
      type: "table",
      pageNumber: 1,
      table: {
        rows: 100,
        cols: 200,
        cells: Array.from({ length: 100 }, () => Array.from({ length: 200 }, () => ({ text: "" }))),
        hasHeader: false,
      },
    },
    { type: "paragraph", pageNumber: 1, text: "" },
  ];
  const c = await m.adaptLocalKordoc(bytes(f), scope);
  await assert.rejects(
    m.editLocalBlock(
      c,
      c.blocks[1].id,
      JSON.stringify({
        type: "table",
        pageNumber: 1,
        table: { rows: 1, cols: 1, cells: [[{ text: "" }]], hasHeader: false },
      }),
    ),
    /LOCAL_CELL_LIMIT/,
  );
});
test("local dispose during pending save cannot restore drafts", async () => {
  const m = await import(modulePath),
    c = await m.adaptLocalKordoc(bytes(fixture()), scope),
    store = m.createLocalDraftStore();
  const saving = store.save(scope, 0, c);
  store.dispose();
  await assert.rejects(saving, /LOCAL_DISPOSED/);
  assert.equal(store.read(scope), null);
});
