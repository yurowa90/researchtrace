import assert from "node:assert/strict";
import test from "node:test";
import { canReadStudent } from "../lib/trace/access.ts";
import { fixture } from "./trace-fixture.mjs";
import { enrollment, seedIdStudent, seedSession } from "./trace-id-student-fixture.mjs";

// 3-A2: 키를 받기 전의 학생(accountId null)은 학생 신분으로 어떤 계정과도 맞물리지 않는다.
// 담당 교사는 평소처럼 열람·피드백을 할 수 있고, 관리자의 학생 화면 미리보기는 409로 막는다.
// 이메일 없는 학생 계정(3-A4 발급 형식)의 세션은 기존 세션 검사를 그대로 통과한다.
// 재적 이력(enrollments)은 관리자에게만 보인다. 모든 학생·교사는 가상이다.

const status = (code) => (error) => error.status === code;

test("unissued students never match a student actor and are blocked from admin student preview", async () => {
  const f = await fixture();
  const unissued = await seedIdStudent(f, { number: "10101", name: "가상 미발급" });
  const issued = await seedIdStudent(f, { number: "10102", name: "가상 발급", key: "k7m?4tx@" });
  const directory = (await f.service.directory()).value;
  const stored = directory.students.find((s) => s.id === unissued.student.id);
  assert.equal(stored.accountId, null);
  for (const id of ["", null, undefined])
    assert.equal(
      canReadStudent({ ...issued.account, id, studentId: unissued.student.id }, stored, directory),
      false,
      String(id),
    );

  // 이메일 없는 학생 계정도 일반 세션으로 본인 자료만 본다.
  const token = await seedSession(f, issued.account);
  const actor = await f.auth.session(token);
  assert.equal(actor.id, issued.account.id);
  assert.equal(actor.email, null);
  assert.equal((await f.auth.sessionWithDirectory(token)).actor.id, issued.account.id);
  f.store.reads = [];
  await assert.rejects(() => f.service.view(actor, unissued.student.id), status(404));
  const own = await f.service.view(actor);
  assert.deepEqual(
    own.students.map((s) => s.id),
    [issued.student.id],
  );
  assert.equal((await f.service.view(actor, issued.student.id)).student.id, issued.student.id);

  // 관리자 미리보기: 키 미발급이면 409, 발급 학생은 읽기 전용으로 열린다.
  await assert.rejects(
    () => f.service.view(f.admin, unissued.student.id, "student"),
    (error) => error.status === 409 && /인증키/.test(error.message),
  );
  const preview = await f.service.view(f.admin, issued.student.id, "student");
  assert.equal(preview.readOnly, true);
  assert.equal(preview.student.id, issued.student.id);
  assert.ok(!f.store.reads.includes("account/null"));
});

test("assigned teachers read and write feedback for unissued students without seeing enrollment history", async () => {
  const f = await fixture();
  const history = [enrollment(2025, "10107", "promoted")];
  const unissued = await seedIdStudent(f, {
    number: "20101",
    name: "가상 미발급",
    enrollments: history,
  });
  const teacher = await f.register("unissued-teacher", "teacher");
  const other = await f.register("unassigned-teacher", "teacher");
  await f.group([teacher], [unissued]);

  const view = await f.service.view(teacher.account, unissued.student.id);
  assert.equal(view.student.id, unissued.student.id);
  assert.equal("enrollments" in view.student, false);
  for (const s of view.students) assert.equal("enrollments" in s, false);
  for (const s of (await f.service.view(teacher.account)).students)
    assert.equal("enrollments" in s, false);

  await f.write(teacher, unissued, "feedback");
  assert.equal((await f.store.get("student/" + unissued.student.id)).revision, 1);

  await assert.rejects(() => f.service.view(other.account, unissued.student.id), status(404));
  await assert.rejects(() => f.write(other, unissued, "feedback"), status(404));

  // 관리자는 재적 이력을 본다.
  assert.deepEqual(
    (await f.service.view(f.admin, unissued.student.id)).student.enrollments,
    history,
  );
});

test("graduating an unissued student archives it without reading a null account", async () => {
  const f = await fixture();
  const unissued = await seedIdStudent(f, { number: "30101", name: "가상 졸업" });
  const d = await f.service.directory();
  f.store.reads = [];
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: unissued.student.id,
    revision: d.revision,
    name: unissued.student.name,
    number: unissued.student.number,
    grade: 3,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  assert.ok(!f.store.reads.includes("account/null"));
  const archived = (await f.store.get("archive-index")).value.find(
    (s) => s.id === unissued.student.id,
  );
  assert.equal(archived.accountId, null);
  assert.ok((await f.store.get("archive/" + unissued.student.id)).value);
  const after = (await f.service.directory()).value;
  assert.equal(
    after.students.some((s) => s.id === unissued.student.id),
    false,
  );
  assert.equal(
    after.members.some((m) => m.studentId === unissued.student.id),
    false,
  );
});
