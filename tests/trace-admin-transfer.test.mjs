import test from "node:test";
import assert from "node:assert/strict";
import { AdminTransferService } from "../lib/trace/admin-transfer.ts";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { hash, mac, randomKey } from "../lib/trace/crypto.ts";
import { fixture } from "./trace-fixture.mjs";

const input = { email: "next-admin@gmail.com", name: "새 관리자" };
const identity = { email: input.email, sub: "new-admin-google-subject" };
const denied = (status) => (error) => error?.status === status;
async function setup() {
  const f = await fixture();
  return { ...f, transfer: new AdminTransferService(f.store, f.secret) };
}
async function invite(f) {
  return f.transfer.create(f.admin.id, crypto.randomUUID(), input);
}
async function pending(f, who = identity, role = "teacher") {
  return f.auth.createPending(who, role);
}
async function replace(store, key, transform) {
  const row = await store.get(key);
  await store.commit({
    id: crypto.randomUUID(),
    changes: [{ key, revision: row.revision, value: transform(row.value) }],
  });
}
async function activeAdmins(f) {
  return (await f.store.get("directory")).value.members.filter(
    (m) => m.active && m.role === "admin",
  );
}
async function accept(f) {
  const issued = await invite(f),
    p = await pending(f),
    token = await f.transfer.accept(p, { key: issued.issuedKey });
  return { issued, p, token, account: await f.auth.session(token) };
}

test("an invitation grants only a Google pending token for its exact teacher-role identity", async () => {
  const f = await setup();
  await assert.rejects(pending(f), denied(403));
  const issued = await invite(f),
    id = await mac(f.secret, "account-id", input.email);
  assert.equal((await f.store.get("account/" + id)).value, null);
  assert.equal((await f.auth.session(f.adminToken)).role, "admin");
  const status = await f.transfer.status(f.admin.id);
  assert.deepEqual(status, {
    pending: { email: input.email, name: input.name, expiresAt: issued.expiresAt },
  });
  assert.equal(JSON.stringify(status).includes(issued.issuedKey), false);
  assert.equal(issued.expiresAt > Date.now() + 23 * 3600000, true);
  assert.equal(issued.expiresAt <= Date.now() + 24 * 3600000, true);
  const p = await pending(f);
  await assert.rejects(f.auth.session(p), denied(401));
  await assert.rejects(f.auth.finish(p, { key: issued.issuedKey }), denied(403));
  await assert.rejects(pending(f, { ...identity, email: "other@gmail.com" }), denied(403));
  await assert.rejects(pending(f, identity, "student"), denied(403));
  assert.equal((await activeAdmins(f)).length, 1);
});

test("invitation creation uses encrypted durable receipts and exact input retry after response loss", async () => {
  const f = await setup(),
    request = crypto.randomUUID();
  f.store.lost = true;
  await assert.rejects(f.transfer.create(f.admin.id, request, input), /simulated response loss/);
  const result = await f.transfer.create(f.admin.id, request, input);
  assert.deepEqual(await f.transfer.create(f.admin.id, request, input), result);
  assert.equal(JSON.stringify([...f.store.rows.values()]).includes(result.issuedKey), false);
  await assert.rejects(
    f.transfer.create(f.admin.id, request, { ...input, name: "변경" }),
    denied(409),
  );
  await assert.rejects(f.transfer.cancel(f.admin.id, request), denied(409));
  const replacement = await invite(f);
  assert.notEqual(replacement.issuedKey, result.issuedKey);
  await assert.rejects(f.transfer.create(f.admin.id, request, input), denied(409));
});

test("cancel is durable, invalidates prior pending acceptance, and retry cannot cancel a newer invitation", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f),
    request = crypto.randomUUID();
  f.store.lost = true;
  await assert.rejects(f.transfer.cancel(f.admin.id, request), /simulated response loss/);
  assert.deepEqual(await f.transfer.cancel(f.admin.id, request), { cancelled: true });
  assert.deepEqual(await f.transfer.status(f.admin.id), { pending: null });
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(403));
  const replacement = await invite(f);
  await f.transfer.cancel(f.admin.id, request);
  assert.equal((await f.transfer.status(f.admin.id)).pending.expiresAt, replacement.expiresAt);
  assert.equal((await f.auth.session(f.adminToken)).role, "admin");
});

test("only the sole active administrator can manage invitations", async () => {
  const f = await setup(),
    teacher = await f.register("ordinary-teacher", "teacher");
  for (const actorId of [teacher.account.id, "missing-user"]) {
    for (const run of [
      () => f.transfer.status(actorId),
      () => f.transfer.create(actorId, crypto.randomUUID(), input),
      () => f.transfer.cancel(actorId, crypto.randomUUID()),
    ])
      await assert.rejects(run, (error) => [401, 403].includes(error.status));
  }
  await replace(f.store, "directory", (d) => ({
    ...d,
    members: [...d.members, { ...d.members[0], id: "other-administrator" }],
  }));
  await assert.rejects(invite(f), denied(409));
  assert.equal((await f.store.get("secure-result/admin-transfer")).value, null);
});

test("registered, disabled, tombstoned and student-linked targets cannot be invited", async () => {
  const f = await setup(),
    teacher = await f.register("registered", "teacher"),
    student = await f.register("student");
  await replace(f.store, "account/" + teacher.account.id, (a) => ({ ...a, active: false }));
  for (const email of [f.admin.email, teacher.account.email, student.account.email])
    await assert.rejects(
      f.transfer.create(f.admin.id, crypto.randomUUID(), { ...input, email }),
      denied(409),
    );
  const id = await mac(f.secret, "account-id", input.email);
  await replace(f.store, "account/" + id, () => null);
  await assert.rejects(invite(f), denied(409));
  const g = await setup(),
    linkedId = await mac(g.secret, "account-id", input.email);
  await replace(g.store, "directory", (d) => ({
    ...d,
    students: [{ id: "orphan-student", accountId: linkedId }],
  }));
  await assert.rejects(invite(g), denied(409));
});

test("maintenance blocks creating, cancelling and accepting while preserving current access", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f);
  await replace(f.store, "directory", (d) => ({ ...d, maintenance: true }));
  for (const run of [
    () => invite(f),
    () => f.transfer.cancel(f.admin.id, crypto.randomUUID()),
    () => f.transfer.accept(p, { key: issued.issuedKey }),
  ])
    await assert.rejects(run, denied(409));
  assert.equal((await f.auth.session(f.adminToken)).role, "admin");
  assert.equal((await f.store.get("pending/" + (await hash(p)))).value !== null, true);
});

test("expired invitations are hidden, reject pending creation and cannot be accepted", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f);
  await replace(f.store, "secure-result/admin-transfer", (v) => ({
    ...v,
    expiresAt: Date.now() - 1,
  }));
  assert.deepEqual(await f.transfer.status(f.admin.id), { pending: null });
  await assert.rejects(pending(f), denied(403));
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(403));
});

test("accept requires live teacher pending identity and rejects Google subject collisions", async () => {
  for (const variant of ["missing", "expired", "student", "wrong-email", "subject-collision"]) {
    const f = await setup(),
      issued = await invite(f),
      p = await pending(f);
    if (variant === "missing") await replace(f.store, "pending/" + (await hash(p)), () => null);
    if (variant === "expired")
      await replace(f.store, "pending/" + (await hash(p)), (v) => ({
        ...v,
        expires: Date.now() - 1,
      }));
    if (variant === "student")
      await replace(f.store, "pending/" + (await hash(p)), (v) => ({ ...v, role: "student" }));
    if (variant === "wrong-email")
      await replace(f.store, "pending/" + (await hash(p)), (v) => ({
        ...v,
        identity: { ...v.identity, email: "other@gmail.com" },
      }));
    if (variant === "subject-collision")
      await replace(f.store, "subject/" + (await hash(identity.sub)), () => ({
        accountId: f.admin.id,
      }));
    await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(403), variant);
    assert.equal((await f.auth.session(f.adminToken)).role, "admin");
  }
});

test("key attempts are durably reserved and limited across new OAuth and replacement invitations", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f),
    id = await mac(f.secret, "account-id", identity.email),
    rateKey = "rate/admin-transfer_" + id;
  for (let count = 1; count <= 5; count++) {
    await assert.rejects(f.transfer.accept(p, { key: "incorrect-key" }), denied(403));
    assert.equal((await f.store.get(rateKey)).value.failures, count);
  }
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(429));
  const replacement = await invite(f),
    fresh = await pending(f);
  await assert.rejects(f.transfer.accept(fresh, { key: replacement.issuedKey }), denied(429));
  await replace(f.store, rateKey, (r) => ({ ...r, until: Date.now() - 1 }));
  const token = await f.transfer.accept(fresh, { key: replacement.issuedKey });
  assert.equal((await f.auth.session(token)).role, "admin");
  assert.equal((await f.store.get(rateKey)).value, null);
});

test("response loss during attempt reservation never consumes invitation or changes administrators", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f);
  f.store.lost = true;
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), /simulated response loss/);
  assert.equal((await activeAdmins(f))[0].id, f.admin.id);
  assert.equal((await f.store.get("secure-result/admin-transfer")).value !== null, true);
  const token = await f.transfer.accept(p, { key: issued.issuedKey });
  assert.equal((await f.auth.session(token)).email, input.email);
});

test("successful acceptance atomically switches the sole administrator and preserves ordinary teacher policy", async () => {
  const f = await setup(),
    { issued, p, token, account } = await accept(f);
  assert.equal(account.email, input.email);
  assert.equal(account.subject, identity.sub);
  assert.equal(account.role, "admin");
  assert.equal(account.allStudents, false);
  assert.equal(
    account.credentialHash,
    await mac(f.secret, "credential/" + account.id, issued.issuedKey),
  );
  assert.deepEqual(
    (await activeAdmins(f)).map((a) => a.id),
    [account.id],
  );
  assert.equal((await f.store.get("secure-result/admin-transfer")).value, null);
  assert.equal((await f.store.get("pending/" + (await hash(p)))).value, null);
  const old = (await f.store.get("account/" + f.admin.id)).value;
  assert.equal(old.role, "teacher");
  assert.equal(old.active, true);
  assert.equal(old.allStudents, false);
  assert.equal(old.credentialVersion, f.admin.credentialVersion + 1);
  await assert.rejects(f.auth.session(f.adminToken), denied(401));
  const prior = await f.auth.createPending(f.adminIdentity, "teacher");
  assert.equal(
    (await f.auth.session(await f.auth.finish(prior, { key: f.issued.issuedKey }))).role,
    "teacher",
  );
  const missingHd = await f.auth.createPending({ ...f.adminIdentity, hd: undefined }, "teacher");
  await assert.rejects(f.auth.finish(missingHd, { key: f.issued.issuedKey }), denied(403));
  const again = await pending(f),
    newToken = await f.auth.finish(again, { key: issued.issuedKey });
  assert.equal((await f.auth.session(newToken)).id, account.id);
  assert.equal((await f.auth.session(token)).id, account.id);
});

test("lost final response is recoverable through fresh Google login and the invitation-issued key", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f),
    commit = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    if (request.changes.some((c) => c.key === "secure-result/admin-transfer" && c.value === null))
      f.store.lost = true;
    return commit(request);
  };
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), /simulated response loss/);
  f.store.commit = commit;
  assert.equal((await activeAdmins(f))[0].email, input.email);
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(403));
  const token = await f.auth.finish(await pending(f), { key: issued.issuedKey });
  assert.equal((await f.auth.session(token)).email, input.email);
});

test("a bound Gmail administrator can recover credentials; different subject and ordinary teachers cannot", async () => {
  const f = await setup(),
    { account, token } = await accept(f),
    recovery = randomKey();
  const wrong = await pending(f, { ...identity, sub: "another-google-subject" });
  await assert.rejects(f.auth.recoverAdmin(wrong, recovery, recovery), denied(403));
  const p = await pending(f),
    result = await f.auth.recoverAdmin(p, recovery, recovery);
  await assert.rejects(f.auth.session(token), denied(401));
  const session = await f.auth.finish(p, { key: result.issuedKey });
  assert.equal((await f.auth.session(session)).id, account.id);
  const teacherPending = await f.auth.createPending(f.adminIdentity, "teacher");
  await assert.rejects(f.auth.recoverAdmin(teacherPending, recovery, recovery), denied(403));
});

test("a subsequent handover retires a personal administrator without creating a Gmail teacher", async () => {
  const f = await setup(),
    first = await accept(f),
    next = { email: "final-admin@gmail.com", name: "후임 관리자" },
    who = { email: next.email, sub: "final-admin-subject" };
  const issued = await f.transfer.create(first.account.id, crypto.randomUUID(), next);
  const token = await f.transfer.accept(await pending(f, who), { key: issued.issuedKey });
  const former = (await f.store.get("account/" + first.account.id)).value;
  assert.equal(former.role, "admin");
  assert.equal(former.active, false);
  assert.equal(former.allStudents, false);
  assert.equal(former.credentialVersion, first.account.credentialVersion + 1);
  await assert.rejects(f.auth.session(first.token), denied(401));
  await assert.rejects(pending(f), denied(403));
  assert.deepEqual(
    (await activeAdmins(f)).map((a) => a.email),
    [next.email],
  );
  assert.equal((await f.auth.session(token)).email, next.email);
});

test("administrator exception never permits a personal-domain ordinary teacher", async () => {
  const f = await setup(),
    { account, issued } = await accept(f);
  await replace(f.store, "account/" + account.id, (a) => ({ ...a, role: "teacher" }));
  await assert.rejects(f.auth.finish(await pending(f), { key: issued.issuedKey }), denied(403));
  const recovery = randomKey();
  await assert.rejects(f.auth.recoverAdmin(await pending(f), recovery, recovery), denied(403));
});

test("changed source credentials invalidate invitations before any transfer", async () => {
  const f = await setup(),
    issued = await invite(f),
    p = await pending(f);
  await replace(f.store, "account/" + f.admin.id, (a) => ({
    ...a,
    credentialVersion: a.credentialVersion + 1,
  }));
  assert.deepEqual(await f.transfer.status(f.admin.id), { pending: null });
  await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(403));
  assert.equal((await activeAdmins(f))[0].id, f.admin.id);
});

for (const raced of ["pending", "invitation", "rate", "source", "directory", "target", "subject"])
  test(
    "final acceptance CAS rejects a concurrent " + raced + " change without partial handover",
    async () => {
      const f = await setup(),
        issued = await invite(f),
        p = await pending(f),
        targetId = await mac(f.secret, "account-id", identity.email);
      const keys = {
        pending: "pending/" + (await hash(p)),
        invitation: "secure-result/admin-transfer",
        rate: "rate/admin-transfer_" + targetId,
        source: "account/" + f.admin.id,
        directory: "directory",
        target: "account/" + targetId,
        subject: "subject/" + (await hash(identity.sub)),
      };
      const commit = f.store.commit.bind(f.store);
      let triggered = false;
      f.store.commit = async (request) => {
        if (
          !triggered &&
          request.changes.some((c) => c.key === "secure-result/admin-transfer" && c.value === null)
        ) {
          triggered = true;
          const row = await f.store.get(keys[raced]);
          await commit({
            id: crypto.randomUUID(),
            changes: [{ key: row.key, revision: row.revision, value: row.value }],
          });
        }
        return commit(request);
      };
      await assert.rejects(f.transfer.accept(p, { key: issued.issuedKey }), denied(409));
      assert.equal(triggered, true);
      assert.equal((await f.auth.session(f.adminToken)).role, "admin");
      assert.equal((await f.store.get("account/" + targetId)).value, null);
      assert.equal((await f.store.get("secure-result/admin-transfer")).value !== null, true);
    },
  );

test("concurrent correct acceptances have at most one winner and a single active administrator", async () => {
  const f = await setup(),
    issued = await invite(f),
    first = await pending(f),
    second = await pending(f);
  const results = await Promise.allSettled([
    f.transfer.accept(first, { key: issued.issuedKey }),
    f.transfer.accept(second, { key: issued.issuedKey }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await activeAdmins(f)).length, 1);
  assert.equal((await activeAdmins(f))[0].email, input.email);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 409);
});

test("create and cancel CAS guard the administrator and directory against concurrent changes", async () => {
  for (const action of ["create", "cancel"])
    for (const raced of ["account", "directory"]) {
      const f = await setup();
      if (action === "cancel") await invite(f);
      const commit = f.store.commit.bind(f.store);
      let triggered = false;
      f.store.commit = async (request) => {
        if (
          !triggered &&
          request.changes.some(
            (c) => c.key === "secure-result/admin-transfer" && Object.hasOwn(c, "value"),
          )
        ) {
          triggered = true;
          const key = raced === "account" ? "account/" + f.admin.id : "directory",
            row = await f.store.get(key);
          await commit({
            id: crypto.randomUUID(),
            changes: [{ key, revision: row.revision, value: row.value }],
          });
        }
        return commit(request);
      };
      await assert.rejects(
        action === "create" ? invite(f) : f.transfer.cancel(f.admin.id, crypto.randomUUID()),
        denied(409),
      );
      assert.equal(triggered, true);
      assert.equal(
        Boolean((await f.store.get("secure-result/admin-transfer")).value),
        action === "cancel",
      );
    }
});

test("fresh auth instances apply persisted administrator role and Google subject policy on every request", async () => {
  const f = await setup(),
    { account, issued } = await accept(f),
    auth = new SchoolAuth(f.store, f.secret);
  const wrong = await auth.createPending({ ...identity, sub: "different-subject" }, "teacher");
  await assert.rejects(auth.finish(wrong, { key: issued.issuedKey }), denied(403));
  await replace(f.store, "account/" + account.id, (a) => ({
    ...a,
    email: "different-email@gmail.com",
  }));
  await assert.rejects(auth.finish(await pending(f), { key: issued.issuedKey }), denied(403));
});
