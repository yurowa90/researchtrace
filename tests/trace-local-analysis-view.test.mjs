// Public synthetic display/address contracts. No student records or I/O by the view API.
import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import "./register.mjs";
const moduleUrl = pathToFileURL(
  resolve(import.meta.dirname, "../lib/trace/record-extract/local-analysis-view.ts"),
);
async function api() {
  try {
    return await import(moduleUrl.href);
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND")
      assert.fail("MISSING_API: display/resolver not implemented; not a behavioral RED");
    throw e;
  }
}
const field = (state, value, raw = "") =>
  Object.freeze({ state, value, raw, rule: "synthetic", inputs: Object.freeze([]) });
const block = (id, raw) =>
  Object.freeze({ id, page: 1, support: "raw", json: JSON.stringify(raw) });
const cells = [{ text: "A🧪B\r\n한글\u202E끝" }, { text: "둘째 셀" }];
const blocks = Object.freeze([
  block("p1-b0", { type: "heading", text: "가상 제목" }),
  block("p1-b1", { type: "table", table: { rows: 1, cols: 2, cells: [cells] } }),
]);
test("local view keeps six field states distinct and never turns missing into zero", async () => {
  const { describeLocalField } = await api();
  const states = ["value", "missing", "invalid", "ambiguous", "not-applicable", "not-calculated"];
  const out = states.map((s) => describeLocalField(field(s, 0, "")));
  assert.equal(out[0].value, "0");
  assert.equal(new Set(out.map((x) => x.state)).size, 6);
  for (const x of out.slice(1)) assert.equal(x.value, "");
  assert.ok(out.every((x) => x.raw === "(빈 칸)"));
  assert.equal(out[1].state, "누락");
  assert.equal(out[2].state, "형식 오류");
});
test("local view preserves unknown state, raw tokens and distribution entries without mutation", async () => {
  const { describeLocalField } = await api();
  const input = field("future-state", 123, "<img src=x>\r\n한글");
  const before = JSON.stringify(input);
  const result = describeLocalField(input);
  assert.equal(result.state, "future-state");
  assert.equal(result.value, "");
  assert.equal(result.raw, input.raw);
  assert.equal(JSON.stringify(input), before);
  const entries = Object.freeze({ A: 20, B: 80 });
  const d = describeLocalField(field("value", entries, "A(20)B(80)"));
  assert.ok(d.value.includes("A: 20") && d.value.includes("B: 80"));
  assert.equal(d.raw, "A(20)B(80)");
});
test("local view keeps source addresses, same-block cells and raw UTF16 ranges exact", async () => {
  const { resolveLocalAnalysisTarget, splitLocalAnalysisText } = await api();
  const before = JSON.stringify(blocks);
  assert.deepEqual(
    resolveLocalAnalysisTarget(blocks, { blockId: "p1-b1", row: 0, col: 0, start: 1, end: 3 }),
    { blockIndex: 1, cellIndex: 0, range: { start: 1, end: 3 } },
  );
  assert.deepEqual(
    resolveLocalAnalysisTarget(blocks, { blockId: "p1-b1", row: 0, col: 1, start: 0, end: 2 }),
    { blockIndex: 1, cellIndex: 1, range: { start: 0, end: 2 } },
  );
  assert.deepEqual(resolveLocalAnalysisTarget(blocks, { blockId: "p1-b0" }), {
    blockIndex: 0,
    cellIndex: 0,
    range: null,
  });
  assert.deepEqual(splitLocalAnalysisText(cells[0].text, { start: 1, end: 3 }), {
    before: "A",
    selected: "🧪",
    after: "B\r\n한글\u202E끝",
  });
  const nfd = "한글".normalize("NFD");
  const text = "앞\r\n" + nfd + "\u202E뒤";
  const start = 3,
    end = 3 + nfd.length;
  const split = splitLocalAnalysisText(text, { start, end });
  assert.equal(split.selected, nfd);
  assert.equal(split.before + split.selected + split.after, text);
  assert.equal(JSON.stringify(blocks), before);
});
test("local view rejects invalid, incomplete and stale addresses without fallback", async () => {
  const { resolveLocalAnalysisTarget } = await api();
  const valid = { blockId: "p1-b1", row: 0, col: 0, start: 0, end: 1 };
  const invalid = [
    null,
    {},
    { ...valid, blockId: "p2-b1" },
    { ...valid, row: 1 },
    { ...valid, col: 2 },
    { ...valid, row: -1 },
    { ...valid, col: NaN },
    { ...valid, row: "0" },
    { ...valid, start: 3, end: 1 },
    { ...valid, end: 1000 },
    { ...valid, start: -1 },
    { ...valid, start: 0.5 },
    { ...valid, end: undefined },
    { blockId: "p1-b1" }, // A table-only address must not silently select its first cell.
    { blockId: "p1-b1", row: 0 },
    { blockId: "p1-b1", col: 0 },
    { blockId: "p1-b0", row: 0, col: 0 },
  ];
  for (const input of invalid) assert.equal(resolveLocalAnalysisTarget(blocks, input), null);
  const replaced = [
    blocks[0],
    block("p1-b1", { type: "table", table: { rows: 1, cols: 1, cells: [[{ text: "" }]] } }),
  ];
  assert.equal(resolveLocalAnalysisTarget(replaced, valid), null);
  let getterCalls = 0;
  const getter = {
    get blockId() {
      getterCalls++;
      return "p1-b1";
    },
    row: 0,
    col: 0,
  };
  assert.equal(resolveLocalAnalysisTarget(blocks, getter), null);
  assert.equal(getterCalls, 0);
});
test("local view fixture analysis inputs resolve to the candidate without promoting verification", async () => {
  const { localFiveContextFixture } =
    await import("./fixtures/record-extract/local-five-context-corpus.mjs");
  const { analyzeLocalJointDraft } =
    await import("../lib/trace/record-extract/local-joint-analysis-store.ts");
  const { resolveLocalAnalysisTarget } = await api();
  const f = await localFiveContextFixture();
  const results = await analyzeLocalJointDraft(f.candidate, f.scope, f.contexts);
  let inputs = [];
  for (const table of results.grade.gradeTables)
    for (const row of table.rows)
      for (const field of Object.values(row.fields)) inputs.push(...field.inputs);
  for (const table of results.grade.gradeTables)
    if (table.summary) inputs.push(...table.summary.credits.inputs);
  for (const table of results.attendance.attendanceTables)
    for (const row of table.rows)
      for (const field of Object.values(row.fields)) inputs.push(...field.inputs);
  for (const n of results.narrative.narratives) {
    for (const s of n.segments) inputs.push(s.input);
    for (const key of ["grade", "semester", "subject"]) inputs.push(...n[key].inputs);
  }
  for (const marker of results.sourceRecordMarkers) inputs.push(marker.input);
  assert.ok(inputs.length > 10);
  for (const input of inputs)
    assert.notEqual(
      resolveLocalAnalysisTarget(f.candidate.blocks, input),
      null,
      JSON.stringify(input),
    );
  assert.equal(results.grade.sourceVerification, "unverified");
  assert.equal(results.narrative.sourceVerification, "unverified");
  assert.equal(f.candidate.seenBlocks.length, 0);
});
