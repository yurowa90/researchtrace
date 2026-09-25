import assert from "node:assert/strict";
import test from "node:test";
import { parseStudentNumber } from "../lib/trace/student-number.ts";
import { fixture } from "./trace-fixture.mjs";
import { mac } from "../lib/trace/crypto.ts";

const registration = (number, extra = {}) => ({
  email: `student-${crypto.randomUUID()}@example.test`,
  name: "가상 학생",
  role: "student",
  number,
  birthDate: "2010-01-02",
  year: 2026,
  ...extra,
});
const register = (f, input, actorId = f.admin.id) =>
  f.service.write(actorId, crypto.randomUUID(), "register", input);
const edit = async (f, student, extra = {}, actorId = f.admin.id) => {
  const directory = await f.service.directory();
  return f.service.write(actorId, crypto.randomUUID(), "student", {
    id: student.id,
    revision: directory.revision,
    name: student.name,
    number: student.number,
    year: student.year,
    ...extra,
  });
};
async function existingLegacyStudent(f, number) {
  const created = await f.register("legacy-" + number, "student", {
    number: "old-" + number,
    grade: 2,
    className: "기존반",
  });
  const directory = await f.service.directory(),
    account = await f.store.get("account/" + created.account.id);
  const student = directory.value.students.find((s) => s.id === created.student.id);
  student.number = number;
  account.value.identityHash = await mac(
    f.secret,
    "identity/" + account.value.id,
    [account.value.name, number, "2010-01-02"].join("\n"),
  );
  // Model a record created before the five-digit placement rule. New
  // registrations must still reject these numbers rather than use this path.
  await f.store.commit({ id: crypto.randomUUID(), changes: [directory, account] });
  return { ...created, student: structuredClone(student), account: account.value };
}

test("five-digit student numbers derive grade, class and classroom number, including class ten", () => {
  assert.deepEqual(parseStudentNumber("10101"), {
    grade: 1,
    classNumber: 1,
    className: "1반",
    numberInClass: 1,
  });
  assert.deepEqual(parseStudentNumber("11030"), {
    grade: 1,
    classNumber: 10,
    className: "10반",
    numberInClass: 30,
  });
  assert.deepEqual(parseStudentNumber("29999"), {
    grade: 2,
    classNumber: 99,
    className: "99반",
    numberInClass: 99,
  });
  assert.deepEqual(parseStudentNumber("30138"), {
    grade: 3,
    classNumber: 1,
    className: "1반",
    numberInClass: 38,
  });
});

test("student-number parser rejects incomplete, nonnumeric and out-of-range formats", () => {
  for (const value of [
    "",
    "1010",
    "101010",
    "10101\n",
    " 10101",
    "10101 ",
    "１０１０１",
    "1a101",
    "00101",
    "40101",
    "10001",
    "10100",
  ]) {
    assert.equal(parseStudentNumber(value), null, value);
  }
});

test("registration derives grade and class without fields and overrides supplied conflicting values", async () => {
  const f = await fixture();
  await register(f, registration("10101"));
  await register(f, registration("11030", { grade: 3, className: "8반" }));
  await register(
    f,
    registration("29999", { grade: "untrusted grade", className: { untrusted: true } }),
  );
  const students = (await f.service.directory()).value.students;
  assert.deepEqual(
    students.map(({ number, grade, className }) => ({ number, grade, className })),
    [
      { number: "10101", grade: 1, className: "1반" },
      { number: "11030", grade: 1, className: "10반" },
      { number: "29999", grade: 2, className: "99반" },
    ],
  );
});

test("invalid five-digit numbers cannot create student or account records", async () => {
  const f = await fixture(),
    before = structuredClone([...f.store.rows.entries()]);
  for (const number of ["00101", "40101", "10001", "10100"]) {
    await assert.rejects(
      () => register(f, registration(number, { grade: 1, className: "1반" })),
      (error) => error.status === 400 && /학번/.test(error.message),
    );
  }
  assert.deepEqual([...f.store.rows.entries()], before);
});

test("student edit derives fields and retains identity verification and credential rotation", async () => {
  const f = await fixture(),
    created = await f.register("derived-edit", "student", { number: "10101" });
  await assert.rejects(
    () => edit(f, created.student, { number: "21030" }),
    (error) => error.status === 400 && /생년월일/.test(error.message),
  );
  const result = await edit(f, created.student, {
    number: "21030",
    birthDate: "2010-01-02",
    grade: 3,
    className: "9반",
  });
  assert.ok(result.issuedKey);
  const student = (await f.service.directory()).value.students[0];
  assert.equal(student.id, created.student.id);
  assert.equal(student.grade, 2);
  assert.equal(student.className, "10반");
  const identity = { sub: "synthetic-student-sub", email: created.account.email };
  const pending = await f.auth.createPending(identity, "student");
  const fields = { name: created.account.name, number: "21030", birthDate: "2010-01-02" };
  await assert.rejects(
    () => f.auth.finish(pending, { ...fields, key: created.key }),
    (error) => error.status === 403,
  );
  const token = await f.auth.finish(pending, { ...fields, key: result.issuedKey });
  assert.equal((await f.auth.session(token)).studentId, student.id);
  await edit(f, student);
  const unchangedAccount = (await f.service.actor(created.account.id)).value;
  assert.equal(unchangedAccount.credentialVersion, created.account.credentialVersion + 1);
});

test("invalid five-digit edits cannot mutate existing school records", async () => {
  const f = await fixture(),
    created = await f.register("invalid-edit", "student", { number: "10101" });
  const before = structuredClone([...f.store.rows.entries()]);
  for (const number of ["00000", "40101", "30001", "31000"]) {
    await assert.rejects(
      () =>
        edit(f, created.student, { number, birthDate: "2010-01-02", grade: 1, className: "1반" }),
      (error) => error.status === 400 && /학번/.test(error.message),
    );
  }
  assert.deepEqual([...f.store.rows.entries()], before);
});

test("legacy student numbers retain explicit grade and class editing requirements", async () => {
  const f = await fixture(),
    created = await f.register("legacy-student", "student", {
      number: "old-12",
      grade: 3,
      className: "기존반",
    });
  assert.equal(created.student.grade, 3);
  assert.equal(created.student.className, "기존반");
  await assert.rejects(() => edit(f, created.student));
  await edit(f, created.student, { grade: 2, className: "전입반" });
  const student = (await f.service.directory()).value.students[0];
  assert.equal(student.grade, 2);
  assert.equal(student.className, "전입반");
});

test("existing nonstandard five-digit numbers permit class edits without changing identity or credentials", async () => {
  for (const number of ["00001", "10001", "40101"]) {
    const f = await fixture(),
      created = await existingLegacyStudent(f, number);
    const before = await f.store.get("account/" + created.account.id);
    const result = await edit(f, created.student, { grade: 3, className: "전입반" });
    const student = (await f.service.directory()).value.students.find(
      (s) => s.id === created.student.id,
    );
    assert.equal(student.number, number);
    assert.equal(student.grade, 3);
    assert.equal(student.className, "전입반");
    assert.equal(result.issuedKey, undefined);
    assert.deepEqual(await f.store.get(before.key), before);
    const rows = structuredClone([...f.store.rows.entries()]);
    for (const changed of ["30000", " " + number]) {
      await assert.rejects(
        () =>
          edit(f, student, {
            number: changed,
            birthDate: "2010-01-02",
            grade: 3,
            className: "전입반",
          }),
        (error) => error.status === 400 && /학번/.test(error.message),
      );
    }
    assert.deepEqual([...f.store.rows.entries()], rows);
  }
});

test("existing nonstandard five-digit students can graduate and the exception cannot be borrowed by another student", async () => {
  const f = await fixture(),
    created = await existingLegacyStudent(f, "00001"),
    other = await f.register("other-legacy", "student", { number: "10101" });
  await assert.rejects(
    () =>
      edit(f, other.student, {
        number: "00001",
        birthDate: "2010-01-02",
        grade: 1,
        className: "1반",
      }),
    (error) => error.status === 400 && /학번/.test(error.message),
  );
  const teacher = await f.register("legacy-teacher", "teacher");
  await f.group([teacher], [created]);
  await edit(f, created.student, {
    grade: created.student.grade,
    className: created.student.className,
    graduate: true,
  });
  const directory = (await f.service.directory()).value;
  assert.equal(
    directory.students.some((s) => s.id === created.student.id),
    false,
  );
  assert.equal(
    directory.groups.some((g) => g.students.includes(created.student.id)),
    false,
  );
  assert.equal((await f.store.get("account/" + created.account.id)).value.active, false);
  const archive = (await f.store.get("archive-index")).value.find(
    (s) => s.id === created.student.id,
  );
  assert.equal(archive.number, "00001");
  assert.equal(archive.status, "graduated");
});

test("derived student numbers do not relax admin-only writes, email policy or duplicate checking", async () => {
  const f = await fixture(),
    teacher = await f.register("derived-teacher", "teacher"),
    student = await f.register("derived-student", "student", { number: "10101" });
  for (const actor of [teacher.account, student.account]) {
    await assert.rejects(
      () => register(f, registration("11030"), actor.id),
      (error) => error.status === 403,
    );
    await assert.rejects(
      () => edit(f, student.student, {}, actor.id),
      (error) => error.status === 403,
    );
  }
  await assert.rejects(
    () => register(f, registration("10101")),
    (error) => error.status === 400 && /이미 등록된 학번/.test(error.message),
  );
  await assert.rejects(
    () => register(f, registration("10101", { role: "teacher" })),
    (error) => error.status === 400 && /@goedu.kr/.test(error.message),
  );
});
