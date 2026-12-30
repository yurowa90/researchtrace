import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { EvidenceService } from "../lib/trace/review-evidence.ts";
import { ReviewService } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { GET } from "../app/api/trace/review/evidence/route.ts";
import { randomKey } from "../lib/trace/crypto.ts";

const status = (expected) => (error) => error.status === expected;
const data = (version = "v1") => ({
  ...emptyReviewData(),
  sourceLabel: "합성 검증 자료",
  sourceVersion: version,
  courseBasis: "합성 분류 기준",
  grades: [
    {
      id: "grade-a",
      grade: 1,
      semester: 1,
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 4,
      scale: "achievement",
      rank: null,
      achievement: "P",
      rawScore: null,
      major: false,
      recommended: true,
      core: false,
      sourcePage: "2쪽",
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
      text: version === "v1" ? "과거 가상 기록 첫 줄\n둘째 줄" : "현재 가상 기록",
      sourcePage: "3쪽",
    },
  ],
});
async function setup() {
  const f = await fixture(),
    student = await f.register("evidence-student"),
    other = await f.register("evidence-other"),
    teacher = await f.register("evidence-teacher", "teacher");
  await f.group([teacher], [student]);
  const review = new ReviewService(f.store, f.secret),
    evidence = new EvidenceService(f.store),
    sid = student.student.id;
  const save = (revision, value = data(), confirmations = {}) =>
    review.write(f.admin.id, randomUUID(), sid, "saveData", {
      revision,
      data: value,
      ...confirmations,
    });
  await save(0);
  return { ...f, student, other, teacher, review, evidence, sid, save };
}

test("evidence returns only the selected structured row and its exact provenance without blobs or account metadata", async () => {
  const f = await setup();
  f.store.getBlob = async () => {
    throw new Error("PDF download forbidden");
  };
  const result = await f.evidence.view(f.teacher.account, f.sid, 1, "grade-a");
  assert.deepEqual(result, {
    studentId: f.sid,
    viewerId: f.teacher.account.id,
    evidenceId: "grade-a",
    dataRevision: 1,
    currentRevision: 1,
    sourceLabel: "합성 검증 자료",
    sourceVersion: "v1",
    courseBasis: "합성 분류 기준",
    kind: "grade",
    row: data().grades[0],
  });
  assert.equal(result.row.rank, null);
  assert.equal(result.row.rawScore, null);
  assert.equal(result.row.achievement, "P");
  assert.equal(JSON.stringify(result).includes("activity-a"), false);
  assert.equal(JSON.stringify(result).includes(f.student.account.email), false);
});

test("historical evidence never resolves the same row ID against the current version", async () => {
  const f = await setup();
  await f.save(1, data("v2"));
  const historical = await f.evidence.view(f.teacher.account, f.sid, 1, "activity-a");
  const current = await f.evidence.view(f.teacher.account, f.sid, 2, "activity-a");
  assert.equal(historical.row.text, "과거 가상 기록 첫 줄\n둘째 줄");
  assert.equal(historical.sourceVersion, "v1");
  assert.equal(historical.currentRevision, 2);
  assert.equal(current.row.text, "현재 가상 기록");
  assert.equal(current.sourceVersion, "v2");
  await f.save(2, { ...data("v3"), activities: [] }, { clearKinds: ["activities"] });
  assert.equal(
    (await f.evidence.view(f.teacher.account, f.sid, 1, "activity-a")).row.text,
    historical.row.text,
  );
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 3, "activity-a"),
    status(404),
  );
});

test("students are denied before evidence identifiers are validated; unassigned students and histories are hidden", async () => {
  const f = await setup();
  await f.save(1, data("v2"));
  for (const [sid, revision, id] of [
    [f.sid, 1, "activity-a"],
    ["", NaN, ""],
    [f.other.student.id, 300, "missing"],
  ])
    await assert.rejects(() => f.evidence.view(f.student.account, sid, revision, id), status(403));
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.other.student.id, 1, "activity-a"),
    status(404),
  );
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a", true),
    status(403),
  );
  const directory = await f.store.get("directory");
  directory.value.groups = [];
  await f.store.commit({ id: randomUUID(), changes: [directory] });
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a"),
    (e) => e.status === 404 && !e.code,
  );
  assert.equal((await f.evidence.view(f.admin, f.sid, 1, "activity-a")).kind, "activity");
});

test("missing versions, future versions and missing row IDs never fall back to other sources", async () => {
  const f = await setup();
  for (const [revision, id] of [
    [0, "activity-a"],
    [2, "activity-a"],
    [1, "not-present"],
  ])
    await assert.rejects(
      () => f.evidence.view(f.teacher.account, f.sid, revision, id),
      (e) => e.status === 404 && e.code === "REVIEW_TARGET_MISSING",
    );
  for (const [revision, id] of [
    [NaN, "activity-a"],
    [-1, "activity-a"],
    [1.5, "activity-a"],
    [Number.MAX_SAFE_INTEGER + 1, "activity-a"],
    [1, "../activity-a"],
  ])
    await assert.rejects(() => f.evidence.view(f.teacher.account, f.sid, revision, id));
  await f.save(1, data("v2"));
  const history = await f.store.get("review-data-history/" + f.sid + "/1");
  history.value = null;
  await f.store.commit({ id: randomUUID(), changes: [history] });
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a"),
    status(404),
  );
});

test("credential replacement and disabled or inconsistent membership invalidate evidence access", async () => {
  for (const change of ["credential", "disabled", "membership"]) {
    const f = await setup();
    if (change === "membership") {
      const row = await f.store.get("directory");
      row.value.members.find((m) => m.id === f.teacher.account.id).role = "student";
      await f.store.commit({ id: randomUUID(), changes: [row] });
    } else {
      const row = await f.store.get("account/" + f.teacher.account.id);
      if (change === "credential") row.value.credentialVersion++;
      else row.value.active = false;
      await f.store.commit({ id: randomUUID(), changes: [row] });
    }
    await assert.rejects(
      () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a"),
      status(401),
    );
  }
});

test("in-flight current and historical source changes fail without returning stale evidence", async () => {
  for (const changed of ["current", "history"]) {
    const f = await setup();
    await f.save(1, data("v2"));
    const original = f.store.getMany.bind(f.store);
    f.store.getMany = async (keys) => {
      const rows = await original(keys);
      if (keys.includes("review-data/" + f.sid)) {
        f.store.getMany = original;
        const row = await f.store.get(
          changed === "current" ? "review-data/" + f.sid : "review-data-history/" + f.sid + "/1",
        );
        row.value.activities[0].text = "동시 변경된 합성 기록";
        await f.store.commit({ id: randomUUID(), changes: [row] });
      }
      return rows;
    };
    await assert.rejects(
      () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a"),
      status(409),
    );
  }
});

test("in-flight assignment and credential revocation are checked again after evidence reads", async () => {
  for (const evidenceId of ["activity-a", "missing"])
    for (const changed of ["assignment", "credential", "scope"]) {
      const f = await setup(),
        original = f.store.getMany.bind(f.store);
      f.store.getMany = async (keys) => {
        const rows = await original(keys);
        if (keys.includes("review-data/" + f.sid)) {
          f.store.getMany = original;
          const row = await f.store.get(
            changed === "credential" ? "account/" + f.teacher.account.id : "directory",
          );
          if (changed === "credential") row.value.credentialVersion++;
          else if (changed === "assignment") row.value.groups = [];
          else row.value.schoolName = "변경된 가상 학교";
          await f.store.commit({ id: randomUUID(), changes: [row] });
        }
        return rows;
      };
      await assert.rejects(
        () => f.evidence.view(f.teacher.account, f.sid, 1, evidenceId),
        (e) =>
          e.status === (changed === "assignment" ? 404 : changed === "credential" ? 401 : 409) &&
          e.code !== "REVIEW_TARGET_MISSING",
      );
    }
});

test("graduates require explicit administrator archive access, including old sources", async () => {
  const f = await setup();
  await f.save(1, data("v2"));
  const directory = await f.service.directory();
  await f.service.write(f.admin.id, randomUUID(), "student", {
    id: f.sid,
    revision: directory.revision,
    name: f.student.student.name,
    number: f.student.student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a"),
    status(404),
  );
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 1, "activity-a", true),
    status(403),
  );
  await assert.rejects(() => f.evidence.view(f.admin, f.sid, 1, "activity-a"), status(404));
  assert.equal((await f.evidence.view(f.admin, f.sid, 1, "activity-a", true)).sourceVersion, "v1");
  const original = f.store.getMany.bind(f.store);
  f.store.getMany = async (keys) => {
    const rows = await original(keys);
    if (keys.includes("review-data/" + f.sid)) {
      f.store.getMany = original;
      const row = await f.store.get("archive-index");
      row.value[0].className = "수정 반";
      await f.store.commit({ id: randomUUID(), changes: [row] });
    }
    return rows;
  };
  await assert.rejects(() => f.evidence.view(f.admin, f.sid, 1, "activity-a", true), status(409));
});

test("malformed stored evidence fails closed instead of returning unexpected fields", async () => {
  const f = await setup(),
    row = await f.store.get("review-data/" + f.sid);
  row.value.activities[0].unexpectedPrivateField = "가상 비공개 값";
  await f.store.commit({ id: randomUUID(), changes: [row] });
  await assert.rejects(
    () => f.evidence.view(f.teacher.account, f.sid, 2, "activity-a"),
    status(503),
  );
});

test("D1 evidence GET uses current sessions and private no-store responses without any Google request", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    savedEnv = { ...globalThis.__portalTestEnv },
    savedFetch = globalThis.fetch,
    origin = "https://evidence.school.test";
  const student = await f.register("route-student"),
    teacher = await f.register("route-teacher", "teacher");
  await f.group([teacher], [student]);
  const sid = student.student.id;
  await new ReviewService(store, f.secret).write(f.admin.id, randomUUID(), sid, "saveData", {
    revision: 0,
    data: data(),
  });
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  globalThis.fetch = async () => {
    throw new Error("External request forbidden");
  };
  t.after(() => {
    globalThis.fetch = savedFetch;
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, savedEnv);
  });
  const pending = await f.auth.createPending(
    { sub: "evidence-teacher-sub", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const token = await f.auth.finish(pending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
  const studentPending = await f.auth.createPending(
    { sub: "evidence-student-sub", email: student.account.email },
    "student",
  );
  const studentToken = await f.auth.finish(studentPending, {
    key: student.key,
    name: student.account.name,
    number: student.student.number,
    birthDate: "2010-01-02",
  });
  const request = (cookie = token, revision = "1", id = "activity-a") =>
    new Request(
      origin + "/api/trace/review/evidence?" + new URLSearchParams({ student: sid, revision, id }),
      { headers: { cookie: "__Host-trace-session=" + cookie } },
    );
  assert.equal((await GET(request(""))).status, 401);
  assert.equal((await GET(request(studentToken, "invalid", ""))).status, 403);
  for (const revision of ["", "1.0", "1e0", "01", "-1", "9007199254740992"])
    assert.equal((await GET(request(token, revision))).status, 400);
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal((await response.json()).row.text, "과거 가상 기록 첫 줄\n둘째 줄");
  const directory = await store.get("directory");
  directory.value.groups = [];
  await store.commit({ id: randomUUID(), changes: [directory] });
  assert.equal((await GET(request())).status, 404);
  await f.auth.logout(token);
  assert.equal((await GET(request())).status, 401);
});
