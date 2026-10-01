import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { seedIdStudent, seedSession } from "./trace-id-student-fixture.mjs";

// 3-A3: 아이디 학생(키 미발급 또는 이메일 없는 계정)의 학적 수정은 생년월일을 받지 않고 인증키·세션을 유지한다.
// 키를 받은 학생의 학번을 고치면 옛 (학년도, 학번)을 corrected 이력으로 남겨 다시 배정하지 않는다.
// 학년도 변경은 일괄 진급(3-A8)으로만 한다. 졸업은 사유(graduated·left)와 함께 마지막 이력을 닫는다.
// 옛 이메일 학생의 동작은 기존 테스트(trace-student-number 등)가 지킨다. 모든 학생은 가상이다.

const status = (code) => (e) => e.status === code;
const current = async (f, id) =>
  (await f.service.directory()).value.students.find((s) => s.id === id);
async function edit(f, student, changes = {}) {
  const d = await f.service.directory(),
    s = d.value.students.find((x) => x.id === student.id);
  return f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: s.id,
    revision: d.revision,
    name: s.name,
    number: s.number,
    grade: s.grade,
    year: s.year,
    className: s.className,
    ...changes,
  });
}

test("editing an ID student's name or number needs no birth date and keeps the key and sessions", async () => {
  const f = await fixture();
  const issued = await seedIdStudent(f, { number: "10101", name: "가상발급", key: "k7m?4tx@" });
  const token = await seedSession(f, issued.account);
  const before = (await f.store.get("account/" + issued.account.id)).value;

  const renumbered = await edit(f, issued.student, { number: "10111" });
  assert.equal(renumbered.issuedKey, undefined);
  let s = await current(f, issued.student.id);
  assert.equal(s.number, "10111");
  assert.deepEqual(
    s.enrollments.map((e) => [e.year, e.number, e.grade, e.className, e.status]),
    [[2026, "10101", 1, "1반", "corrected"]],
  );

  await edit(f, issued.student, { name: "가상개명" });
  const after = (await f.store.get("account/" + issued.account.id)).value;
  assert.equal(after.name, "가상개명");
  assert.equal(after.credentialHash, before.credentialHash);
  assert.equal(after.credentialVersion, before.credentialVersion);
  assert.equal(after.identityHash, "");
  assert.equal(after.email, null);
  const member = (await f.service.directory()).value.members.find((m) => m.id === after.id);
  assert.equal(member.name, "가상개명");
  assert.equal((await f.auth.session(token)).id, issued.account.id);

  // 키를 받기 전의 오타 수정은 옛 학번을 남기지 않는다.
  const unissued = await seedIdStudent(f, { number: "10102", name: "가상미발급" });
  await edit(f, unissued.student, { number: "10112", name: "가상미발급개명" });
  s = await current(f, unissued.student.id);
  assert.equal(s.number, "10112");
  assert.equal(s.name, "가상미발급개명");
  assert.equal((s.enrollments ?? []).length, 0);
  assert.equal(s.accountId, null);

  const revision = (await f.service.directory()).revision;
  await assert.rejects(() => edit(f, issued.student, { birthDate: "2010-01-02" }), status(400));
  await assert.rejects(() => edit(f, issued.student, { year: 2027 }), status(400));
  await assert.rejects(() => edit(f, unissued.student, { number: "A-7" }), status(400));
  await assert.rejects(() => edit(f, unissued.student, { number: "40101" }), status(400));
  assert.equal((await f.service.directory()).revision, revision);
});

test("edits cannot take another current or archived student's year and number", async () => {
  const f = await fixture();
  const a = await seedIdStudent(f, { number: "10101", name: "가상가" });
  await seedIdStudent(f, { number: "10102", name: "가상나" });
  const g = await seedIdStudent(f, { number: "10109", name: "가상졸업" });
  await edit(f, g.student, { graduate: true });
  const corrected = await seedIdStudent(f, { number: "10103", name: "가상정정", key: "q8?vend!w" });
  await edit(f, corrected.student, { number: "10104" });
  const revision = (await f.service.directory()).revision;
  await assert.rejects(() => edit(f, a.student, { number: "10102" }), status(409));
  await assert.rejects(
    () => edit(f, a.student, { number: "10109" }),
    (e) => e.status === 409 && e.code === "ALIAS_RETIRED",
  );
  await assert.rejects(
    () => edit(f, a.student, { number: "10103" }),
    (e) => e.status === 409 && e.code === "ALIAS_RETIRED",
  );
  assert.equal((await f.service.directory()).revision, revision);
});

test("graduating an unissued student without a document archives it with a closing enrollment", async () => {
  const f = await fixture();
  const p = await seedIdStudent(f, { number: "30101", name: "가상졸업" });
  await edit(f, p.student, { graduate: true });
  assert.equal(f.store.rows.has("student/" + p.student.id), false);
  assert.deepEqual((await f.store.get("archive/" + p.student.id)).value, {
    entries: [],
    files: [],
  });
  const archived = (await f.store.get("archive-index")).value.find((s) => s.id === p.student.id);
  assert.equal(archived.accountId, null);
  const last = archived.enrollments.at(-1);
  assert.deepEqual(
    [last.year, last.number, last.grade, last.className, last.status],
    [2026, "30101", 3, "1반", "graduated"],
  );
  assert.ok(!Number.isNaN(Date.parse(last.at)));
  const other = await seedIdStudent(f, { number: "30102", name: "가상사유" });
  await assert.rejects(
    () => edit(f, other.student, { graduate: true, reason: "moved" }),
    (e) => e.name === "ZodError" || e.status === 400,
  );
  assert.equal((await current(f, other.student.id)).status, "active");
});

test("unissued students are always serialized with an explicit null account", async () => {
  const f = await fixture();
  await f.service.write(f.admin.id, crypto.randomUUID(), "registerStudents", {
    year: 2026,
    students: [
      { number: "10101", name: "가상가" },
      { number: "10102", name: "가상나" },
    ],
  });
  const text = () => JSON.stringify(f.store.rows.get("directory").value);
  assert.equal((text().match(/"accountId":null/g) || []).length, 2);
  const first = (await f.service.directory()).value.students.find((s) => s.number === "10101");
  await edit(f, first, { name: "가상가개명" });
  assert.equal((text().match(/"accountId":null/g) || []).length, 2);
  await edit(f, first, { graduate: true });
  assert.equal((text().match(/"accountId":null/g) || []).length, 1);
  assert.match(JSON.stringify(f.store.rows.get("archive-index").value), /"accountId":null/);
});

test("changing an ID student's class moves it between automatic class groups", async () => {
  const f = await fixture();
  await f.service.write(f.admin.id, crypto.randomUUID(), "registerStudents", {
    year: 2026,
    students: [{ number: "10101", name: "가상가" }],
  });
  const student = (await f.service.directory()).value.students[0];
  await edit(f, student, { number: "10201" });
  const groups = (await f.service.directory()).value.groups;
  assert.equal(groups.find((g) => g.id === "class-2026-1-01").students.includes(student.id), false);
  const moved = groups.find((g) => g.id === "class-2026-1-02");
  assert.deepEqual(
    { name: moved.name, kind: moved.kind, students: moved.students },
    { name: "1학년 2반 (2026)", kind: "class", students: [student.id] },
  );
});

for (const [label, makeStore] of [
  ["memory", () => undefined],
  ["d1", (t) => d1Fixture(t).store],
  ["google", () => traceHarness().store],
])
  test(`graduation never strands a first record saved at the same moment (${label})`, async (t) => {
    // 졸업이 학생 문서(아직 없음)를 읽은 뒤 커밋하기 전에 담당 교사의 첫 기록이 저장되는 경합.
    // 졸업이 이기면 기록이 보관본에 들어가야 하고, 지면 409로 끝나 학생과 기록이 그대로 남아야 한다.
    const f = await fixture(makeStore(t));
    const s = await seedIdStudent(f, { number: "30101", name: "가상졸업" });
    const teacher = await f.register("race-teacher", "teacher");
    await f.group([teacher], [s]);
    const commit = f.store.commit.bind(f.store);
    let injected = false;
    f.store.commit = async (value) => {
      if (!injected && value.changes.some((c) => c.key === "archive/" + s.student.id)) {
        injected = true;
        await f.write(teacher, s, "feedback");
      }
      return commit(value);
    };
    let graduated = true;
    await edit(f, s.student, { graduate: true }).catch((e) => {
      assert.equal(e.status, 409);
      graduated = false;
    });
    assert.ok(injected);
    const doc = (await f.store.get("student/" + s.student.id)).value;
    const archive = (await f.store.get("archive/" + s.student.id)).value;
    const index = (await f.store.get("archive-index")).value || [];
    assert.equal(
      index.some((x) => x.id === s.student.id),
      graduated,
    );
    if (graduated) {
      assert.equal(doc, null);
      assert.equal(archive.entries.length, 1);
    } else {
      assert.equal(doc.entries.length, 1);
      assert.equal(archive, null);
      assert.ok(await current(f, s.student.id));
    }
  });
