import assert from "node:assert/strict";
import test from "node:test";
import { SchoolAuth, LoginRejected } from "../lib/trace/auth.ts";
import { hash, mac, randomKey } from "../lib/trace/crypto.ts";
import { canonicalStudentKey } from "../lib/trace/key-policy.ts";
import { fixture } from "./trace-fixture.mjs";
import { seedIdStudent } from "./trace-id-student-fixture.mjs";

// 3-A5: 학생은 Google 없이 "학년도+학번" 아이디와 인증키로 로그인한다(SchoolAuth.studentLogin).
// 실패는 IP가 아니라 기기 단위로 센다. 기기당 15분 5회, 로그인한 적 없는 기기 합산 15분 20회에 잠긴다.
// 로그인에 성공한 기기(신뢰 기기)는 다른 기기의 실패에 막히지 않고 자기 실패만 센다.
// 성공하면 기기 값을 새로 발급하고, 등록되지 않은 아이디 시도는 저장소에 쓰지 않는다.
// 모든 거절은 같은 403 문구이며, 로그에는 {event, reason, diagnosticId}만 남긴다. 학생·키는 가상이다.

const KEY = "q8?vend!w";
const OTHER_KEY = "zk4&pr7x";
const WRONG = "wrong-key!2";
const MESSAGE = /^아이디 또는 인증키가 맞지 않거나 잠시 로그인이 제한되었습니다/;
const WINDOW = 15 * 60 * 1000;
const token = /^[A-Za-z0-9_-]{43}$/;

function observed(f, { beforeCommit, failCommit } = {}) {
  const calls = [];
  const store = {
    async get(key) {
      calls.push({ op: "get", keys: [key] });
      return f.store.get(key);
    },
    async getMany(keys) {
      calls.push({ op: "getMany", keys });
      return f.store.getMany(keys);
    },
    async commit(request) {
      calls.push({ op: "commit", keys: request.changes.map((c) => c.key) });
      await beforeCommit?.(request, calls);
      if (failCommit) throw new Error("synthetic storage failure");
      await f.store.commit(request);
    },
  };
  return { auth: new SchoolAuth(store, f.secret), calls };
}
const ops = (calls) => calls.map((c) => c.op);
const committed = (calls) => calls.some((c) => c.op === "commit");
function capture(t) {
  const logs = [];
  t.mock.method(console, "warn", (...args) => logs.push(args));
  return logs;
}
async function rejects(run, reason, logs) {
  const before = logs?.length;
  await assert.rejects(run, (e) => {
    assert.ok(e instanceof LoginRejected, String(e));
    assert.equal(e.status, 403);
    assert.equal(e.code, "LOGIN_REJECTED");
    assert.match(e.message, MESSAGE);
    return true;
  });
  if (logs) {
    assert.equal(logs.length, before + 1);
    assert.equal(logs.at(-1).length, 1);
    const entry = JSON.parse(logs.at(-1)[0]);
    assert.deepEqual(Object.keys(entry).sort(), ["diagnosticId", "event", "reason"]);
    assert.equal(entry.event, "trace_login_rejected");
    assert.equal(entry.reason, reason);
    assert.match(entry.diagnosticId, /^[0-9a-f-]{36}$/);
  }
}
const idLogin = async (f, aid) => (await f.store.get(`rate/${aid}/id-login`)).value;
const trusted = async (f, aid, device) =>
  (await f.store.get(`rate/${aid}/trusted/${await hash(device)}`)).value;
const snapshot = (store) =>
  JSON.stringify([[...store.rows.entries()], [...store.receipts.entries()]]);
const sessions = (store) => [...store.rows.keys()].filter((k) => k.startsWith("session/")).length;
async function patchDirectory(f, change) {
  const row = await f.store.get("directory");
  change(row.value);
  await f.store.commit({ id: crypto.randomUUID(), changes: [row] });
}
async function patchRow(f, key, change) {
  const row = await f.store.get(key);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ ...row, value: change(row.value) }],
  });
}

test("an issued ID student gets an ordinary session from spaced, hyphenated or upper-case input", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", name: "가상 학생", key: KEY });
  for (const [loginId, key] of [
    [" 2026 10101 ", "Q8?VEND!W"],
    ["2026-10101", " q8? vend!w "],
    ["２０２６－１０１０１", KEY],
  ]) {
    const device = randomKey();
    const result = await f.auth.studentLogin(loginId, key, device);
    assert.match(result.session, token);
    assert.match(result.device, token);
    assert.notEqual(result.device, device);
    const actor = await f.auth.session(result.session);
    assert.equal(actor.role, "student");
    assert.equal(actor.id, s.account.id);
    assert.equal(actor.studentId, s.student.id);
    assert.equal((await f.auth.sessionWithDirectory(result.session)).actor.id, s.account.id);
    const row = (await f.store.get("session/" + (await hash(result.session)))).value;
    assert.equal(row.version, 1);
    assert.equal(row.revoked, false);
    assert.ok(Math.abs(row.expires - (Date.now() + 8 * 3600000)) < 60000);
    assert.equal((await trusted(f, s.account.id, result.device)).failures, 0);
    assert.equal(await trusted(f, s.account.id, device), null);
  }
});

test("teacher and administrator accounts can never obtain a session through the ID path", async (t) => {
  const f = await fixture();
  const teacher = await f.register("id-path-teacher", "teacher");
  const s = await seedIdStudent(f, { number: "10101", name: "가상 학생", key: KEY });
  const logs = capture(t);
  const others = () =>
    JSON.stringify(
      [...f.store.rows.keys()]
        .filter((k) => k.startsWith("rate/") && !k.startsWith("rate/" + s.account.id))
        .sort(),
    );
  const before = { sessions: sessions(f.store), rates: others() };
  for (const [target, key] of [
    [teacher.account.id, teacher.key],
    [f.admin.id, f.issued.issuedKey],
  ]) {
    await patchDirectory(f, (d) => {
      d.students.find((x) => x.id === s.student.id).accountId = target;
    });
    await rejects(
      () => f.auth.studentLogin("2026-10101", key, randomKey()),
      "student_not_loginable",
      logs,
    );
  }
  await rejects(
    () => f.auth.studentLogin(teacher.account.email, teacher.key, randomKey()),
    "student_id_format",
    logs,
  );
  assert.equal(sessions(f.store), before.sessions);
  assert.equal(others(), before.rates);
  const pending = await f.auth.createPending(
    { sub: "teacher-sub", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const session = await f.auth.finish(pending, { key: teacher.key });
  assert.equal((await f.auth.session(session)).role, "teacher");
});

test("unissued, unknown, inactive, graduated or unlinked students are rejected without any storage write", async (t) => {
  const f = await fixture();
  const unissued = await seedIdStudent(f, { number: "10101", name: "가상 미발급" });
  const inactiveAccount = await seedIdStudent(f, { number: "10102", key: KEY });
  const inactiveMember = await seedIdStudent(f, { number: "10103", key: KEY });
  const graduated = await seedIdStudent(f, { number: "10104", key: KEY });
  const deleted = await seedIdStudent(f, { number: "10105", key: KEY });
  const emptyHash = await seedIdStudent(f, { number: "10106", key: KEY });
  await seedIdStudent(f, { number: "10107", key: KEY });
  await patchRow(f, "account/" + inactiveAccount.account.id, (a) => ({ ...a, active: false }));
  await patchDirectory(f, (d) => {
    d.members.find((m) => m.id === inactiveMember.account.id).active = false;
  });
  const d = await f.service.directory();
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: graduated.student.id,
    revision: d.revision,
    name: graduated.student.name,
    number: graduated.student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  await patchRow(f, "account/" + deleted.account.id, () => null);
  await patchRow(f, "account/" + emptyHash.account.id, (a) => ({ ...a, credentialHash: "" }));
  assert.equal(unissued.student.accountId, null);

  const logs = capture(t);
  const before = snapshot(f.store);
  for (const [loginId, key, reason] of [
    ["2026-10101", KEY, "student_not_loginable"],
    ["2026-19999", KEY, "student_id_unknown"],
    ["2026-10102", KEY, "student_not_loginable"],
    ["2026-10103", KEY, "student_not_loginable"],
    ["2026-10104", KEY, "student_id_unknown"],
    ["2026-10105", KEY, "student_not_loginable"],
    ["2026-10106", KEY, "student_not_loginable"],
    ["26-10101", KEY, "student_id_format"],
    ["2026-10107", "   ", "student_key_format"],
    ["2026-10107", "x".repeat(65), "student_key_format"],
  ])
    await rejects(() => f.auth.studentLogin(loginId, key, randomKey()), reason, logs);
  assert.equal(snapshot(f.store), before);
});

test("the issued-ID cache refuses unknown IDs without storage calls and refreshes at most every ten seconds", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 8, 28, 0, 0, 0) });
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const { auth, calls } = observed(f);

  // 캐시가 비어 있으면 명부를 한 번 읽어 채운다.
  await rejects(() => auth.studentLogin("2026-19999", KEY, randomKey()), "student_id_unknown");
  assert.deepEqual(calls, [{ op: "get", keys: ["directory"] }]);
  calls.length = 0;
  await rejects(() => auth.studentLogin("2026-19998", KEY, randomKey()), "student_id_unknown");
  assert.deepEqual(calls, []);

  // 캐시를 채운 뒤 발급된 학생은 10초가 지나야 인정된다.
  const late = await seedIdStudent(f, { number: "10102", key: OTHER_KEY });
  await rejects(
    () => auth.studentLogin("2026-10102", OTHER_KEY, randomKey()),
    "student_id_unknown",
  );
  assert.deepEqual(calls, []);
  t.mock.timers.setTime(Date.now() + 10_000);
  const ok = await auth.studentLogin("2026-10102", OTHER_KEY, randomKey());
  assert.equal((await f.auth.session(ok.session)).id, late.account.id);

  // 등록 아이디의 틀린 키: 명부 → 계정·잠금 행 → 예약 커밋. 성공 커밋은 없다.
  calls.length = 0;
  await rejects(() => auth.studentLogin("2026-10101", WRONG, randomKey()), "credential");
  assert.deepEqual(ops(calls), ["get", "getMany", "commit"]);
  assert.deepEqual(
    calls[1].keys.map((k) => k.replace(s.account.id, "<aid>").replace(/[A-Za-z0-9_-]{43}$/, "<h>")),
    ["account/<aid>", "rate/<aid>/id-login", "rate/<aid>/trusted/<h>"],
  );
  assert.deepEqual(calls[2].keys, [`rate/${s.account.id}/id-login`]);
});

test("a classmate's failures on other devices never block a previously trusted device", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const first = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  const x = randomKey();
  for (let i = 0; i < 5; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, x), "credential");
  const probe = observed(f);
  await rejects(() => probe.auth.studentLogin("2026-10101", WRONG, x), "student_locked");
  assert.equal(committed(probe.calls), false);
  // 첫 성공 1회 + X의 5회 = 6. 새 기기 14개가 더 쓰면 합산 20에서 잠긴다.
  for (let i = 0; i < 25; i++) {
    probe.calls.length = 0;
    await rejects(
      () => probe.auth.studentLogin("2026-10101", WRONG, randomKey()),
      i < 14 ? "credential" : "student_locked",
    );
    if (i >= 14) assert.equal(committed(probe.calls), false);
  }
  assert.equal((await idLogin(f, s.account.id)).failures, 20);

  // 공격자가 합산 행을 계속 고쳐 써도 신뢰 기기의 두 커밋은 그 행을 건드리지 않는다.
  const bumping = observed(f, {
    beforeCommit: async () => patchRow(f, `rate/${s.account.id}/id-login`, (v) => ({ ...v })),
  });
  const result = await bumping.auth.studentLogin("2026-10101", KEY, first.device);
  assert.equal((await f.auth.session(result.session)).id, s.account.id);
  const commits = bumping.calls.filter((c) => c.op === "commit");
  assert.equal(commits.length, 2);
  for (const c of commits) assert.ok(!c.keys.some((k) => k.endsWith("/id-login")), c.keys);
});

test("a device that failed five times is locked for that account while other devices still log in", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const b = randomKey();
  for (let i = 0; i < 5; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, b), "credential");
  const probe = observed(f);
  await rejects(() => probe.auth.studentLogin("2026-10101", KEY, b), "student_locked");
  assert.deepEqual(ops(probe.calls), ["get", "getMany"]);
  const row = await idLogin(f, s.account.id);
  assert.equal(row.failures, 5);
  assert.equal(row.devices[await hash(b)], 5);
  const c = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  assert.ok(c.session);
  // 로그인한 적 없는 기기의 성공도 합산 한 칸을 쓴다.
  assert.equal((await idLogin(f, s.account.id)).failures, 6);
});

test("untrusted devices share an account-wide cap of twenty and other students are unaffected", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  await seedIdStudent(f, { number: "10102", key: OTHER_KEY });
  for (let i = 0; i < 20; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, randomKey()), "credential");
  const probe = observed(f);
  await rejects(() => probe.auth.studentLogin("2026-10101", KEY, randomKey()), "student_locked");
  assert.equal(committed(probe.calls), false);
  const row = await idLogin(f, s.account.id);
  assert.equal(row.failures, 20);
  assert.equal(Object.keys(row.devices).length, 20);
  assert.ok((await f.auth.studentLogin("2026-10102", OTHER_KEY, randomKey())).session);
});

test("a trusted device's failures stay on that device and the window expires", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 8, 28, 1, 0, 0) });
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const a = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  for (let i = 0; i < 5; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, a.device), "credential");
  assert.equal((await trusted(f, s.account.id, a.device)).failures, 5);
  const probe = observed(f);
  await rejects(() => probe.auth.studentLogin("2026-10101", KEY, a.device), "student_locked");
  assert.equal(committed(probe.calls), false);
  assert.equal((await idLogin(f, s.account.id)).failures, 1);
  assert.ok((await f.auth.studentLogin("2026-10101", KEY, randomKey())).session);

  t.mock.timers.setTime(Date.now() + WINDOW + 1);
  const again = await f.auth.studentLogin("2026-10101", KEY, a.device);
  assert.equal((await trusted(f, s.account.id, again.device)).failures, 0);
  assert.equal(await trusted(f, s.account.id, a.device), null);
  // 창이 지나면 합산도 새로 센다.
  const fresh = randomKey();
  await rejects(() => f.auth.studentLogin("2026-10101", WRONG, fresh), "credential");
  const row = await idLogin(f, s.account.id);
  assert.equal(row.failures, 1);
  assert.deepEqual(Object.keys(row.devices), [await hash(fresh)]);
});

test("reservation failures of any kind reject before the key is evaluated", async (t) => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const logs = capture(t);
  const before = sessions(f.store);
  const conflict = observed(f, {
    beforeCommit: async (request, calls) => {
      if (calls.filter((c) => c.op === "commit").length === 1)
        await f.store.commit({
          id: crypto.randomUUID(),
          changes: [
            {
              key: `rate/${s.account.id}/id-login`,
              revision: 0,
              value: { failures: 0, until: 0, devices: {}, trustEpoch: 0 },
            },
          ],
        });
    },
  });
  await rejects(
    () => conflict.auth.studentLogin("2026-10101", KEY, randomKey()),
    "student_reservation",
    logs,
  );
  const broken = observed(f, { failCommit: true });
  await rejects(
    () => broken.auth.studentLogin("2026-10101", KEY, randomKey()),
    "student_reservation",
    logs,
  );
  assert.equal(sessions(f.store), before);
});

test("after promotion the old ID is rejected and the same key and session keep working", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const first = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  await patchDirectory(f, (d) => {
    Object.assign(
      d.students.find((x) => x.id === s.student.id),
      { year: 2027, number: "20305", grade: 2, className: "3반" },
    );
  });
  assert.equal((await f.auth.session(first.session)).id, s.account.id);
  await rejects(() => f.auth.studentLogin("2026-10101", KEY, randomKey()), "student_id_unknown");
  const second = await f.auth.studentLogin("2027-20305", KEY, first.device);
  assert.equal((await f.auth.session(second.session)).id, s.account.id);
});

test("reissue ends sessions without clearing failure counters and a trusted device logs in with the new key", async () => {
  const f = await fixture();
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const v = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  for (let i = 0; i < 19; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, randomKey()), "credential");
  assert.equal((await idLogin(f, s.account.id)).failures, 20);
  // 관리자 재발급(3-A4)을 흉내 낸다: 새 키 해시와 버전 증가.
  const account = (await f.store.get("account/" + s.account.id)).value;
  const reissued = {
    ...account,
    credentialHash: await mac(f.secret, "credential/" + account.id, canonicalStudentKey(OTHER_KEY)),
    credentialVersion: account.credentialVersion + 1,
  };
  await patchRow(f, "account/" + s.account.id, () => reissued);
  await assert.rejects(
    () => f.auth.session(v.session),
    (e) => e.status === 401,
  );
  await rejects(() => f.auth.studentLogin("2026-10101", KEY, v.device), "credential");
  const ok = await f.auth.studentLogin("2026-10101", OTHER_KEY, v.device);
  assert.equal((await f.auth.session(ok.session)).id, s.account.id);
  assert.equal((await idLogin(f, s.account.id)).failures, 20);
});

test("duplicate active year and number records resolve to no account", async (t) => {
  const f = await fixture();
  await seedIdStudent(f, { number: "10101", key: KEY });
  await seedIdStudent(f, { number: "10101", key: KEY });
  const logs = capture(t);
  const before = snapshot(f.store);
  await rejects(
    () => f.auth.studentLogin("2026-10101", KEY, randomKey()),
    "student_id_ambiguous",
    logs,
  );
  assert.equal(snapshot(f.store), before);
});

test("administrators unlock an account and may release its trusted devices; teachers cannot", async () => {
  const f = await fixture();
  const teacher = await f.register("unlock-teacher", "teacher");
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  const v = await f.auth.studentLogin("2026-10101", KEY, randomKey());
  for (let i = 0; i < 19; i++)
    await rejects(() => f.auth.studentLogin("2026-10101", WRONG, randomKey()), "credential");
  const d = randomKey();
  await rejects(() => f.auth.studentLogin("2026-10101", KEY, d), "student_locked");

  const unlock = (actorId, input) =>
    f.service.write(actorId, crypto.randomUUID(), "unlockStudentLogin", input);
  await assert.rejects(
    () => unlock(teacher.account.id, { studentId: s.student.id }),
    (e) => e.status === 403,
  );
  assert.deepEqual(await unlock(f.admin.id, { studentId: s.student.id }), { saved: true });
  const row = await idLogin(f, s.account.id);
  assert.deepEqual({ failures: row.failures, devices: row.devices }, { failures: 0, devices: {} });
  assert.ok((await f.auth.studentLogin("2026-10101", KEY, d)).session);
  const audits = [...f.store.rows.entries()].filter(([k]) => k.startsWith("audit/login-unlock/"));
  assert.equal(audits.length, 1);
  assert.deepEqual(Object.keys(audits[0][1].value).sort(), [
    "actorId",
    "at",
    "releaseTrusted",
    "studentId",
  ]);

  // 신뢰 기기 해제: 전에 로그인한 기기도 다시 합산 규칙을 따른다.
  await unlock(f.admin.id, { studentId: s.student.id, releaseTrusted: true });
  const probe = observed(f);
  assert.ok((await probe.auth.studentLogin("2026-10101", KEY, v.device)).session);
  assert.ok(probe.calls.find((c) => c.op === "commit").keys.some((k) => k.endsWith("/id-login")));

  const unissued = await seedIdStudent(f, { number: "10102" });
  await assert.rejects(
    () => unlock(f.admin.id, { studentId: unissued.student.id }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => unlock(f.admin.id, { studentId: "missing-student-0001" }),
    (e) => e.status === 404,
  );
});
