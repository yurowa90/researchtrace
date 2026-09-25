import test from "node:test";
import assert from "node:assert/strict";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { fixture } from "./trace-fixture.mjs";

function observedAuth(f, { beforeCommit, afterCommit } = {}) {
  const calls = [];
  const store = {
    async get(key) {
      calls.push({ operation: "get", keys: [key] });
      return f.store.get(key);
    },
    async getMany(keys) {
      calls.push({ operation: "getMany", keys });
      return f.store.getMany(keys);
    },
    async commit(request) {
      calls.push({ operation: "commit", request });
      await beforeCommit?.(request);
      await f.store.commit(request);
      await afterCommit?.(request);
    },
  };
  return { auth: new SchoolAuth(store, f.secret), calls };
}
const sessionCount = (store) =>
  [...store.rows.keys()].filter((key) => key.startsWith("session/")).length;
async function replaceRow(store, key, replace) {
  const row = await store.get(key);
  await store.commit({
    id: crypto.randomUUID(),
    changes: [{ key, revision: row.revision, value: replace(row.value) }],
  });
}
async function registeredSession(f, role = "teacher") {
  const member = await f.register("batch-" + role, role),
    identity = {
      sub: "batch-" + role + "-subject",
      email: member.account.email,
      ...(role === "teacher" ? { hd: "goedu.kr" } : {}),
    };
  const pending = await f.auth.createPending(identity, role);
  const fields =
    role === "teacher"
      ? { key: member.key, schoolId: "test-school", schoolKey: f.issued.schoolKey }
      : {
          key: member.key,
          name: member.account.name,
          number: member.student.number,
          birthDate: "2010-01-02",
        };
  return { member, identity, fields, token: await f.auth.finish(pending, fields) };
}

test("batched login uses four storage calls and still consumes pending identity only once", async () => {
  const f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity, "teacher"),
    { auth, calls } = observedAuth(f);
  const token = await auth.finish(pending, { key: f.issued.issuedKey });
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "getMany", "commit", "commit"],
  );
  assert.deepEqual(calls[1].keys, [
    "account/" + f.admin.id,
    "rate/" + f.admin.id,
    "directory",
    "subject/" + (await hash(f.adminIdentity.sub)),
  ]);
  assert.equal((await f.auth.session(token)).id, f.admin.id);
  assert.equal((await f.store.get("pending/" + (await hash(pending)))).value, null);
  await assert.rejects(
    () => auth.finish(pending, { key: f.issued.issuedKey }),
    (error) => error.status === 401,
  );
});

test("invalid or expired pending identities are rejected before a batched account read", async () => {
  const f = await fixture();
  const expired = await f.auth.createPending(f.adminIdentity, "teacher");
  await replaceRow(f.store, "pending/" + (await hash(expired)), (value) => ({
    ...value,
    expires: Date.now() - 1,
  }));
  for (const pending of [randomKey(), expired]) {
    const { auth, calls } = observedAuth(f);
    await assert.rejects(
      () => auth.finish(pending, {}),
      (error) => error.status === 401,
    );
    assert.deepEqual(
      calls.map((c) => c.operation),
      ["get"],
    );
  }
});

test("batched login reserves wrong-key attempts before reading credentials and locks after five failures", async () => {
  const f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity, "teacher"),
    { auth, calls } = observedAuth(f),
    before = sessionCount(f.store);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const fields = {
      get key() {
        assert.equal(f.store.rows.get("rate/" + f.admin.id).value.failures, attempt);
        return "wrong";
      },
    };
    await assert.rejects(
      () => auth.finish(pending, fields),
      (error) => error.status === 403,
    );
  }
  let credentialReads = 0;
  await assert.rejects(
    () =>
      auth.finish(pending, {
        get key() {
          credentialReads++;
          return f.issued.issuedKey;
        },
      }),
    (error) => error.status === 429,
  );
  assert.equal(credentialReads, 0);
  assert.equal(sessionCount(f.store), before);
  assert.equal((await f.store.get("rate/" + f.admin.id)).value.failures, 5);
  assert.equal(calls.filter((c) => c.operation === "commit").length, 5);
});

test("a conflicting attempt reservation never evaluates the supplied credential", async () => {
  const f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity, "teacher"),
    before = sessionCount(f.store);
  let credentialReads = 0,
    raced = false;
  const { auth } = observedAuth(f, {
    beforeCommit: async () => {
      if (raced) return;
      raced = true;
      await replaceRow(f.store, "rate/" + f.admin.id, () => ({
        failures: 1,
        until: Date.now() + 900000,
      }));
    },
  });
  await assert.rejects(
    () =>
      auth.finish(pending, {
        get key() {
          credentialReads++;
          return f.issued.issuedKey;
        },
      }),
    (error) => error.status === 409,
  );
  assert.equal(credentialReads, 0);
  assert.equal(sessionCount(f.store), before);
});

test("batched login keeps final CAS guards when account, directory, pending or subject changes after the read", async () => {
  for (const target of ["account", "directory", "pending", "subject"]) {
    const f = await fixture(),
      pending = await f.auth.createPending(f.adminIdentity, "teacher"),
      before = sessionCount(f.store);
    const key =
      target === "account"
        ? "account/" + f.admin.id
        : target === "pending"
          ? "pending/" + (await hash(pending))
          : target === "subject"
            ? "subject/" + (await hash(f.adminIdentity.sub))
            : "directory";
    let raced = false;
    const { auth } = observedAuth(f, {
      afterCommit: async () => {
        if (raced) return;
        raced = true;
        await replaceRow(f.store, key, (value) =>
          target === "account"
            ? { ...value, credentialVersion: value.credentialVersion + 1 }
            : target === "pending"
              ? null
              : target === "subject"
                ? { accountId: "another-account" }
                : { ...value, maintenance: true },
        );
      },
    });
    await assert.rejects(
      () => auth.finish(pending, { key: f.issued.issuedKey }),
      (error) => error.status === 409,
    );
    assert.equal(sessionCount(f.store), before);
  }
});

test("a subject already linked to another account is rejected after credential validation", async () => {
  const f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity, "teacher"),
    before = sessionCount(f.store);
  await replaceRow(f.store, "subject/" + (await hash(f.adminIdentity.sub)), () => ({
    accountId: "another-account",
  }));
  const { auth, calls } = observedAuth(f);
  await assert.rejects(
    () => auth.finish(pending, { key: f.issued.issuedKey }),
    (error) => error.status === 403,
  );
  assert.equal(calls.filter((c) => c.operation === "commit").length, 1);
  assert.equal(sessionCount(f.store), before);
});

test("teacher first link needs the personal key and uses four calls without reading the retired school password", async () => {
  const f = await fixture(),
    teacher = await f.register("first-link", "teacher");
  const pending = await f.auth.createPending(
    { sub: "first-link-subject", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const { auth, calls } = observedAuth(f);
  await assert.rejects(
    () =>
      auth.finish(pending, {
        key: "wrong",
        schoolId: "test-school",
        schoolKey: f.issued.schoolKey,
      }),
    (error) => error.status === 403,
  );
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "getMany", "commit"],
  );
  calls.length = 0;
  const token = await auth.finish(pending, { key: teacher.key });
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "getMany", "commit", "commit"],
  );
  assert.equal(
    calls.some((c) => c.keys?.includes("security")),
    false,
  );
  assert.equal((await f.auth.session(token)).role, "teacher");
});

test("school session context takes two calls and reads current directory afresh on every request", async () => {
  const f = await fixture(),
    { auth, calls } = observedAuth(f);
  const first = await auth.sessionWithDirectory(f.adminToken);
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "getMany"],
  );
  assert.deepEqual(calls[1].keys, ["account/" + f.admin.id, "directory"]);
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  calls.length = 0;
  const next = await auth.sessionWithDirectory(f.adminToken);
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "getMany"],
  );
  assert.equal(first.directory.value.maintenance, false);
  assert.equal(next.directory.value.maintenance, true);
  assert.ok(next.directory.revision > first.directory.revision);
  next.directory.value.maintenance = false;
  assert.equal((await auth.sessionWithDirectory(f.adminToken)).directory.value.maintenance, true);
});

test("school session rejects malformed, expired and revoked tokens before reading accounts or directory", async () => {
  const f = await fixture(),
    { auth, calls } = observedAuth(f);
  await assert.rejects(
    () => auth.sessionWithDirectory("bad"),
    (error) => error.status === 401,
  );
  assert.equal(calls.length, 0);
  for (const change of [
    (value) => ({ ...value, expires: Date.now() - 1 }),
    (value) => ({ ...value, expires: Date.now() + 60000, revoked: true }),
  ]) {
    await replaceRow(f.store, "session/" + (await hash(f.adminToken)), change);
    calls.length = 0;
    await assert.rejects(
      () => auth.sessionWithDirectory(f.adminToken),
      (error) => error.status === 401,
    );
    assert.deepEqual(
      calls.map((c) => c.operation),
      ["get"],
    );
  }
});

test("school session rejects a reissued or suspended account instead of caching its previous authorization", async () => {
  for (const change of [{ reissue: true }, { active: false }]) {
    const f = await fixture(),
      { member, token } = await registeredSession(f),
      { auth } = observedAuth(f);
    assert.equal((await auth.sessionWithDirectory(token)).actor.id, member.account.id);
    await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
      id: member.account.id,
      ...change,
    });
    await assert.rejects(
      () => auth.sessionWithDirectory(token),
      (error) => error.status === 401,
    );
  }
});

test("school session requires the student to remain active and linked to the current account in the directory", async () => {
  for (const change of [
    (directory) => ({ ...directory, students: [] }),
    (directory) => ({
      ...directory,
      students: directory.students.map((s) => ({ ...s, status: "graduated" })),
    }),
    (directory) => ({
      ...directory,
      students: directory.students.map((s) => ({ ...s, accountId: "other-account" })),
    }),
    () => null,
  ]) {
    const f = await fixture(),
      { token } = await registeredSession(f, "student"),
      { auth } = observedAuth(f);
    assert.equal((await auth.sessionWithDirectory(token)).actor.role, "student");
    await replaceRow(f.store, "directory", change);
    await assert.rejects(
      () => auth.sessionWithDirectory(token),
      (error) => error.status === 401,
    );
  }
});

test("graduation through the service revokes a student school session", async () => {
  const f = await fixture(),
    { member, token } = await registeredSession(f, "student"),
    { auth } = observedAuth(f);
  const directory = (await auth.sessionWithDirectory(token)).directory;
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: member.student.id,
    revision: directory.revision,
    name: member.account.name,
    number: member.student.number,
    grade: 3,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  await assert.rejects(
    () => auth.sessionWithDirectory(token),
    (error) => error.status === 401,
  );
});

test("admin school session preserves nullable directory while generic session avoids unnecessary directory reads", async () => {
  const f = await fixture(),
    { auth, calls } = observedAuth(f);
  await replaceRow(f.store, "directory", () => null);
  const context = await auth.sessionWithDirectory(f.adminToken);
  assert.equal(context.actor.id, f.admin.id);
  assert.equal(context.directory.value, null);
  calls.length = 0;
  assert.equal((await auth.session(f.adminToken)).id, f.admin.id);
  assert.deepEqual(
    calls.map((c) => c.operation),
    ["get", "get"],
  );
  assert.equal(
    calls.some((c) => c.keys?.includes("directory")),
    false,
  );
});
