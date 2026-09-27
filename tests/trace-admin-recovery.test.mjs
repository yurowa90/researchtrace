import test from "node:test";
import assert from "node:assert/strict";
import { encrypt, mac, randomKey } from "../lib/trace/crypto.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";

async function recoveryFixture(
  definitions = [
    { email: "invited-admin@gmail.com", role: "admin" },
    { email: "former-admin@goedu.kr", role: "teacher" },
  ],
) {
  const authSecret = randomKey(),
    key = randomKey();
  const accounts = await Promise.all(
    definitions.map(async (definition, index) => ({
      id: await mac(authSecret, "account-id", definition.email),
      name: "복구 검증 계정 " + index,
      active: true,
      allStudents: false,
      studentId: null,
      subject: "verified-google-subject-" + index,
      credentialVersion: 3,
      credentialHash: randomKey(),
      identityHash: "",
      ...definition,
    })),
  );
  const part = {
    format: "TRACE-auth-part-v1",
    storageId: "recovery-school-fixture-0001",
    authSecret,
    directoryRevision: 4,
    directoryDigest: randomKey(),
    cursor: 2,
    nextCursor: null,
    rows: [
      { key: "security", revision: 1, value: { schoolKeyHash: randomKey() } },
      ...accounts.map((account) => ({ key: "account/" + account.id, revision: 2, value: account })),
    ],
  };
  const recover = async (value = part) => validateRecovery([await encrypt(key, value)], key);
  return { part, key, accounts, recover };
}

test("encrypted recovery accepts the Gmail administrator and education-domain former administrator as teacher", async () => {
  const f = await recoveryFixture(),
    result = await f.recover();
  const accounts = result.rows
    .filter((row) => row.key.startsWith("account/"))
    .map((row) => row.value);
  assert.equal(accounts.filter((account) => account.active && account.role === "admin").length, 1);
  assert.equal(
    accounts.find((account) => account.role === "admin").email,
    "invited-admin@gmail.com",
  );
  assert.equal(
    accounts.find((account) => account.role === "teacher").email,
    "former-admin@goedu.kr",
  );
  assert.equal(result.directoryDigest, f.part.directoryDigest);
  for (const previous of f.accounts) {
    const restored = accounts.find((account) => account.id === previous.id);
    assert.equal(restored.credentialVersion, previous.credentialVersion + 1);
    assert.equal(restored.credentialHash, previous.credentialHash);
    assert.equal(restored.subject, previous.subject);
  }
});

test("a personal Gmail teacher is rejected even when the same backup has a valid Gmail administrator", async () => {
  const f = await recoveryFixture([
    { email: "invited-admin@gmail.com", role: "admin" },
    { email: "unapproved-teacher@gmail.com", role: "teacher" },
  ]);
  await assert.rejects(f.recover);
});

test("encrypted recovery preserves a retired personal administrator as inactive beside the sole active administrator", async () => {
  const f = await recoveryFixture([
    { email: "current-admin@gmail.com", role: "admin" },
    { email: "retired-admin@gmail.com", role: "admin", active: false },
    { email: "former-admin@goedu.kr", role: "teacher" },
  ]);
  const result = await f.recover();
  const accounts = result.rows
    .filter((row) => row.key.startsWith("account/"))
    .map((row) => row.value);
  const retired = accounts.find((account) => account.email === "retired-admin@gmail.com");
  assert.equal(retired.role, "admin");
  assert.equal(retired.active, false);
  assert.equal(retired.allStudents, false);
  assert.equal(retired.credentialVersion, 4);
  assert.equal(accounts.filter((account) => account.active && account.role === "admin").length, 1);
});

test("encrypted recovery still requires exactly one active administrator", async (t) => {
  for (const [label, definitions] of [
    [
      "multiple administrators",
      [
        { email: "invited-admin@gmail.com", role: "admin" },
        { email: "other-admin@goedu.kr", role: "admin" },
      ],
    ],
    [
      "no active administrator",
      [
        { email: "invited-admin@gmail.com", role: "admin", active: false },
        { email: "teacher@goedu.kr", role: "teacher" },
      ],
    ],
  ])
    await t.test(label, async () => {
      const f = await recoveryFixture(definitions);
      await assert.rejects(f.recover, /전체 조각과 관리자 계정을 확인하세요/);
    });
});

test("Gmail administrator recovery preserves account binding, subject uniqueness and strict role fields", async (t) => {
  for (const [label, mutate] of [
    [
      "different email",
      (p) => {
        p.rows[1].value.email = "different-admin@gmail.com";
      },
    ],
    [
      "different row key",
      (p) => {
        p.rows[1].key = "account/" + randomKey();
      },
    ],
    [
      "duplicate Google subject",
      (p) => {
        p.rows[2].value.subject = p.rows[1].value.subject;
      },
    ],
    [
      "student identifier on administrator",
      (p) => {
        p.rows[1].value.studentId = "student-id";
      },
    ],
    [
      "administrator allStudents flag",
      (p) => {
        p.rows[1].value.allStudents = true;
      },
    ],
    [
      "unknown account field",
      (p) => {
        p.rows[1].value.allowPersonalTeacher = true;
      },
    ],
  ])
    await t.test(label, async () => {
      const f = await recoveryFixture(),
        malformed = structuredClone(f.part);
      mutate(malformed);
      await assert.rejects(() => f.recover(malformed));
    });
});

test("Gmail administrator recovery rejects encrypted pages from different directory snapshots", async () => {
  const f = await recoveryFixture();
  const first = { ...f.part, rows: f.part.rows.slice(0, 2), nextCursor: 4 };
  const second = { ...f.part, rows: f.part.rows.slice(2), cursor: 4, directoryDigest: randomKey() };
  const envelopes = await Promise.all([first, second].map((part) => encrypt(f.key, part)));
  await assert.rejects(() => validateRecovery(envelopes, f.key), /같은 시점의 모든 복구 조각/);
});

// 3-A2: 학생 계정은 두 형태만 복구한다. 옛 이메일 학생(id = MAC(email), identityHash 필수)과
// 이메일 없는 학생(id = MAC(내부 학생 번호), identityHash 빈 값). 교사·관리자는 이메일이 필수다.
test("recovery accepts legacy email students and email-less students only in their exact forms", async (t) => {
  const authSecret = randomKey(),
    key = randomKey(),
    studentId = "synthetic-student-0001",
    legacyStudentId = "synthetic-student-0002";
  const base = {
    active: true,
    allStudents: false,
    subject: null,
    credentialVersion: 3,
    credentialHash: randomKey(),
  };
  const admin = {
    ...base,
    id: await mac(authSecret, "account-id", "recovery-admin@goedu.kr"),
    email: "recovery-admin@goedu.kr",
    name: "복구 관리자",
    role: "admin",
    studentId: null,
    subject: "verified-google-subject-admin",
    identityHash: "",
  };
  const legacy = {
    ...base,
    id: await mac(authSecret, "account-id", "legacy-student@example.test"),
    email: "legacy-student@example.test",
    name: "가상 옛 학생",
    role: "student",
    studentId: legacyStudentId,
    identityHash: randomKey(),
  };
  const idStudent = {
    ...base,
    id: await mac(authSecret, "student-account-id", studentId),
    email: null,
    name: "가상 아이디 학생",
    role: "student",
    studentId,
    identityHash: "",
  };
  const recover = async (accounts) =>
    validateRecovery(
      [
        await encrypt(key, {
          format: "TRACE-auth-part-v1",
          storageId: "recovery-school-fixture-0001",
          authSecret,
          directoryRevision: 4,
          directoryDigest: randomKey(),
          cursor: 2,
          nextCursor: null,
          rows: [
            { key: "security", revision: 1, value: { schoolKeyHash: randomKey() } },
            ...accounts.map((a) => ({ key: "account/" + a.id, revision: 2, value: a })),
          ],
        }),
      ],
      key,
    );

  const result = await recover([admin, legacy, idStudent]);
  const restored = result.rows.find((r) => r.key === "account/" + idStudent.id).value;
  assert.equal(restored.email, null);
  assert.equal(restored.credentialVersion, idStudent.credentialVersion + 1);
  assert.equal(result.rows.find((r) => r.key === "account/" + legacy.id).value.email, legacy.email);

  const variants = [
    [
      "email-less student whose id is not derived from its student id",
      { ...idStudent, id: await mac(authSecret, "student-account-id", "synthetic-student-9999") },
    ],
    [
      "email-less student whose id is derived like an email account",
      { ...idStudent, id: await mac(authSecret, "account-id", studentId) },
    ],
    ["email-less student with an identity hash", { ...idStudent, identityHash: randomKey() }],
    ["email-less student without a student id", { ...idStudent, studentId: null }],
    ["email student without an identity hash", { ...legacy, identityHash: "" }],
    [
      "email-less teacher",
      {
        ...base,
        id: await mac(authSecret, "student-account-id", "synthetic-teacher-0001"),
        email: null,
        name: "가상 교사",
        role: "teacher",
        studentId: null,
        identityHash: "",
      },
    ],
    ["unknown field on an email-less student", { ...idStudent, loginId: "2026-10101" }],
  ];
  for (const [label, account] of variants)
    await t.test(label, async () => {
      await assert.rejects(() => recover([admin, legacy, account]));
    });
  await t.test("email-less administrator", async () => {
    const id = await mac(authSecret, "student-account-id", "synthetic-admin-0001");
    await assert.rejects(() => recover([{ ...admin, email: null, id }]));
  });
});
