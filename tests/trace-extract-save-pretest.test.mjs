// Astra independent pretest proposal; synthetic data only. User-approved reviewer exception, 2026-10-05.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";

const clone = (v) => structuredClone(v);

const sample = () => ({
  ...emptyReviewData(),
  sourceLabel: "TEST ONLY 합성 자료",
  sourceVersion: "synthetic-v1",
  grades: [
    {
      id: "grade-a",
      grade: 1,
      semester: 1,
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 4,
      scale: "rank5",
      rank: 2,
      achievement: "A",
      rawScore: null,
      major: false,
      recommended: false,
      core: false,
      sourcePage: "1",
    },
  ],
  attendance: [
    {
      grade: 1,
      schoolDays: 190,
      illness: 0,
      unexcused: 0,
      other: 0,
      late: 0,
      early: 0,
      missed: 0,
      note: "",
    },
  ],
  activities: [
    {
      id: "activity-a",
      kind: "subject",
      grade: 1,
      semester: 1,
      area: "",
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 4,
      text: "TEST ONLY 합성 탐구 기록",
      sourcePage: "2",
    },
  ],
});

async function setup() {
  const f = await fixture();
  const student = await f.register("synthetic-student");
  const teacher = await f.register("synthetic-teacher", "teacher");
  await f.group([teacher], [student]);
  const service = new ReviewService(f.store, f.secret);
  const sid = student.student.id;
  const write = (actor, input, requestId = randomUUID()) =>
    service.write(actor.id || actor.account.id, requestId, sid, "saveData", input);
  return { ...f, student, teacher, service, sid, write };
}

const snapshot = (f) => clone([...f.store.rows.entries()]);
const status = (n) => (e) => e.status === n;

test("saveData rejects blank source on the server without any writes", async () => {
  for (const field of ["sourceLabel", "sourceVersion"]) {
    for (const blank of ["", " ", "\t\n"]) {
      const f = await setup();
      const value = sample();
      value[field] = blank;
      const before = snapshot(f);
      await assert.rejects(() => f.write(f.admin, { revision: 0, data: value }));
      assert.deepEqual(snapshot(f), before);
    }
  }
});

test("saveData rejects implicit clearing of each populated kind", async () => {
  for (const kind of ["grades", "attendance", "activities"]) {
    const f = await setup();
    await f.write(f.admin, { revision: 0, data: sample() });
    const value = sample();
    value[kind] = [];
    const before = snapshot(f);
    await assert.rejects(() => f.write(f.admin, { revision: 1, data: value }));
    assert.deepEqual(snapshot(f), before);
  }
});

test("saveData still accepts legitimate zeros and preserves null values", async () => {
  const f = await setup();
  const value = sample();
  value.grades[0].rank = null;
  await f.write(f.admin, { revision: 0, data: value });
  const saved = await f.store.get("review-data/" + f.sid);
  assert.equal(saved.value.attendance[0].illness, 0);
  assert.equal(saved.value.grades[0].rank, null);
  assert.equal(saved.value.grades[0].rawScore, null);
});

test("teacher and student cannot save structured review data", async () => {
  const f = await setup();
  for (const actor of [f.teacher, f.student]) {
    const before = snapshot(f);
    await assert.rejects(() => f.write(actor, { revision: 0, data: sample() }), status(403));
    assert.deepEqual(snapshot(f), before);
  }
});

test("saveData request replay does not create extra revisions or history", async () => {
  const f = await setup();
  const requestId = randomUUID();
  const input = { revision: 0, data: sample() };
  await f.write(f.admin, input, requestId);
  const before = snapshot(f);
  await f.write(f.admin, input, requestId);
  assert.deepEqual(snapshot(f), before);

  const changed = clone(input);
  changed.data.grades[0].rank = 3;
  await assert.rejects(() => f.write(f.admin, changed, requestId), status(409));
  assert.deepEqual(snapshot(f), before);
});

test("in-flight account revocation rejects the whole save", async () => {
  const f = await setup();
  const original = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    if (request.id.startsWith("review_")) {
      f.store.commit = original;
      const account = await f.store.get("account/" + f.admin.id);
      account.value.active = false;
      await original({ id: randomUUID(), changes: [account] });
    }
    return original(request);
  };
  await assert.rejects(() => f.write(f.admin, { revision: 0, data: sample() }), status(409));
  assert.equal((await f.store.get("review-data/" + f.sid)).value, null);
  assert.equal(
    [...f.store.rows.keys()].some((key) => key.startsWith("review-data-history/" + f.sid + "/")),
    false,
  );
});

test("stale save never creates history before it is rejected", async () => {
  const f = await setup();
  await f.write(f.admin, { revision: 0, data: sample() });
  const before = snapshot(f);
  await assert.rejects(() => f.write(f.admin, { revision: 0, data: sample() }), status(409));
  assert.deepEqual(snapshot(f), before);
});

test("explicit clearing authorizes only the named kind", async () => {
  const f = await setup();
  await f.write(f.admin, { revision: 0, data: sample() });

  const value = sample();
  value.grades = [];
  value.activities = [];
  const before = snapshot(f);

  await assert.rejects(() =>
    f.write(f.admin, {
      revision: 1,
      data: value,
      clearKinds: ["grades"],
    }),
  );
  assert.deepEqual(snapshot(f), before);

  await f.write(f.admin, {
    revision: 1,
    data: value,
    clearKinds: ["grades", "activities"],
  });
  assert.equal((await f.store.get("review-data/" + f.sid)).revision, 2);
  assert.deepEqual((await f.store.get("review-data-history/" + f.sid + "/1")).value, sample());
});

test("restore creates a new revision without rewriting old evaluation evidence", async () => {
  const f = await setup();
  const first = sample();
  await f.write(f.admin, { revision: 0, data: first });

  const evaluationId = randomUUID();
  await f.service.write(f.teacher.account.id, evaluationId, f.sid, "saveEvaluation", {
    revision: 0,
    evaluation: {
      status: "shared",
      dataRevision: 1,
      ratings: [
        {
          criterionId: "inquiry",
          score: null,
          reason: "TEST ONLY",
          evidenceIds: ["activity-a"],
        },
      ],
      summary: "",
      questions: "",
      nextSteps: "",
    },
  });

  const second = sample();
  second.sourceVersion = "synthetic-v2";
  second.grades[0].rank = 4;
  await f.write(f.admin, { revision: 1, data: second });
  const boardBefore = await f.store.get("review-board/" + f.sid);

  await f.service.write(f.admin.id, randomUUID(), f.sid, "restoreData", {
    revision: 2,
    fromRevision: 1,
    reasonCode: "EXTRACTION_ERROR",
  });

  const current = await f.store.get("review-data/" + f.sid);
  assert.equal(current.revision, 3);
  assert.deepEqual(current.value, first);
  assert.deepEqual((await f.store.get("review-data-history/" + f.sid + "/1")).value, first);
  assert.deepEqual((await f.store.get("review-data-history/" + f.sid + "/2")).value, second);
  assert.deepEqual(await f.store.get("review-board/" + f.sid), boardBefore);
});

test("restore rejects unauthorized actors, absent history and stale revision", async () => {
  const f = await setup();
  await f.write(f.admin, { revision: 0, data: sample() });
  const second = sample();
  second.sourceVersion = "synthetic-v2";
  await f.write(f.admin, { revision: 1, data: second });

  for (const actor of [f.teacher.account, f.student.account]) {
    const before = snapshot(f);
    await assert.rejects(
      () =>
        f.service.write(actor.id, randomUUID(), f.sid, "restoreData", {
          revision: 2,
          fromRevision: 1,
          reasonCode: "EXTRACTION_ERROR",
        }),
      status(403),
    );
    assert.deepEqual(snapshot(f), before);
  }

  for (const input of [
    { revision: 2, fromRevision: 999, reasonCode: "EXTRACTION_ERROR" },
    { revision: 1, fromRevision: 1, reasonCode: "EXTRACTION_ERROR" },
    { revision: 2, fromRevision: 1, reasonCode: "FREE_TEXT_CANARY" },
  ]) {
    const before = snapshot(f);
    await assert.rejects(() =>
      f.service.write(f.admin.id, randomUUID(), f.sid, "restoreData", input),
    );
    assert.deepEqual(snapshot(f), before);
  }
});
