import assert from "node:assert/strict";
import test from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { mac } from "../lib/trace/crypto.ts";
import { KEY_ALPHABET, canonicalStudentKey } from "../lib/trace/key-policy.ts";
import { studentAccountId } from "../lib/trace/account-id.ts";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { seedIdStudent, seedSession } from "./trace-id-student-fixture.mjs";

// 3-A4: 관리자가 한 학급 단위(최대 40명)로 학생 인증키를 발급·재발급한다(issueStudentKeys).
// 첫 발급은 내부 학생 번호에서 유도한 계정을 만들고, 재발급은 버전을 올려 기존 세션을 끝낸다.
// 키는 응답에만 담고 저장소·영수증·감사 기록에는 평문으로 남기지 않는다(응답 유실 뒤 재시도에는 키가 없다).
// 관리자가 직접 정한 키는 한 명에게만, 검사를 통과해야 하며, 다른 학생에게 같은 키를 줄 수 없다. 모든 값은 가상이다.

const issue = (f, input, requestId = crypto.randomUUID(), actorId = f.admin.id) =>
  f.service.write(actorId, requestId, "issueStudentKeys", input);
const rejected = (status, code) => (e) => e.status === status && (!code || e.code === code);
const schemaError = (e) => e.name === "ZodError" || e.status === 400;
const alphabet = new RegExp(`^[${KEY_ALPHABET.replace(/[\\\]^-]/g, "\\$&")}]{8}$`);
const allRows = (store) => JSON.stringify([...store.rows.entries()]);

test("first issuance creates internal-ID accounts for one class in one commit and never stores keys", async (t) => {
  const { store } = d1Fixture(t),
    f = await fixture(store);
  const students = [];
  for (const number of ["10101", "10102", "10103"])
    students.push(await seedIdStudent(f, { number, name: "가상" + number.slice(-1) }));
  const commits = [],
    commit = store.commit.bind(store);
  store.commit = async (value) => {
    commits.push(value);
    return commit(value);
  };
  const result = await issue(f, { studentIds: students.map((s) => s.student.id) });
  assert.equal(commits.length, 1);
  assert.equal(result.saved, true);
  assert.equal(result.count, 3);
  assert.deepEqual(
    result.keys.map((k) => [k.studentId, k.loginId]),
    students.map((s) => [s.student.id, "2026-" + s.student.number]),
  );
  const d = (await f.service.directory()).value;
  for (const [i, s] of students.entries()) {
    const key = result.keys[i].key;
    assert.match(key, alphabet);
    const aid = await studentAccountId(f.secret, s.student.id);
    assert.equal(d.students.find((x) => x.id === s.student.id).accountId, aid);
    const account = (await f.store.get("account/" + aid)).value;
    assert.deepEqual(
      {
        email: account.email,
        role: account.role,
        active: account.active,
        studentId: account.studentId,
        credentialVersion: account.credentialVersion,
        identityHash: account.identityHash,
        subject: account.subject,
      },
      {
        email: null,
        role: "student",
        active: true,
        studentId: s.student.id,
        credentialVersion: 1,
        identityHash: "",
        subject: null,
      },
    );
    assert.equal(
      account.credentialHash,
      await mac(f.secret, "credential/" + aid, canonicalStudentKey(key)),
    );
    const member = d.members.find((m) => m.id === aid);
    assert.deepEqual(
      { email: member.email, role: member.role, studentId: member.studentId },
      { email: null, role: "student", studentId: s.student.id },
    );
  }
  // 저장소 어디에도 평문 키가 없다. 감사 기록에는 이름·키가 없다.
  const rows = [];
  for (const row of await Promise.all(
    [...new Set(commits[0].changes.map((c) => c.key))].map((k) => f.store.get(k)),
  ))
    rows.push(JSON.stringify(row));
  for (const { key } of result.keys) for (const row of rows) assert.ok(!row.includes(key));
  const audit = commits[0].changes.find((c) => c.key.startsWith("audit/key-issue/"));
  assert.ok(audit);
  assert.ok(!JSON.stringify(audit).includes("가상"));
});

test("issuance rejects mixed classes, oversized batches, non-students, archived students, silent reissue and non-admins", async () => {
  const f = await fixture();
  const teacher = await f.register("key-teacher", "teacher");
  const a = await seedIdStudent(f, { number: "10101" });
  const b = await seedIdStudent(f, { number: "10201" });
  const issued = await seedIdStudent(f, { number: "10102", key: "q8?vend!w" });
  const legacy = await f.register("legacy-key-student", "student", { number: "10103" });
  const gone = await seedIdStudent(f, { number: "10104" });
  let d = await f.service.directory();
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: gone.student.id,
    revision: d.revision,
    name: gone.student.name,
    number: gone.student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  const revision = (await f.service.directory()).revision;
  const accounts = () => [...f.store.rows.keys()].filter((k) => k.startsWith("account/")).length;
  const before = accounts();
  await assert.rejects(
    () => issue(f, { studentIds: [a.student.id, b.student.id] }),
    rejected(400, "MIXED_CLASSES"),
  );
  await assert.rejects(
    () => issue(f, { studentIds: Array.from({ length: 41 }, (_, i) => "student-id-" + i) }),
    schemaError,
  );
  await assert.rejects(() => issue(f, { studentIds: [a.student.id, a.student.id] }), schemaError);
  await assert.rejects(() => issue(f, { studentIds: [] }), schemaError);
  await assert.rejects(() => issue(f, { studentIds: [teacher.account.id] }), rejected(404));
  await assert.rejects(() => issue(f, { studentIds: [gone.student.id] }), rejected(404));
  await assert.rejects(
    () => issue(f, { studentIds: [issued.student.id] }),
    rejected(409, "ALREADY_ISSUED"),
  );
  await assert.rejects(
    () => issue(f, { studentIds: [legacy.student.id] }),
    rejected(400, "LEGACY_STUDENT"),
  );
  await assert.rejects(
    () => issue(f, { studentIds: [a.student.id] }, crypto.randomUUID(), teacher.account.id),
    rejected(403),
  );
  assert.equal((await f.service.directory()).revision, revision);
  assert.equal(accounts(), before);
  d = (await f.service.directory()).value;
  assert.equal(d.students.find((s) => s.id === a.student.id).accountId, null);
});

test("a pre-existing account row for an unissued student is refused without resetting its version", async () => {
  const f = await fixture();
  const p = await seedIdStudent(f, { number: "10101" });
  const aid = await studentAccountId(f.secret, p.student.id);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      {
        key: "account/" + aid,
        revision: 0,
        value: {
          id: aid,
          email: null,
          name: p.student.name,
          role: "student",
          active: false,
          allStudents: false,
          studentId: p.student.id,
          subject: null,
          credentialVersion: 5,
          credentialHash: "x".repeat(43),
          identityHash: "",
        },
      },
    ],
  });
  await assert.rejects(
    () => issue(f, { studentIds: [p.student.id] }),
    rejected(409, "ACCOUNT_EXISTS"),
  );
  assert.equal((await f.store.get("account/" + aid)).value.credentialVersion, 5);
});

test("a lost issuance response replays without keys and without re-keying", async () => {
  const f = await fixture();
  const p = await seedIdStudent(f, { number: "10101" });
  const id = crypto.randomUUID(),
    input = { studentIds: [p.student.id] };
  f.store.lost = true;
  await assert.rejects(() => issue(f, input, id));
  const aid = await studentAccountId(f.secret, p.student.id);
  const hashAfterLoss = (await f.store.get("account/" + aid)).value.credentialHash;
  assert.deepEqual(await issue(f, input, id), { saved: true, count: 1, withheld: true });
  assert.equal((await f.store.get("account/" + aid)).value.credentialHash, hashAfterLoss);
  await assert.rejects(
    () => issue(f, { studentIds: [p.student.id], reissue: true }, id),
    rejected(409, "REQUEST_REUSED"),
  );
});

test("reissue rotates the key, bumps the version, ends sessions and can release trusted devices", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: "q8?vend!w" });
  const token = await seedSession(f, s.account);
  assert.ok(await f.auth.session(token));
  const before = (await f.store.get("account/" + s.account.id)).value;
  const result = await issue(f, { studentIds: [s.student.id], reissue: true });
  assert.match(result.keys[0].key, alphabet);
  const after = (await f.store.get("account/" + s.account.id)).value;
  assert.equal(after.credentialVersion, before.credentialVersion + 1);
  assert.equal(
    after.credentialHash,
    await mac(f.secret, "credential/" + s.account.id, canonicalStudentKey(result.keys[0].key)),
  );
  await assert.rejects(() => f.auth.session(token), rejected(401));
  assert.equal((await f.store.get(`rate/${s.account.id}/id-login`)).value, null);

  await issue(f, { studentIds: [s.student.id], reissue: true, releaseTrusted: true });
  assert.equal((await f.store.get(`rate/${s.account.id}/id-login`)).value.trustEpoch, 1);
  await assert.rejects(
    () => issue(f, { studentIds: [s.student.id], releaseTrusted: true }),
    schemaError,
  );
});

test("an administrator-chosen key is validated, stored canonically, never echoed and never shared", async () => {
  const f = await fixture();
  const p = await seedIdStudent(f, { number: "32748", name: "한가람" });
  const q = await seedIdStudent(f, { number: "32749", name: "가상나" });
  const other = await seedIdStudent(f, { number: "32750", name: "가상다" });
  const requestId = crypto.randomUUID(),
    input = { studentIds: [p.student.id], key: "Q8?Vend!w" };
  const result = await issue(f, input, requestId);
  // 영수증 digest는 비밀키 MAC이어야 한다(평범한 해시면 영수증에서 키를 추측할 수 있다).
  assert.equal(
    f.store.rows.get("secure-result/" + f.admin.id + "_" + requestId).value.digest,
    await mac(
      f.secret,
      "account-request/" + f.admin.id,
      JSON.stringify({ action: "issueStudentKeys", input }),
    ),
  );
  assert.deepEqual(result.keys, [
    { studentId: p.student.id, loginId: "2026-32748", key: null, custom: true },
  ]);
  const aid = await studentAccountId(f.secret, p.student.id);
  assert.equal(
    (await f.store.get("account/" + aid)).value.credentialHash,
    await mac(f.secret, "credential/" + aid, "q8?vend!w"),
  );
  assert.ok(!allRows(f.store).toLowerCase().includes("q8?vend!w"));

  // 검사 실패는 사유만 알려 주고 입력을 되풀이하지 않는다.
  await assert.rejects(
    () => issue(f, { studentIds: [q.student.id], key: "x32749!ab" }),
    (e) =>
      e.status === 400 &&
      e.code === "INVALID_KEY" &&
      !e.message.includes("x32749!ab") &&
      /학번/.test(e.message),
  );
  // 한 번에 한 명에게만 직접 정할 수 있다.
  await assert.rejects(
    () => issue(f, { studentIds: [q.student.id, other.student.id], key: "zk4&pr7x" }),
    schemaError,
  );
  // 같은 키(대소문자 무시)를 다른 학생에게 줄 수 없다.
  await assert.rejects(
    () => issue(f, { studentIds: [q.student.id], key: "Q8?VEND!W" }),
    rejected(409, "KEY_REUSED"),
  );
  assert.equal(
    (await f.service.directory()).value.students.find((s) => s.id === q.student.id).accountId,
    null,
  );
});

test("the account action cannot reissue or set a password for ID students but can deactivate them", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: "q8?vend!w" });
  const account = (id, input) =>
    f.service.write(f.admin.id, crypto.randomUUID(), "account", { id, ...input });
  for (const input of [{ reissue: true }, { reissue: true, personalPassword: "abcdef" }])
    await assert.rejects(() => account(s.account.id, input), rejected(400, "USE_CLASS_ISSUE"));
  assert.equal((await f.store.get("account/" + s.account.id)).value.credentialVersion, 1);
  await account(s.account.id, { active: false });
  assert.equal((await f.store.get("account/" + s.account.id)).value.active, false);
});

// 저장소의 바깥 호출만 센다. Google 저장소에서는 호출 한 번이 Apps Script RPC 한 번(fetch 두 번)이다.
function countStoreCalls(store) {
  const inside = new AsyncLocalStorage(),
    calls = [];
  for (const name of ["get", "getMany", "commit"]) {
    const original = store[name].bind(store);
    store[name] = (...args) => {
      if (inside.getStore()) return original(...args);
      calls.push(name);
      return inside.run(true, () => original(...args));
    };
  }
  return calls;
}

test("class issuance makes the same few storage calls for 2 or 40 students", async () => {
  // 무료 Worker는 요청 하나에 하위 요청 50회까지다. 호출 수가 학생 수만큼 늘면 한 반 발급이 실패한다.
  // 서비스 안의 호출을 8회 이하로 두면 세션 확인 2회를 더해도 RPC 10회, fetch 20회다.
  async function measure(n, input = {}) {
    const f = await fixture();
    const seeded = [];
    for (let i = 1; i <= n; i++)
      seeded.push(
        await seedIdStudent(f, {
          number: "101" + String(i).padStart(2, "0"),
          ...(input.reissue ? { key: "q8?vend!w" } : {}),
        }),
      );
    const calls = countStoreCalls(f.store);
    const result = await issue(f, { studentIds: seeded.map((s) => s.student.id), ...input });
    assert.equal(result.count, n);
    return calls.length;
  }
  for (const input of [{}, { reissue: true }, { reissue: true, releaseTrusted: true }]) {
    const few = await measure(2, input),
      many = await measure(40, input);
    assert.equal(many, few, JSON.stringify(input));
    assert.ok(many <= 8, `${JSON.stringify(input)}: ${many}`);
  }
});
