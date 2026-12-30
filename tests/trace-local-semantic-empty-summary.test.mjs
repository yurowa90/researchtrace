// Public synthetic pretests for summary values without comparable course rows.
// No product, shared fixture, cross-table association or operational approval.
import test from "node:test";
import assert from "node:assert/strict";
import { analyzeLocalSemantic } from "../lib/trace/record-extract/local-semantic.ts";
import {
  semanticHeaders,
  semanticRawFixture,
} from "./fixtures/record-extract/local-semantic-corpus.mjs";

const NEW_CODE = "SUMMARY_WITHOUT_COURSE_ROWS";
const TARGET = "p1-b2";
const countKeys = [
  "totalRows",
  "headerRows",
  "candidateRows",
  "unsupportedRows",
  "emptyRows",
  "summaryRows",
];
const cell = (text = "", colSpan = 1) => ({ text, rowSpan: 1, colSpan });
const course = (credits = "2") =>
  [
    "1",
    "수학",
    "공개 가상 과목",
    credits,
    "85/70.1",
    "A",
    "A(20)B(20)C(20)D(20)E(20)",
    "3",
    "120",
    "",
  ].map((text) => cell(text));
const summary = (raw, width = 10) =>
  Array.from({ length: width }, (_, col) =>
    cell(col === 0 ? "이수학점합계" : col === 3 ? raw : "", col === 0 ? 3 : 1),
  );
function table(body, completion = false) {
  const header = completion ? semanticHeaders.completion2022 : semanticHeaders.main2022;
  return {
    type: "table",
    pageNumber: 1,
    table: {
      rows: body.length + 1,
      cols: header.length,
      hasHeader: true,
      cells: [header.map((text) => cell(text)), ...body],
    },
  };
}
function fixture(body, completion = false) {
  const data = semanticRawFixture();
  data.blocks = [...data.blocks.slice(0, 2), table(body, completion)];
  return data;
}
function conserved(result) {
  assert.equal(result.kind, "trace.local-semantic-unverified");
  assert.equal(result.mappingVersion, "TRACE-local-semantic-1");
  assert.equal(result.identity, "unknown");
  assert.equal(result.sourceVerification, "unverified");
  assert.equal(result.coverage.scope, "grade-tables-only");
  for (const item of result.gradeTables) {
    const actual = Object.fromEntries(countKeys.map((key) => [key, 0]));
    const disposition = {
      header: "headerRows",
      candidate: "candidateRows",
      unsupported: "unsupportedRows",
      empty: "emptyRows",
      summary: "summaryRows",
    };
    actual.totalRows = item.ledger.length;
    for (const entry of item.ledger) {
      assert.ok(Object.hasOwn(disposition, entry.disposition));
      actual[disposition[entry.disposition]]++;
    }
    assert.deepEqual(item.accounting, actual);
    assert.equal(
      actual.totalRows,
      actual.headerRows +
        actual.candidateRows +
        actual.unsupportedRows +
        actual.emptyRows +
        actual.summaryRows,
    );
    assert.deepEqual(
      item.ledger.map((entry) => entry.row).sort((a, b) => a - b),
      Array.from({ length: actual.totalRows }, (_, row) => row),
    );
    assert.equal(item.rows.length, actual.candidateRows);
  }
  for (const key of countKeys)
    assert.equal(
      result.coverage[key],
      result.gradeTables.reduce((n, t) => n + t.accounting[key], 0),
    );
}
async function analyze(data, tableKinds = { [TARGET]: "main" }) {
  const original = JSON.stringify(data);
  const result = await analyzeLocalSemantic(
    original,
    JSON.stringify({ curriculum: 2022, tableKinds }),
  );
  assert.equal(JSON.stringify(data), original, "input fixture stays unchanged");
  conserved(result);
  return result;
}
const codes = (result, id = TARGET) =>
  result.issues.filter((issue) => issue.blockId === id).map((issue) => issue.code);
function admitted(result, id = TARGET, profile = "main2022") {
  const item = result.gradeTables.find((entry) => entry.blockId === id);
  assert.ok(item, "PREMISE: selected synthetic table exists");
  assert.equal(item.profile, profile, "PREMISE: real header/profile was recognized");
  assert.equal(item.accounting.headerRows, 1);
  assert.equal(item.accounting.summaryRows, 1, "PREMISE: exactly one summary was admitted");
  assert.ok(
    !codes(result, id).some(
      (code) =>
        code === "GRID_INVALID" || code === "TABLE_UNRECOGNIZED" || code.startsWith("CONTEXT_"),
    ),
    "PREMISE: summary case must not pass through a shape/context refusal",
  );
  return item;
}
function storedSummary(item, raw, row) {
  const field = item.summary.credits;
  const state = raw === "" ? "missing" : raw === "가" ? "invalid" : "value";
  assert.equal(field.state, state);
  assert.equal(field.value, state === "value" ? Number(raw) : null);
  assert.equal(field.raw, raw);
  assert.deepEqual(field.inputs, [{ blockId: item.blockId, row, col: 3 }]);
}
function unavailable(result, item, previousCodes = []) {
  assert.equal(item.rows.length, 0, "PREMISE: no comparable candidate course rows");
  assert.equal(item.accounting.candidateRows, 0);
  assert.equal(item.summary.credits.state, "value");
  const observed = codes(result, item.blockId);
  assert.equal(
    observed.filter((code) => code === NEW_CODE).length,
    1,
    "EMPTY_SUMMARY_RED: numeric summary without candidate rows needs its own diagnostic",
  );
  assert.ok(!observed.includes("INCONSISTENT_TOTAL"), "empty rows do not prove a zero course sum");
  assert.deepEqual(
    observed.filter((code) => code !== NEW_CODE),
    previousCodes,
  );
  assert.equal(result.coverage.state, "partial");
}

for (const [name, raw] of [
  ["A numeric seven", "7"],
  ["B numeric zero", "0"],
])
  test(`empty summary ${name} is unavailable, not a computed course sum`, async () => {
    const result = await analyze(fixture([summary(raw)]));
    const item = admitted(result);
    storedSummary(item, raw, 1);
    assert.deepEqual(item.ledger, [
      { row: 0, disposition: "header" },
      { row: 1, disposition: "summary" },
    ]);
    unavailable(result, item);
  });

test("empty summary B-prime: a physical empty row is not a candidate course", async () => {
  const result = await analyze(fixture([Array.from({ length: 10 }, () => cell()), summary("0")]));
  const item = admitted(result);
  storedSummary(item, "0", 2);
  assert.equal(item.accounting.emptyRows, 1);
  assert.equal(item.ledger[1].disposition, "empty");
  unavailable(result, item);
});

for (const [name, total, mismatch] of [
  ["C real mismatch", "3", true],
  ["D real match", "2", false],
])
  test(`empty summary control ${name} retains the existing comparison`, async () => {
    const result = await analyze(fixture([course(), summary(total)]));
    const item = admitted(result);
    storedSummary(item, total, 2);
    assert.equal(item.rows.length, 1);
    assert.equal(item.rows[0].fields.credits.state, "value");
    assert.equal(item.rows[0].fields.credits.value, 2);
    assert.equal(item.rows[0].fields.credits.raw, "2");
    assert.deepEqual(item.rows[0].fields.credits.inputs, [{ blockId: TARGET, row: 1, col: 3 }]);
    assert.deepEqual(codes(result), mismatch ? ["INCONSISTENT_TOTAL"] : []);
    assert.equal(result.coverage.state, mismatch ? "partial" : "complete");
  });

test("empty summary E: an invalid credit candidate keeps the existing unresolved behavior", async () => {
  const result = await analyze(fixture([course("?"), summary("2")]));
  const item = admitted(result);
  storedSummary(item, "2", 2);
  assert.equal(item.rows.length, 1);
  assert.equal(item.rows[0].fields.credits.state, "invalid");
  assert.equal(item.rows[0].fields.credits.value, null);
  assert.equal(item.rows[0].fields.credits.raw, "?");
  assert.deepEqual(item.rows[0].fields.credits.inputs, [{ blockId: TARGET, row: 1, col: 3 }]);
  assert.deepEqual(codes(result), ["FIELD_UNRESOLVED"]);
  assert.equal(result.coverage.state, "partial");
});

for (const first of [true, false])
  test(`empty summary F: another valid table cannot supply rows (${first ? "summary first" : "summary last"})`, async () => {
    const data = fixture([]);
    const target = table([summary("7")]);
    const other = table([course("7")]);
    data.blocks = [...data.blocks.slice(0, 2), ...(first ? [target, other] : [other, target])];
    const targetId = first ? "p1-b2" : "p1-b3";
    const otherId = first ? "p1-b3" : "p1-b2";
    const result = await analyze(data, { [targetId]: "main", [otherId]: "main" });
    const item = admitted(result, targetId);
    storedSummary(item, "7", 1);
    const otherResult = result.gradeTables.find((entry) => entry.blockId === otherId);
    assert.equal(otherResult.profile, "main2022");
    assert.equal(otherResult.rows.length, 1);
    assert.equal(otherResult.rows[0].fields.credits.value, 7);
    assert.deepEqual(codes(result, otherId), []);
    assert.equal(result.coverage.candidateRows, 1, "other table remains independent real capacity");
    unavailable(result, item);
  });

for (const raw of ["가", ""])
  test(`empty summary G: ${raw ? "invalid" : "missing"} total keeps NUMERIC_INVALID only`, async () => {
    const result = await analyze(fixture([summary(raw)]));
    const item = admitted(result);
    storedSummary(item, raw, 1);
    assert.equal(item.rows.length, 0);
    assert.deepEqual(codes(result), ["NUMERIC_INVALID"], "PREMISE: summary is not numeric value");
    assert.equal(result.coverage.state, "partial");
  });

const longCourse = () => {
  const row = course();
  row[2].text = "가".repeat(121);
  return row;
};
test("empty summary H: unsupported text row preserves its issue plus no-course diagnostic", async () => {
  const result = await analyze(fixture([longCourse(), summary("7")]));
  const item = admitted(result);
  storedSummary(item, "7", 2);
  assert.equal(item.accounting.unsupportedRows, 1);
  assert.deepEqual(item.ledger[1], {
    row: 1,
    disposition: "unsupported",
    code: "ROW_TEXT_UNSUPPORTED",
  });
  unavailable(result, item, ["ROW_TEXT_UNSUPPORTED"]);
});
test("empty summary H: completion token refusal leaves zero candidate rows", async () => {
  const row = ["1", "교양", "공개 가상 교양", "2", "이수", ""].map((text) => cell(text));
  const result = await analyze(fixture([row, summary("7", 6)], true), { [TARGET]: "liberal" });
  const item = admitted(result, TARGET, "completion2022");
  storedSummary(item, "7", 2);
  assert.equal(item.accounting.unsupportedRows, 1);
  assert.deepEqual(item.ledger[1], {
    row: 1,
    disposition: "unsupported",
    code: "COMPLETION_VALUE_UNSUPPORTED",
  });
  unavailable(result, item, ["COMPLETION_VALUE_UNSUPPORTED"]);
});
test("empty summary H control: partial unsupported rows do not disable the existing comparison", async () => {
  const result = await analyze(fixture([course(), longCourse(), summary("3")]));
  const item = admitted(result);
  storedSummary(item, "3", 3);
  assert.equal(item.rows.length, 1);
  assert.equal(item.rows[0].fields.credits.value, 2);
  assert.equal(item.accounting.unsupportedRows, 1);
  assert.deepEqual(codes(result), ["ROW_TEXT_UNSUPPORTED", "INCONSISTENT_TOTAL"]);
  assert.equal(result.coverage.state, "partial");
});

for (const first of ["7", "가"])
  test(`empty summary I: duplicate summary preserves first ${first === "7" ? "value" : "invalid token"}`, async () => {
    const result = await analyze(fixture([summary(first), summary("9")]));
    const item = admitted(result);
    storedSummary(item, first, 1);
    assert.equal(item.accounting.unsupportedRows, 1);
    assert.deepEqual(item.ledger[2], {
      row: 2,
      disposition: "unsupported",
      code: "DUPLICATE_SUMMARY",
    });
    if (first === "7") unavailable(result, item, ["DUPLICATE_SUMMARY"]);
    else {
      assert.equal(item.rows.length, 0);
      assert.deepEqual(codes(result), ["NUMERIC_INVALID", "DUPLICATE_SUMMARY"]);
      assert.equal(result.coverage.state, "partial");
    }
  });

test("empty summary J: missing table context refuses before any summary admission", async () => {
  const result = await analyze(fixture([summary("7")]), {});
  const item = result.gradeTables.find((entry) => entry.blockId === TARGET);
  assert.ok(item);
  assert.equal(item.profile, "unsupported");
  assert.equal(item.summary, undefined);
  assert.equal(item.rows.length, 0);
  assert.equal(item.accounting.summaryRows, 0);
  assert.equal(item.accounting.unsupportedRows, 2);
  assert.deepEqual(
    item.ledger,
    [0, 1].map((row) => ({ row, disposition: "unsupported", code: "CONTEXT_TABLE_KIND_MISSING" })),
  );
  assert.deepEqual(codes(result), ["CONTEXT_TABLE_KIND_MISSING"]);
  assert.equal(result.coverage.state, "partial");
});
