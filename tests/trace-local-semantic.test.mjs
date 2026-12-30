// Public synthetic fixtures only. API_ABSENT is a missing premise, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import {
  semanticHeaders,
  semanticRawFixture,
  semanticAdversarialCases,
} from "./fixtures/record-extract/local-semantic-corpus.mjs";
import { parseNumericCell, resolveRowScale } from "../lib/trace/record-extract/contracts.ts";
import { reviewDataSchema, sourceRefSchema } from "../lib/trace/record-extract/schemas.ts";
const context = { curriculum: 2022, tableKinds: { "p1-b2": "main", "p1-b3": "liberal" } };
async function api() {
  let semanticModule;
  try {
    semanticModule = await import("../lib/trace/record-extract/local-semantic.ts");
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && error.message.includes("/local-semantic.ts"))
      assert.fail(
        "API_ABSENT: analyzeLocalSemantic module has not been implemented; not behavioral RED",
      );
    throw error;
  }
  assert.equal(
    typeof semanticModule.analyzeLocalSemantic,
    "function",
    "API_ABSENT: analyzeLocalSemantic export",
  );
  return semanticModule.analyzeLocalSemantic;
}
async function analyze(data = semanticRawFixture(), ctx = context) {
  return (await api())(JSON.stringify(data), JSON.stringify(ctx));
}
const table = (e, id = "p1-b2") => {
  const t = e.gradeTables.find((t) => t.blockId === id);
  assert.ok(t, id);
  return t;
};
const codes = (e) => e.issues.map((i) => i.code);
function conserved(t, count) {
  const a = t.accounting;
  assert.equal(a.totalRows, count);
  assert.equal(
    a.totalRows,
    a.headerRows + a.candidateRows + a.unsupportedRows + a.emptyRows + a.summaryRows,
  );
  assert.equal(t.ledger.length, count);
  assert.equal(new Set(t.ledger.map((x) => x.row)).size, count);
  assert.deepEqual(
    [...t.ledger.map((x) => x.row)].sort((a, b) => a - b),
    Array.from({ length: count }, (_, i) => i),
  );
  assert.equal(t.rows.length, a.candidateRows);
}
function rejectEnvelope(e) {
  assert.equal(e.gradeTables.length, 0);
  assert.ok(e.issues.length);
}

test("clean envelope is unverified, grade comes from exact heading, all rows conserved", async () => {
  const e = await analyze();
  assert.equal(e.kind, "trace.local-semantic-unverified");
  assert.equal(e.identity, "unknown");
  assert.equal(e.sourceVerification, "unverified");
  assert.ok(e.mappingVersion);
  assert.match(e.parentDataDigest, /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/);
  assert.ok(e.contextDigest);
  assert.equal(e.coverage.scope, "grade-tables-only");
  assert.equal(e.coverage.state, "partial");
  for (const key of [
    "totalRows",
    "headerRows",
    "candidateRows",
    "unsupportedRows",
    "emptyRows",
    "summaryRows",
  ])
    assert.equal(
      e.coverage[key],
      e.gradeTables.reduce((sum, t) => sum + t.accounting[key], 0),
    );
  const complete = semanticRawFixture();
  complete.blocks[2].table.cells[3][0].text = "2";
  assert.equal((await analyze(complete)).coverage.state, "complete");
  conserved(table(e), 4);
  conserved(table(e, "p1-b3"), 2);
  assert.equal(table(e).rows[0].fields.grade.value, 1);
});
test("semester/group inherit only from owning span; third row remains missing", async () => {
  const t = table(await analyze());
  const [a, b, c] = t.rows;
  assert.equal(a.fields.semester.value, 1);
  assert.equal(b.fields.semester.value, 1);
  assert.equal(b.fields.semester.raw, "1");
  assert.equal(b.fields.semester.rule, "rowspan-inherit");
  assert.deepEqual(b.fields.semester.inputs, [
    { blockId: "p1-b2", row: 1, col: 0 },
    { blockId: "p1-b2", row: 2, col: 0 },
  ]);
  assert.equal(b.fields.subjectGroup.value, "수학");
  assert.equal(c.fields.semester.state, "missing");
  assert.equal(c.fields.semester.value, null);
});
test("completion2022 is an explicit profile retaining captions", async () => {
  const t = table(await analyze(), "p1-b3");
  assert.equal(t.profile, "completion2022");
  assert.equal(t.rawCaptions[4], "이수여부");
  assert.equal(t.creditUnitCaption, "학점");
  assert.equal(t.rows[0].fields.achievement.value, "P");
});
for (const fixture of semanticAdversarialCases())
  test(`adversarial ${fixture.id}: counted rejection`, async () => {
    const e = await analyze(fixture.ir);
    assert.ok(codes(e).includes(fixture.expectedCode));
    const t = table(e, fixture.id.startsWith("COMPLETION") ? "p1-b3" : "p1-b2");
    conserved(t, fixture.id.startsWith("COMPLETION") ? 2 : 4);
    assert.ok(t.accounting.unsupportedRows > 0);
    assert.equal(e.coverage.state, "partial");
  });
test("completion invalid/empty tokens are unsupported; A and P stay accepted", async () => {
  for (const token of ["P", "A", "이수", ""]) {
    const raw = semanticRawFixture();
    raw.blocks[3].table.cells[1][4].text = token;
    const e = await analyze(raw),
      t = table(e, "p1-b3");
    conserved(t, 2);
    assert.equal(t.accounting.unsupportedRows, ["P", "A"].includes(token) ? 0 : 1);
    if (!["P", "A"].includes(token)) assert.ok(codes(e).includes("COMPLETION_VALUE_UNSUPPORTED"));
  }
});
test("all-empty body row has explicit empty ledger entry", async () => {
  const raw = semanticRawFixture();
  raw.blocks[2].table.cells.push(
    Array.from({ length: 10 }, () => ({ text: "", rowSpan: 1, colSpan: 1 })),
  );
  raw.blocks[2].table.rows++;
  const t = table(await analyze(raw));
  conserved(t, 5);
  assert.equal(t.accounting.emptyRows, 1);
  assert.equal(t.ledger.find((x) => x.row === 4).disposition, "empty");
});
test("CamelCase spans are mandatory; ragged/missing/lowercase/fractional spans block", async () => {
  const mutations = [
    (r) => r.blocks[2].table.cells[2].pop(),
    (r) => delete r.blocks[2].table.cells[1][0].rowSpan,
    (r) => {
      r.blocks[2].table.cells[1][0].rowspan = 2;
    },
    (r) => {
      r.blocks[2].table.cells[1][0].rowSpan = 1.5;
    },
    (r) => {
      r.blocks[2].table.cells[1][0].colSpan = 0;
    },
  ];
  for (const mutate of mutations) {
    const raw = semanticRawFixture();
    mutate(raw);
    const e = await analyze(raw);
    assert.ok(codes(e).includes("GRID_INVALID"));
    conserved(table(e), 4);
    assert.equal(table(e).accounting.candidateRows, 0);
  }
});
test("header alias retains raw credit caption without invented contradiction rule", async () => {
  for (const caption of ["학점수", "학점", "단위수"]) {
    const raw = semanticRawFixture();
    raw.blocks[2].table.cells[0][3].text = caption;
    const e = await analyze(raw),
      t = table(e);
    assert.equal(t.rawCaptions[3], caption);
    assert.equal(t.creditUnitCaption, caption);
    assert.ok(t.rows.length);
    assert.ok(!codes(e).some((x) => x.includes("CURRICULUM_MISMATCH")));
  }
});
test("missing/unknown curriculum fails closed and never infers from caption", async () => {
  for (const curriculum of [undefined, 2019, null]) {
    const e = await analyze(semanticRawFixture(), { ...context, curriculum });
    assert.ok(codes(e).includes("CONTEXT_CURRICULUM_MISSING"));
    assert.ok(e.gradeTables.every((t) => t.rows.every((r) => r.fields.scale.state !== "value")));
  }
});
test("zero score, score mean and separate 2022 enrollment remain distinct", async () => {
  const raw = semanticRawFixture();
  raw.blocks[2].table.cells[1][5].text = "A(119)";
  const t = table(await analyze(raw));
  assert.equal(t.rows[1].fields.rawScore.value, 0);
  assert.equal(t.rows[1].fields.subjectMean.value, 61.2);
  assert.equal(t.rows[0].fields.enrollmentCount.value, 120);
  assert.equal(t.rows[0].fields.achievement.raw, "A(119)");
});
test("numeric and scale states follow existing contracts", async () => {
  for (const token of ["3", "0", "6", "·", "･", "・", "３", "1e1", ""]) {
    const raw = semanticRawFixture();
    raw.blocks[2].table.cells[1][7].text = token;
    const fields = table(await analyze(raw)).rows[0].fields;
    assert.deepEqual(
      { state: fields.rank.state, value: fields.rank.value },
      parseNumericCell(token, { integer: true, min: 1, max: 5, dotMeansNotCalculated: true }),
    );
    const scale = resolveRowScale({
      curriculum: 2022,
      table: "main",
      subjectGroup: "수학",
      subject: "가상 수학 A",
      remarkCodes: [],
      hasStdDev: false,
      rankToken: token,
    });
    assert.equal(fields.scale.state, scale.state === "resolved" ? "value" : "ambiguous");
    assert.equal(fields.scale.value, scale.scale);
  }
});
test("score full-token regex and optional stddev match existing grammar", async () => {
  const regex = /^(\d+)\s*\/\s*(\d+(?:\.\d+)?)(?:\s*\((\d+(?:\.\d+)?)\))?$/u;
  for (const token of [
    "85/70.1",
    "85 / 70.1",
    "85\u00a0/\u00a070.1",
    "85/70.1(9.2)x",
    "85/70.1/3",
  ]) {
    const raw = semanticRawFixture();
    raw.blocks[2].table.cells[1][4].text = token;
    const t = table(await analyze(raw));
    if (regex.test(token)) {
      assert.equal(t.rows[0].fields.rawScore.value, 85);
      assert.equal(t.rows[0].fields.subjectMean.value, 70.1);
    } else {
      assert.ok(t.accounting.unsupportedRows > 0 || t.rows[0].fields.rawScore.state === "invalid");
    }
  }
});
test("excluded sections and unknown metadata never leak canaries", async () => {
  const raw = semanticRawFixture();
  raw.metadata.canary = "META_CANARY_9x";
  raw.blocks.unshift(
    { type: "heading", pageNumber: 1, text: "1. 인적·학적사항" },
    { type: "paragraph", pageNumber: 1, text: "PRIVATE_CANARY_9x" },
  );
  raw.blocks.push(
    { type: "heading", pageNumber: 1, text: "8. 독서활동상황" },
    { type: "paragraph", pageNumber: 1, text: "AFTER_CANARY_9x" },
  );
  const e = await analyze(raw, {
    curriculum: 2022,
    tableKinds: { "p1-b4": "main", "p1-b5": "liberal" },
  });
  assert.doesNotMatch(JSON.stringify(e), /META_CANARY|PRIVATE_CANARY|AFTER_CANARY/);
  for (const issue of e.issues)
    assert.ok(Object.keys(issue).every((k) => ["code", "blockId", "row", "col"].includes(k)));
});
test("seen marks ignored, text/context digest changes, deterministic bytes", async () => {
  const raw = semanticRawFixture(),
    a = await analyze(raw);
  raw.blocks[2].seen = true;
  raw.blocks[2].seenMarks = { reviewed: true };
  raw.seenBlocks = ["p1-b2"];
  const b = await analyze(raw);
  assert.deepEqual(b, a);
  assert.equal(JSON.stringify(await analyze()), JSON.stringify(a));
  raw.blocks[2].table.cells[1][2].text = "가상 수학 변경";
  assert.notEqual((await analyze(raw)).parentDataDigest, a.parentDataDigest);
  assert.notEqual(
    (await analyze(semanticRawFixture(), { ...context, curriculum: 2015 })).contextDigest,
    a.contextDigest,
  );
});
test("non-string arguments reject without invoking getters/proxy traps", async () => {
  const run = await api();
  let reads = 0;
  const object = {
    get value() {
      reads++;
      throw Error("must not read");
    },
  };
  const proxy = new Proxy(
    {},
    {
      get() {
        reads++;
        throw Error("must not read");
      },
      ownKeys() {
        reads++;
        throw Error("must not enumerate");
      },
    },
  );
  for (const input of [object, proxy, new String("{}"), null, 42]) {
    for (const args of [
      [input, JSON.stringify(context)],
      [JSON.stringify(semanticRawFixture()), input],
    ]) {
      try {
        rejectEnvelope(await run(...args));
      } catch (error) {
        assert.ok(error instanceof TypeError || /INPUT|JSON|STRING|INVALID/.test(error.message));
      }
    }
  }
  assert.equal(reads, 0);
});
test("JSON syntax, spoofed envelope and non-object roots cannot become candidates", async () => {
  const run = await api();
  for (const json of [
    "{",
    "null",
    "[]",
    "42",
    JSON.stringify({
      kind: "trace.local-semantic-unverified",
      identity: "verified",
      gradeTables: [],
    }),
  ]) {
    try {
      rejectEnvelope(await run(json, JSON.stringify(context)));
    } catch (error) {
      assert.match(error.message, /JSON|ROOT|INPUT|INVALID/i);
    }
  }
});
test("preparse byte/depth/node/string/surrogate limits reject safely", async () => {
  const run = await api();
  const bombs = [
    " ".repeat(4 * 1024 * 1024 + 1),
    "[".repeat(33) + "0" + "]".repeat(33),
    JSON.stringify(Array(200001).fill(0)),
    JSON.stringify({ x: "x".repeat(100001) }),
    '"' + String.fromCharCode(0xd800) + '"',
  ];
  for (const json of bombs) {
    try {
      rejectEnvelope(await run(json, JSON.stringify(context)));
    } catch (error) {
      assert.match(error.message, /LIMIT|INPUT|JSON|SURROGATE|UNICODE|DEPTH/i);
    }
  }
});
test("expanded cell budget cannot return partial grade tables", async () => {
  const raw = semanticRawFixture();
  const t = raw.blocks[2].table;
  t.cells = Array.from({ length: 2001 }, () =>
    Array.from({ length: 10 }, () => ({ text: "", rowSpan: 1, colSpan: 1 })),
  );
  t.rows = 2001;
  rejectEnvelope(await analyze(raw));
});
test("field invariants, input references, and operational schema rejection", async () => {
  const raw = semanticRawFixture(),
    e = await analyze(raw);
  for (const t of e.gradeTables)
    for (const r of t.rows)
      for (const f of Object.values(r.fields)) {
        if (f.state !== "value") assert.equal(f.value, null);
        assert.equal(typeof f.raw, "string");
        assert.equal(typeof f.rule, "string");
        assert.ok(Array.isArray(f.inputs));
        for (const ref of f.inputs) {
          assert.ok(Object.keys(ref).every((k) => ["blockId", "row", "col"].includes(k)));
          const index = Number(ref.blockId.match(/-b(\d+)$/)?.[1]);
          const b = raw.blocks[index];
          assert.ok(b);
          if (ref.row !== undefined) {
            assert.ok(b.table.cells[ref.row]);
            if (ref.col !== undefined) assert.ok(b.table.cells[ref.row][ref.col]);
          }
        }
      }
  assert.equal(reviewDataSchema.safeParse(e).success, false);
  assert.equal(sourceRefSchema.safeParse(e).success, false);
  const forbidden = new Set([
    "bbox",
    "sourceRef",
    "confirmation",
    "approved",
    "major",
    "core",
    "recommended",
    "standardScore",
    "converted",
  ]);
  function walk(x) {
    if (!x || typeof x !== "object") return;
    for (const [k, v] of Object.entries(x)) {
      assert.ok(!forbidden.has(k), k);
      walk(v);
    }
  }
  walk(e);
});

test("missing table kind never defaults to main", async () => {
  const e = await analyze(semanticRawFixture(), { curriculum: 2022, tableKinds: {} });
  assert.ok(codes(e).includes("CONTEXT_TABLE_KIND_MISSING"));
  for (const t of e.gradeTables) {
    conserved(t, t.blockId === "p1-b2" ? 4 : 2);
    assert.equal(t.accounting.candidateRows, 0);
  }
});
test("grade heading must be exact; metadata cannot supply grade", async () => {
  const raw = semanticRawFixture();
  raw.blocks[1].text = "1학년 학생 자료";
  raw.metadata.grade = 1;
  const e = await analyze(raw);
  for (const t of e.gradeTables)
    for (const r of t.rows) {
      assert.equal(r.fields.grade.state, "ambiguous");
      assert.equal(r.fields.grade.value, null);
    }
});

// Summary labels and credit position are grounded in public neis-parser.ts.
test("exact credit summary span is conserved without creating a fake course", async () => {
  for (const total of ["7", "8"]) {
    const raw = semanticRawFixture();
    const grid = raw.blocks[2].table;
    grid.cells.push(
      Array.from({ length: 10 }, (_, col) => ({
        text: col === 0 ? "이수학점합계" : col === 3 ? total : "",
        rowSpan: 1,
        colSpan: col === 0 ? 3 : 1,
      })),
    );
    grid.rows++;
    const e = await analyze(raw),
      t = table(e);
    conserved(t, 5);
    assert.equal(t.accounting.summaryRows, 1);
    assert.equal(t.accounting.candidateRows, 3);
    assert.equal(e.coverage.candidateRows, 4);
    assert.equal(e.coverage.summaryRows, 1);
    assert.equal(t.ledger.find((entry) => entry.row === 4).disposition, "summary");
    assert.equal(t.summary.credits.state, "value");
    assert.equal(t.summary.credits.value, Number(total));
    assert.equal(t.summary.credits.raw, total);
    assert.deepEqual(t.summary.credits.inputs, [{ blockId: "p1-b2", row: 4, col: 3 }]);
    assert.ok(
      !e.issues.some((issue) => issue.blockId === "p1-b2" && issue.code === "GRID_INVALID"),
    );
    if (total === "8") assert.ok(codes(e).includes("INCONSISTENT_TOTAL"));
    else assert.ok(!codes(e).includes("INCONSISTENT_TOTAL"));
    assert.deepEqual(
      t.rows.map((r) => r.fields.credits.value),
      [2, 3, 2],
    );
  }
});

test("unnumbered headings close grade scope", async () => {
  for (const title of ["인적사항", "알 수 없는 절"]) {
    const d = semanticRawFixture();
    const extra = structuredClone(d.blocks[2]);
    extra.table.cells[1][2].text = "PRIVATE_CANARY_SYNTHETIC";
    d.blocks.push({ type: "heading", pageNumber: 1, text: title }, extra);
    const e = await analyze(d, {
      ...context,
      tableKinds: { ...context.tableKinds, "p1-b5": "main" },
    });
    assert.ok(!JSON.stringify(e).includes("PRIVATE_CANARY_SYNTHETIC"));
    assert.equal(e.gradeTables.length, 2);
  }
});

test("observed cells enforce root budget even with zero declared dimensions", async () => {
  const d = semanticRawFixture();
  d.blocks.push({
    type: "table",
    pageNumber: 1,
    table: {
      rows: 0,
      cols: 0,
      cells: Array.from({ length: 20001 }, () => [{ text: "", rowSpan: 1, colSpan: 1 }]),
    },
  });
  const e = await analyze(d);
  assert.ok(codes(e).includes("ROOT_LIMIT_EXCEEDED"));
  assert.equal(e.gradeTables.length, 0);
});

test("scale conflict retains explicit standard deviation and source input", async () => {
  const d = semanticRawFixture();
  d.blocks[2].table.cells[1][4].text = "85/70.1(9.2)";
  const fields = table(await analyze(d)).rows[0].fields;
  assert.equal(fields.stdDev.value, 9.2);
  assert.equal(fields.stdDev.raw, "9.2");
  assert.ok(fields.stdDev.inputs.length > 0);
  assert.equal(fields.scale.state, "ambiguous");
});

test("explicit returned rank is retained despite unresolved scale", async () => {
  const d = semanticRawFixture();
  d.blocks[2].table.cells[1][7].text = "7";
  d.blocks[2].table.cells[1][9].text = "복학";
  const f = table(await analyze(d)).rows[0].fields;
  assert.equal(f.scale.state, "ambiguous");
  assert.equal(f.rank.state, "value");
  assert.equal(f.rank.value, 7);
  assert.equal(f.rank.raw, "7");
  assert.ok(f.rank.inputs.length > 0);
});

test("absent rank column remains not applicable despite unresolved scale", async () => {
  const d = semanticRawFixture();
  d.blocks = d.blocks.slice(0, 3);
  const t = d.blocks[2].table;
  const c = (text) => ({ text, rowSpan: 1, colSpan: 1 });
  t.cols = 8;
  t.rows = 2;
  t.cells = [
    semanticHeaders.career2015.map(c),
    ["1", "수학", "가상 진로", "2", "85/70.1(9.2)", "A(120)", "A(40)B(30)C(30)", ""].map(c),
  ];
  const f = table(await analyze(d, { curriculum: 2015, tableKinds: { "p1-b2": "career" } })).rows[0]
    .fields;
  assert.equal(f.scale.state, "ambiguous");
  assert.equal(f.rank.state, "not-applicable");
  assert.deepEqual(f.rank.inputs, []);
});

test("exact grade section list blocks use the same scope boundary as paragraphs", async () => {
  const d = semanticRawFixture();
  d.blocks[0].type = "list";
  assert.equal((await analyze(d)).gradeTables.length, 2);
  d.blocks.push({ type: "list", pageNumber: 1, text: "8. 読書活動" }, structuredClone(d.blocks[2]));
  const e = await analyze(d, {
    ...context,
    tableKinds: { ...context.tableKinds, "p1-b5": "main" },
  });
  assert.equal(e.gradeTables.length, 2);
});

test("credit summary preserves legal merged empty suffix without dropping courses", async () => {
  const d = semanticRawFixture();
  const c = (text) => ({ text, rowSpan: 1, colSpan: 1 });
  const summary = ["이수학점합계", "", "", "7", "", "", "", "", "", ""].map(c);
  summary[0].colSpan = 3;
  summary[4].colSpan = 4;
  d.blocks[2].table.cells.push(summary);
  d.blocks[2].table.rows++;
  const t = table(await analyze(d));
  assert.equal(t.rows.length, 3);
  assert.equal(t.summary.credits.value, 7);
  assert.equal(t.accounting.summaryRows, 1);
  conserved(t, 5);
  for (const mutate of [(row) => (row[5].text = "가상 침입"), (row) => (row[4].colSpan = 20)]) {
    const bad = structuredClone(d);
    mutate(bad.blocks[2].table.cells.at(-1));
    const e = await analyze(bad);
    assert.ok(codes(e).includes("GRID_INVALID"));
    assert.equal(table(e).rows.length, 0);
  }
});

test("main-table liberal P preserves raw tokens while numeric fields are not applicable", async () => {
  const d = semanticRawFixture();
  const cells = d.blocks[2].table.cells;
  cells[1][1].text = "교양";
  cells[1][4].text = "";
  cells[1][5].text = "P";
  cells[1][6].text = "";
  cells[1][7].text = "P";
  cells[1][8].text = "";
  const f = table(await analyze(d)).rows[0].fields;
  assert.equal(f.scale.value, "achievement");
  for (const key of [
    "rank",
    "rawScore",
    "subjectMean",
    "stdDev",
    "enrollmentCount",
    "achievementDistribution",
  ]) {
    assert.equal(f[key].state, "not-applicable", key);
    assert.ok(f[key].inputs.length > 0, key);
  }
  assert.equal(f.rank.raw, "P");
  assert.equal(f.achievement.value, "P");
  for (const mutate of [
    (r) => (r[1].text = "수학"),
    (r) => (r[5].text = "A"),
    (r) => (r[4].text = "0/50.1"),
    (r) => (r[8].text = "120"),
    (r) => (r[7].text = "3"),
  ]) {
    const bad = structuredClone(d);
    mutate(bad.blocks[2].table.cells[1]);
    const bf = table(await analyze(bad)).rows[0].fields;
    assert.notEqual(bf.rank.rule, "liberal-pass-row");
  }
});

function completeFixture() {
  const d = semanticRawFixture();
  d.blocks[2].table.cells[3][0].text = "2";
  return d;
}
test("unexpected inline enrollment is preserved but prevents complete coverage", async () => {
  assert.equal((await analyze(completeFixture())).coverage.state, "complete");
  for (const liberal of [false, true]) {
    const d = completeFixture();
    const r = d.blocks[2].table.cells[1];
    r[5].text = liberal ? "P(30)" : "A(119)";
    if (liberal) {
      r[1].text = "교양";
      r[4].text = "";
      r[6].text = "";
      r[7].text = "P";
      r[8].text = "";
    }
    const e = await analyze(d);
    assert.equal(e.coverage.state, "partial");
    assert.ok(codes(e).includes("UNEXPECTED_INLINE_ENROLLMENT"));
    assert.equal(table(e).rows[0].fields.achievement.raw, r[5].text);
  }
  const d = completeFixture();
  d.blocks[3].table.cells[1][4].text = "P(30)";
  const e = await analyze(d);
  assert.equal(e.coverage.state, "partial");
  assert.ok(codes(e).includes("UNEXPECTED_INLINE_ENROLLMENT"));
});
test("noncompletion remark cannot disappear into complete coverage", async () => {
  const d = completeFixture();
  d.blocks[2].table.cells[1][9].text = "미이수";
  const e = await analyze(d);
  assert.equal(e.coverage.state, "partial");
  assert.ok(codes(e).includes("NONCOMPLETION_UNRESOLVED"));
  assert.equal(table(e).rows[0].fields.credits.value, 2);
});
test("unreadable in-scope tables prevent complete coverage even without context", async () => {
  for (const t of ["x", { rows: 3, cols: 10, cells: null }]) {
    const d = completeFixture();
    d.blocks.push({ type: "table", pageNumber: 1, table: t });
    const e = await analyze(d);
    assert.equal(e.coverage.state, "partial");
    assert.ok(codes(e).includes("GRID_INVALID"));
  }
});
test("dangling and non-table context references prevent complete coverage", async () => {
  for (const id of ["p1-b9", "p1-b1"]) {
    const e = await analyze(completeFixture(), {
      ...context,
      tableKinds: { ...context.tableKinds, [id]: "main" },
    });
    assert.equal(e.coverage.state, "partial");
    assert.ok(codes(e).includes("CONTEXT_TABLE_UNMATCHED"));
  }
});
test("multi-digit numbered sections close list and paragraph grade scope", async () => {
  for (const type of ["list", "paragraph"]) {
    const d = completeFixture();
    const extra = structuredClone(d.blocks[2]);
    extra.table.cells[1][2].text = "PRIVATE_CANARY_SYNTHETIC";
    d.blocks.push({ type, pageNumber: 1, text: "10. 가상 제외 절" }, extra);
    const e = await analyze(d, {
      ...context,
      tableKinds: { ...context.tableKinds, "p1-b5": "main" },
    });
    assert.ok(!JSON.stringify(e).includes("PRIVATE_CANARY_SYNTHETIC"));
  }
});

test("array-shaped unreadable tables cannot hide behind the non-grade gate", async () => {
  const variants = [
    { rows: 1, cols: 1, cells: [null] },
    { rows: 1, cols: 2, cells: [["학기", "교과"]] },
    { rows: 1, cols: 1, cells: [[{ text: "가상" }]] },
    { rows: 5, cols: 1, cells: [[{ text: "가상", rowSpan: 1, colSpan: 1 }]] },
  ];
  for (const t of variants) {
    const d = completeFixture();
    d.blocks.push({ type: "table", pageNumber: 1, table: t });
    const e = await analyze(d);
    assert.equal(e.coverage.state, "partial");
    assert.ok(codes(e).includes("GRID_INVALID"));
  }
});
test("decimal paragraphs do not silently terminate grade scope", async () => {
  for (const text of ["1.5", "2.0학점 가상 설명"]) {
    const d = completeFixture();
    d.blocks.push({ type: "paragraph", pageNumber: 1, text }, structuredClone(d.blocks[2]));
    const e = await analyze(d);
    assert.equal(e.coverage.state, "partial");
    assert.equal(e.gradeTables.length, 3);
    assert.ok(codes(e).includes("CONTEXT_TABLE_KIND_MISSING"));
  }
});
test("excluded unreadable context targets remain explicit exclusions", async () => {
  const d = completeFixture();
  d.blocks.push(
    { type: "heading", pageNumber: 1, text: "8. 가상 제외" },
    { type: "table", pageNumber: 1, table: "x" },
  );
  const e = await analyze(d, {
    ...context,
    tableKinds: { ...context.tableKinds, "p1-b5": "main" },
  });
  assert.equal(e.coverage.state, "partial");
  assert.ok(codes(e).includes("SECTION_EXCLUDED"));
  assert.equal(e.gradeTables.length, 2);
});
