// TEST ONLY: hand-authored continuation geometry and literal credit totals.
// Based on the independent Astra contract in docs/P8_CONTINUED_TABLE_PLAN.md.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const mainXs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
const simpleXs = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
const tables = {
  main: {
    xs: mainXs,
    caption: "",
    names: ["가상 수학", "가상 과학"],
    headers: [
      "학기",
      "교과",
      "과목",
      "학점",
      "원점수/\n과목평균",
      "성취도",
      "성취도별\n분포비율",
      "석차\n등급",
      "수강\n자수",
      "비고",
    ],
    courses: [
      [
        "1",
        "수학",
        "가상 수학",
        "4",
        "90/70.0",
        "A",
        "A(20.0) B(30.0)\nC(30.0) D(15.0) E(5.0)",
        "2",
        "100",
        "",
      ],
      [
        "1",
        "과학",
        "가상 과학",
        "3",
        "82/74.0",
        "B",
        "A(10.0) B(20.0)\nC(30.0) D(20.0) E(20.0)",
        "3",
        "80",
        "",
      ],
    ],
    expected: [
      [1, 1, "가상 수학", 4, "A", 2, 90, 70, "2"],
      [1, 1, "가상 과학", 3, "B", 3, 82, 74, "3"],
    ],
  },
  sports: {
    xs: simpleXs,
    caption: "<체육ㆍ예술>",
    names: ["가상 체육가", "가상 체육나"],
    headers: ["학기", "교과", "과목", "학점", "성취도", "비고"],
    courses: [
      ["1", "체육", "가상 체육가", "4", "B", ""],
      ["1", "체육", "가상 체육나", "3", "A", ""],
    ],
    expected: [
      [1, 1, "가상 체육가", 4, "B", null, null, null, "2"],
      [1, 1, "가상 체육나", 3, "A", null, null, null, "3"],
    ],
  },
  liberal: {
    xs: simpleXs,
    caption: "<교양>",
    names: ["가상 교양가", "가상 교양나"],
    headers: ["학기", "교과", "과목", "학점", "이수여부", "비고"],
    courses: [
      ["1", "교양", "가상 교양가", "4", "P", ""],
      ["1", "교양", "가상 교양나", "3", "P", ""],
    ],
    expected: [
      [1, 1, "가상 교양가", 4, "P", null, null, null, "2"],
      [1, 1, "가상 교양나", 3, "P", null, null, null, "3"],
    ],
  },
};
const optionalExpected = [
  [1, 1, "가상 체육", 2, "B", null, null, null, "3"],
  [1, 1, "가상 교양", 1, "P", null, null, null, "3"],
];
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((issue) => issue.severity === "blocking");
const near = (a, b) => Math.abs(a - b) < 1e-8;

function rectangle(page, x0, y0, x1, y1) {
  page.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function cell(page, value, x0, y0, x1, y1) {
  rectangle(page, x0, y0, x1, y1);
  if (!value) return;
  const lines = value.split("\n");
  lines.forEach((line, index) => {
    const width = Math.min(x1 - x0 - 0.012, Math.max(0.009, [...line].length * 0.006));
    ruledText(page, line, x0 + 0.006, (y0 + y1 - lines.length * 0.014) / 2 + index * 0.014, width);
  });
}
function row(page, values, xs, top, bottom) {
  values.forEach((value, index) => cell(page, value, xs[index], top, xs[index + 1], bottom));
}

function fixture(kind, { total = "7", repeated = false, reversed = false } = {}) {
  const f = ruledRecordFixture(),
    originalSecond = f.pages[1],
    table = tables[kind];
  const next = {
    ...structuredClone(originalSecond),
    page: 3,
    items: originalSecond.items.filter((item) => item.y >= 0.295).map((item) => ({ ...item })),
    structure: {
      ...structuredClone(originalSecond.structure),
      rules: originalSecond.structure.rules
        .filter((rule) => Math.min(rule.y0, rule.y1) >= 0.295)
        .map((rule) => ({ ...rule })),
    },
  };
  originalSecond.items = originalSecond.items.filter((item) => item.y < 0.105 || item.y >= 0.92);
  originalSecond.structure.rules = originalSecond.structure.rules.filter(
    (rule) => Math.min(rule.y0, rule.y1) >= 0.92,
  );
  if (table.caption) ruledText(originalSecond, table.caption, 0.04, 0.09, 0.2);
  row(originalSecond, table.headers, table.xs, 0.105, 0.16);
  row(originalSecond, table.courses[0], table.xs, 0.16, 0.215);
  if (repeated) {
    ruledText(next, "[1학년]", 0.04, 0.04, 0.12);
    if (table.caption) ruledText(next, table.caption, 0.04, 0.06, 0.2);
  }
  row(next, table.headers, table.xs, 0.08, 0.135);
  row(next, table.courses[1], table.xs, 0.135, 0.19);
  if (total !== null) {
    rectangle(next, table.xs[0], 0.19, table.xs[3], 0.21);
    ruledText(next, "이수학점합계", table.xs[0] + 0.006, 0.1945, 0.15, 0.011);
    for (let index = 3; index < table.headers.length; index++)
      rectangle(next, table.xs[index], 0.19, table.xs[index + 1], 0.21);
    if (total) ruledText(next, total, table.xs[3] + 0.006, 0.1945, 0.009, 0.011);
  }
  f.pages.splice(2, 0, next);
  f.pages.forEach((page, index) => {
    page.page = index + 1;
    for (const item of page.items) {
      if (near(item.x, 0.5) && near(item.y, 0.933)) item.text = `${page.page} / 4`;
      item.text = item.text
        .replace("(1학기) 가상 수학:", `(1학기) ${table.names[0]}:`)
        .replace("가상 과학:", `${table.names[1]}:`);
    }
    if (reversed) page.items.reverse();
  });
  return f;
}

function assertValid(f, kind, creditUnits = ["credit", "credit"]) {
  const before = JSON.stringify(f),
    r = run(f);
  assert.equal(blocked(r), false);
  assert.deepEqual(
    r.data.grades.map((grade) => [
      grade.grade,
      grade.semester,
      grade.subject,
      grade.credits,
      grade.achievement,
      grade.rank,
      grade.rawScore,
      grade.subjectMean,
      grade.sourcePage,
    ]),
    [...tables[kind].expected, ...optionalExpected],
  );
  const courses = r.data.grades.slice(0, 2);
  assert.deepEqual(
    courses.map((grade) => grade.creditUnit),
    creditUnits,
  );
  assert.deepEqual(
    courses.map((grade) => grade.sourceRef.map((ref) => ref.page)),
    [[2], [3]],
  );
  for (const [index, course] of courses.entries()) {
    const top = index === 0 ? 0.16 : 0.135,
      bottom = index === 0 ? 0.215 : 0.19;
    for (const ref of course.sourceRef) {
      assert.ok(ref.bbox[1] >= top - 1e-7);
      assert.ok(ref.bbox[1] + ref.bbox[3] <= bottom + 1e-7);
    }
  }
  if (kind === "main")
    assert.deepEqual(
      courses.map((grade) => grade.achievementDistribution),
      [
        { A: 20, B: 30, C: 30, D: 15, E: 5 },
        { A: 10, B: 20, C: 30, D: 20, E: 20 },
      ],
    );
  assert.equal(r.data.attendance.length, 2);
  assert.equal(r.data.activities.length, 7);
  assert.deepEqual(
    r.data.activities
      .filter((activity) => activity.kind === "subject")
      .map((activity) => activity.subject),
    tables[kind].names,
  );
  assert.equal(JSON.stringify(f), before);
}

for (const kind of ["main", "sports", "liberal"]) {
  test(`P8 continued ${kind} no-total control preserves literal courses and source pages`, () => {
    assertValid(fixture(kind, { total: null }), kind);
  });
  test(`P8 continued ${kind} verifies literal 4 plus 3 equals 7 across adjacent pages`, () => {
    assertValid(fixture(kind), kind);
  });
  test(`P8 continued ${kind} retains repeated context with reversed input items`, () => {
    assertValid(fixture(kind, { total: null, repeated: true, reversed: true }), kind);
    assertValid(fixture(kind, { repeated: true, reversed: true }), kind);
  });
}

function assertFailedGroup(f, documentFailure = false, kind = "main") {
  const r = run(f);
  assert.equal(blocked(r), true);
  for (const subject of tables[kind].names)
    assert.equal(
      r.data.grades.some((grade) => grade.subject === subject),
      false,
    );
  if (!documentFailure || r.data.grades.length)
    assert.deepEqual(
      r.data.grades.map((grade) => [grade.subject, grade.credits]),
      [
        ["가상 체육", 2],
        ["가상 교양", 1],
      ],
    );
}
for (const [label, mutate] of [
  [
    "last-page-only total three",
    (f) => {
      f.pages[2].items.find((item) => item.text === "7" && item.y > 0.19 && item.y < 0.21).text =
        "3";
    },
  ],
  [
    "missing first-page credits",
    (f) => {
      f.pages[1].items = f.pages[1].items.filter(
        (item) =>
          !(item.text === "4" && item.x >= 0.4 && item.x < 0.46 && item.y > 0.16 && item.y < 0.215),
      );
    },
  ],
  [
    "changed credit unit",
    (f) => {
      f.pages[2].items.find(
        (item) => item.text === "학점" && item.y > 0.08 && item.y < 0.135,
      ).text = "단위수";
    },
  ],
  [
    "changed registered schema",
    (f) => {
      f.pages[2].items.find(
        (item) => item.text === "성취도" && item.y > 0.08 && item.y < 0.135,
      ).text = "이수여부";
    },
  ],
  [
    "open last summary cell",
    (f) => {
      f.pages[2].structure.rules = f.pages[2].structure.rules.filter(
        (rule) =>
          !(
            near(rule.x0, 0.96) &&
            near(rule.x1, 0.96) &&
            near(Math.min(rule.y0, rule.y1), 0.19) &&
            near(Math.max(rule.y0, rule.y1), 0.21)
          ),
      );
    },
  ],
])
  test(`P8 continued total rejects ${label} and rolls back both pages`, () => {
    const f = fixture("main");
    mutate(f);
    assertFailedGroup(f);
  });
function setHeader(f, kind, pageIndex, column, value) {
  const xs = tables[kind].xs,
    top = pageIndex === 1 ? 0.105 : 0.08,
    bottom = pageIndex === 1 ? 0.16 : 0.135;
  const items = f.pages[pageIndex].items.filter(
    (item) =>
      item.x >= xs[column] &&
      item.x + item.width <= xs[column + 1] &&
      item.y >= top &&
      item.y + item.height <= bottom,
  );
  assert.equal(items.length, 1);
  items[0].text = value;
  items[0].width = Math.min(xs[column + 1] - xs[column] - 0.012, [...value].length * 0.006);
}
for (const [kind, column, first, last] of [
  ["main", 3, "학점", "학점수"],
  ["main", 3, "학점수", "학점"],
  ["liberal", 4, "성취도", "이수여부"],
  ["liberal", 4, "이수여부", "성취도"],
])
  test(`P8 continued ${kind} rejects registered header change ${first} to ${last} across pages`, () => {
    // Each spelling independently forms a valid registered schema. Only the
    // cross-page change may cause the group rejection below.
    for (const spelling of [first, last]) {
      const control = fixture(kind, { total: null });
      setHeader(control, kind, 1, column, spelling);
      setHeader(control, kind, 2, column, spelling);
      assertValid(control, kind);
    }
    const f = fixture(kind);
    setHeader(f, kind, 1, column, first);
    setHeader(f, kind, 2, column, last);
    assertFailedGroup(f, false, kind);
  });
test("P8 continued total rejects first-page units followed by last-page credits and total seven", () => {
  const control = fixture("main", { total: null });
  setHeader(control, "main", 1, 3, "단위수");
  setHeader(control, "main", 2, 3, "단위수");
  assertValid(control, "main", ["unit", "unit"]);
  const f = fixture("main");
  setHeader(f, "main", 1, 3, "단위수");
  setHeader(f, "main", 2, 3, "학점");
  assertFailedGroup(f);
});
test("P8 continued total keeps hidden and hazardous empty summary cells protected", () => {
  for (const kind of ["hidden", "hazard"]) {
    const f = fixture("main"),
      structure = f.pages[2].structure;
    if (kind === "hidden")
      structure.textPaints.push({ bbox: [0.92, 0.195, 0.02, 0.01], order: 99, visible: false });
    else structure.hazards.push({ bbox: [0.92, 0.195, 0.02, 0.01], reason: "unknown" });
    assertFailedGroup(f, true);
  }
});
