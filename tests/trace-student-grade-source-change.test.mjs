// Independent P2 source-change pretests. All records and identities are synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService, reviewDataSchema } from "../lib/trace/review-service.ts";
import { StudentGradeService } from "../lib/trace/student-grade-service.ts";

const sample = (rank = 2) => ({
  format: "TRACE-review-data-v1",
  sourceLabel: "TEST ONLY 합성 자료",
  sourceVersion: "synthetic-v1",
  courseBasis: "가상 교육과정",
  grades: [
    {
      id: "synthetic-grade",
      grade: 1,
      semester: 1,
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 3,
      scale: "rank5",
      rank,
      achievement: "A",
      rawScore: 80,
      major: true,
      recommended: false,
      core: false,
      sourcePage: "1",
    },
  ],
  attendance: [],
  activities: [
    {
      id: "synthetic-activity",
      kind: "subject",
      grade: 1,
      semester: 1,
      area: "",
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 3,
      text: "TEST ONLY 비공개 활동",
      sourcePage: "2",
    },
  ],
});

function privateChange(data) {
  const next = structuredClone(data);
  next.sourceLabel = "TEST ONLY 다른 비공개 출처";
  next.sourceVersion = "synthetic-private-v2";
  next.grades[0].sourcePage = "3";
  next.activities[0].text = "TEST ONLY 수정한 비공개 활동";
  return next;
}

async function setup() {
  const f = await fixture();
  const student = await f.register("synthetic-source-change");
  const sid = student.student.id;
  const review = new ReviewService(f.store, f.secret);
  const grades = new StudentGradeService(f.store);
  const publicationKey = "student-grade-publication/" + sid;
  const save = (data, revision, requestId = randomUUID()) => {
    // Bad fixture shape must never masquerade as the intended behavioral RED.
    assert.deepEqual(reviewDataSchema.parse(data), data);
    return review.write(f.admin.id, requestId, sid, "saveData", { revision, data }, f.admin);
  };
  const restore = (revision, fromRevision, requestId = randomUUID()) =>
    review.write(
      f.admin.id,
      requestId,
      sid,
      "restoreData",
      { revision, fromRevision, reasonCode: "ADMIN_CORRECTION" },
      f.admin,
    );
  const publish = async () => {
    const data = await f.store.get("review-data/" + sid);
    const publication = await f.store.get(publicationKey);
    return grades.write(f.admin, sid, randomUUID(), {
      action: "publish",
      dataRevision: data.revision,
      publicationRevision: publication.revision,
      confirmed: true,
    });
  };
  return {
    ...f,
    student,
    sid,
    review,
    grades,
    save,
    restore,
    publish,
    publicationKey,
    publication: () => f.store.get(publicationKey),
    view: () => grades.view(student.account, sid),
  };
}

test("P2 source save A to B to A stays withdrawn until an explicit new publication", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.publish();
  const issued = await f.publication();
  await f.save(sample(4), 1);
  const withdrawn = await f.publication();
  assert.equal(withdrawn.value.state, "withdrawn");
  assert.equal(withdrawn.revision, issued.revision + 1);
  assert.deepEqual(withdrawn.value.rows, issued.value.rows);
  assert.equal(withdrawn.value.fingerprint, issued.value.fingerprint);
  assert.equal(withdrawn.value.sourceDataRevision, issued.value.sourceDataRevision);
  await f.save(sample(), 2);
  assert.deepEqual(await f.publication(), withdrawn);
  assert.equal((await f.view()).publication, null);
  await f.publish();
  assert.ok((await f.view()).publication);
});

test("P2 restoring original A after a changed B does not resurrect the old A publication", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.publish();
  await f.save(sample(4), 1);
  const beforeRestore = await f.publication();
  await f.restore(2, 1);
  assert.equal((await f.view()).publication, null);
  assert.equal((await f.publication()).value.state, "withdrawn");
  assert.deepEqual(await f.publication(), beforeRestore);
});

test("P2 restoring different grades withdraws the currently published source in the same commit", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.save(sample(4), 1);
  await f.publish();
  const issued = await f.publication();
  await f.restore(2, 1);
  const current = await f.publication();
  assert.equal(current.value.state, "withdrawn");
  assert.equal(current.revision, issued.revision + 1);
  assert.deepEqual(current.value.rows, issued.value.rows);
  assert.equal((await f.view()).publication, null);
  const retraction = await f.store.get("audit/review-retraction/" + f.sid + "/2");
  assert.notEqual(retraction.value.gradeProjectionUnchanged, true);
});

test("P2 private-only source save preserves the exact publication row and student response", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.publish();
  const before = await f.publication();
  const visible = await f.view();
  await f.save(privateChange(sample()), 1);
  assert.deepEqual(await f.publication(), before);
  assert.deepEqual(await f.view(), visible);
});

test("P2 private-only restore preserves a publication from the retracted current source revision", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.save(privateChange(sample()), 1);
  await f.publish();
  const before = await f.publication();
  const visible = await f.view();
  assert.equal(before.value.sourceDataRevision, 2);
  await f.restore(2, 1);
  assert.deepEqual(await f.publication(), before);
  assert.deepEqual(await f.view(), visible);
  const retraction = await f.store.get("audit/review-retraction/" + f.sid + "/2");
  assert.equal(retraction.value.gradeProjectionUnchanged, true);
});

const snapshot = (store) =>
  structuredClone([...store.rows.entries()].sort(([a], [b]) => a.localeCompare(b)));

for (const mode of ["save-existing", "save-missing", "restore-existing"]) {
  test(`P2 source change CAS preserves all concurrent publication writes: ${mode}`, async () => {
    const f = await setup();
    await f.save(sample(), 0);
    if (mode === "restore-existing") await f.save(sample(4), 1);
    if (mode !== "save-missing") await f.publish();
    const commit = f.store.commit.bind(f.store);
    const requestId = randomUUID();
    const targetCommit = "review_" + f.admin.id + "_" + requestId;
    let fired = false;
    let afterConcurrent;
    f.store.commit = async (request) => {
      if (request.id === targetCommit && !fired) {
        fired = true;
        // A real publish against the still-current source changes only its
        // publication/audit/receipt, including insertion at publication revision 0.
        await f.publish();
        afterConcurrent = snapshot(f.store);
      }
      return commit(request);
    };
    await assert.rejects(
      () =>
        mode === "restore-existing" ? f.restore(2, 1, requestId) : f.save(sample(4), 1, requestId),
      (error) => error?.status === 409,
    );
    assert.equal(fired, true);
    assert.deepEqual(snapshot(f.store), afterConcurrent);
    assert.equal(
      (await f.store.get("secure-result/" + f.admin.id + "_review_" + requestId)).value,
      null,
    );
  });
}

test("P2 legacy source retraction without a grade equality marker remains hidden", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.save(privateChange(sample()), 1);
  await f.publish();
  await f.store.commit({
    id: randomUUID(),
    changes: [
      {
        key: "audit/review-retraction/" + f.sid + "/2",
        revision: 0,
        value: {
          retracted: true,
          revision: 2,
          restoredFromRevision: 1,
          replacementRevision: 3,
          reasonCode: "ADMIN_CORRECTION",
          at: "2026-01-01T00:00:00.000Z",
        },
      },
    ],
  });
  assert.equal((await f.view()).publication, null);
});

test("P2 callers cannot supply the server-only grade equality marker", async () => {
  const f = await setup();
  await f.save(sample(), 0);
  await f.save(privateChange(sample()), 1);
  const before = snapshot(f.store);
  for (const [action, input] of [
    ["saveData", { revision: 2, data: sample(4), gradeProjectionUnchanged: true }],
    [
      "restoreData",
      {
        revision: 2,
        fromRevision: 1,
        reasonCode: "ADMIN_CORRECTION",
        gradeProjectionUnchanged: true,
      },
    ],
  ]) {
    await assert.rejects(() =>
      f.review.write(f.admin.id, randomUUID(), f.sid, action, input, f.admin),
    );
    assert.deepEqual(snapshot(f.store), before);
  }
});
