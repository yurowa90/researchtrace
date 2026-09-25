import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { decrypt, hash, mac } from "../lib/trace/crypto.ts";

const denied = (status) => (error) => error?.status === status;
const password = "fixture-teacher-password";
async function linkedTeacher(f, name = "teacher", extra = {}) {
  const teacher = await f.register(name, "teacher", extra);
  const identity = { sub: "subject-" + name, email: teacher.account.email, hd: "goedu.kr" };
  const pending = await f.auth.createPending(identity, "teacher");
  const token = await f.auth.finish(pending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
  return { ...teacher, identity, token };
}

test("administrator custom teacher password replaces only credentials, revokes sessions and signs in with the same Google link", async () => {
  const f = await fixture(),
    teacher = await linkedTeacher(f, "teacher", { allStudents: true }),
    student = await f.register("student");
  await f.group([teacher], [student]);
  const before = await f.store.get("account/" + teacher.account.id),
    directoryBefore = await f.service.directory();
  const bindingBefore = await f.store.get("subject/" + (await hash(teacher.identity.sub)));
  const adminBefore = await f.store.get("account/" + f.admin.id);
  const result = await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: teacher.account.id,
    reissue: true,
    personalPassword: password,
  });
  assert.deepEqual(result, { saved: true });
  const after = await f.store.get(before.key);
  assert.deepEqual(after.value, {
    ...before.value,
    credentialVersion: before.value.credentialVersion + 1,
    credentialHash: await mac(f.secret, "credential/" + teacher.account.id, password),
  });
  assert.deepEqual((await f.service.directory()).value, directoryBefore.value);
  assert.deepEqual(await f.store.get(bindingBefore.key), bindingBefore);
  assert.deepEqual(await f.store.get(adminBefore.key), adminBefore);
  await assert.rejects(f.auth.session(teacher.token), denied(401));
  const pending = await f.auth.createPending(teacher.identity, "teacher");
  await assert.rejects(f.auth.finish(pending, { key: teacher.key }), denied(403));
  const token = await f.auth.finish(pending, { key: password });
  assert.equal((await f.auth.session(token)).role, "teacher");
  assert.equal((await f.auth.session(token)).id, teacher.account.id);
  assert.equal((await f.store.get("rate/" + teacher.account.id)).value, null);
  assert.equal(JSON.stringify([...f.store.rows.values()]).includes(password), false);
  assert.equal(JSON.stringify([...f.store.receipts.values()]).includes(password), false);
});

test("custom password retry survives a lost response without storing or returning plaintext and refuses superseded credentials", async () => {
  const f = await fixture(),
    teacher = await f.register("teacher", "teacher"),
    requestId = crypto.randomUUID();
  const input = { id: teacher.account.id, reissue: true, personalPassword: password };
  f.store.lost = true;
  await assert.rejects(
    f.service.write(f.admin.id, requestId, "account", input),
    /simulated response loss/,
  );
  const account = await f.store.get("account/" + teacher.account.id);
  assert.equal(account.value.credentialVersion, teacher.account.credentialVersion + 1);
  assert.deepEqual(await f.service.write(f.admin.id, requestId, "account", input), { saved: true });
  assert.deepEqual(await f.store.get(account.key), account);
  const receipt = await f.store.get("secure-result/" + f.admin.id + "_" + requestId);
  assert.deepEqual(receipt.value.credential, {
    id: teacher.account.id,
    version: account.value.credentialVersion,
  });
  assert.deepEqual(await decrypt(f.secret, receipt.value.result), { saved: true });
  const requestBody = JSON.stringify({ action: "account", input });
  assert.notEqual(receipt.value.digest, await hash(requestBody));
  assert.equal(
    receipt.value.digest,
    await mac(f.secret, "account-request/" + f.admin.id, requestBody),
  );
  assert.equal(JSON.stringify([...f.store.rows.values()]).includes(password), false);
  assert.equal(JSON.stringify([...f.store.receipts.values()]).includes(password), false);
  await assert.rejects(
    f.service.write(f.admin.id, requestId, "account", {
      ...input,
      personalPassword: "changed-fixture-password",
    }),
    denied(409),
  );
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: teacher.account.id,
    reissue: true,
  });
  await assert.rejects(f.service.write(f.admin.id, requestId, "account", input), denied(409));
});

test("only an administrator may assign a custom password, and only to a teacher account", async () => {
  const f = await fixture(),
    teacher = await f.register("teacher", "teacher"),
    student = await f.register("student");
  const before = JSON.stringify([...f.store.rows]);
  const input = { id: teacher.account.id, reissue: true, personalPassword: password };
  for (const actor of [teacher.account, student.account])
    await assert.rejects(
      f.service.write(actor.id, crypto.randomUUID(), "account", input),
      denied(403),
    );
  await assert.rejects(
    f.service.write("unknown-actor", crypto.randomUUID(), "account", input),
    denied(401),
  );
  for (const target of [student.account, f.admin])
    await assert.rejects(
      f.service.write(f.admin.id, crypto.randomUUID(), "account", { ...input, id: target.id }),
      denied(400),
    );
  assert.equal(JSON.stringify([...f.store.rows]), before);
});

test("custom passwords require reissue, accept 6 to 128 trimmed characters and cannot change other account settings", async () => {
  const f = await fixture(),
    teacher = await f.register("teacher", "teacher");
  const input = { id: teacher.account.id, reissue: true, personalPassword: password };
  const before = JSON.stringify([...f.store.rows]);
  for (const override of [
    { reissue: false },
    { reissue: undefined },
    { personalPassword: "short" },
    { personalPassword: "x".repeat(129) },
    { personalPassword: "      " },
    { active: false },
    { allStudents: true },
    { unlink: true },
    { unlink: false },
  ]) {
    await assert.rejects(
      f.service.write(f.admin.id, crypto.randomUUID(), "account", { ...input, ...override }),
    );
  }
  assert.equal(JSON.stringify([...f.store.rows]), before);
  for (const value of ["six123", "x".repeat(128), "  trimmed-fixture-password  "]) {
    assert.deepEqual(
      await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
        ...input,
        personalPassword: value,
      }),
      { saved: true },
    );
    assert.equal(
      (await f.store.get("account/" + teacher.account.id)).value.credentialHash,
      await mac(f.secret, "credential/" + teacher.account.id, value.trim()),
    );
  }
});

test("custom password reissue preserves a suspended teacher and cannot clear login throttling", async () => {
  const f = await fixture(),
    teacher = await linkedTeacher(f),
    input = { id: teacher.account.id, reissue: true, personalPassword: "test42" };
  const pending = await f.auth.createPending(teacher.identity, "teacher");
  for (let i = 0; i < 5; i++)
    await assert.rejects(f.auth.finish(pending, { key: "wrong" }), denied(403));
  const rate = await f.store.get("rate/" + teacher.account.id);
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", input);
  assert.deepEqual(await f.store.get(rate.key), rate);
  await assert.rejects(f.auth.finish(pending, { key: input.personalPassword }), denied(429));
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: teacher.account.id,
    active: false,
  });
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", input);
  assert.equal((await f.store.get("account/" + teacher.account.id)).value.active, false);
});

test("custom password still requires the registered Google identity", async () => {
  const f = await fixture(),
    teacher = await linkedTeacher(f);
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: teacher.account.id,
    reissue: true,
    personalPassword: "test42",
  });
  const wrongSubject = await f.auth.createPending(
    { ...teacher.identity, sub: "different-subject" },
    "teacher",
  );
  await assert.rejects(f.auth.finish(wrongSubject, { key: "test42" }), denied(403));
  const expired = await f.auth.createPending(teacher.identity, "teacher");
  const row = await f.store.get("pending/" + (await hash(expired)));
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ ...row, value: { ...row.value, expires: Date.now() - 1 } }],
  });
  await assert.rejects(
    f.auth.finish(expired, { key: "test42" }),
    (error) => error.status === 401 && error.code === "LOGIN_GOOGLE_REQUIRED",
  );
});
