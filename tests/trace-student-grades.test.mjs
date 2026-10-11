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
  subjectMean: 77,
  stdDev: 13,
  enrollmentCount: 999,
  achievementDistribution: { A: 80 },
  ...o,
});
async function setup(store) {
  const f = await fixture(store),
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
  assert.deepEqual(
    Object.keys(result.publication.rows[0]).sort(),
    [
      "grade",
      "semester",
      "subject",
      "subjectGroup",
      "credits",
      "creditUnit",
      "scale",
      "rank",
      "achievement",
      "rawScore",
      "major",
      "recommended",
      "core",
    ].sort(),
  );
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

test("P2 private source changes do not change student projection; grade changes hide publication", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const before = await f.grades.view(f.student.account, f.sid);
  const data = await f.store.get(f.key);
  const changed = structuredClone(data.value);
  changed.sourceLabel = "PRIVATE_CHANGED";
  changed.activities = [{ text: "PRIVATE_EVALUATION" }];
  changed.grades[0].sourcePage = "PRIVATE_NEW_SOURCE";
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: f.key, revision: data.revision, value: changed }],
  });
  assert.deepEqual(await f.grades.view(f.student.account, f.sid), before);
  const now = await f.store.get(f.key);
  changed.grades[0].rank = 3;
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: f.key, revision: now.revision, value: changed }],
  });
  assert.equal((await f.grades.view(f.student.account, f.sid)).publication, null);
});
test("P2 publication receipt replay cannot resurrect withdrawn grades and mismatched input is rejected", async () => {
  const f = await setup(),
    id = crypto.randomUUID();
  await f.grades.write(f.admin, f.sid, id, publish);
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), {
    action: "retract",
    publicationRevision: 1,
  });
  await f.grades.write(f.admin, f.sid, id, publish);
  assert.equal((await f.grades.view(f.student.account, f.sid)).publication, null);
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, id, { ...publish, publicationRevision: 2 }),
    status(409),
  );
});
test("P2 assigned teacher can report without exposing reports or private store revisions", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const before = await f.grades.view(f.student.account, f.sid);
  await f.grades.write(f.teacher.account, f.sid, crypto.randomUUID(), {
    action: "report",
    publicationVersion: before.publication.version,
    message: "PRIVATE_REPORT",
  });
  assert.deepEqual(await f.grades.view(f.student.account, f.sid), before);
  await assert.rejects(() => f.grades.manage(f.teacher.account, f.sid), status(403));
  await assert.rejects(
    () =>
      f.grades.write(f.student.account, f.sid, crypto.randomUUID(), {
        action: "report",
        publicationVersion: before.publication.version,
        message: "가상",
      }),
    status(403),
  );
});
test("P2 current credential and assignments are rechecked", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const a = await f.store.get("account/" + f.student.account.id);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      {
        key: a.key,
        revision: a.revision,
        value: { ...a.value, credentialVersion: a.value.credentialVersion + 1 },
      },
    ],
  });
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(401));
  const d = await f.store.get("directory");
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: d.key, revision: d.revision, value: { ...d.value, groups: [] } }],
  });
  await assert.rejects(() => f.grades.view(f.teacher.account, f.sid), status(404));
});
test("P2 publish commit race rejects all publication and audit writes", async () => {
  const f = await setup(),
    commit = f.store.commit.bind(f.store);
  let fired = false;
  f.store.commit = async (request) => {
    if (!fired && request.id.startsWith("student-grade-")) {
      fired = true;
      const data = await f.store.get(f.key);
      await commit({
        id: crypto.randomUUID(),
        changes: [{ key: data.key, revision: data.revision, value: data.value }],
      });
    }
    return commit(request);
  };
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish),
    status(409),
  );
  assert.equal(fired, true);
  assert.equal((await f.store.get("student-grade-publication/" + f.sid)).value, null);
  assert.equal(
    [...f.store.rows.keys()].filter((k) => k.startsWith("audit/student-grade/")).length,
    0,
  );
});

test("P2 real graduation removes access and existence for former student and assigned teacher", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const d = await f.service.directory(),
    s = d.value.students.find((x) => x.id === f.sid);
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: s.id,
    revision: d.revision,
    name: s.name,
    number: s.number,
    grade: s.grade,
    year: s.year,
    className: s.className,
    graduate: true,
  });
  for (const actor of [f.student.account, f.teacher.account]) {
    await assert.rejects(
      () => f.grades.view(actor, f.sid),
      (e) => [401, 404].includes(e.status),
    );
    await assert.rejects(
      () =>
        f.grades.write(actor, f.sid, crypto.randomUUID(), {
          action: "report",
          publicationVersion: "x".repeat(43),
          message: "가상",
        }),
      (e) => [401, 404].includes(e.status),
    );
  }
});
test("P2 source retraction hides publication and denies new publish without partial write", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      { key: `audit/review-retraction/${f.sid}/1`, revision: 0, value: { reason: "가상철회" } },
    ],
  });
  assert.equal((await f.grades.view(f.student.account, f.sid)).publication, null);
  const id = crypto.randomUUID();
  await assert.rejects(
    () => f.grades.write(f.admin, f.sid, id, { ...publish, publicationRevision: 1 }),
    status(409),
  );
  assert.equal((await f.store.get("receipt/student-grade/" + id)).value, null);
  assert.equal((await f.store.get("audit/student-grade/" + id)).value, null);
});
test("P2 stale publication revision cannot replace or withdraw newer publication", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const before = await f.grades.view(f.student.account, f.sid);
  for (const input of [publish, { action: "retract", publicationRevision: 0 }])
    await assert.rejects(
      () => f.grades.write(f.admin, f.sid, crypto.randomUUID(), input),
      status(409),
    );
  assert.deepEqual(await f.grades.view(f.student.account, f.sid), before);
});
test("P2 reassigned student identity cannot inherit the prior student's publication", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const d = await f.store.get("directory");
  d.value.students.find((s) => s.id === f.sid).accountId = "other-account";
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: d.key, revision: d.revision, value: d.value }],
  });
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(404));
});
test("P2 original-source retraction during GET rejects stale grades", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  f.store.beforeMany = () =>
    f.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: `audit/review-retraction/${f.sid}/1`, revision: 0, value: { reason: "가상철회" } },
      ],
    });
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(409));
});

test("P2 D1 transaction publication and directory CAS preserve atomicity", async () => {
  const { d1Fixture } = await import("./trace-d1-fixture.mjs");
  const { db, store } = d1Fixture({ after() {} }),
    f = await setup(store);
  try {
    await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
    assert.equal(
      (await f.grades.view(f.student.account, f.sid)).publication.summary.cumulative.display,
      "2.50",
    );
    const id = crypto.randomUUID();
    db.beforeBatch = async () => {
      const d = await store.get("directory");
      await store.commit({
        id: crypto.randomUUID(),
        changes: [{ key: d.key, revision: d.revision, value: d.value }],
      });
    };
    await assert.rejects(
      () => f.grades.write(f.admin, f.sid, id, { action: "retract", publicationRevision: 1 }),
      status(409),
    );
    assert.equal((await store.get("student-grade-publication/" + f.sid)).value.state, "published");
    assert.equal((await store.get("receipt/student-grade/" + id)).value, null);
    await f.grades.write(f.admin, f.sid, crypto.randomUUID(), {
      action: "retract",
      publicationRevision: 1,
    });
    assert.equal((await f.grades.view(f.student.account, f.sid)).publication, null);
  } finally {
    db.sql.close();
  }
});

test("P2 real account key reissue preserves grade identity while rejecting the old actor", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const before = await f.grades.view(f.student.account, f.sid);
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: f.student.account.id,
    reissue: true,
  });
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(401));
  const fresh = (await f.service.actor(f.student.account.id)).value;
  assert.equal(fresh.studentId, f.sid);
  assert.deepEqual(await f.grades.view(fresh, f.sid), before);
});
test("P2 inactive directory membership denies grade reads despite an active account", async () => {
  const f = await setup();
  await f.grades.write(f.admin, f.sid, crypto.randomUUID(), publish);
  const d = await f.store.get("directory");
  d.value.members.find((m) => m.id === f.student.account.id).active = false;
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: d.key, revision: d.revision, value: d.value }],
  });
  await assert.rejects(() => f.grades.view(f.student.account, f.sid), status(401));
});
