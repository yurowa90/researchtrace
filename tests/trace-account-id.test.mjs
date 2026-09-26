import assert from "node:assert/strict";
import test from "node:test";
import { mac } from "../lib/trace/crypto.ts";
import { emailAccountId, studentAccountId } from "../lib/trace/account-id.ts";

// 3-A1: 이메일 없는 학생 계정의 ID는 내부 학생 번호(Student.id)에서 유도한다.
// 기존 이메일 계정 ID와 목적 문자열이 달라 두 값이 섞이지 않는다. 비밀값은 가상이다.

const secret = "synthetic-secret-for-account-id-tests";

test("student account IDs derive from the internal student ID and never equal email-derived IDs", async () => {
  const a = await studentAccountId(secret, "s-uuid-1");
  assert.equal(a, await studentAccountId(secret, "s-uuid-1"));
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a, await mac(secret, "student-account-id", "s-uuid-1"));
  assert.notEqual(await studentAccountId(secret, "s-uuid-2"), a);
  assert.notEqual(await studentAccountId("another-synthetic-secret", "s-uuid-1"), a);

  const e = await emailAccountId(secret, "s-uuid-1");
  assert.notEqual(e, a);
  assert.equal(e, await mac(secret, "account-id", "s-uuid-1"));
  assert.equal(
    await emailAccountId(secret, "student@example.test"),
    await mac(secret, "account-id", "student@example.test"),
  );
});
