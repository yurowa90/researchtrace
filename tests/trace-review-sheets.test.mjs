import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseReviewSheet,
  reviewSheetKinds,
  reviewSheetTemplate,
} from "../lib/trace/review-sheets.ts";

const columns = (kind) =>
  reviewSheetTemplate(kind)
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(",");
const encode = (value) =>
  /[",\r\n]/.test(String(value)) ? '"' + String(value).replaceAll('"', '""') + '"' : String(value);
const csv = (kind, rows, headers = columns(kind)) =>
  "\uFEFF" +
  headers.join(",") +
  "\r\n" +
  rows.map((row) => headers.map((name) => encode(row[name] ?? "")).join(",")).join("\r\n") +
  "\r\n";
const grade = {
  학년: 1,
  학기: 1,
  과목: "가상 수학",
  교과군: "수학",
  학점: 3,
  등급체계: "9등급제",
  석차등급: 2,
  성취도: "A",
  원점수: 91,
  핵심과목: "예",
  권장과목: "아니오",
  주요교과: "true",
  근거쪽: "가상 문서 1쪽",
};
const attendance = {
  학년: 1,
  수업일수: 190,
  질병결석: 1,
  미인정결석: 0,
  기타결석: 0,
  지각: 2,
  조퇴: 0,
  결과: 0,
  비고: "가상 출결",
};
const creative = {
  구분: "창의적체험활동",
  학년: 1,
  학기: "",
  영역: "동아리",
  과목: "",
  교과군: "",
  학점: "",
  내용: "가상 탐구 활동",
  근거쪽: "가상 문서 2쪽",
};
const subject = {
  ...creative,
  구분: "교과활동",
  영역: "",
  과목: "가상 과학",
  교과군: "과학",
  학기: 2,
  학점: 2.5,
};
const benchmark = {
  집단: "학교",
  학년도: 2025,
  대학: "",
  모집단위: "",
  전형: "",
  학년: 1,
  학기: 1,
  산출범위: "전체",
  등급체계: "5등급제",
  평균등급: 2.25,
  표본수: 30,
  출처: "가상 집계 자료",
  산출정의: "가상 집단의 학점 가중 평균",
  교육과정: "가상 교육과정",
};

test("four public UTF-8 templates exactly match the header-only API and contain no data", async () => {
  assert.deepEqual(reviewSheetKinds, ["grades", "attendance", "activities", "benchmarks"]);
  for (const kind of reviewSheetKinds) {
    const template = reviewSheetTemplate(kind);
    assert.equal(
      await readFile(
        new URL("../public/templates/review-" + kind + ".csv", import.meta.url),
        "utf8",
      ),
      template,
    );
    assert.deepEqual(parseReviewSheet(kind, template), { rows: [] });
    assert.equal(template.split("\r\n").length, 2);
  }
  assert.throws(() => reviewSheetTemplate("unknown"), /종류/);
  assert.throws(() => parseReviewSheet("__proto__", ""), /종류/);
});

test("grades retain values, scale and deterministic internal IDs without accepting IDs from CSV", () => {
  const result = parseReviewSheet(
    "grades",
    csv("grades", [grade, { ...grade, 학기: 2, 등급체계: "rank5", 석차등급: 5, 학점: 2.5 }]),
  );
  assert.deepEqual(result.rows[0], {
    id: "grade_1",
    grade: 1,
    semester: 1,
    subject: "가상 수학",
    subjectGroup: "수학",
    credits: 3,
    scale: "rank9",
    rank: 2,
    achievement: "A",
    rawScore: 91,
    major: true,
    recommended: false,
    core: true,
    sourcePage: "가상 문서 1쪽",
  });
  assert.equal(result.rows[1].id, "grade_2");
  assert.equal(result.rows[1].scale, "rank5");
  assert.equal(result.rows[1].credits, 2.5);
  assert.throws(
    () =>
      parseReviewSheet(
        "grades",
        csv("grades", [{ ...grade, id: "caller-controlled" }], [...columns("grades"), "id"]),
      ),
    /알 수 없는 헤더/,
  );
});

test("blank nullable numbers stay null, while explicit zero is preserved only where valid", () => {
  const row = parseReviewSheet(
    "grades",
    csv("grades", [{ ...grade, 석차등급: "", 원점수: "", 핵심과목: "", 주요교과: "" }]),
  ).rows[0];
  assert.equal(row.rank, null);
  assert.equal(row.rawScore, null);
  assert.equal(row.major, false);
  assert.equal(row.core, false);
  assert.equal(
    parseReviewSheet("grades", csv("grades", [{ ...grade, 원점수: 0 }])).rows[0].rawScore,
    0,
  );
  assert.equal(
    parseReviewSheet("attendance", csv("attendance", [{ ...attendance, 수업일수: "" }])).rows[0]
      .schoolDays,
    null,
  );
  const activity = parseReviewSheet("activities", csv("activities", [creative])).rows[0];
  assert.equal(activity.semester, null);
  assert.equal(activity.credits, null);
  assert.throws(() => parseReviewSheet("grades", csv("grades", [{ ...grade, 학점: "" }])), /학점/);
  assert.throws(
    () => parseReviewSheet("attendance", csv("attendance", [{ ...attendance, 지각: "" }])),
    /지각/,
  );
});

test("core, recommended and major labels remain distinct in grades and benchmark scopes", () => {
  const row = parseReviewSheet(
    "grades",
    csv("grades", [{ ...grade, 핵심과목: "예", 권장과목: "아니오", 주요교과: "아니오" }]),
  ).rows[0];
  assert.equal(row.core, true);
  assert.equal(row.recommended, false);
  assert.equal(row.major, false);
  const scopes = parseReviewSheet(
    "benchmarks",
    csv(
      "benchmarks",
      ["핵심과목", "권장과목", "주요교과"].map((산출범위) => ({ ...benchmark, 산출범위 })),
    ),
  ).rows.map((value) => value.scope);
  assert.deepEqual(scopes, ["core", "recommended", "major"]);
  assert.throws(
    () =>
      parseReviewSheet("benchmarks", csv("benchmarks", [{ ...benchmark, 산출범위: "전공관련" }])),
    /산출범위/,
  );
});

test("quoted commas, escaped quotes, multiline text, CRLF and reordered headers parse without losing cells", () => {
  const input = { ...creative, 내용: '가상 활동, 관찰\r\n"질문"을 기록했다.' };
  const result = parseReviewSheet(
    "activities",
    csv("activities", [input], [...columns("activities")].reverse()),
  );
  assert.equal(result.rows[0].text, '가상 활동, 관찰\n"질문"을 기록했다.');
  assert.equal(result.rows[0].kind, "creative");
  assert.deepEqual(
    parseReviewSheet("activities", csv("activities", [input]).replace(/^\uFEFF/, "")).rows,
    result.rows,
  );
});

test("headers must be complete, unique, known and specific to exactly one dataset", () => {
  const expected = columns("grades");
  for (const headers of [
    expected.slice(1),
    [...expected, expected[0]],
    [...expected, "학생 이름"],
    expected.map((value, i) => (i === 0 ? "학냔" : value)),
  ]) {
    assert.throws(() => parseReviewSheet("grades", csv("grades", [grade], headers)), /CSV 1행/);
  }
  assert.throws(() => parseReviewSheet("grades", csv("benchmarks", [benchmark])), /헤더/);
  assert.throws(() => parseReviewSheet("grades", ""), /헤더/);
});

test("malformed quoting and unequal field counts fail instead of partial recovery", () => {
  const header = reviewSheetTemplate("activities");
  for (const suffix of [
    '"unterminated',
    'plain"quote',
    '"closed"extra',
    '"closed" extra',
    "one,two",
  ])
    assert.throws(() => parseReviewSheet("activities", header + suffix), /CSV 2행/);
  assert.throws(() => parseReviewSheet("grades", csv("grades", [grade]) + "1,2\r\n"), /CSV 3행/);
});

test("formula prefixes, invisible prefix tricks and control characters are rejected in every column", () => {
  for (const value of [
    "=1+1",
    "+2",
    "@SUM(A1)",
    "-2",
    "-0",
    "\t =SECRET()",
    "\u200B=SECRET()",
    "\u2060@SECRET()",
    "\u0000bad",
  ]) {
    const input = csv("grades", [{ ...grade, 근거쪽: value }]);
    assert.throws(
      () => parseReviewSheet("grades", input),
      (error) => /CSV 2행/.test(error.message) && !error.message.includes("SECRET"),
    );
  }
  assert.throws(
    () =>
      parseReviewSheet(
        "benchmarks",
        csv("benchmarks", [{ ...benchmark, 출처: '=HYPERLINK("https://example.test")' }]),
      ),
    /수식/,
  );
});

test("grade scale, rank, achievement, credit and score validation never converts scale or missing values", () => {
  const valid = parseReviewSheet(
    "grades",
    csv("grades", [{ ...grade, 등급체계: "성취평가", 석차등급: "", 성취도: "P" }]),
  ).rows[0];
  assert.equal(valid.scale, "achievement");
  assert.equal(valid.rank, null);
  assert.equal(valid.achievement, "P");
  for (const patch of [
    { 등급체계: "5등급제", 석차등급: 6 },
    { 석차등급: 0 },
    { 석차등급: 1.5 },
    { 등급체계: "성취평가" },
    { 성취도: "F" },
    { 등급체계: "percentile" },
    { 학점: 31 },
    { 학점: "Infinity" },
    { 원점수: 101 },
    { 원점수: "1e2" },
    { 학기: 3 },
    { 학년: 4 },
    { 핵심과목: "maybe" },
    { 교과군: "" },
  ]) {
    assert.throws(
      () => parseReviewSheet("grades", csv("grades", [{ ...grade, ...patch }])),
      /CSV 2행/,
    );
  }
});

test("duplicate semester subjects and attendance grades fail; distinct semesters remain distinct", () => {
  assert.throws(
    () =>
      parseReviewSheet(
        "grades",
        csv("grades", [grade, { ...grade, 과목: " 가상 수학 ", 학점: 5 }]),
      ),
    /CSV 3행.*중복/,
  );
  assert.equal(
    parseReviewSheet("grades", csv("grades", [grade, { ...grade, 학기: 2 }])).rows.length,
    2,
  );
  assert.throws(
    () => parseReviewSheet("attendance", csv("attendance", [attendance, attendance])),
    /중복/,
  );
});

test("attendance enforces integer counts and school-day totals without deriving lateness into absence", () => {
  const result = parseReviewSheet("attendance", csv("attendance", [attendance])).rows[0];
  assert.equal(result.illness, 1);
  assert.equal(result.late, 2);
  for (const patch of [
    { 수업일수: 1, 질병결석: 2 },
    { 지각: 1.5 },
    { 결과: 401 },
    { 수업일수: 401 },
  ])
    assert.throws(
      () => parseReviewSheet("attendance", csv("attendance", [{ ...attendance, ...patch }])),
      /CSV 2행/,
    );
  assert.equal(
    parseReviewSheet("attendance", csv("attendance", [{ ...attendance, 수업일수: 400 }])).rows[0]
      .schoolDays,
    400,
  );
});

test("creative and subject activities share one schema but require their own identifying fields", () => {
  const rows = parseReviewSheet("activities", csv("activities", [creative, subject])).rows;
  assert.deepEqual(
    rows.map((row) => [row.id, row.kind]),
    [
      ["activity_1", "creative"],
      ["activity_2", "subject"],
    ],
  );
  for (const bad of [
    { ...creative, 영역: "" },
    { ...subject, 과목: "" },
    { ...subject, 교과군: "" },
    { ...creative, 내용: "" },
    { ...creative, 구분: "other" },
  ])
    assert.throws(() => parseReviewSheet("activities", csv("activities", [bad])), /CSV 2행/);
});

test("benchmark rows preserve separate school/applicant, scope, year and scale contexts without averaging", () => {
  const applicant = {
    ...benchmark,
    집단: "지원자",
    대학: "가상 대학",
    모집단위: "가상 학과",
    전형: "가상 전형",
    평균등급: 1.2,
  };
  const rows = parseReviewSheet(
    "benchmarks",
    csv("benchmarks", [
      benchmark,
      applicant,
      { ...benchmark, 등급체계: "rank9", 평균등급: 7.3 },
      { ...benchmark, 산출범위: "주요교과", 평균등급: 3.4 },
      { ...benchmark, 학년도: 2024 },
    ]),
  ).rows;
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((row) => row.mean),
    [2.25, 1.2, 7.3, 3.4, 2.25],
  );
  assert.equal(rows[1].population, "applicants");
  assert.equal(rows[2].scale, "rank9");
  assert.equal(rows[3].scope, "major");
  assert.equal(rows[4].year, 2024);
  assert.equal(rows[4].id, "benchmark_5");
});

test("benchmarks reject undersized populations, invalid means and missing source/context", () => {
  for (const patch of [
    { 표본수: 9 },
    { 표본수: 10.5 },
    { 표본수: 10000001 },
    { 평균등급: 0 },
    { 평균등급: 5.1 },
    { 평균등급: "NaN" },
    { 등급체계: "성취평가" },
    { 산출범위: "unknown" },
    { 집단: "individual" },
    { 집단: "지원자" },
    { 출처: "" },
    { 산출정의: "" },
    { 학년도: new Date().getFullYear() + 1 },
  ]) {
    assert.throws(
      () => parseReviewSheet("benchmarks", csv("benchmarks", [{ ...benchmark, ...patch }])),
      /CSV 2행/,
    );
  }
  assert.equal(
    parseReviewSheet("benchmarks", csv("benchmarks", [{ ...benchmark, 표본수: 10 }])).rows[0]
      .sampleSize,
    10,
  );
  assert.throws(
    () =>
      parseReviewSheet(
        "benchmarks",
        csv(
          "benchmarks",
          [{ ...benchmark, 이름: "가상 인물" }],
          [...columns("benchmarks"), "이름"],
        ),
      ),
    /헤더/,
  );
});

test("duplicate benchmark context is rejected even when source or mean differs", () => {
  assert.throws(
    () =>
      parseReviewSheet(
        "benchmarks",
        csv("benchmarks", [benchmark, { ...benchmark, 출처: "다른 가상 자료", 평균등급: 3.2 }]),
      ),
    /CSV 3행.*중복/,
  );
  assert.equal(
    parseReviewSheet(
      "benchmarks",
      csv("benchmarks", [benchmark, { ...benchmark, 교육과정: "다른 가상 교육과정" }]),
    ).rows.length,
    2,
  );
});

test("row limits, field lengths and UTF-8 byte bounds are enforced before returning a dataset", () => {
  const cases = [
    ["grades", 200, (index) => ({ ...grade, 과목: "가상 과목 " + index })],
    ["activities", 200, () => creative],
    ["benchmarks", 1000, (index) => ({ ...benchmark, 교육과정: "가상 기준 " + index })],
  ];
  for (const [kind, limit, row] of cases) {
    assert.equal(
      parseReviewSheet(
        kind,
        csv(
          kind,
          Array.from({ length: limit }, (_, i) => row(i)),
        ),
      ).rows.length,
      limit,
    );
    assert.throws(
      () =>
        parseReviewSheet(
          kind,
          csv(
            kind,
            Array.from({ length: limit + 1 }, (_, i) => row(i)),
          ),
        ),
      /최대/,
    );
  }
  assert.throws(
    () =>
      parseReviewSheet(
        "attendance",
        csv(
          "attendance",
          [1, 2, 3, 1].map((학년) => ({ ...attendance, 학년 })),
        ),
      ),
    /최대 3행/,
  );
  assert.throws(
    () =>
      parseReviewSheet(
        "activities",
        csv("activities", [{ ...creative, 내용: "가".repeat(20001) }]),
      ),
    /20000자/,
  );
  assert.throws(
    () => parseReviewSheet("grades", csv("grades", [{ ...grade, 근거쪽: "가".repeat(81) }])),
    /80자/,
  );
  assert.throws(() => parseReviewSheet("grades", "가".repeat(350000)), /1MiB/);
});

test("only blank rows are ignored; invalid later records never yield a partial import", () => {
  const input = csv("grades", [grade]);
  assert.equal(parseReviewSheet("grades", input + "\r\n\r\n").rows.length, 1);
  assert.throws(
    () =>
      parseReviewSheet(
        "grades",
        csv("grades", [grade, { ...grade, 과목: "두 번째 가상 과목", 학년: 7 }]),
      ),
    /CSV 3행/,
  );
});
