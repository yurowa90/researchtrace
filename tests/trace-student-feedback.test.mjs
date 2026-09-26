import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { Conflict } from "../lib/trace/model.ts";
import { PilotFeedbackService } from "../lib/trace/pilot-feedback.ts";
import { schoolPortalFlags, studentFeedbackOpen } from "../lib/trace/pilot.ts";

// 로드맵 T-7b: 학생 단계에서 학생도 테스터 의견을 보낸다. 목록은 관리자만 본다.
// 규칙: TRACE_FEEDBACK_MODE=open이고 교사 시험판이 아닐 때만 학생 제출을 허용한다. 학생 1인당 5건,
// 의견 모드 전체 300건·512KiB. 저장 충돌이 나면 서버가 권한·한도를 다시 확인해 최대 5번까지 시도한다.

const input = (extra = {}) => ({
  task: "overview",
  outcome: "done",
  message: "가상 화면에서 흐름을 확인했습니다.",
  expected: "",
  nextFix: "",
  usefulness: 4,
  ...extra,
});
const status = (expected) => (error) => error.status === expected;
const keys = ["TRACE_PILOT_MODE", "TRACE_FEEDBACK_MODE"];

function environment(t, values = {}) {
  const previous = { ...globalThis.__portalTestEnv },
    saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) {
    delete process.env[key];
    delete globalThis.__portalTestEnv[key];
  }
  Object.assign(globalThis.__portalTestEnv, values);
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previous);
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

async function setup(t, values = { TRACE_FEEDBACK_MODE: "open" }) {
  environment(t, values);
  const f = await fixture(),
    teacher = await f.register("student-feedback-teacher", "teacher"),
    student = await f.register("student-feedback-student");
  return { ...f, teacher, student, feedback: new PilotFeedbackService(f.store, f.secret) };
}

async function prefill(f, requestId, count, extra = {}) {
  await f.feedback.submit(f.teacher.account, requestId, input(extra));
  const row = await f.store.get("pilot-feedback");
  row.value = Array.from({ length: count }, (_, i) => ({
    ...row.value[0],
    id: i === 0 ? requestId : randomUUID(),
  }));
  await f.store.commit({ id: randomUUID(), changes: [row] });
  return row.value;
}

test("students may send feedback only in feedback mode outside the teacher pilot", async (t) => {
  for (const [values, expected] of [
    [{}, false],
    [{ TRACE_FEEDBACK_MODE: "open" }, true],
    [{ TRACE_PILOT_MODE: "teacher-review" }, false],
    [{ TRACE_PILOT_MODE: "teacher-review", TRACE_FEEDBACK_MODE: "open" }, false],
  ]) {
    await t.test(JSON.stringify(values), (st) => {
      environment(st, values);
      assert.equal(studentFeedbackOpen(), expected);
      assert.equal(schoolPortalFlags().studentFeedback, expected);
    });
  }
});

test("a student's feedback is stored under the student and listed only for administrators", async (t) => {
  const f = await setup(t);
  await f.feedback.submit(f.student.account, randomUUID(), input());
  const { items } = await f.feedback.list(f.admin);
  assert.equal(items.length, 1);
  assert.equal(items[0].authorId, f.student.account.id);
  assert.equal(items[0].version, "tester-feedback-0.1");
  await assert.rejects(() => f.feedback.list(f.teacher.account), status(403));
  await assert.rejects(() => f.feedback.list(f.student.account), status(403));
});

test("students are refused while the teacher pilot is on, even with feedback mode", async (t) => {
  const f = await setup(t, { TRACE_PILOT_MODE: "teacher-review", TRACE_FEEDBACK_MODE: "open" });
  await assert.rejects(
    () => f.feedback.submit(f.student.account, randomUUID(), input()),
    status(403),
  );
  await f.feedback.submit(f.teacher.account, randomUUID(), input());
});

test("each student may send five entries and retries of saved entries still succeed", async (t) => {
  const f = await setup(t);
  const ids = Array.from({ length: 5 }, () => randomUUID());
  for (const id of ids) await f.feedback.submit(f.student.account, id, input());
  await assert.rejects(
    () => f.feedback.submit(f.student.account, randomUUID(), input()),
    status(413),
  );
  assert.deepEqual(await f.feedback.submit(f.student.account, ids[0], input()), { saved: true });
  for (let i = 0; i < 6; i++) await f.feedback.submit(f.teacher.account, randomUUID(), input());
  assert.equal((await f.feedback.list(f.admin)).items.length, 11);
});

test("feedback mode accepts the 300th entry and stops after it", async (t) => {
  const f = await setup(t);
  const requestId = randomUUID();
  await prefill(f, requestId, 299);
  await f.feedback.submit(f.teacher.account, randomUUID(), input());
  assert.deepEqual(await f.feedback.submit(f.teacher.account, requestId, input()), { saved: true });
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(413),
  );
});

test("feedback mode also stops once the stored list exceeds 512 KiB", async (t) => {
  const f = await setup(t);
  const long = "가".repeat(1000),
    large = { message: long, expected: long, nextFix: long },
    requestId = randomUUID();
  const stored = await prefill(f, requestId, 60, large);
  assert.ok(new TextEncoder().encode(JSON.stringify(stored)).length > 512 * 1024);
  assert.ok(stored.length < 300);
  assert.deepEqual(await f.feedback.submit(f.teacher.account, requestId, input(large)), {
    saved: true,
  });
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(413),
  );
});

test("concurrent submissions from several students are each saved once", async (t) => {
  const f = await setup(t);
  const students = [f.student];
  for (let i = 1; i < 3; i++) students.push(await f.register("concurrent-student-" + i));
  const get = f.store.get.bind(f.store);
  let waiting = 0,
    release;
  const allRead = new Promise((resolve) => {
    release = resolve;
  });
  f.store.get = async (key) => {
    const row = await get(key);
    if (key === "pilot-feedback" && waiting < students.length) {
      waiting++;
      if (waiting === students.length) release();
      await allRead;
    }
    return row;
  };
  const results = await Promise.allSettled(
    students.map((s) => f.feedback.submit(s.account, randomUUID(), input())),
  );
  f.store.get = get;
  assert.deepEqual(
    results.map((r) => r.status),
    students.map(() => "fulfilled"),
  );
  const { items } = await f.feedback.list(f.admin);
  assert.equal(items.length, students.length);
  assert.equal(new Set(items.map((item) => item.authorId)).size, students.length);
});

test("the server gives up with 409 after five conflicting attempts", async (t) => {
  const f = await setup(t);
  let attempts = 0;
  const commit = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    if (request.changes.some((change) => change.key === "pilot-feedback")) {
      attempts++;
      throw new Conflict();
    }
    return commit(request);
  };
  await assert.rejects(
    () => f.feedback.submit(f.student.account, randomUUID(), input()),
    status(409),
  );
  f.store.commit = commit;
  assert.equal(attempts, 5);
  assert.equal((await f.feedback.list(f.admin)).items.length, 0);
});
