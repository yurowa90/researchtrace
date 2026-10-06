import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { GET as reviewGet, POST as reviewPost } from "../app/api/trace/review/route.ts";
import { randomKey } from "../lib/trace/crypto.ts";

const gradeRow = () => ({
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
  major: true,
  recommended: false,
  core: false,
  sourcePage: "1",
});
const activity = () => ({
  id: "activity-a",
  kind: "subject",
  grade: 1,
  semester: 1,
  area: "",
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 4,
  text: "가상 자료에서 탐구 과정을 비교했다.",
  sourcePage: "2",
});
const data = () => ({
  ...emptyReviewData(),
  sourceLabel: "합성 자료",
  sourceVersion: "v1",
  grades: [gradeRow()],
  activities: [activity()],
});
const evaluation = (extra = {}) => ({
  status: "draft",
  dataRevision: 1,
  ratings: [
    { criterionId: "inquiry", score: null, reason: "추가 확인 필요", evidenceIds: ["activity-a"] },
  ],
  summary: "가상 평가",
  questions: "방법 선택의 이유",
  nextSteps: "근거 확인",
  ...extra,
});
const benchmark = (extra = {}) => ({
  id: "cohort-a",
  population: "applicants",
  year: 2025,
  university: "가상 대학",
  department: "가상 학과",
  admission: "가상 전형",
  grade: 1,
  semester: 1,
  scope: "all",
  scale: "rank5",
  mean: 2.4,
  sampleSize: 20,
  source: "합성 집계",
  definition: "가상 지원자 평균",
  courseBasis: "",
  ...extra,
});
async function setup() {
  const f = await fixture(),
    a = await f.register("student-a"),
    b = await f.register("student-b"),
    t = await f.register("teacher-a", "teacher"),
    u = await f.register("teacher-b", "teacher");
  await f.group([t, u], [a]);
  const r = new ReviewService(f.store, f.secret),
    sid = a.student.id;
  const write = (actor, action, input, id = randomUUID()) =>
    r.write(actor.id || actor.account.id, id, sid, action, input);
  return { ...f, a, b, t, u, r, sid, write };
}
const status = (expected) => (error) => error.status === expected;
test("review empty view is teacher only, assignment scoped and excludes student account metadata", async () => {
  const f = await setup(),
    view = await f.r.view(f.t.account, f.sid);
  assert.deepEqual(view.data, emptyReviewData());
  assert.equal(view.evaluations.length, 0);
  assert.equal(view.student.id, f.sid);
  assert.equal("accountId" in view.student, false);
  assert.equal("members" in view, false);
  assert.equal("groups" in view, false);
  await assert.rejects(() => f.r.view(f.a.account, f.sid), status(403));
  await assert.rejects(() => f.r.view(f.a.account, f.b.student.id), status(403));
  await assert.rejects(() => f.r.view(f.a.account, ""), status(403));
  await assert.rejects(() => f.r.view(f.t.account, f.b.student.id), status(404));
  await assert.rejects(() => f.r.view(f.t.account, f.sid, true), status(403));
});
test("only administrators replace structured data and aggregate benchmarks; reload preserves null scores", async () => {
  const f = await setup();
  await assert.rejects(() => f.write(f.t, "saveData", { revision: 0, data: data() }), status(403));
  await assert.rejects(
    () => f.write(f.t, "saveBenchmarks", { revision: 0, rows: [benchmark()] }),
    status(403),
  );
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  await f.write(f.admin, "saveBenchmarks", { revision: 0, rows: [benchmark()] });
  const id = randomUUID();
  await f.write(f.t, "saveEvaluation", { revision: 0, evaluation: evaluation() }, id);
  const reloaded = await new ReviewService(f.store, f.secret).view(f.t.account, f.sid);
  assert.equal(reloaded.dataRevision, 1);
  assert.equal(reloaded.benchmarkRevision, 1);
  assert.equal(reloaded.evaluations[0].id, id);
  assert.equal(reloaded.evaluations[0].ratings[0].score, null);
  assert.equal(reloaded.data.grades[0].rawScore, null);
  assert.equal(reloaded.benchmarks[0].sampleSize, 20);
});
test("private drafts stay with author and administrator; shared evaluations support scoped discussion and withdrawal", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  await f.write(f.t, "saveEvaluation", { revision: 0, evaluation: evaluation() }, id);
  assert.equal((await f.r.view(f.u.account, f.sid)).evaluations.length, 0);
  assert.equal((await f.r.view(f.admin, f.sid)).evaluations.length, 1);
  await assert.rejects(
    () => f.write(f.u, "addComment", { revision: 1, evaluationId: id, body: "확인 질문" }),
    status(404),
  );
  await f.write(f.t, "saveEvaluation", {
    revision: 1,
    evaluation: evaluation({ id, status: "shared" }),
  });
  await f.write(f.u, "addComment", {
    revision: 2,
    evaluationId: id,
    criterionId: "inquiry",
    body: "학생의 역할도 확인해 봅시다.",
  });
  assert.equal((await f.r.view(f.u.account, f.sid)).comments.length, 1);
  await f.write(f.t, "saveEvaluation", {
    revision: 3,
    evaluation: evaluation({ id, status: "draft" }),
  });
  const hidden = await f.r.view(f.u.account, f.sid);
  assert.equal(hidden.evaluations.length, 0);
  assert.equal(hidden.comments.length, 0);
  assert.equal((await f.r.view(f.admin, f.sid)).comments.length, 0);
});
test("identity fields and editing another author evaluation cannot be forged, including colliding request IDs", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  await f.write(
    f.t,
    "saveEvaluation",
    { revision: 0, evaluation: evaluation({ status: "shared" }) },
    id,
  );
  await assert.rejects(
    () => f.write(f.u, "saveEvaluation", { revision: 1, evaluation: evaluation({ id }) }),
    status(403),
  );
  await assert.rejects(
    () => f.write(f.admin, "saveEvaluation", { revision: 1, evaluation: evaluation({ id }) }),
    status(403),
  );
  await assert.rejects(() =>
    f.write(f.u, "saveEvaluation", {
      revision: 1,
      evaluation: evaluation({ authorId: f.t.account.id }),
    }),
  );
  await assert.rejects(
    () => f.write(f.u, "saveEvaluation", { revision: 1, evaluation: evaluation() }, id),
    status(409),
  );
  const saved = (await f.r.view(f.t.account, f.sid)).evaluations[0];
  assert.equal(saved.authorId, f.t.account.id);
  assert.equal(saved.authorName, f.t.account.name);
});
test("replacement preserves immutable source history and blocks relinking previous evaluation to new evidence", async () => {
  const f = await setup(),
    id = randomUUID(),
    original = data();
  await f.write(f.admin, "saveData", { revision: 0, data: original });
  await f.write(
    f.t,
    "saveEvaluation",
    { revision: 0, evaluation: evaluation({ status: "shared" }) },
    id,
  );
  const replacement = data();
  replacement.activities[0].text = "다른 판본에 있는 가상 기록";
  replacement.sourceVersion = "v2";
  await f.write(f.admin, "saveData", { revision: 1, data: replacement });
  assert.deepEqual((await f.store.get("review-data-history/" + f.sid + "/1")).value, original);
  const view = await f.r.view(f.t.account, f.sid);
  assert.equal(view.dataRevision, 2);
  assert.equal(view.evaluations[0].dataRevision, 1);
  await assert.rejects(
    () =>
      f.write(f.t, "saveEvaluation", {
        revision: 1,
        evaluation: evaluation({ id, dataRevision: 2 }),
      }),
    status(409),
  );
  await assert.rejects(
    () =>
      f.write(f.t, "saveEvaluation", {
        revision: 1,
        evaluation: evaluation({ id, summary: "이전 판본에 대한 수정된 가상 평가" }),
      }),
    status(409),
  );
  await f.write(f.t, "saveEvaluation", {
    revision: 1,
    evaluation: evaluation({ dataRevision: 2 }),
  });
  assert.equal((await f.r.view(f.t.account, f.sid)).evaluations.length, 2);
});
test("stale board/data/benchmark revisions cannot overwrite concurrent changes", async () => {
  const f = await setup();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  await assert.rejects(
    () => f.write(f.admin, "saveData", { revision: 0, data: emptyReviewData() }),
    status(409),
  );
  await f.write(f.t, "saveEvaluation", { revision: 0, evaluation: evaluation() });
  await assert.rejects(
    () => f.write(f.u, "saveEvaluation", { revision: 0, evaluation: evaluation() }),
    status(409),
  );
  await f.write(f.admin, "saveBenchmarks", { revision: 0, rows: [benchmark()] });
  await assert.rejects(
    () => f.write(f.admin, "saveBenchmarks", { revision: 0, rows: [] }),
    status(409),
  );
});
test("lost write response replays once and request IDs are bound to the exact student and payload", async () => {
  const f = await setup();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  const id = randomUUID(),
    input = { revision: 0, evaluation: evaluation() };
  f.store.lost = true;
  await assert.rejects(() => f.write(f.t, "saveEvaluation", input, id), /response loss/);
  assert.deepEqual(await f.write(f.t, "saveEvaluation", input, id), { saved: true });
  assert.equal((await f.r.view(f.t.account, f.sid)).evaluations.length, 1);
  await assert.rejects(
    () =>
      f.write(
        f.t,
        "saveEvaluation",
        { ...input, evaluation: evaluation({ summary: "다른 입력" }) },
        id,
      ),
    status(409),
  );
  await f.group([f.t], [f.a, f.b]);
  await assert.rejects(
    () => f.r.write(f.t.account.id, id, f.b.student.id, "saveEvaluation", input),
    status(409),
  );
});
test("receipts never bypass revoked assignment or disabled accounts", async () => {
  const f = await setup(),
    id = randomUUID(),
    input = { revision: 0, evaluation: evaluation({ dataRevision: 0, ratings: [] }) };
  await f.write(f.t, "saveEvaluation", input, id);
  const d = await f.store.get("directory");
  d.value.groups = [];
  await f.store.commit({ id: randomUUID(), changes: [d] });
  await assert.rejects(() => f.write(f.t, "saveEvaluation", input, id), status(404));
  const a = await f.store.get("account/" + f.t.account.id);
  a.value.active = false;
  await f.store.commit({ id: randomUUID(), changes: [a] });
  await assert.rejects(() => f.write(f.t, "saveEvaluation", input, id), status(401));
});
test("read rechecks assignment and credential version after fetching review documents", async () => {
  const f = await setup(),
    original = f.store.getMany.bind(f.store);
  f.store.getMany = async (keys) => {
    const rows = await original(keys);
    if (keys.includes("review-data/" + f.sid)) {
      f.store.getMany = original;
      const d = await f.store.get("directory");
      d.value.groups = [];
      await f.store.commit({ id: randomUUID(), changes: [d] });
    }
    return rows;
  };
  await assert.rejects(() => f.r.view(f.t.account, f.sid), status(404));
  await f.group([f.t], [f.a]);
  const a = await f.store.get("account/" + f.t.account.id);
  a.value.credentialVersion++;
  await f.store.commit({ id: randomUUID(), changes: [a] });
  await assert.rejects(() => f.r.view(f.t.account, f.sid), status(401));
  await assert.rejects(
    () =>
      f.r.write(
        f.t.account.id,
        randomUUID(),
        f.sid,
        "saveEvaluation",
        { revision: 0, evaluation: evaluation({ dataRevision: 0, ratings: [] }) },
        f.t.account,
      ),
    status(401),
  );
});
test("read fails if an evaluation becomes private or its source/benchmark changes during the read", async () => {
  for (const changed of ["board", "data", "benchmarks"]) {
    const f = await setup(),
      id = randomUUID();
    await f.write(f.admin, "saveData", { revision: 0, data: data() });
    await f.write(
      f.t,
      "saveEvaluation",
      { revision: 0, evaluation: evaluation({ status: "shared" }) },
      id,
    );
    const original = f.store.getMany.bind(f.store);
    f.store.getMany = async (keys) => {
      const rows = await original(keys);
      if (keys.includes("review-board/" + f.sid)) {
        f.store.getMany = original;
        const key =
          changed === "board"
            ? "review-board/" + f.sid
            : changed === "data"
              ? "review-data/" + f.sid
              : "review-benchmarks";
        const row = await f.store.get(key);
        if (changed === "board") row.value.evaluations[0].status = "draft";
        else if (changed === "data") row.value.sourceVersion = "changed";
        else row.value = [];
        await f.store.commit({ id: randomUUID(), changes: [row] });
      }
      return rows;
    };
    await assert.rejects(() => f.r.view(f.u.account, f.sid), status(409));
  }
});
test("write CAS guards assignment and maintenance against in-flight changes", async () => {
  const f = await setup(),
    original = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    if (request.id.startsWith("review_")) {
      f.store.commit = original;
      const d = await f.store.get("directory");
      d.value.groups = [];
      await original({ id: randomUUID(), changes: [d] });
    }
    return original(request);
  };
  await assert.rejects(
    () =>
      f.write(f.t, "saveEvaluation", {
        revision: 0,
        evaluation: evaluation({ dataRevision: 0, ratings: [] }),
      }),
    status(409),
  );
  assert.equal((await f.store.get("review-board/" + f.sid)).value, null);
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  await assert.rejects(
    () => f.write(f.admin, "saveData", { revision: 0, data: data() }),
    status(409),
  );
});
test("graduated reviews require explicit administrator archive access and cannot be changed", async () => {
  const f = await setup();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  const d = await f.service.directory();
  await f.service.write(f.admin.id, randomUUID(), "student", {
    id: f.sid,
    revision: d.revision,
    name: f.a.student.name,
    number: f.a.student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  await assert.rejects(() => f.r.view(f.t.account, f.sid), status(404));
  await assert.rejects(() => f.r.view(f.t.account, f.sid, true), status(403));
  await assert.rejects(() => f.r.view(f.admin, f.sid), status(404));
  const view = await f.r.view(f.admin, f.sid, true);
  assert.equal(view.readOnly, true);
  assert.equal(view.data.grades.length, 1);
  await assert.rejects(
    () => f.write(f.admin, "saveData", { revision: 1, data: emptyReviewData() }),
    status(404),
  );
});
test("malformed, nonaggregate and ambiguous comparison data is rejected without writes", async () => {
  const f = await setup();
  for (const bad of [
    benchmark({ sampleSize: 9 }),
    benchmark({ mean: 6 }),
    benchmark({ year: new Date().getFullYear() + 1 }),
    benchmark({ studentName: "개별 정보" }),
    benchmark({ source: "" }),
  ])
    await assert.rejects(() => f.write(f.admin, "saveBenchmarks", { revision: 0, rows: [bad] }));
  await assert.rejects(() =>
    f.write(f.admin, "saveBenchmarks", {
      revision: 0,
      rows: [benchmark(), benchmark({ id: "another-id" })],
    }),
  );
  for (const bad of [
    { ...data(), grades: [{ ...gradeRow(), rank: 6 }] },
    { ...data(), grades: [{ ...gradeRow(), scale: "achievement", rank: 2 }] },
    { ...data(), grades: [gradeRow(), { ...gradeRow(), id: "grade-b" }] },
    { ...data(), activities: [{ ...activity(), id: "grade-a" }] },
    {
      ...data(),
      attendance: [
        {
          grade: 1,
          schoolDays: 100,
          illness: 101,
          unexcused: 0,
          other: 0,
          late: 0,
          early: 0,
          missed: 0,
          note: "",
        },
      ],
    },
  ])
    await assert.rejects(() => f.write(f.admin, "saveData", { revision: 0, data: bad }));
  assert.equal((await f.store.get("review-data/" + f.sid)).value, null);
  assert.equal((await f.store.get("review-benchmarks")).value, null);
});
test("unknown evidence, duplicate criteria and excessive review payloads are rejected", async () => {
  const f = await setup();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  await assert.rejects(() =>
    f.write(f.t, "saveEvaluation", {
      revision: 0,
      evaluation: evaluation({
        ratings: [{ criterionId: "inquiry", score: 3, reason: "가상", evidenceIds: ["missing"] }],
      }),
    }),
  );
  await assert.rejects(() =>
    f.write(f.t, "saveEvaluation", {
      revision: 0,
      evaluation: evaluation({ ratings: [...evaluation().ratings, ...evaluation().ratings] }),
    }),
  );
  const large = {
    ...data(),
    activities: Array.from({ length: 100 }, (_, i) => ({
      ...activity(),
      id: "activity-" + i,
      text: "가".repeat(10000),
    })),
  };
  await assert.rejects(
    () => f.write(f.admin, "saveData", { revision: 1, data: large }),
    status(413),
  );
});
test("publishing a numeric assessment requires both evidence and rationale; null judgment may remain pending", async () => {
  const f = await setup();
  await f.write(f.admin, "saveData", { revision: 0, data: data() });
  for (const rating of [
    { criterionId: "inquiry", score: 3, reason: "", evidenceIds: ["activity-a"] },
    { criterionId: "inquiry", score: 3, reason: "가상 판단", evidenceIds: [] },
  ])
    await assert.rejects(
      () =>
        f.write(f.t, "saveEvaluation", {
          revision: 0,
          evaluation: evaluation({ status: "shared", ratings: [rating] }),
        }),
      /판단 이유와 학생부 근거/,
    );
  await f.write(f.t, "saveEvaluation", {
    revision: 0,
    evaluation: evaluation({
      status: "shared",
      ratings: [
        {
          criterionId: "inquiry",
          score: 3,
          reason: "탐구 과정의 비교를 확인했다.",
          evidenceIds: ["activity-a"],
        },
      ],
    }),
  });
  await f.write(f.u, "saveEvaluation", {
    revision: 1,
    evaluation: evaluation({
      status: "shared",
      ratings: [{ criterionId: "inquiry", score: null, reason: "추가 자료 필요", evidenceIds: [] }],
    }),
  });
});
test("D1 HTTP review routes use real sessions, same-origin writes and current role scope without Google network", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    oldEnv = { ...globalThis.__portalTestEnv },
    oldFetch = globalThis.fetch,
    origin = "https://review.school.test";
  const s = await f.register("http-student"),
    other = await f.register("http-other"),
    teacher = await f.register("http-teacher", "teacher");
  await f.group([teacher], [s]);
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
    throw new Error("No external request is permitted");
  };
  t.after(() => {
    globalThis.fetch = oldFetch;
    for (const k of Object.keys(globalThis.__portalTestEnv)) delete globalThis.__portalTestEnv[k];
    Object.assign(globalThis.__portalTestEnv, oldEnv);
  });
  const teacherPending = await f.auth.createPending(
    { sub: "review-teacher-sub", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const teacherToken = await f.auth.finish(teacherPending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
  const studentPending = await f.auth.createPending(
    { sub: "review-student-sub", email: s.account.email },
    "student",
  );
  const studentToken = await f.auth.finish(studentPending, {
    key: s.key,
    name: s.account.name,
    number: s.student.number,
    birthDate: "2010-01-02",
  });
  const request = (token, body, student = s.student.id, requestOrigin = origin) =>
    new Request(origin + "/api/trace/review?student=" + student, {
      method: body ? "POST" : "GET",
      headers: {
        origin: requestOrigin,
        cookie: "__Host-trace-session=" + token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal((await reviewGet(request(""))).status, 401);
  assert.equal((await reviewGet(request(studentToken))).status, 403);
  assert.equal((await reviewGet(request(studentToken, undefined, ""))).status, 403);
  assert.equal((await reviewGet(request(teacherToken, undefined, other.student.id))).status, 404);
  const payload = {
    requestId: randomUUID(),
    studentId: s.student.id,
    action: "saveData",
    input: { revision: 0, data: data() },
  };
  assert.equal(
    (await reviewPost(request(f.adminToken, payload, s.student.id, "https://outside.test"))).status,
    403,
  );
  assert.equal((await reviewPost(request(teacherToken, payload))).status, 403);
  assert.equal((await reviewPost(request(f.adminToken, payload))).status, 200);
  const saved = await reviewPost(
    request(teacherToken, {
      requestId: randomUUID(),
      studentId: s.student.id,
      action: "saveEvaluation",
      input: { revision: 0, evaluation: evaluation({ status: "shared" }) },
    }),
  );
  assert.equal(saved.status, 200);
  const response = await reviewGet(request(teacherToken));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const view = await response.json();
  assert.equal(view.evaluations.length, 1);
  assert.equal(view.evaluations[0].authorId, teacher.account.id);
  assert.equal(view.data.grades.length, 1);
  assert.equal(
    (
      await reviewPost(
        request(teacherToken, {
          ...payload,
          action: "saveEvaluation",
          input: { revision: 1, evaluation: evaluation({ authorId: f.admin.id }) },
        }),
      )
    ).status,
    400,
  );
  const d = await f.service.directory();
  d.value.groups = [];
  await store.commit({ id: randomUUID(), changes: [d] });
  assert.equal((await reviewGet(request(teacherToken))).status, 404);
  await f.auth.logout(teacherToken);
  assert.equal((await reviewGet(request(teacherToken))).status, 401);
});
