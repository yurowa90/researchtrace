import test from "node:test";
import assert from "node:assert/strict";
import { SchoolService } from "../lib/trace/service.ts";
import { benchmarkD1School } from "../scripts/benchmark-d1-school.mjs";

for (const count of [300, 900, 1140])
  test(
    "D1 " +
      count +
      " synthetic students: 38/76 concurrent reads and isolated saves remain authorized",
    async () => {
      const result = await benchmarkD1School({ count });
      assert.equal(result.students, count);
      assert.equal(result.teachers, 20);
      assert.equal(result.classesPerGrade, 10);
      assert.ok([30, 38].includes(result.classSize));
      for (const scenario of result.scenarios) {
        assert.ok(scenario.maxQueries <= 50);
        assert.equal(scenario.failures, 0);
        assert.equal(scenario.rowsRead, null);
        if (scenario.kind === "same-entry-race") {
          assert.equal(scenario.success, 1);
          assert.equal(scenario.conflicts, 37);
        } else {
          assert.equal(scenario.success, scenario.concurrency);
          assert.equal(scenario.conflicts, 0);
        }
      }
      assert.equal(result.authorization.unassignedTeacherDenied, true);
      assert.equal(result.authorization.homeroomVisible, count / 10);
      assert.equal(result.authorization.wholeSchoolTeacherVisible, count);
      assert.equal(result.authorization.matchedTeacherRosters, 20);
      assert.equal(result.authorization.handoffVerified, true);
      assert.equal(result.authorization.studentRowsOnlyOwn, true);
      assert.ok(result.databaseBytesAfter > result.initialDocumentBytes);
      assert.ok(
        result.projection.estimatedThreeYearDocumentBytes > 500_000_000,
        "Unlimited full revision retention cannot be called permanently free",
      );
    },
  );

test("D1 scope checks catch swapped IDs and duplicates even when numbers and counts match", async (t) => {
  const original = SchoolService.prototype.view;
  t.mock.method(SchoolService.prototype, "view", async function (actor, sid, ...args) {
    const view = await original.call(this, actor, sid, ...args);
    if (actor.role === "student") {
      // Leave the visible student numbers and all list lengths unchanged.
      if (sid === "scale-record-0000") view.student.id = "scale-record-0001";
      if (sid === "scale-record-0001") view.students[0].id = "scale-record-0000";
      if (sid === "scale-record-0002") view.student.accountId = "scale-student-0000";
      if (sid === "scale-record-0003") view.students[0].accountId = "scale-student-0000";
      if (sid === "scale-record-0004") view.viewer.id = "scale-student-0000";
      if (sid === "scale-record-0005") view.viewer.studentId = "scale-record-0000";
      if (sid === "scale-record-0006") view.document.entries[0].authorId = "scale-student-0000";
    } else if (!sid) {
      if (actor.id === "scale-teacher-05") view.students[0].id = "scale-record-0000";
      if (actor.id === "scale-teacher-10") view.students[0].id = view.students[1].id;
      if (actor.id === "scale-teacher-19") view.students[0].id = "scale-hidden-alumnus";
    }
    return view;
  });
  const { authorization, scenarios } = await benchmarkD1School({ count: 300 });
  assert.equal(authorization.studentRowsOnlyOwn, false);
  assert.deepEqual(
    scenarios.filter((s) => s.kind === "student-read").map((s) => s.failures),
    [7, 7],
  );
  assert.equal(authorization.matchedTeacherRosters, 17);
});
