// Public synthetic pretests. Run with: node --import ./tests/register.mjs --test tests/trace-local-context-form.test.mjs
// API_ABSENT is a missing premise, never behavioral RED.
// Proposed pure API in local-context-form.ts:
// read(raw, kind, blocks): {status:'empty'} | {status:'locked'} |
//   grade {status:'ready', curriculum:2015|2022|null, tableKinds:Record<string,string>} |
//   attendance {status:'ready', tableKinds:Record<string,string>}.
// change(raw, kind, blocks, action): string|null; refused/no-op actions preserve raw exactly.
// Actions: {type:'reset'} (UI confirmation already obtained),
// {type:'curriculum',value:2015|2022|null}, {type:'table',blockId,value:kind|null}.
// Reset confirmation/cancel, stale event generations, busy/dirty and scope are browser gates.
import test from "node:test";
import assert from "node:assert/strict";
import { semanticRawFixture } from "./fixtures/record-extract/local-semantic-corpus.mjs";

async function api() {
  let mod;
  try {
    mod = await import("../lib/trace/record-extract/local-context-form.ts");
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && error.message.includes("/local-context-form.ts"))
      assert.fail("API_ABSENT: local-context-form.ts; not behavioral RED");
    throw error;
  }
  for (const name of ["readLocalContextForm", "changeLocalContextForm"])
    assert.equal(typeof mod[name], "function", "API_ABSENT: " + name + "; not behavioral RED");
  return { read: mod.readLocalContextForm, change: mod.changeLocalContextForm };
}
const block = (id, type = "table") => ({
  id,
  page: Number(id.slice(1, id.indexOf("-"))),
  type,
  support: "raw",
  json: JSON.stringify(
    type === "table"
      ? {
          type,
          table: { rows: 1, cols: 1, cells: [[{ text: "가상 표", rowSpan: 1, colSpan: 1 }]] },
        }
      : { type, text: "가상 제목" },
  ),
});
// Deliberately not lexical or numeric ID order: order belongs to the candidate.
const blocks = [block("p2-b10"), block("p1-b2"), block("p1-b0", "heading"), block("p1-b3")];
const gradeStart = '{"curriculum":null,"tableKinds":{}}';
const attendanceStart = '{"tableKinds":{}}';
const choose = (blockId, value) => ({ type: "table", blockId, value });
const curriculum = (value) => ({ type: "curriculum", value });

for (const kind of ["grade", "attendance"]) {
  test(
    kind + ": null is disabled until explicit reset; empty selection remains enabled",
    async () => {
      const { read, change } = await api(),
        start = kind === "grade" ? gradeStart : attendanceStart;
      assert.deepEqual(read(null, kind, blocks), { status: "empty" });
      assert.equal(
        change(null, kind, blocks, choose("p1-b2", kind === "grade" ? "main" : "attendance")),
        null,
      );
      assert.equal(change(null, kind, blocks, { type: "reset" }), start);
      assert.equal(read(start, kind, blocks).status, "ready");
      const selected = change(
        start,
        kind,
        blocks,
        choose("p1-b2", kind === "grade" ? "main" : "attendance"),
      );
      assert.equal(change(selected, kind, blocks, choose("p1-b2", null)), start);
      assert.equal(change(start, kind, blocks, choose("p1-b2", null)), start);
    },
  );
}

test("grade: missing/null curriculum means unconfirmed; no-op retains exact raw bytes", async () => {
  const { read, change } = await api();
  for (const raw of [
    ' \n{ "tableKinds" : { "p1-b2" : "main" } }\t',
    '{ "tableKinds":{"p1-b2":"main"}, "curriculum":null }',
  ]) {
    assert.deepEqual(read(raw, "grade", blocks), {
      status: "ready",
      curriculum: null,
      tableKinds: { "p1-b2": "main" },
    });
    assert.equal(change(raw, "grade", blocks, curriculum(null)), raw);
    assert.equal(change(raw, "grade", blocks, choose("p1-b2", "main")), raw);
    assert.equal(change(raw, "grade", blocks, choose("p1-b3", null)), raw);
    assert.equal(
      change(raw, "grade", blocks, choose("p1-b3", "liberal")),
      '{"curriculum":null,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}',
    );
  }
});

test("actual changes use fixed root order and candidate order, never lexical ID order", async () => {
  const { change } = await api();
  const raw =
    ' {"tableKinds":{"p1-b3":"liberal","p1-b2":"main","p2-b10":"sports"},"curriculum":2022} ';
  assert.equal(change(raw, "grade", blocks, curriculum(2022)), raw);
  assert.equal(
    change(raw, "grade", blocks, curriculum(2015)),
    '{"curriculum":2015,"tableKinds":{"p2-b10":"sports","p1-b2":"main","p1-b3":"liberal"}}',
  );
  assert.equal(
    change(raw, "grade", blocks, choose("p1-b2", null)),
    '{"curriculum":2022,"tableKinds":{"p2-b10":"sports","p1-b3":"liberal"}}',
  );
  assert.equal(
    change(
      '{ "tableKinds":{"p1-b3":"attendance"} }',
      "attendance",
      blocks,
      choose("p2-b10", "attendance"),
    ),
    '{"tableKinds":{"p2-b10":"attendance","p1-b3":"attendance"}}',
  );
});

const lockedGrade = [
  ["syntax", "{"],
  ["empty string", ""],
  ["non-object", "null"],
  ["array", "[]"],
  ["missing map", "{}"],
  ["null map", '{"tableKinds":null}'],
  ["unknown root", '{"tableKinds":{},"approved":true}'],
  ["unknown curriculum", '{"curriculum":2019,"tableKinds":{}}'],
  ["string curriculum", '{"curriculum":"2022","tableKinds":{}}'],
  ["unknown kind", '{"tableKinds":{"p1-b2":"guessed"}}'],
  ["missing ID", '{"tableKinds":{"p1-b99":"main"}}'],
  ["non-table ID", '{"tableKinds":{"p1-b0":"main"}}'],
  ["malformed ID", '{"tableKinds":{"p01-b2":"main"}}'],
  ["duplicate root", '{"curriculum":2015,"curriculum":2022,"tableKinds":{}}'],
  ["duplicate equal key", '{"tableKinds":{"p1-b2":"main","p1-b2":"main"}}'],
  ["escaped key", '{"tableKinds":{"p1-\\u00622":"main"}}'],
  ["escaped value", '{"tableKinds":{"p1-b2":"m\\u0061in"}}'],
  ["decimal curriculum", '{"curriculum":2022.0,"tableKinds":{}}'],
  ["exponent curriculum", '{"curriculum":2.022e3,"tableKinds":{}}'],
  ["embedded string space", '{"tableKinds":{"p1-b2":"ma in"}}'],
  ["non-JSON whitespace", '\u00a0{"tableKinds":{}}'],
  ["dangerous key", '{"tableKinds":{"__proto__":"main"}}'],
];
for (const [name, raw] of lockedGrade)
  test("lossless subset locks and preserves grade: " + name, async () => {
    const { read, change } = await api();
    assert.deepEqual(read(raw, "grade", blocks), { status: "locked" });
    assert.equal(change(raw, "grade", blocks, curriculum(2022)), raw);
    assert.equal(change(raw, "grade", blocks, choose("p1-b2", "main")), raw);
    assert.equal(change(raw, "grade", blocks, { type: "reset" }), gradeStart);
  });

test("attendance cannot acquire curriculum, grade kind, extra fields or duplicate keys", async () => {
  const { read, change } = await api();
  for (const raw of [
    '{"curriculum":null,"tableKinds":{}}',
    '{"tableKinds":{"p1-b2":"main"}}',
    '{"tableKinds":{},"extra":0}',
    '{"tableKinds":{},"tableKinds":{"p1-b2":"attendance"}}',
    '{"tableKinds":{"p1-b0":"attendance"}}',
    '{"tableKinds":{"p1-b99":"attendance"}}',
  ]) {
    assert.deepEqual(read(raw, "attendance", blocks), { status: "locked" });
    assert.equal(change(raw, "attendance", blocks, choose("p1-b2", "attendance")), raw);
    assert.equal(change(raw, "attendance", blocks, { type: "reset" }), attendanceStart);
  }
});

test("every explicit grade kind is preserved without a curriculum-derived default", async () => {
  const { change } = await api();
  const cases = [
    ["main", '{"curriculum":null,"tableKinds":{"p1-b2":"main"}}'],
    ["career", '{"curriculum":null,"tableKinds":{"p1-b2":"career"}}'],
    ["sports", '{"curriculum":null,"tableKinds":{"p1-b2":"sports"}}'],
    ["liberal", '{"curriculum":null,"tableKinds":{"p1-b2":"liberal"}}'],
  ];
  for (const [kind, expected] of cases)
    assert.equal(change(gradeStart, "grade", blocks, choose("p1-b2", kind)), expected);
});

test("invalid cross-kind actions and absent/non-table targets cannot rewrite raw", async () => {
  const { change } = await api();
  const raw = ' {"curriculum":2022,"tableKinds":{"p1-b2":"main"}} ';
  for (const action of [
    curriculum(2019),
    curriculum("2022"),
    choose("p1-b2", "attendance"),
    choose("p1-b0", "main"),
    choose("p1-b99", "main"),
    choose("p01-b2", "main"),
  ])
    assert.equal(change(raw, "grade", blocks, action), raw);
  const attendance = ' {"tableKinds":{}} ';
  assert.equal(change(attendance, "attendance", blocks, curriculum(2022)), attendance);
  assert.equal(change(attendance, "attendance", blocks, choose("p1-b2", "main")), attendance);
});

test("65536-byte raw boundary permits whitespace and preserves it on no-op", async () => {
  const { read, change } = await api();
  const exact = gradeStart + " ".repeat(65536 - gradeStart.length);
  assert.equal(new TextEncoder().encode(exact).byteLength, 65536);
  assert.equal(read(exact, "grade", blocks).status, "ready");
  assert.equal(change(exact, "grade", blocks, curriculum(null)), exact);
  assert.deepEqual(read(exact + " ", "grade", blocks), { status: "locked" });
  assert.equal(change(exact + " ", "grade", blocks, curriculum(2022)), exact + " ");
  assert.equal(
    change(exact, "grade", blocks, curriculum(2022)),
    '{"curriculum":2022,"tableKinds":{}}',
  );
});

test("generated overflow preserves input: structural API boundary, not an admitted kordoc candidate", async () => {
  const { change } = await api();
  // Deliberately exceeds adapter block-count admission to exercise the pure API output cap.
  const many = [],
    entries = {};
  let raw = attendanceStart,
    nextId;
  for (let i = 0; i < 10000; i++) {
    const id = "p1-b" + i;
    many.push(block(id));
    const proposed = JSON.stringify({ tableKinds: { ...entries, [id]: "attendance" } });
    if (new TextEncoder().encode(proposed).byteLength > 65536) {
      nextId = id;
      break;
    }
    entries[id] = "attendance";
    raw = proposed;
  }
  assert.ok(nextId);
  assert.ok(new TextEncoder().encode(raw).byteLength <= 65536);
  assert.equal(change(raw, "attendance", many, choose(nextId, "attendance")), raw);
});

test("current block membership is checked anew and neither blocks nor previous views are mutated", async () => {
  const { read, change } = await api();
  const frozen = blocks.map((b) => Object.freeze({ ...b }));
  Object.freeze(frozen);
  const raw = '{"curriculum":2022,"tableKinds":{"p1-b2":"main"}}';
  const before = JSON.stringify(frozen),
    view = read(raw, "grade", frozen);
  assert.equal(view.status, "ready");
  view.tableKinds["p1-b2"] = "career";
  assert.equal(read(raw, "grade", frozen).tableKinds["p1-b2"], "main");
  assert.deepEqual(
    read(
      raw,
      "grade",
      frozen.filter((b) => b.id !== "p1-b2"),
    ),
    { status: "locked" },
  );
  assert.deepEqual(
    read(
      raw,
      "grade",
      frozen.map((b) => (b.id === "p1-b2" ? block(b.id, "heading") : b)),
    ),
    { status: "locked" },
  );
  change(raw, "grade", frozen, choose("p1-b3", "liberal"));
  assert.equal(JSON.stringify(frozen), before);
});

const scope = { viewerId: "synthetic-form-viewer", studentId: "synthetic-form-student" };
async function material(data) {
  const { adaptLocalKordoc, materializeLocalAnalysisInput } =
    await import("../lib/trace/record-extract/local-candidate.ts");
  const candidate = await adaptLocalKordoc(
    new TextEncoder().encode(JSON.stringify(data)).buffer,
    scope,
  );
  return { candidate, input: await materializeLocalAnalysisInput(candidate, scope) };
}
test("public synthetic grade fixture: independent literal and complete analyzer output agree without approval", async () => {
  const { change } = await api(),
    { candidate, input } = await material(semanticRawFixture());
  const { analyzeLocalSemantic } = await import("../lib/trace/record-extract/local-semantic.ts");
  const before = JSON.stringify(candidate);
  let raw = change(null, "grade", candidate.blocks, { type: "reset" });
  raw = change(raw, "grade", candidate.blocks, curriculum(2022));
  raw = change(raw, "grade", candidate.blocks, choose("p1-b3", "liberal"));
  raw = change(raw, "grade", candidate.blocks, choose("p1-b2", "main"));
  const literal = '{"curriculum":2022,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}';
  assert.equal(raw, literal);
  const actual = await analyzeLocalSemantic(input, raw);
  assert.deepEqual(actual, await analyzeLocalSemantic(input, literal));
  assert.equal(actual.identity, "unknown");
  assert.equal(actual.sourceVerification, "unverified");
  assert.equal(actual.gradeTables[0].rows[0].fields.grade.value, 1);
  assert.equal(actual.gradeTables[0].rows[0].fields.subject.value, "가상 수학 A");
  assert.equal(JSON.stringify(candidate), before);
  const unconfirmed = await analyzeLocalSemantic(
    input,
    change(raw, "grade", candidate.blocks, curriculum(null)),
  );
  assert.ok(unconfirmed.issues.some((i) => i.code === "CONTEXT_CURRICULUM_MISSING"));
  assert.equal(unconfirmed.gradeTables.flatMap((t) => t.rows).length, 0);
});

function attendanceFixture() {
  const c = (text = "", rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
  const top = Array.from({ length: 15 }, () => c());
  top[0] = c("학년", 2);
  top[1] = c("수업일수", 2);
  top[14] = c("특기사항", 2);
  ["결석일수", "지각", "조퇴", "결과"].forEach((s, i) => {
    top[2 + 3 * i] = c(s, 1, 3);
  });
  const sub = Array.from({ length: 15 }, (_, i) =>
    c(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
  );
  return {
    success: true,
    fileType: "pdf",
    pageCount: 1,
    pages: [{ pageNumber: 1, markdown: "가상 출결" }],
    blocks: [
      { type: "heading", pageNumber: 1, text: "2. 출결상황" },
      {
        type: "table",
        pageNumber: 1,
        table: {
          rows: 3,
          cols: 15,
          cells: [
            top,
            sub,
            [
              "1",
              "190",
              "1",
              "2",
              "3",
              "4",
              "5",
              "6",
              "7",
              "8",
              "9",
              "10",
              "11",
              "12",
              "가상 비고",
            ].map((s) => c(s)),
          ],
        },
      },
    ],
  };
}
test("nonempty attendance fixture: independent literal and twelve reason counts, not an empty-table oracle", async () => {
  const { change } = await api(),
    { candidate, input } = await material(attendanceFixture());
  const { analyzeLocalAttendance } =
    await import("../lib/trace/record-extract/local-attendance.ts");
  const raw = change(
    attendanceStart,
    "attendance",
    candidate.blocks,
    choose("p1-b1", "attendance"),
  );
  const literal = '{"tableKinds":{"p1-b1":"attendance"}}';
  assert.equal(raw, literal);
  const actual = await analyzeLocalAttendance(input, raw);
  assert.deepEqual(actual, await analyzeLocalAttendance(input, literal));
  assert.equal(actual.attendanceTables.length, 1);
  const f = actual.attendanceTables[0].rows[0].fields;
  assert.equal(f.grade.value, 1);
  assert.equal(f.schoolDays.value, 190);
  assert.deepEqual(
    ["absence", "late", "early", "missed"].map((k) => f[k].value),
    [6, 15, 24, 33],
  );
  assert.equal(actual.identity, "unknown");
  assert.equal(actual.sourceVerification, "unverified");
  assert.deepEqual(candidate.seenBlocks, []);
});

test("selection does not repair ambiguous grade headings or unrecognized attendance headers", async () => {
  const { change } = await api();
  const { analyzeLocalSemantic } = await import("../lib/trace/record-extract/local-semantic.ts");
  const data = semanticRawFixture();
  data.blocks[1] = { ...data.blocks[1], type: "paragraph", text: "1학년" };
  const { candidate, input } = await material(data);
  const raw = change(
    '{"curriculum":2022,"tableKinds":{}}',
    "grade",
    candidate.blocks,
    choose("p1-b2", "main"),
  );
  const grade = await analyzeLocalSemantic(input, raw);
  assert.equal(grade.gradeTables[0].rows[0].fields.grade.state, "ambiguous");
  assert.equal(grade.gradeTables[0].rows[0].fields.grade.value, null);
  const excluded = semanticRawFixture();
  excluded.blocks[1].text = "알 수 없는 제목";
  const excludedMaterial = await material(excluded);
  const excludedOut = await analyzeLocalSemantic(
    excludedMaterial.input,
    change(
      '{"curriculum":2022,"tableKinds":{}}',
      "grade",
      excludedMaterial.candidate.blocks,
      choose("p1-b2", "main"),
    ),
  );
  assert.ok(excludedOut.issues.some((i) => i.code === "SECTION_EXCLUDED"));
  assert.equal(excludedOut.gradeTables.length, 0);
  const attendance = attendanceFixture();
  attendance.blocks[1].table.cells[1][2].text = "알 수 없음";
  const next = await material(attendance);
  const { analyzeLocalAttendance } =
    await import("../lib/trace/record-extract/local-attendance.ts");
  const out = await analyzeLocalAttendance(
    next.input,
    change(attendanceStart, "attendance", next.candidate.blocks, choose("p1-b1", "attendance")),
  );
  assert.ok(out.issues.some((i) => i.code === "TABLE_UNRECOGNIZED"));
  assert.equal(out.attendanceTables[0].rows.length, 0);
});
