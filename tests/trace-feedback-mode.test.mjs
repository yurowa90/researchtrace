import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { PilotFeedbackService } from "../lib/trace/pilot-feedback.ts";
import { isFeedbackOpen, isTeacherPilot } from "../lib/trace/pilot.ts";

// 로드맵 T-7a: Google 학교 사이트에서 파일·자료실 기능을 막지 않고 테스터 의견 수집만 연다.
// TRACE_FEEDBACK_MODE=open은 의견 수집만 열고, 파일 차단은 TRACE_PILOT_MODE=teacher-review에만 묶는다.

const input = (extra = {}) => ({
  task: "overview",
  outcome: "done",
  message: "가상 자료로 화면 흐름을 확인했습니다.",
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

async function setup(t, values) {
  environment(t, values);
  const f = await fixture(),
    teacher = await f.register("feedback-mode-teacher", "teacher"),
    student = await f.register("feedback-mode-student");
  return { ...f, teacher, student, feedback: new PilotFeedbackService(f.store, f.secret) };
}

test("feedback mode opens tester feedback without the teacher pilot file restrictions", (t) => {
  environment(t, { TRACE_FEEDBACK_MODE: "open" });
  assert.equal(isFeedbackOpen(), true);
  assert.equal(isTeacherPilot(), false);
});

test("the teacher pilot keeps its feedback and restrictions", (t) => {
  environment(t, { TRACE_PILOT_MODE: "teacher-review" });
  assert.equal(isFeedbackOpen(), true);
  assert.equal(isTeacherPilot(), true);
});

test("feedback stays closed unless the mode is exactly open", async (t) => {
  for (const value of ["", "true", "1", "OPEN", " open", "open ", "teacher-review"]) {
    await t.test(JSON.stringify(value), (st) => {
      environment(st, { TRACE_FEEDBACK_MODE: value });
      assert.equal(isFeedbackOpen(), false);
      assert.equal(isTeacherPilot(), false);
    });
  }
  await t.test("unset", (st) => {
    environment(st);
    assert.equal(isFeedbackOpen(), false);
  });
});

// T-7b에서 학생 제출을 허용했다(2026-09-26 사용자 결정). 목록은 여전히 관리자만 본다.
test("in feedback mode teachers and students submit and only administrators list", async (t) => {
  const f = await setup(t, { TRACE_FEEDBACK_MODE: "open" });
  await f.feedback.submit(f.teacher.account, randomUUID(), input());
  await f.feedback.submit(f.student.account, randomUUID(), input());
  const result = await f.feedback.list(f.admin);
  assert.equal(result.items.length, 2);
  assert.deepEqual(
    result.items.map((item) => item.authorId),
    [f.teacher.account.id, f.student.account.id],
  );
  await assert.rejects(() => f.feedback.list(f.teacher.account), status(403));
  await assert.rejects(() => f.feedback.list(f.student.account), status(403));
});

test("with neither mode set the feedback service refuses everyone with 404", async (t) => {
  const f = await setup(t, {});
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(404),
  );
  await assert.rejects(() => f.feedback.list(f.admin), status(404));
  await assert.rejects(
    () => f.feedback.submit(f.student.account, randomUUID(), input()),
    status(404),
  );
});
