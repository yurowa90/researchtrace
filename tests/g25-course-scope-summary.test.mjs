import assert from "node:assert/strict";
import test from "node:test";
import { projectCourseAnalysis } from "../lib/trace/course-analysis.ts";
import { courseScopeSummary } from "../app/school/course-scope-summary.ts";

const row = (id, fields = {}) => ({
  id,
  grade: 1,
  semester: 1,
  subject: "가상 과목",
  subjectGroup: "수학",
  credits: 1,
  creditUnit: "credit",
  scale: "rank5",
  rank: 1,
  achievement: "A",
  rawScore: null,
  major: false,
  recommended: false,
  core: false,
  sourcePage: "1",
  ...fields,
});
function summary(rows, overrides = {}) {
  const projection = projectCourseAnalysis(rows, {
    grade: "all",
    average: "weighted",
    unit: "credit",
    scale: "rank5",
    groups: ["수학"],
    ...overrides,
  });
  return Object.fromEntries(courseScopeSummary(projection).map((s) => [s.label, s]));
}

test("G25 pools rows across semesters, preserving overlapping scopes and filter choices", () => {
  const rows = [
    row("a", { major: true, core: true }),
    row("b", {
      grade: 2,
      credits: 3,
      rank: 5,
      major: true,
      recommended: true,
      subjectGroup: "과학",
    }),
    row("c", { semester: 2, credits: 2, rank: 2, core: true }),
  ];
  const original = structuredClone(rows);
  const s = summary(rows);
  assert.equal(s["전 교과"].display, "3.33");
  assert.equal(s["전 교과"].totalCredits, 6);
  assert.equal(s["주요교과"].display, "4.00");
  assert.equal(s["권장 과목"].display, "5.00");
  assert.equal(s["핵심 과목"].display, "1.67");
  assert.equal(s["선택 교과군"].display, "1.67");
  assert.equal(summary(rows, { average: "simple" })["주요교과"].display, "3.00");
  assert.equal(summary(rows, { grade: "1" })["주요교과"].display, "1.00");
  assert.deepEqual(rows, original);
});

test("G25 distinguishes absent scope labels, empty years, no group selection and absent groups", () => {
  const rows = [row("a")];
  assert.equal(summary(rows)["권장 과목"].status, "지정 과목 없음");
  assert.equal(summary(rows)["권장 과목"].totalCredits, null);
  assert.equal(summary(rows, { grade: "3" })["전 교과"].status, "성적 미제공");
  assert.equal(summary(rows, { groups: [] })["선택 교과군"].status, "교과군 미선택");
  assert.equal(summary(rows, { groups: ["과학"] })["선택 교과군"].status, "해당 기록 없음");
});

test("G25 discloses mixed scales, units, P, blank and uncalculated ranks without zero substitution", () => {
  const rows = [
    row("a"),
    row("b", { scale: "rank9", rank: 7, recommended: true }),
    row("c", { creditUnit: "unit", rank: 4 }),
    row("d", { achievement: "P" }),
    row("e", { rank: null, valueStates: { rank: "missing" } }),
    row("f", { rank: null, valueStates: { rank: "not-calculated" } }),
    row("g", { valueStates: { credits: "missing" } }),
  ];
  const s = summary(rows);
  assert.equal(s["전 교과"].display, "1.00");
  assert.equal(s["전 교과"].totalCredits, 5);
  assert.equal(s["전 교과"].averageCredits, 1);
  assert.equal(s["전 교과"].averageCount, 1);
  assert.match(s["전 교과"].status, /9등급제 1/);
  assert.match(s["전 교과"].status, /단위 기록 1/);
  assert.match(s["전 교과"].status, /성취도·P 과목 1/);
  assert.match(s["전 교과"].status, /석차등급 미기재 1/);
  assert.match(s["전 교과"].status, /석차등급 미산출 1/);
  assert.match(s["전 교과"].status, /이수량 미기재 1/);
  assert.equal(s["권장 과목"].display, "—");
  assert.equal(s["권장 과목"].averageCredits, null);
  assert.equal(summary(rows, { scale: "rank9" })["전 교과"].display, "7.00");
  assert.equal(summary(rows, { unit: "unit" })["전 교과"].display, "4.00");
});

test("G25 withholds only scopes containing an unresolved remark, preserving exact rounding elsewhere", () => {
  const rows = [
    row("a", { major: true, credits: 19.9 }),
    row("b", { major: true, credits: 0.1, rank: 2, semester: 2 }),
    row("c", { remarkState: "unresolved", core: true }),
  ];
  const s = summary(rows);
  assert.equal(s["전 교과"].display, "보류");
  assert.equal(s["전 교과"].averageCount, null);
  assert.equal(s["전 교과"].totalCredits, null);
  assert.equal(s["핵심 과목"].status, "비고 미확인");
  assert.equal(s["주요교과"].display, "1.01");
});
