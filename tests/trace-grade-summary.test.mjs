import test from "node:test";
import assert from "node:assert/strict";
import { summarizeGrades, formatGradeAverage } from "../lib/trace/grade-summary.ts";
const row = (o = {}) => ({
  id: "a",
  grade: 1,
  semester: 1,
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 3,
  creditUnit: "credit",
  scale: "rank5",
  rank: 2,
  achievement: "A",
  rawScore: null,
  major: true,
  recommended: false,
  core: false,
  sourcePage: "1",
  ...o,
});
const s11 = (x) => x.semesters.find((s) => s.grade === 1 && s.semester === 1);
test("P2 weighted grade summary preserves six semesters and shared display", () => {
  const x = summarizeGrades([row(), row({ id: "b", rank: 4, credits: 1 })]);
  assert.equal(x.scale, "rank5");
  assert.deepEqual(
    x.semesters.map((s) => [s.grade, s.semester]),
    [
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
      [3, 1],
      [3, 2],
    ],
  );
  const p = s11(x);
  assert.equal(p.numerator, 10);
  assert.equal(p.denominator, 4);
  assert.equal(p.average, 2.5);
  assert.equal(p.display, "2.50");
  assert.equal(p.totalCredits, 4);
  assert.equal(p.excludedCount, 0);
});
test("P2 decimal credits retain exact weights rather than rounding credits", () => {
  const x = summarizeGrades([row({ credits: 0.5 }), row({ id: "b", rank: 4, credits: 1.5 })]);
  const p = s11(x);
  assert.equal(p.numerator, 7);
  assert.equal(p.denominator, 2);
  assert.equal(p.display, "3.50");
  assert.equal(p.totalCredits, 2);
  assert.equal(BigInt(p.exactNumerator) * 2n, BigInt(p.exactDenominator) * 7n);
});

test("P2 missing and pass grades stay out of average, uncertain credits stay out of totals", () => {
  const p = s11(
    summarizeGrades([
      row(),
      row({ id: "p", scale: "achievement", rank: null, achievement: "P", credits: 2 }),
      row({ id: "missing", rank: null, credits: 4 }),
      row({ id: "badRank", rank: 4, credits: 5, valueStates: { rank: "invalid" } }),
      row({ id: "nullUnit", rank: 4, credits: 6, creditUnit: null }),
      row({ id: "badCredits", rank: 4, credits: 7, valueStates: { credits: "invalid" } }),
    ]),
  );
  assert.equal(p.numerator, 6);
  assert.equal(p.denominator, 3);
  assert.equal(p.display, "2.00");
  assert.equal(p.totalCredits, 14);
  assert.equal(p.excludedCount, 5);
});
test("P2 mixed scales fail instead of quietly excluding another scale", () => {
  assert.throws(
    () => summarizeGrades([row(), row({ id: "other", scale: "rank9", major: false })]),
    (e) => e.status === 400,
  );
  assert.equal(
    summarizeGrades([row(), row({ id: "other", scale: "rank9", major: false })], "major").scale,
    "rank5",
  );
});
test("P2 decimal half-up formatter and empty denominator", () => {
  assert.equal(formatGradeAverage(201, 200), "1.01");
  assert.equal(formatGradeAverage(2, 1), "2.00");
  assert.equal(formatGradeAverage(0, 0), "자료 없음");
  for (const [n, d] of [
    [NaN, 1],
    [1, Infinity],
    [-1, 1],
    [1, -1],
    [1.5, 1],
  ])
    assert.throws(
      () => formatGradeAverage(n, d),
      (e) => e.status === 400,
    );
});

test("P2 cumulative uses weights rather than mean of semester means", () => {
  const x = summarizeGrades([
    row(),
    row({ id: "b", semester: 2, rank: 4, credits: 1 }),
    row({
      id: "p",
      grade: 3,
      semester: 2,
      scale: "achievement",
      rank: null,
      achievement: "P",
      credits: 2,
    }),
  ]);
  assert.equal(x.cumulative.numerator, 10);
  assert.equal(x.cumulative.denominator, 4);
  assert.equal(x.cumulative.totalCredits, 6);
  assert.equal(x.cumulative.display, "2.50");
  assert.equal(summarizeGrades([]).cumulative.average, null);
});
test("P2 exact display handles safe integer rounding and missing states", () => {
  assert.equal(formatGradeAverage(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), "1.00");
  for (const state of ["missing", "not-calculated", "not-applicable", "invalid"]) {
    assert.equal(
      summarizeGrades([row({ valueStates: { rank: state } })]).cumulative.denominator,
      0,
    );
    assert.equal(
      summarizeGrades([row({ valueStates: { credits: state } })]).cumulative.totalCredits,
      0,
    );
  }
  for (const credits of [NaN, Infinity, -1])
    assert.throws(
      () => summarizeGrades([row({ credits })]),
      (e) => e.status === 400,
    );
});

for (const scale of ["rank5", "rank9"]) {
  test(`P2 explicit P stays outside weighted average even with numeric ${scale} rank`, async () => {
    const { reviewDataSchema } = await import("../lib/trace/record-extract/schemas.ts");
    const parsed = reviewDataSchema.parse({
      format: "TRACE-review-data-v2",
      sourceLabel: "TEST ONLY 합성 자료",
      sourceVersion: "synthetic-pass-v1",
      courseBasis: "가상 교육과정",
      grades: [
        row({ scale, rank: 2, credits: 3 }),
        row({
          id: "pass-course",
          subject: "가상 이수 과목",
          scale,
          rank: 1,
          achievement: "P",
          credits: 2,
        }),
      ],
      attendance: [],
      activities: [],
    });
    const result = summarizeGrades(parsed.grades);
    for (const point of [s11(result), result.cumulative]) {
      assert.equal(point.numerator, 6);
      assert.equal(point.denominator, 3);
      assert.equal(point.display, "2.00");
      assert.equal(point.totalCredits, 5);
      assert.equal(point.excludedCount, 1);
    }
  });
}
