import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { AdminTransferService } from "../lib/trace/admin-transfer.ts";

test("a personal administrator retires without becoming a personal-email teacher or a second active admin", async () => {
  const f = await fixture(),
    transfers = new AdminTransferService(f.store, f.secret),
    identity = { sub: "personal-administrator", email: "personal-admin@gmail.com" };
  const invitation = await transfers.create(f.admin.id, crypto.randomUUID(), {
    email: identity.email,
    name: "새 관리자",
  });
  const pending = await f.auth.createPending(identity, "teacher"),
    token = await transfers.accept(pending, { key: invitation.issuedKey }),
    admin = await f.auth.session(token);
  await f.service.write(admin.id, crypto.randomUUID(), "transferAdmin", { id: f.admin.id });
  const old = (await f.store.get("account/" + admin.id)).value,
    d = (await f.service.directory()).value;
  assert.equal(old.role, "admin");
  assert.equal(old.active, false);
  assert.equal(old.allStudents, false);
  assert.equal(d.members.filter((m) => m.role === "admin" && m.active).length, 1);
  assert.equal(d.members.find((m) => m.id === f.admin.id).role, "admin");
  await assert.rejects(
    () => f.auth.session(token),
    (e) => e.status === 401,
  );
  await assert.rejects(
    () =>
      f.service.write(f.admin.id, crypto.randomUUID(), "account", { id: admin.id, active: true }),
    /관리자 계정/,
  );
  assert.equal((await f.store.get("account/" + admin.id)).value.active, false);
  await assert.rejects(
    () => f.auth.createPending(identity, "teacher"),
    (e) => e.status === 403,
  );
});
