import test from "node:test";
import assert from "node:assert/strict";

let analysis;
try {
  analysis = await import("../lib/trace/course-analysis.ts");
} catch (error) {
  if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
}
const row = (id, values = {}) => ({
  id,
  grade: 1,
  semester: 1,
  subject: "가상 과목",
  subjectGroup: "과학",
  credits: 2,
  creditUnit: "credit",
  scale: "rank9",
  rank: 2,
  achievement: "A",
  rawScore: 90,
  major: false,
  recommended: false,
  core: false,
  sourcePage: "1",
  ...values,
});
const config = {
  grade: "all",
  groups: ["과학"],
  scale: "rank9",
  unit: "credit",
  average: "weighted",
};
const project = (rows, changes = {}) => {
  assert.equal(
    typeof analysis?.projectCourseAnalysis,
    "function",
    "course analysis projection is missing",
  );
  return analysis.projectCourseAnalysis(rows, { ...config, ...changes });
};

test("weighted and simple means use different denominators while preserving source rows", () => {
  const rows = [row("a", { credits: 1, rank: 1 }), row("b", { credits: 3, rank: 5 })];
  const original = structuredClone(rows);
  assert.equal(project(rows).semesters[0].all.mean, 4);
  assert.equal(project(rows, { average: "simple" }).semesters[0].all.mean, 3);
  assert.equal(project(rows).semesters[0].all.averageCredits, 4);
  assert.deepEqual(rows, original);
});
test("decimal weighted ties display with exact half-up rounding rather than binary toFixed", () => {
  const point = project([row("a", { credits: 19.9, rank: 1 }), row("b", { credits: 0.1, rank: 2 })])
    .semesters[0].all;
  assert.equal(point.mean, 1.005);
  assert.equal(point.display, "1.01");
  assert.equal(point.exactNumerator, "201");
  assert.equal(point.exactDenominator, "200");
});
test("simple mean ties use the same exact half-up display contract", () => {
  const rows = Array.from({ length: 200 }, (_, i) => row(String(i), { rank: i === 0 ? 2 : 1 }));
  const point = project(rows, { average: "simple" }).semesters[0].all;
  assert.equal(point.mean, 1.005);
  assert.equal(point.display, "1.01");
});
test("tiny known positive course amounts never display as zero", () => {
  assert.equal(typeof analysis?.formatCourseAmount, "function", "amount display is missing");
  assert.equal(analysis.formatCourseAmount(0.001), "<0.01");
  assert.equal(analysis.formatCourseAmount(0), "0");
  assert.equal(analysis.formatCourseAmount(null), "—");
  assert.equal(analysis.formatCourseAmount(1.005), "1.01");
});
test("CSV retains source curriculum and distinguishes filtered from unprovided semesters", () => {
  const p = project([row("a")], { grade: "1" });
  const csv = analysis.courseAnalysisCsv(p, {
    sourceLabel: "가상출처",
    sourceVersion: "가상판본",
    dataRevision: 3,
    courseBasis: "가상이수기준",
  });
  assert.ok(csv.includes('"이수 기준","가상이수기준"'));
  assert.ok(csv.includes('"원자료 판본","가상판본"'));
  assert.ok(csv.includes('"자료 판본 번호","3"'));
  const lines = csv.split("\r\n");
  assert.ok(lines.find((line) => line.startsWith('"1-1","2","')).endsWith('"예","예","제공 기록"'));
  assert.ok(lines.find((line) => line.startsWith('"1-2","","')).endsWith('"예","아니오","미제공"'));
  assert.ok(
    lines
      .find((line) => line.startsWith('"2-1","","'))
      .endsWith('"아니오","아니오","선택 학년 밖"'),
  );
});
test("unit and credit totals, shares and averages stay separate", () => {
  const p = project([
    row("a"),
    row("b", { creditUnit: "unit", credits: 8, rank: 9 }),
    row("c", { subjectGroup: "국어" }),
  ]);
  assert.deepEqual(p.totals.credit, { total: 4, related: 2, share: 50, count: 2, held: false });
  assert.deepEqual(p.totals.unit, { total: 8, related: 8, share: 100, count: 1, held: false });
  assert.equal(p.semesters[0].all.mean, 2);
  assert.equal(
    project(
      p.rows.map((r) => r.row),
      { unit: "unit" },
    ).semesters[0].all.mean,
    9,
  );
});
test("achievement and P rows count as completed courses but never numeric ranks", () => {
  const p = project([
    row("a"),
    row("p", { achievement: "P", rank: 1 }),
    row("ach", { scale: "achievement", rank: 1, credits: 3 }),
  ]);
  assert.equal(p.totals.credit.total, 7);
  assert.equal(p.semesters[0].all.mean, 2);
  assert.equal(p.semesters[0].all.averageCredits, 2);
  assert.equal(p.semesters[0].all.averageCount, 1);
  assert.ok(p.rows[1].averageExclusion);
});
test("unknown units and missing or non-value credits are excluded with explicit reasons", () => {
  const p = project([
    row("a"),
    row("unknown", { creditUnit: null }),
    row("missing", { valueStates: { credits: "not-provided" } }),
    row("nan", { credits: NaN }),
    row("zero", { credits: 0 }),
  ]);
  assert.equal(p.totals.credit.total, 2);
  assert.equal(p.excludedCount, 4);
  assert.ok(p.rows.slice(1).every((r) => r.creditExclusion && r.averageExclusion));
  assert.equal(
    project(
      p.rows.map((r) => r.row),
      { average: "simple" },
    ).semesters[0].all.mean,
    2,
  );
});
test("legacy absent unit keeps existing credit contract while explicit null stays unknown", () => {
  const p = project([
    row("legacy", { creditUnit: undefined, credits: 3 }),
    row("unknown", { creditUnit: null, credits: 5 }),
  ]);
  assert.equal(p.totals.credit.total, 3);
  assert.equal(p.rows[0].unit, "credit");
  assert.equal(p.rows[1].unit, null);
});
test("initial scale and unit come from a calculable row instead of unrelated or missing records", () => {
  assert.equal(typeof analysis?.initialCourseSelection, "function", "initial selection is missing");
  const selection = analysis.initialCourseSelection([
    row("missing", { rank: null }),
    row("valid", { scale: "rank5", creditUnit: "unit" }),
  ]);
  assert.equal(selection.scale, "rank5");
  assert.equal(selection.unit, "unit");
  assert.equal(
    project([row("valid", { scale: "rank5", creditUnit: "unit" })], selection).semesters[0].all
      .mean,
    2,
  );
});
test("rank5 and rank9 never share a denominator and bad ranks are rejected", () => {
  const rows = [
    row("a", { rank: 7 }),
    row("b", { scale: "rank5", rank: 2 }),
    row("c", { scale: "rank5", rank: 8 }),
  ];
  assert.equal(project(rows).semesters[0].all.mean, 7);
  assert.equal(project(rows, { scale: "rank5" }).semesters[0].all.mean, 2);
  assert.equal(project(rows, { scale: "rank5" }).totals.credit.total, 6);
});
test("non-value rank status overrides a numeric placeholder", () => {
  const p = project([row("a"), row("b", { rank: 9, valueStates: { rank: "not-calculated" } })]);
  assert.equal(p.semesters[0].all.mean, 2);
  assert.equal(p.semesters[0].all.averageCount, 1);
});
test("grade filter applies to source rows, year totals and every trend", () => {
  const p = project([row("a"), row("b", { grade: 2, semester: 2, credits: 6, rank: 4 })], {
    grade: "2",
  });
  assert.deepEqual(
    p.rows.map((r) => r.row.id),
    ["b"],
  );
  assert.equal(p.totals.credit.total, 6);
  assert.deepEqual(
    p.years.map((r) => r.grade),
    [2],
  );
  assert.equal(p.semesters[0].all.mean, null);
  assert.equal(p.semesters[3].all.mean, 4);
  assert.equal(p.semesters[0].groups[0].mean, null);
});
test("six semester projection preserves gaps and absent semesters rather than inventing zero", () => {
  const p = project([
    row("a"),
    row("b", { semester: 2, scale: "achievement", rank: null }),
    row("c", { grade: 2, semester: 2 }),
  ]);
  assert.equal(p.semesters.length, 6);
  assert.deepEqual(
    p.semesters.map((s) => s.all.mean),
    [2, null, null, 2, null, null],
  );
  assert.equal(p.semesters[1].all.totalCredits, 2);
  assert.equal(p.semesters[2].all.totalCredits, null);
  assert.equal(p.semesters[5].provided, false);
});
test("selected groups affect related metrics only and group averages match raw selected courses", () => {
  const p = project(
    [row("a", { rank: 1 }), row("b", { subjectGroup: "국어", rank: 5, credits: 6 })],
    { groups: ["국어"] },
  );
  assert.equal(p.semesters[0].all.mean, 4);
  assert.equal(p.semesters[0].related.mean, 5);
  assert.equal(p.semesters[0].groups[0].mean, 5);
  assert.equal(p.totals.credit.share, 75);
  assert.equal(p.years[0].groups.find((g) => g.group === "국어").credit, 6);
});
test("empty group selection is truly empty instead of all courses", () => {
  const p = project([row("a")], { groups: [] });
  assert.equal(p.totals.credit.related, 0);
  assert.equal(p.semesters[0].related.mean, null);
  assert.deepEqual(p.semesters[0].groups, []);
});
test("empty data never fabricates totals or averages", () => {
  const p = project([]);
  assert.equal(p.totals.credit.total, null);
  assert.equal(p.totals.credit.share, null);
  assert.ok(p.semesters.every((s) => s.all.mean === null && !s.provided));
});
test("direct selections survive grade or averaging changes and custom preset choice", () => {
  assert.equal(typeof analysis?.updateCourseSelection, "function", "selection update is missing");
  const initial = { ...config, preset: "health" };
  const direct = analysis.updateCourseSelection(
    initial,
    { type: "group", group: "국어", checked: true },
    ["국어", "수학", "과학"],
  );
  assert.equal(direct.preset, "custom");
  assert.deepEqual(direct.groups, ["과학", "국어"]);
  const custom = analysis.updateCourseSelection(direct, { type: "preset", preset: "custom" }, [
    "국어",
    "수학",
    "과학",
  ]);
  assert.deepEqual(custom.groups, direct.groups);
  assert.deepEqual(
    project([row("a")], { ...custom, grade: "2", average: "simple" }).config.groups,
    direct.groups,
  );
});
test("example preset uses only available exact groups without guessing categories", () => {
  assert.equal(typeof analysis?.updateCourseSelection, "function", "selection update is missing");
  const selected = analysis.updateCourseSelection(
    { ...config, preset: "custom" },
    { type: "preset", preset: "health" },
    ["과학", "외국어"],
  );
  assert.deepEqual(selected.groups, ["과학"]);
});
test("CSV exports filtered raw rows and the exact numerical projection with blanks for gaps", () => {
  const p = project([row("a", { subject: '=HYPERLINK("example")' }), row("b", { grade: 2 })], {
    grade: "1",
  });
  assert.equal(typeof analysis?.courseAnalysisCsv, "function", "CSV export is missing");
  const csv = analysis.courseAnalysisCsv(p);
  assert.ok(csv.startsWith("\ufeff"));
  assert.ok(csv.includes('"1-1","2","2","2","2","2","2","1","1"'));
  assert.ok(csv.includes('"3-2","","","","","","","0","0"'));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(!csv.includes('"b"'));
});
