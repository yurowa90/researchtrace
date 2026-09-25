import test from "node:test";
import assert from "node:assert/strict";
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
      assert.equal(result.authorization.wholeSchoolTeacherVisible, count);
      assert.equal(result.authorization.studentRowsOnlyOwn, true);
      assert.ok(result.databaseBytesAfter > result.initialDocumentBytes);
      assert.ok(
        result.projection.estimatedThreeYearDocumentBytes > 500_000_000,
        "Unlimited full revision retention cannot be called permanently free",
      );
    },
  );
