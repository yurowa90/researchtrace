import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { StudentGradeService } from "../lib/trace/student-grade-service.ts";
const row = (o = {}) => ({
  id: "grade-a",
  grade: 1,
  semester: 1,
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 3,
  creditUnit: "credit",
  scale: "rank5",
  rank: 2,
  achievement: "A",
  rawScore: 90,
  major: true,
  recommended: false,
  core: false,
  sourcePage: "PRIVATE_SOURCE",
  rawValues: { rank: "PRIVATE_RAW_VALUE" },
  ...o,
});
async function setup() {
  const f = await fixture(),
    student = await f.register("가상 학생"),
    teacher = await f.register("가상 교사", "teacher");
  await f.group([teacher], [student]);
  const sid = student.student.id,
    key = "review-data/" + sid;
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      {
        key,
        revision: 0,
        value: {
          format: "TRACE-review-data-v1",
          sourceLabel: "PRIVATE_SOURCE",
          sourceVersion: "v1",
          courseBasis: "가상",
          grades: [row(), row({ id: "grade-b", rank: 4, credits: 1 })],
          attendance: [],
          activities: [],
        },
      },
    ],
  });
  return { ...f, student, teacher, sid, key, grades: new StudentGradeService(f.store) };
}
const status = (n) => (e) => e?.status === n;
const publish = { action: "publish", dataRevision: 1, publicationRevision: 0, confirmed: true };
test("P2 administrator publishes only allowed student grades and retracts to identical empty projection", async () => {
  const f = await setup();
  const empty = await f.grades.view(f.student.account, f.sid);
  assert.equal(empty.publication, null);
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const result = await f.grades.view(f.student.account, f.sid);
  assert.equal(result.publication.rows.length, 2);
  assert.equal(JSON.stringify(result).includes("PRIVATE_"), false);
  assert.deepEqual(
    Object.keys(result.publication).sort(),
    ["publishedAt", "rows", "summary", "version"].sort(),
  );
  assert.equal(result.publication.summary.cumulative.display, "2.50");
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), {
    action: "retract",
    publicationRevision: 1,
  });
  assert.deepEqual(await f.grades.view(f.student.account, f.sid), empty);
});
test("P2 teacher and student cannot publish or retract; outsider cannot read", async () => {
  const f = await setup();
  for (const actor of [f.teacher.account, f.student.account])
    for (const input of [publish, { action: "retract", publicationRevision: 0 }])
      await assert.rejects(
        () => f.grades.write(actor, f.sid, crypto.randomUUID(), input),
        status(403),
      );
  const other = await f.register("別 가상 학생");
  await assert.rejects(() => f.grades.view(other.account, f.sid), status(404));
});
test("P2 stale source, omitted confirmation and injected projection are rejected", async () => {
  const f = await setup();
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, crypto.randomUUID(), { ...publish, dataRevision: 0 }),
    status(409),
  );
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, crypto.randomUUID(), { ...publish, confirmed: false }),
    status(400),
  );
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, crypto.randomUUID(), { ...publish, rows: [row()] }),
    status(400),
  );
});
test("P2 withdrawal during public read rejects stale payload", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  let fired = false;
  f.store.beforeMany = async () => {
    fired = true;
    await f.grades.write(f.admin, f.sid, crypto.randomUUID(), {
      action: "retract",
      publicationRevision: 1,
    });
  };
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(409));
  assert.equal(fired, true);
});
