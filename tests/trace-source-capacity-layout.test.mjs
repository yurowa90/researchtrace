// Public declared layout is an independent semantic oracle, not pixel evidence.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import {
  sourceCapacityFixture,
  sourceCapacityStats,
  SOURCE_CAPACITY_TARGET as target,
  SOURCE_CAPACITY_GRADES as grades,
  SOURCE_CAPACITY_SUBJECTS as subjects,
  SOURCE_CAPACITY_INDIVIDUAL as individual,
  SOURCE_CAPACITY_BEHAVIOR as behavior,
} from "./fixtures/record-extract/source-capacity-corpus.mjs";
const compact = (s) => s.replace(/\s/gu, "");
test("public ten-page layout has its fixed declared counts and complete grade, attendance and activity oracle", () => {
  const fixture = sourceCapacityFixture();
  assert.deepEqual(sourceCapacityStats(fixture.pages), target.pageStats);
  assert.equal(target.pageCount, 10);
  assert.equal(target.sourceCharacters, 14163);
  const result = parseNativeRecord(fixture.pages, fixture.context);
  assert.deepEqual(
    result.issues.filter((i) => i.severity === "blocking"),
    [],
    "PUBLIC_LAYOUT_PREMISE_NOT_A_PDF_CAPACITY_FAILURE",
  );
  assert.deepEqual(
    result.data.grades.map((r) => [
      r.grade,
      r.semester,
      r.subjectGroup,
      r.subject,
      r.credits,
      r.rawScore,
      r.subjectMean,
      r.achievement,
      r.rank,
      r.enrollmentCount,
    ]),
    grades,
  );
  assert.deepEqual(
    result.data.grades.slice(0, 12).map((r) => r.achievementDistribution),
    Array.from({ length: 12 }, (_, i) =>
      i === 1 ? { A: 10, B: 20, C: 30, D: 20, E: 20 } : { A: 20, B: 30, C: 30, D: 15, E: 5 },
    ),
  );
  assert.deepEqual(
    result.data.attendance.map((r) => [r.grade, r.schoolDays]),
    [
      [1, 190],
      [2, 110],
    ],
  );
  assert.equal(result.data.activities.length, target.totalActivities);
  const rows = result.data.activities.filter((r) => r.kind === "subject");
  assert.equal(rows.length, 14);
  for (const expected of subjects) {
    const row = rows.find((r) => r.subject === expected.subject);
    assert.ok(row);
    assert.equal(row.grade, expected.grade);
    assert.equal(row.semester, expected.semester);
    assert.equal(compact(row.text), compact(expected.lines.join("")));
  }
  for (const [kind, expected] of [
    ["individual", individual],
    ["behavior", behavior],
  ]) {
    const matching = result.data.activities.filter((r) => r.kind === kind);
    assert.equal(matching.length, 1);
    assert.equal(compact(matching[0].text), compact(expected.join("")));
  }
  assert.deepEqual(
    result.data.activities
      .filter((r) => r.kind === "creative")
      .map((r) => [r.grade, r.area, r.hours]),
    [
      [1, "자율·자치활동", 12],
      [1, "동아리활동", 14],
      [2, "진로활동", 6],
    ],
  );
});
