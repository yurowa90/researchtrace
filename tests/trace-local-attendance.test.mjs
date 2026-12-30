// Public synthetic fixtures only. API_ABSENT is a missing premise, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";

const context = { tableKinds: { "p1-b1": "attendance" } };
const countKeys = [
  "totalRows",
  "headerRows",
  "candidateRows",
  "unsupportedRows",
  "emptyRows",
  "summaryRows",
];
const kinds = ["absence", "late", "early", "missed"];
const reasons = ["illness", "unexcused", "other"];
const fieldKeys = [
  "grade",
  "schoolDays",
  ...kinds.flatMap((k) => reasons.map((r) => `${k}.${r}`)),
  ...kinds,
];
const cell = (text = "", rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
const body = (grade = "1") =>
  [grade, "190", ...Array.from({ length: 12 }, (_, i) => String(i + 1)), "PRIVATE_NOTE_CANARY"].map(
    (s) => cell(s),
  );
function fixture(rows = [body()]) {
  const top = Array.from({ length: 15 }, () => cell());
  top[0] = cell("학년", 2);
  top[1] = cell("수업일수", 2);
  top[14] = cell("특기사항", 2);
  ["결석일수", "지각", "조퇴", "결과"].forEach((s, i) => {
    top[2 + 3 * i] = cell(s, 1, 3);
  });
  const sub = Array.from({ length: 15 }, (_, i) =>
    cell(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
  );
  return {
    success: true,
    fileType: "pdf",
    pageCount: 1,
    metadata: { title: "METADATA_PRIVATE_CANARY" },
    outline: [],
    warnings: [],
    pages: [{ pageNumber: 1, markdown: "MARKDOWN_PRIVATE_CANARY" }],
    blocks: [
      { type: "heading", pageNumber: 1, text: "2. 출결상황" },
      {
        type: "table",
        pageNumber: 1,
        table: { rows: rows.length + 2, cols: 15, hasHeader: true, cells: [top, sub, ...rows] },
      },
    ],
  };
}
async function api() {
  let mod;
  try {
    mod = await import("../lib/trace/record-extract/local-attendance.ts");
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && error.message.includes("/local-attendance.ts"))
      assert.fail("API_ABSENT: local-attendance.ts is absent; not behavioral RED");
    throw error;
  }
  assert.equal(
    typeof mod.analyzeLocalAttendance,
    "function",
    "API_ABSENT: analyzeLocalAttendance export; not behavioral RED",
  );
  return mod.analyzeLocalAttendance;
}
const analyze = async (data = fixture(), ctx = context) =>
  (await api())(JSON.stringify(data), JSON.stringify(ctx));
const codes = (e) => e.issues.map((i) => i.code);
function table(e, id = "p1-b1") {
  const t = e.attendanceTables.find((x) => x.blockId === id);
  assert.ok(t, `selected table retained: ${id}`);
  return t;
}
function conserved(e, t, n) {
  assert.equal(t.accounting.totalRows, n);
  assert.equal(
    n,
    countKeys.slice(1).reduce((sum, k) => sum + t.accounting[k], 0),
  );
  assert.equal(t.ledger.length, n);
  assert.deepEqual(
    t.ledger.map((x) => x.row).sort((a, b) => a - b),
    Array.from({ length: n }, (_, i) => i),
  );
  assert.equal(t.rows.length, t.accounting.candidateRows);
  for (const key of countKeys)
    assert.equal(
      e.coverage[key],
      e.attendanceTables.reduce((sum, x) => sum + x.accounting[key], 0),
    );
}
function safe(e) {
  assert.deepEqual(
    Object.keys(e).sort(),
    [
      "kind",
      "mappingVersion",
      "identity",
      "sourceVerification",
      "parentDataDigest",
      "contextDigest",
      "attendanceTables",
      "issues",
      "coverage",
    ].sort(),
  );
  assert.equal(e.kind, "trace.local-attendance-unverified");
  assert.equal(e.mappingVersion, "TRACE-local-attendance-1");
  assert.equal(e.identity, "unknown");
  assert.equal(e.sourceVerification, "unverified");
  assert.equal(e.coverage.scope, "attendance-tables-only");
  assert.match(e.parentDataDigest, /^[a-f0-9]{64}$/);
  assert.match(e.contextDigest, /^[a-f0-9]{64}$/);
  for (const t of e.attendanceTables) {
    assert.deepEqual(
      Object.keys(t).sort(),
      ["blockId", "profile", "rows", "accounting", "ledger"].sort(),
    );
    for (const r of t.rows) {
      assert.deepEqual(Object.keys(r).sort(), ["row", "fields"].sort());
      assert.deepEqual(Object.keys(r.fields).sort(), [...fieldKeys].sort());
      for (const f of Object.values(r.fields)) {
        assert.deepEqual(Object.keys(f).sort(), ["state", "value", "raw", "rule", "inputs"].sort());
        for (const input of f.inputs)
          assert.deepEqual(Object.keys(input).sort(), ["blockId", "row", "col"].sort());
      }
    }
  }
  const encoded = JSON.stringify(e);
  assert.equal(
    /PRIVATE_CANARY|PRIVATE_NOTE_CANARY|sourceRef|studentId|sourcePage/u.test(encoded),
    false,
  );
}
function rejectedTable(e, n) {
  assert.equal(e.coverage.state, "partial");
  assert.ok(e.issues.length > 0);
  assert.equal(table(e).rows.length, 0);
  conserved(e, table(e), n);
}
// Structure/root rejection may throw a safe code or retain an unsupported ledger.
// Do not catch api(): missing implementation must remain API_ABSENT.
async function rejectsInput(dataJson, contextJson = JSON.stringify(context)) {
  const run = await api();
  let result;
  try {
    result = await run(dataJson, contextJson);
  } catch (error) {
    assert.match(error.message, /^[A-Z][A-Z0-9_]*$/);
    return;
  }
  assert.equal(result.coverage.state, "partial");
  assert.ok(result.issues.length > 0);
  assert.equal(result.attendanceTables.flatMap((t) => t.rows).length, 0);
}

test("attendance: exact two-tier merged header and twelve distinct reasons", async () => {
  const e = await analyze();
  safe(e);
  assert.equal(e.coverage.state, "complete");
  assert.deepEqual(e.issues, []);
  const t = table(e);
  conserved(e, t, 3);
  assert.equal(t.profile, "neis-attendance-12-reasons");
  assert.equal(t.accounting.headerRows, 2);
  assert.equal(t.rows[0].row, 2);
  const f = t.rows[0].fields;
  assert.deepEqual(f.grade, {
    state: "value",
    value: 1,
    raw: "1",
    rule: "attendance-grade",
    inputs: [{ blockId: "p1-b1", row: 2, col: 0 }],
  });
  assert.equal(f.schoolDays.value, 190);
  kinds.forEach((kind, k) => {
    reasons.forEach((reason, r) => {
      const n = k * 3 + r + 1;
      assert.deepEqual(f[`${kind}.${reason}`], {
        state: "value",
        value: n,
        raw: String(n),
        rule: "attendance-count",
        inputs: [{ blockId: "p1-b1", row: 2, col: n + 1 }],
      });
    });
    assert.deepEqual(f[kind], {
      state: "value",
      value: [6, 15, 24, 33][k],
      raw: "",
      rule: "attendance-reason-sum",
      inputs: [0, 1, 2].map((r) => ({ blockId: "p1-b1", row: 2, col: 2 + k * 3 + r })),
    });
  });
});

for (const [token, state, value] of [
  ["", "missing", null],
  ["  ", "missing", null],
  ["0", "value", 0],
  [".", "missing", null],
  ["·", "invalid", null],
  ["･", "invalid", null],
  ["-1", "invalid", null],
  ["401", "invalid", null],
  ["1.5", "invalid", null],
  ["1e2", "invalid", null],
  ["１", "invalid", null],
  ["400", "value", 400],
]) {
  test(`attendance numeric reason token ${JSON.stringify(token)}`, async () => {
    const d = fixture();
    d.blocks[1].table.cells[2][5].text = token;
    const e = await analyze(d),
      t = table(e),
      f = t.rows[0].fields;
    conserved(e, t, 3);
    assert.equal(f["late.illness"].state, state);
    assert.equal(f["late.illness"].value, value);
    assert.equal(f.late.state, state);
    assert.equal(f.late.value, value === null ? null : value + 11);
    assert.equal(f.early.value, 24);
    assert.equal(f.absence.value, 6);
    if (state !== "value") assert.equal(e.coverage.state, "partial");
  });
}
for (const [col, token] of [
  [0, "0"],
  [0, "4"],
  [1, "401"],
  [1, "-1"],
  [1, "1.5"],
]) {
  test(`attendance bounded grade/day col=${col} token=${token}`, async () => {
    const d = fixture();
    d.blocks[1].table.cells[2][col].text = token;
    const e = await analyze(d),
      t = table(e);
    conserved(e, t, 3);
    const f = t.rows[0].fields[col === 0 ? "grade" : "schoolDays"];
    assert.equal(f.state, "invalid");
    assert.equal(f.value, null);
    assert.equal(e.coverage.state, "partial");
  });
}
for (const [name, mutate] of [
  [
    "reason order",
    (c) => {
      [c[1][2], c[1][3]] = [c[1][3], c[1][2]];
    },
  ],
  [
    "reason duplicate",
    (c) => {
      c[1][3].text = "질병";
    },
  ],
  [
    "reason missing",
    (c) => {
      c[1][4].text = "";
    },
  ],
  [
    "group swap",
    (c) => {
      [c[0][5].text, c[0][8].text] = [c[0][8].text, c[0][5].text];
    },
  ],
])
  test(`attendance rejects header ${name}`, async () => {
    const d = fixture();
    mutate(d.blocks[1].table.cells);
    const e = await analyze(d);
    rejectedTable(e, 3);
    assert.ok(codes(e).includes("TABLE_UNRECOGNIZED"));
  });
for (const [name, mutate] of [
  [
    "covered text",
    (c) => {
      c[0][3].text = "COVERED_PRIVATE_CANARY";
    },
  ],
  [
    "covered extra span",
    (c) => {
      c[0][3].colSpan = 2;
    },
  ],
  [
    "out of bounds",
    (c) => {
      c[0][14].colSpan = 2;
    },
  ],
  [
    "body horizontal",
    (c) => {
      c[2][2].colSpan = 2;
      c[2][3].text = "";
    },
  ],
])
  test(`attendance rejects ownership ${name}`, async () => {
    const d = fixture();
    mutate(d.blocks[1].table.cells);
    const e = await analyze(d);
    rejectedTable(e, 3);
    safe(e);
  });
for (const col of [0, 1])
  test(`attendance never inherits body rowSpan at column ${col}`, async () => {
    const d = fixture([body(), body("2")]);
    d.blocks[1].table.cells[2][col].rowSpan = 2;
    d.blocks[1].table.cells[3][col].text = "";
    const e = await analyze(d),
      t = table(e);
    conserved(e, t, 4);
    assert.equal(e.coverage.state, "partial");
    assert.ok(t.accounting.unsupportedRows > 0);
    const inherited = t.rows.find((r) => r.row === 3)?.fields[col === 0 ? "grade" : "schoolDays"];
    if (inherited) {
      assert.notEqual(inherited.state, "value");
      assert.equal(inherited.value, null);
    }
  });

test("attendance preserves blank year, empty row and unsupported summary indices", async () => {
  const blank = Array.from({ length: 15 }, () => cell());
  const summary = Array.from({ length: 15 }, () => cell());
  summary[0].text = "합계";
  const e = await analyze(fixture([body(), body(""), blank, summary])),
    t = table(e);
  conserved(e, t, 6);
  assert.equal(t.ledger.find((x) => x.row === 4).disposition, "empty");
  assert.equal(t.ledger.find((x) => x.row === 5).disposition, "unsupported");
  const missing = t.rows.find((x) => x.row === 3);
  assert.ok(missing);
  assert.equal(missing.fields.grade.state, "missing");
  assert.equal(missing.fields.grade.value, null);
  assert.equal(e.coverage.state, "partial");
});
for (const different of [false, true])
  test(`attendance duplicate grade retained different=${different}`, async () => {
    const b = body();
    if (different) b[2].text = "9";
    const e = await analyze(fixture([body(), b])),
      t = table(e);
    conserved(e, t, 4);
    assert.equal(t.rows.length, 2);
    assert.deepEqual(
      t.rows.map((r) => r.row),
      [2, 3],
    );
    assert.ok(codes(e).includes("DUPLICATE_ATTENDANCE_GRADE"));
    assert.equal(e.coverage.state, "partial");
  });
for (const partial of [false, true])
  test(`attendance impossible absence total partial=${partial}`, async () => {
    const d = fixture();
    const row = d.blocks[1].table.cells[2];
    row[1].text = "2";
    if (partial) row[4].text = "";
    const e = await analyze(d),
      f = table(e).rows[0].fields;
    assert.equal(f["absence.illness"].value, 1);
    assert.equal(f["absence.unexcused"].value, 2);
    assert.equal(f.absence.value, partial ? null : 6);
    assert.equal(f.absence.state, partial ? "missing" : "value");
    assert.ok(codes(e).includes("INCONSISTENT_TOTAL"));
    assert.equal(e.coverage.state, "partial");
  });
test("attendance reason sum above 400 is flagged without changing source numbers", async () => {
  const d = fixture();
  d.blocks[1].table.cells[2][5].text = "400";
  const e = await analyze(d),
    f = table(e).rows[0].fields;
  assert.equal(f["late.illness"].value, 400);
  assert.equal(f.late.value, 411);
  assert.ok(codes(e).includes("INCONSISTENT_TOTAL"));
  assert.equal(e.coverage.state, "partial");
});
test("attendance late total exceeding school days alone is not inconsistent", async () => {
  const d = fixture();
  d.blocks[1].table.cells[2][1].text = "6";
  const e = await analyze(d);
  assert.equal(e.coverage.state, "complete");
  assert.equal(codes(e).includes("INCONSISTENT_TOTAL"), false);
});
test("attendance excludes other tables, private notes and free text in numeric cells", async () => {
  const d = fixture();
  d.blocks[0].text = "TITLE_PRIVATE_CANARY";
  d.blocks.push({
    type: "table",
    pageNumber: 1,
    table: { rows: 1, cols: 2, cells: [[cell("성명"), cell("IDENTITY_PRIVATE_CANARY")]] },
  });
  d.blocks.push({
    type: "table",
    pageNumber: 1,
    table: { rows: 1, cols: 2, cells: [[cell("과목"), cell("SUBJECT_PRIVATE_CANARY")]] },
  });
  d.blocks[1].table.cells[2][5].text = "NUMERIC_PRIVATE_CANARY";
  const e = await analyze(d);
  safe(e);
  assert.equal(e.attendanceTables.length, 1);
  const f = table(e).rows[0].fields["late.illness"];
  assert.equal(f.state, "invalid");
  assert.equal(f.value, null);
  assert.equal(f.raw, "");
  assert.ok(codes(e).includes("RAW_REDACTED"));
});
test("attendance selected continuation without header cannot inherit prior columns", async () => {
  const d = fixture();
  d.pageCount = 2;
  d.pages.push({ pageNumber: 2, markdown: "" });
  d.blocks.push({ type: "table", pageNumber: 2, table: { rows: 1, cols: 15, cells: [body("2")] } });
  const e = await analyze(d, { tableKinds: { "p1-b1": "attendance", "p2-b2": "attendance" } });
  const t = table(e, "p2-b2");
  conserved(e, t, 1);
  assert.equal(t.rows.length, 0);
  assert.equal(e.coverage.state, "partial");
});
for (const mutation of ["ragged", "declared rows"])
  test(`attendance rejects ${mutation}`, async () => {
    const d = fixture();
    if (mutation === "ragged") d.blocks[1].table.cells[2].pop();
    else d.blocks[1].table.rows++;
    await rejectsInput(JSON.stringify(d));
  });
for (const key of ["sourceRef", "identity", "studentId", "curriculum"])
  test(`attendance rejects context injection ${key}`, async () => {
    await rejectsInput(
      JSON.stringify(fixture()),
      JSON.stringify({ ...context, [key]: "INJECTED_PRIVATE_CANARY" }),
    );
  });
test("attendance empty selection stays partial", async () => {
  const e = await analyze(fixture(), { tableKinds: {} });
  assert.equal(e.coverage.state, "partial");
  assert.equal(e.attendanceTables.length, 0);
  assert.ok(codes(e).includes("ATTENDANCE_TABLE_NOT_FOUND"));
});
test("attendance deterministic output, original row order and digest sensitivity", async () => {
  const d = fixture([body("3"), body("1"), body("2")]);
  const a = await analyze(d),
    b = await analyze(d);
  assert.deepEqual(a, b);
  assert.deepEqual(
    table(a).rows.map((r) => r.fields.grade.value),
    [3, 1, 2],
  );
  for (const r of table(a).rows)
    assert.deepEqual(r.fields.grade.inputs, [{ blockId: "p1-b1", row: r.row, col: 0 }]);
  d.blocks[1].table.cells[2][1].text = "191";
  assert.notEqual((await analyze(d)).parentDataDigest, a.parentDataDigest);
  assert.notEqual((await analyze(d, { tableKinds: {} })).contextDigest, a.contextDigest);
});
for (const input of [null, {}, "{", '"unterminated', "[".repeat(33) + "0" + "]".repeat(33)])
  test(`attendance rejects malformed/non-string input ${typeof input}:${String(input).slice(0, 16)}`, async () => {
    await rejectsInput(input);
  });
test("attendance enforces inherited four MiB input byte cap", async () => {
  await rejectsInput(" ".repeat(4 * 1024 * 1024 + 1));
});
test("attendance enforces inherited decoded string length cap", async () => {
  const d = fixture();
  d.metadata.title = "a".repeat(100001);
  await rejectsInput(JSON.stringify(d));
});
test("attendance enforces inherited 20000 cell cap before mapping", async () => {
  const d = fixture();
  d.blocks[1].table.rows = 20001;
  d.blocks[1].table.cols = 1;
  d.blocks[1].table.cells = Array.from({ length: 20001 }, () => [cell()]);
  await rejectsInput(JSON.stringify(d));
});

test("attendance duplicate grade across selected blocks is retained", async () => {
  const d = fixture();
  d.blocks.push(structuredClone(d.blocks[1]));
  const e = await analyze(d, { tableKinds: { "p1-b1": "attendance", "p1-b2": "attendance" } });
  assert.equal(e.attendanceTables.length, 2);
  for (const t of e.attendanceTables) {
    conserved(e, t, 3);
    assert.equal(t.rows.length, 1);
  }
  assert.ok(codes(e).includes("DUPLICATE_ATTENDANCE_GRADE"));
  assert.equal(e.coverage.state, "partial");
});
for (const ctx of [null, {}, { tableKinds: [] }, { tableKinds: { "p1-b1": "main" } }])
  test(`attendance rejects malformed context ${JSON.stringify(ctx)}`, async () => {
    await rejectsInput(JSON.stringify(fixture()), JSON.stringify(ctx));
  });
test("attendance rejects non-string context without coercion", async () => {
  await rejectsInput(JSON.stringify(fixture()), context);
});

test("attendance redacts numeric-shaped identifiers and multiple tokens", async () => {
  for (const token of [
    "010-0000-0000",
    "990101-0000000",
    "01000000000",
    "9901010000000",
    "e e e",
    "1 2",
  ]) {
    const d = fixture();
    d.blocks[1].table.cells[2][5].text = token;
    const e = await analyze(d),
      f = table(e).rows[0].fields["late.illness"];
    assert.equal(f.state, "invalid");
    assert.equal(f.value, null);
    assert.equal(f.raw, "");
    assert.ok(codes(e).includes("RAW_REDACTED"));
    assert.ok(!JSON.stringify(e).includes(token));
  }
});
test("attendance rejects all body rows when a forbidden vertical span contradicts another row", async () => {
  const d = fixture([body(), body("2")]);
  d.blocks[1].table.cells[2][0].rowSpan = 2;
  const e = await analyze(d),
    t = table(e);
  assert.equal(t.rows.length, 0);
  assert.equal(t.accounting.unsupportedRows, 4);
  conserved(e, t, 4);
  assert.ok(codes(e).includes("GRID_INVALID"));
});
