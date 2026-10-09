import assert from "node:assert/strict";
import test from "node:test";
import { hash, mac, randomKey } from "../lib/trace/crypto.ts";
import { aliasIndex, planRegistration } from "../lib/trace/student-roster.ts";
import { checkDirectory } from "../lib/trace/directory-check.ts";
import { fixture } from "./trace-fixture.mjs";
import { enrollment, seedIdStudent, seedSession } from "./trace-id-student-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { backupCandidate } from "./trace-student-import-helper.mjs";

// Official Opus pretest contract, adapted to verified helpers on main 29c51ed.
// TEST ONLY: all identities, records and storage are synthetic. No network.
// BEHAVIORAL_RED below means an executable new relationship contract fails;
// it does not imply existing APIs can create that relationship today.
// MISSING_ACTION_RED fails at the absent action before later assertions run.
const ACTION = "replaceLegacyTestStudent";
const YEAR = 2026;
const NUMBER = "20307";
const PAIR = `${YEAR}/${NUMBER}`;
const OLD_NAME = "가상 학생 갑";
const NEW_NAME = "가상 학생 을";
const OLD_ID = "old-legacy-student-01";
const NEW_ID = "new-roster-student-01";
const rejected = (status, code) => (e) =>
  e.status === status && (code === undefined || e.code === code);
const legacy = (f, extra = {}) =>
  f.register(OLD_NAME, "student", { number: NUMBER, year: YEAR, ...extra });
const run = (f, input, requestId = crypto.randomUUID(), actorId = f.admin.id) =>
  f.service.write(actorId, requestId, ACTION, input);
const archiveOf = async (f) => (await f.store.get("archive-index")).value ?? [];
const receiptKey = (f, id, actorId = f.admin.id) => `secure-result/${actorId}_${id}`;

async function inputFor(f, target, overrides = {}) {
  const d = await f.service.directory();
  const s = d.value.students.find((student) => student.id === target.student.id);
  assert.ok(s, "synthetic target must be in the current roster");
  return {
    studentId: s.id,
    accountId: s.accountId,
    directoryRevision: d.revision,
    year: s.year,
    number: s.number,
    name: NEW_NAME,
    reason: "legacy-test-roster",
    confirmed: true,
    ...overrides,
  };
}
async function change(f, key, mutate) {
  const row = await f.store.get(key);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key, revision: row.revision, value: mutate(structuredClone(row.value)) }],
  });
}
async function snapshot(f, target) {
  return f.store.getMany([
    "directory",
    "archive-index",
    "student/" + target.student.id,
    "archive/" + target.student.id,
    "account/" + (target.account?.id ?? "synthetic-missing-account"),
    ...["review-data/", "review-board/", "review-map/"].map((p) => p + target.student.id),
  ]);
}
async function edit(f, id, updates) {
  const d = await f.service.directory();
  const s = d.value.students.find((student) => student.id === id);
  return f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id,
    revision: d.revision,
    name: s.name,
    year: s.year,
    number: s.number,
    grade: s.grade,
    className: s.className,
    ...updates,
  });
}
const registerSameNumber = (f) =>
  f.service.write(f.admin.id, crypto.randomUUID(), "registerStudents", {
    year: YEAR,
    students: [{ number: NUMBER, name: NEW_NAME }],
  });
const freshStudent = (overrides = {}) => ({
  id: NEW_ID,
  name: NEW_NAME,
  year: YEAR,
  number: NUMBER,
  grade: 2,
  className: "3반",
  accountId: null,
  status: "active",
  ...overrides,
});
const replacedStudent = (overrides = {}) => ({
  ...freshStudent(),
  id: OLD_ID,
  name: OLD_NAME,
  accountId: "A".repeat(43),
  status: "graduated",
  enrollments: [enrollment(YEAR, NUMBER, "replaced")],
  replacement: {
    kind: "legacy-test-roster",
    newStudentId: NEW_ID,
    year: YEAR,
    number: NUMBER,
    requestId: "synthetic-replace-request",
    at: "2026-10-06T00:00:00.000Z",
  },
  ...overrides,
});

test("[EXISTING_BEHAVIOR_PASS] legacy rename retains the same identity, email and records", async () => {
  const f = await fixture();
  const old = await legacy(f);
  await f.write(old, old);
  await edit(f, old.student.id, { name: NEW_NAME, birthDate: "2010-01-02" });
  const account = (await f.store.get("account/" + old.account.id)).value;
  const student = (await f.service.directory()).value.students[0];
  assert.equal(student.id, old.student.id);
  assert.equal(student.accountId, old.account.id);
  assert.equal(account.email, old.account.email);
  assert.equal(account.studentId, old.student.id);
  assert.equal((await f.store.get("student/" + student.id)).value.entries.length, 1);
});

test("[EXISTING_BEHAVIOR_PASS] suspension and graduation cannot free the alias; public graduation cannot create replaced", async () => {
  const f = await fixture();
  const old = await legacy(f);
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: old.account.id,
    active: false,
  });
  await assert.rejects(() => registerSameNumber(f), rejected(409, "NAME_CONFLICT"));
  await assert.rejects(
    () => edit(f, old.student.id, { graduate: true, reason: "replaced" }),
    (e) => e.name === "ZodError" || e.status === 400,
  );
  await edit(f, old.student.id, { graduate: true, reason: "left" });
  await assert.rejects(() => registerSameNumber(f), rejected(409, "ALIAS_RETIRED"));
});

test("[REGRESSION_PASS] teachers and students cannot replace or leave receipts", async () => {
  const f = await fixture();
  const old = await legacy(f);
  const teacher = await f.register("synthetic-teacher", "teacher");
  const input = await inputFor(f, old);
  const before = await snapshot(f, old);
  for (const actor of [teacher.account, old.account]) {
    const id = crypto.randomUUID();
    await assert.rejects(() => run(f, input, id, actor.id), rejected(403));
    assert.equal((await f.store.get(receiptKey(f, id, actor.id))).value, null);
  }
  assert.deepEqual(await snapshot(f, old), before);
});

test("[REGRESSION_PASS] maintenance blocks replacement without writes", async () => {
  const f = await fixture();
  const old = await legacy(f);
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  const before = await snapshot(f, old);
  await assert.rejects(() => inputFor(f, old).then((input) => run(f, input)), rejected(409));
  assert.deepEqual(await snapshot(f, old), before);
});

for (const [label, prepare] of [
  [
    "issued ID student",
    async (f) => ({ old: await seedIdStudent(f, { number: NUMBER, key: "k7m?4tx@" }) }),
  ],
  [
    "unissued student",
    async (f) => ({
      old: await seedIdStudent(f, { number: NUMBER }),
      input: { accountId: "A".repeat(43) },
    }),
  ],
  [
    "mismatched account",
    async (f) => ({ old: await legacy(f), input: { accountId: "B".repeat(43) } }),
  ],
  [
    "different year or number",
    async (f) => ({ old: await legacy(f), input: { year: 2027, number: "30307" } }),
  ],
  ["nonstandard legacy number", async (f) => ({ old: await legacy(f, { number: "T-17" }) })],
  [
    "missing roster member",
    async (f) => {
      const old = await legacy(f);
      await change(f, "directory", (d) => ({
        ...d,
        members: d.members.filter((m) => m.id !== old.account.id),
      }));
      return { old };
    },
  ],
])
  test(`[MISSING_ACTION_RED] invalid replacement target: ${label}`, async () => {
    const f = await fixture();
    const { old, input: overrides } = await prepare(f);
    const input = await inputFor(f, old, overrides);
    const before = await snapshot(f, old);
    const id = crypto.randomUUID();
    await assert.rejects(() => run(f, input, id), rejected(409, "REPLACE_TARGET_INVALID"));
    assert.deepEqual(await snapshot(f, old), before);
    assert.equal((await f.store.get(receiptKey(f, id))).value, null);
  });

test("[MISSING_ACTION_RED] stale directory revision conflicts", async () => {
  const f = await fixture();
  const old = await legacy(f);
  const input = await inputFor(f, old);
  input.directoryRevision--;
  const before = await snapshot(f, old);
  await assert.rejects(() => run(f, input), rejected(409));
  assert.deepEqual(await snapshot(f, old), before);
});

test("[MISSING_ACTION_RED] replacement creates only a new unissued identity and retains the old identity separately", async () => {
  const f = await fixture();
  const old = await legacy(f);
  const teacher = await f.register("synthetic-teacher", "teacher");
  const groupId = await f.group([teacher], [old]);
  const oldAccount = (await f.store.get("account/" + old.account.id)).value;
  const accountsBefore = [...f.store.rows.keys()].filter((key) =>
    key.startsWith("account/"),
  ).length;
  const auditKey = "audit/" + old.student.id + "/synthetic-prior-event";
  await change(f, auditKey, () => ({ action: "synthetic-prior-event", studentId: old.student.id }));
  const auditBefore = await f.store.get(auditKey);
  const requestId = crypto.randomUUID();
  const result = await run(f, await inputFor(f, old), requestId);
  assert.deepEqual(Object.keys(result).sort(), ["newStudentId", "oldStudentId", "saved"]);
  assert.equal(result.saved, true);
  assert.equal(result.oldStudentId, old.student.id);
  assert.match(result.newStudentId, /^[0-9a-f-]{36}$/);
  assert.notEqual(result.newStudentId, old.student.id);
  const d = (await f.service.directory()).value;
  const fresh = d.students.find((s) => s.id === result.newStudentId);
  const expected = { ...freshStudent(), id: result.newStudentId };
  assert.deepEqual(
    Object.fromEntries(Object.keys(expected).map((key) => [key, fresh[key]])),
    expected,
  );
  assert.deepEqual(fresh.enrollments ?? [], []);
  assert.equal(fresh.replacement, undefined);
  assert.equal(
    [...f.store.rows.keys()].filter((key) => key.startsWith("account/")).length,
    accountsBefore,
  );
  assert.equal(
    d.members.some((m) => m.id === old.account.id),
    false,
  );
  assert.equal(
    d.groups.some((g) => g.students.includes(old.student.id)),
    false,
  );
  assert.deepEqual(
    d.groups.filter((g) => g.students.includes(fresh.id)).map((g) => g.id),
    ["class-2026-2-03"],
  );
  assert.equal(d.groups.find((g) => g.id === groupId).students.includes(fresh.id), false);
  const archive = await archiveOf(f);
  assert.equal(archive.length, 1);
  assert.equal(archive[0].id, old.student.id);
  assert.equal(archive[0].name, OLD_NAME);
  assert.equal(archive[0].graduatedAt, undefined);
  assert.equal(archive[0].enrollments.at(-1).status, "replaced");
  assert.equal(archive[0].replacement.newStudentId, fresh.id);
  assert.equal(archive[0].replacement.requestId, requestId);
  assert.deepEqual(checkDirectory(d, archive), []);
  assert.deepEqual((await f.store.get("archive/" + old.student.id)).value, {
    entries: [],
    files: [],
  });
  assert.equal((await f.store.get("student/" + old.student.id)).value, null);
  const freshDoc = (await f.store.get("student/" + fresh.id)).value;
  assert.ok(freshDoc === null || (freshDoc.entries.length === 0 && freshDoc.files.length === 0));
  assert.deepEqual((await f.store.get("account/" + old.account.id)).value, {
    ...oldAccount,
    active: false,
    credentialVersion: oldAccount.credentialVersion + 1,
  });
  assert.deepEqual(await f.store.get(auditKey), auditBefore);
  const audit = (await f.store.get(`audit/${old.student.id}/${requestId}`)).value;
  assert.equal(audit.actorId, f.admin.id);
  assert.equal(audit.oldStudentId, old.student.id);
  assert.equal(audit.newStudentId, fresh.id);
  for (const privateValue of [OLD_NAME, NEW_NAME, oldAccount.email])
    assert.equal(JSON.stringify(audit).includes(privateValue), false);
  // The previous account cannot be recreated from the same email: the existing
  // account/<email-derived-id> row has a nonzero revision, even after roster removal.
  await assert.rejects(
    () => legacy(f, { email: oldAccount.email, number: "20308" }),
    rejected(409),
  );
});

test("[MISSING_ACTION_RED] old sessions, pending Google and account reactivation cannot reach the new identity", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = await fixture();
  const old = await legacy(f);
  const identity = { sub: "synthetic-old-google-subject", email: old.account.email };
  const fields = { key: old.key, name: OLD_NAME, number: NUMBER, birthDate: "2010-01-02" };
  const token = await f.auth.finish(await f.auth.createPending(identity, "student"), fields);
  const seeded = await seedSession(f, (await f.store.get("account/" + old.account.id)).value);
  const waiting = await f.auth.createPending(identity, "student");
  const bindingKey = "subject/" + (await hash(identity.sub));
  const binding = await f.store.get(bindingKey);
  const result = await run(f, await inputFor(f, old));
  for (const session of [token, seeded]) {
    await assert.rejects(() => f.auth.session(session), rejected(401));
    await assert.rejects(() => f.auth.sessionWithDirectory(session), rejected(401));
  }
  await assert.rejects(() => f.auth.finish(waiting, fields), rejected(403));
  await assert.rejects(() => f.auth.createPending(identity, "student"), rejected(403));
  assert.deepEqual(await f.store.get(bindingKey), binding);
  for (const update of [{ active: true }, { reissue: true }, { unlink: true }])
    await assert.rejects(
      () =>
        f.service.write(f.admin.id, crypto.randomUUID(), "account", {
          id: old.account.id,
          ...update,
        }),
      rejected(400),
    );
  const issued = await f.service.write(f.admin.id, crypto.randomUUID(), "issueStudentKeys", {
    studentIds: [result.newStudentId],
  });
  const key = issued.keys.find((item) => item.studentId === result.newStudentId).key;
  const logged = await f.auth.studentLogin(`${YEAR}-${NUMBER}`, key, randomKey());
  const actor = await f.auth.session(logged.session);
  assert.equal(actor.studentId, result.newStudentId);
  assert.notEqual(actor.id, old.account.id);
  await assert.rejects(
    () => f.auth.studentLogin(`${YEAR}-${NUMBER}`, old.key, randomKey()),
    rejected(403),
  );
});

test("[BEHAVIORAL_RED] valid replacement alias belongs to the new ID regardless of order or omitted current owner", () => {
  const old = replacedStudent();
  const promoted = freshStudent({
    year: 2027,
    number: "30307",
    grade: 3,
    enrollments: [enrollment(YEAR, NUMBER, "promoted")],
  });
  const graduated = freshStudent({
    status: "graduated",
    enrollments: [enrollment(YEAR, NUMBER, "graduated")],
  });
  for (const [students, archive] of [
    [[freshStudent()], [old]],
    [[], [old]],
    [[promoted], [old]],
    [[], [old, graduated]],
    [[], [graduated, old]],
  ])
    assert.equal(aliasIndex({ students }, archive).get(PAIR), NEW_ID);
});

test("[REGRESSION_PASS] unrelated historical aliases and invalid replacement claims stay retired", () => {
  const old = replacedStudent({
    enrollments: [enrollment(2025, "10307", "promoted"), enrollment(YEAR, NUMBER, "replaced")],
  });
  assert.equal(aliasIndex({ students: [] }, [old]).get("2025/10307"), OLD_ID);
  const fake = replacedStudent({ enrollments: [enrollment(YEAR, NUMBER, "graduated")] });
  const aliases = aliasIndex({ students: [] }, [fake]);
  assert.equal(aliases.has(PAIR), true);
  assert.notEqual(aliases.get(PAIR), NEW_ID);
  assert.deepEqual(
    planRegistration({ students: [] }, [fake], YEAR, [{ number: NUMBER, name: NEW_NAME }]).retired,
    [NUMBER],
  );
});

test("[BEHAVIORAL_RED] TS and Google checkers accept the valid replacement relation", () => {
  const h = traceHarness();
  const d = { students: [freshStudent()], members: [] };
  const archive = [replacedStudent()];
  assert.deepEqual(
    {
      ts: checkDirectory(d, archive),
      gs: Array.from(h.context.traceCheckDirectoryLinks(d, archive)),
    },
    { ts: [], gs: [] },
  );
});

for (const [label, build] of [
  [
    "metadata on ordinary graduation",
    () => [
      [freshStudent()],
      [replacedStudent({ enrollments: [enrollment(YEAR, NUMBER, "graduated")] })],
    ],
  ],
  ["missing successor", () => [[], [replacedStudent()]]],
  [
    "self reference",
    () => [
      [freshStudent()],
      [
        replacedStudent({
          replacement: { ...replacedStudent().replacement, newStudentId: OLD_ID },
        }),
      ],
    ],
  ],
  [
    "different claimed alias",
    () => [
      [freshStudent()],
      [replacedStudent({ replacement: { ...replacedStudent().replacement, number: "20308" } })],
    ],
  ],
  [
    "duplicate claim",
    () => [[freshStudent()], [replacedStudent(), replacedStudent({ id: "other-old-student-01" })]],
  ],
])
  test(`[BEHAVIORAL_RED] invalid replacement relation: ${label}`, () => {
    const h = traceHarness();
    const [students, archive] = build();
    const d = { students, members: [] };
    const codes = {
      ts: checkDirectory(d, archive),
      gs: Array.from(h.context.traceCheckDirectoryLinks(d, archive)),
    };
    // Distinguish a forged relation that is currently accepted (empty codes)
    // from one already rejected for the unsupported terminal enrollment.
    assert.ok(
      codes.ts.includes("replacement_invalid") && codes.gs.includes("replacement_invalid"),
      JSON.stringify(codes),
    );
  });

test("[BEHAVIORAL_RED] seeded replacement permits successor edits while reserving its original alias", async () => {
  const f = await fixture();
  const fresh = await seedIdStudent(f, { number: NUMBER, name: NEW_NAME });
  const old = replacedStudent({
    replacement: { ...replacedStudent().replacement, newStudentId: fresh.student.id },
  });
  await change(f, "archive-index", () => [old]);
  await change(f, "archive/" + old.id, () => ({ entries: [], files: [] }));
  await edit(f, fresh.student.id, { name: "가상 학생 병" });
  await edit(f, fresh.student.id, { number: "20308" });
  assert.deepEqual(checkDirectory((await f.service.directory()).value, await archiveOf(f)), []);
  await assert.rejects(() => registerSameNumber(f), rejected(409, "ALIAS_RETIRED"));
  await edit(f, fresh.student.id, { number: NUMBER });
  await edit(f, fresh.student.id, { graduate: true, reason: "graduated" });
  const d = (await f.service.directory()).value;
  const archive = await archiveOf(f);
  assert.equal(aliasIndex(d, archive).get(PAIR), fresh.student.id);
  assert.deepEqual(checkDirectory(d, archive), []);
});

test("[MISSING_ACTION_RED] current records, PDF and each verified review key require review without mutation", async () => {
  for (const prefix of [
    "student-entry",
    "student-file",
    "review-data/",
    "review-board/",
    "review-map/",
  ]) {
    const f = await fixture();
    const old = await legacy(f);
    if (prefix === "student-entry") await f.write(old, old);
    else if (prefix === "student-file")
      await f.service.attach(
        f.admin.id,
        crypto.randomUUID(),
        old.student.id,
        YEAR,
        "synthetic.pdf",
        new TextEncoder().encode("%PDF-1.7\nSYNTHETIC"),
        "application/pdf",
      );
    else await change(f, prefix + old.student.id, () => ({ synthetic: true }));
    const before = await snapshot(f, old);
    await assert.rejects(
      () => inputFor(f, old).then((input) => run(f, input)),
      rejected(409, "RECORDS_REQUIRE_REVIEW"),
    );
    assert.deepEqual(await snapshot(f, old), before);
  }
});

for (const key of [
  "student/",
  "review-data/",
  "review-board/",
  "review-map/",
  "account/",
  "admin-account",
])
  test(`[MISSING_ACTION_RED] concurrent write is retained and replacement conflicts: ${key}`, async () => {
    const f = await fixture();
    const old = await legacy(f);
    const targetKey =
      key === "admin-account"
        ? "account/" + f.admin.id
        : key + (key === "account/" ? old.account.id : old.student.id);
    if (key === "student/") f.store.rows.delete(targetKey); // genuine revision-0 first document
    const input = await inputFor(f, old);
    const id = crypto.randomUUID();
    const commit = f.store.commit.bind(f.store);
    let injected = false;
    let concurrent;
    f.store.commit = async (request) => {
      if (!injected && request.id === f.admin.id + "_" + id) {
        injected = true;
        if (key === "student/") await f.write(old, old);
        else
          await change(f, targetKey, (value) =>
            key === "account/" || key === "admin-account"
              ? { ...value, credentialVersion: value.credentialVersion + 1 }
              : { synthetic: true },
          );
        concurrent = await f.store.get(targetKey);
      }
      return commit(request);
    };
    await assert.rejects(() => run(f, input, id), rejected(409));
    assert.equal(injected, true, "must reach the replacement commit, not merely reject its input");
    assert.deepEqual(await f.store.get(targetKey), concurrent);
    assert.equal(
      (await f.service.directory()).value.students.some((s) => s.id === old.student.id),
      true,
    );
    assert.equal((await archiveOf(f)).length, 0);
    assert.equal((await f.store.get(receiptKey(f, id))).value, null);
  });

test("[MISSING_ACTION_RED] lost response replays one new identity and keyed receipt rejects changed input", async () => {
  const f = await fixture();
  const old = await legacy(f);
  const input = await inputFor(f, old);
  const id = crypto.randomUUID();
  f.store.lost = true;
  await assert.rejects(() => run(f, input, id), /simulated response loss/);
  const first = await run(f, input, id);
  const after = await snapshot(f, old);
  assert.deepEqual(await run(f, input, id), first);
  await assert.rejects(
    () => run(f, { ...input, name: OLD_NAME }, id),
    rejected(409, "REQUEST_REUSED"),
  );
  await assert.rejects(() => run(f, input), rejected(409));
  assert.deepEqual(await snapshot(f, old), after);
  const d = (await f.service.directory()).value;
  assert.deepEqual(
    d.students.filter((s) => s.year === YEAR && s.number === NUMBER).map((s) => s.id),
    [first.newStudentId],
  );
  const receipt = (await f.store.get(receiptKey(f, id))).value;
  assert.equal(
    receipt.digest,
    await mac(f.secret, "account-request/" + f.admin.id, JSON.stringify({ action: ACTION, input })),
  );
  for (const name of [OLD_NAME, NEW_NAME])
    assert.equal(JSON.stringify(receipt).includes(name), false);
});

test("[MISSING_ACTION_RED] Google atomic failure and lost response preserve one replacement", async () => {
  const h = traceHarness();
  const f = await fixture(h.store);
  const old = await legacy(f);
  const input = await inputFor(f, old);
  const id = crypto.randomUUID();
  const before = await snapshot(f, old);
  h.failBatch();
  await assert.rejects(() => run(f, input, id));
  assert.deepEqual(await snapshot(f, old), before);
  h.loseBatch();
  await assert.rejects(() => run(f, input, id));
  const result = await run(f, input, id);
  const d = (await f.service.directory()).value;
  const archive = await archiveOf(f);
  assert.deepEqual(
    d.students.filter((s) => s.year === YEAR && s.number === NUMBER).map((s) => s.id),
    [result.newStudentId],
  );
  assert.equal(archive.length, 1);
  assert.deepEqual(Array.from(h.context.traceCheckDirectoryLinks(d, archive)), []);
  assert.deepEqual(checkDirectory(d, archive), []);
});

test("[MISSING_ACTION_RED] Google backup and isolated auth recovery retain replacement ownership and old account suspension", async () => {
  const h = traceHarness();
  const f = await fixture(h.store);
  const old = await legacy(f);
  const result = await run(f, await inputFor(f, old));
  const x = { h, svc: f.service, adminAcc: f.admin };
  const recovered = await backupCandidate(x);
  const read = (key) => h.context.traceRead(recovered.candidate, key).value;
  const d = read("directory");
  const archive = read("archive-index");
  assert.equal(d.students.find((s) => s.id === result.newStudentId).accountId, null);
  assert.equal(
    archive.find((s) => s.id === old.student.id).replacement.newStudentId,
    result.newStudentId,
  );
  assert.equal(read("account/" + old.account.id).active, false);
  assert.equal(aliasIndex(d, archive).get(PAIR), result.newStudentId);
  assert.deepEqual(Array.from(h.context.traceCheckDirectoryLinks(d, archive)), []);
  assert.deepEqual(checkDirectory(d, archive), []);
});

test("[MISSING_ACTION_RED] SQLite transaction failure and committed response loss do not split replacement", async (t) => {
  const { db, store } = d1Fixture(t);
  const f = await fixture(store);
  const old = await legacy(f);
  const input = await inputFor(f, old);
  const id = crypto.randomUUID();
  const before = await snapshot(f, old);
  db.failAt = 1;
  await assert.rejects(() => run(f, input, id));
  assert.deepEqual(await snapshot(f, old), before);
  assert.equal((await store.get(receiptKey(f, id))).value, null);
  db.failAt = -1;
  db.loseResponse = true;
  await assert.rejects(() => run(f, input, id));
  const first = await run(f, input, id);
  assert.deepEqual(await run(f, input, id), first);
  const d = (await f.service.directory()).value;
  assert.deepEqual(
    d.students.filter((s) => s.year === YEAR && s.number === NUMBER).map((s) => s.id),
    [first.newStudentId],
  );
  assert.equal((await archiveOf(f)).length, 1);
  assert.equal((await store.get("account/" + old.account.id)).value.active, false);
});
