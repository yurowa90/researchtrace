import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { D1Library } from "../lib/trace/d1-library.ts";
import { D1Backup } from "../lib/trace/d1-backup.ts";
import { hash, randomKey, encrypt } from "../lib/trace/crypto.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { driveFixture } from "./trace-drive-fixture.mjs";
import { libraryFixture } from "./trace-library-fixture.mjs";

async function restore(f, backend, storageId) {
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID();
  const actor = { actorId: f.admin.id, version: f.admin.credentialVersion };
  const backup = (action) => backend.rpc("trace.backup", { ...actor, id, action });
  let state = await backup("start");
  for (let n = 0; state.status !== "complete" && n < 200; n++) state = await backup("step");
  assert.equal(state.status, "complete");
  for (let n = 0; state.rehearsalStatus !== "complete" && n < 250; n++)
    state = await backup("rehearse");
  assert.equal(state.rehearsalStatus, "complete");

  const part = await backend.rpc("trace.recovery", { ...actor, cursor: 2 });
  assert.equal(part.nextCursor, null);
  const key = randomKey();
  const parts = [
    await encrypt(key, {
      format: "TRACE-auth-part-v1",
      storageId,
      authSecret: f.secret,
      cursor: 2,
      ...part,
    }),
  ];
  const recovery = await validateRecovery(parts, key);
  const result = await backend.rpc("trace.restoreAuth", {
    ...actor,
    id,
    digest: await hash(JSON.stringify(parts)),
    directoryDigest: recovery.directoryDigest,
    rows: recovery.rows,
    page: 0,
    final: true,
  });
  assert.deepEqual(result, { restored: true, complete: true, productionChanged: false });
  return id;
}

async function restoreGoogle(f, h) {
  const id = await restore(f, h, h.config.spreadsheetId);
  const job = (await h.store.get("backup/" + id)).value;
  const candidate = h.context.traceCandidate(h.config, job);
  assert.notEqual(candidate.spreadsheetId, h.config.spreadsheetId);
  // Switch only the in-memory Apps Script harness to the rehearsal workbook.
  for (const file of h.files.values())
    if (
      [h.config.recordsFolderId, h.config.resultsFolderId, h.config.referencesFolderId].includes(
        file.parent,
      )
    )
      h.forbidden.add(file.id);
  Object.assign(h.config, candidate);
  return new SchoolService(h.store, f.secret);
}

async function restoreD1(f, drive) {
  const storageId = "synthetic-g14-school";
  const backend = new D1Backup(f.store, () => drive, {
    storageId,
    authSecret: f.secret,
    backupSecret: randomKey(),
  });
  const id = await restore(f, backend, storageId);
  return backend.candidate(id);
}

for (const kind of ["Google", "D1"]) {
  test(`G14 ${kind} isolated restore keeps public feedback visible and withdrawn history private`, async (t) => {
    const h = kind === "Google" ? traceHarness() : d1Fixture(t);
    const f = await fixture(h.store);
    const student = await f.register("g14-student");
    const author = await f.register("g14-author", "teacher");
    const colleague = await f.register("g14-colleague", "teacher");
    await f.group([author, colleague], [student]);
    const sid = student.student.id;
    const published = randomUUID(),
      withdrawn = randomUUID(),
      draft = randomUUID();
    function write(id, revision, feedbackPublication, body) {
      const fields = { feedbackPublication, body };
      if (revision === 0) return f.write(author, student, "feedback", fields, id);
      return f.write(author, student, "feedback", { ...fields, id, revision });
    }
    await write(published, 0, "published", "계속 공개");
    await write(draft, 0, "draft", "비공개 초안");
    await write(withdrawn, 0, "draft", "이전 초안");
    await write(withdrawn, 1, "published", "철회 전 공개");
    const before = await f.service.portfolio(student.account, sid);
    assert.ok(before.entries.some((e) => e.id === withdrawn && e.body === "철회 전 공개"));
    await write(withdrawn, 2, "withdrawn", "철회 후 비공개");

    async function verify(service) {
      const account = async (user) => (await service.actor(user.account.id)).value;
      const owner = await account(author);
      const learner = await account(student);
      const peer = await account(colleague);
      for (const actor of [learner, peer]) {
        const view = await service.view(actor, sid);
        assert.deepEqual(
          view.document.entries.map((e) => [e.id, e.body]),
          [[published, "계속 공개"]],
        );
        await assert.rejects(() => service.history(actor, sid, withdrawn, 2), { status: 404 });
      }
      for (const actor of [learner, owner]) {
        const portfolio = await service.portfolio(actor, sid);
        assert.deepEqual(
          portfolio.entries.map((e) => [e.id, e.body]),
          [[published, "계속 공개"]],
        );
      }
      const entries = (await service.view(owner, sid)).document.entries;
      assert.equal(entries.find((e) => e.id === draft).feedbackPublication, "draft");
      assert.equal(entries.find((e) => e.id === withdrawn).feedbackPublication, "withdrawn");
      assert.equal((await service.history(owner, sid, withdrawn, 2)).body, "철회 전 공개");
    }
    await verify(f.service);
    const restored =
      kind === "Google"
        ? await restoreGoogle(f, h)
        : new SchoolService(await restoreD1(f, driveFixture().drive), f.secret);
    await restored.write(f.admin.id, randomUUID(), "maintenance", { enabled: false });
    await assert.rejects(() => restored.view(student.account, sid), { status: 409 });
    await verify(restored);
  });
}

test("G14 Google library restore keeps withdrawn downloads closed and published files readable", async () => {
  const { h, f, s, t, rpc, upload, scan, input } = await libraryFixture();
  const visible = upload("public.pdf").id;
  const withdrawn = upload("withdrawn.pdf", undefined, "%PDF-withdrawn").id;
  scan();
  for (const id of [visible, withdrawn]) rpc(f.admin, input(id));
  const link = { action: "file", id: withdrawn, number: 1 };
  assert.ok(rpc(s.account, link).base64);
  const { revision } = await h.store.get("library/" + withdrawn);
  rpc(f.admin, { action: "withdraw", id: withdrawn, revision, requestId: randomUUID() });
  async function verify(service) {
    for (const id of [s.account.id, t.account.id]) {
      const actor = (await service.actor(id)).value;
      assert.deepEqual(
        rpc(actor, { action: "list" }).items.map((item) => item.id),
        [visible],
      );
      assert.throws(() => rpc(actor, link), /MISSING_FILE/);
      assert.equal(
        Buffer.from(rpc(actor, { ...link, id: visible }).base64, "base64").toString(),
        "%PDF-reference-one",
      );
    }
    const admin = (await service.actor(f.admin.id)).value;
    assert.equal(Buffer.from(rpc(admin, link).base64, "base64").toString(), "%PDF-withdrawn");
  }
  await verify(f.service);
  const restored = await restoreGoogle(f, h);
  await restored.write(f.admin.id, randomUUID(), "maintenance", { enabled: false });
  await verify(restored);
});

test("G14 D1 library restore keeps withdrawn downloads closed and published files readable", async (t) => {
  const f = await fixture(d1Fixture(t).store);
  const student = await f.register("g14-reader");
  const teacher = await f.register("g14-teacher", "teacher");
  const { drive, add, config, media, files } = driveFixture();
  const visible = "source-file-0001",
    withdrawn = "source-file-0002";
  const publicBytes = media.get(visible).slice();
  const withdrawnBytes = new TextEncoder().encode("%PDF-withdrawn");
  add(withdrawn, config.references, withdrawnBytes);
  const library = new D1Library(f.store, drive);
  const rpc = (target, actor, input) =>
    target.rpc({ ...input, actorId: actor.id, version: actor.credentialVersion });
  const admin = (input) => rpc(library, f.admin, input);
  const scanId = randomUUID();
  let scan = await admin({ action: "scan-start", id: scanId });
  for (let n = 0; scan.status !== "complete" && n < 100; n++)
    scan = await admin({ action: "scan-step", id: scanId });
  assert.equal(scan.status, "complete");
  for (const id of [visible, withdrawn]) {
    const { revision, value } = await f.store.get("library/" + id);
    await admin({
      action: "publish",
      requestId: randomUUID(),
      id,
      revision,
      fingerprint: value.fingerprint,
      title: id,
      university: "가상대학교",
      category: "모집요강",
      admissionYear: 2027,
      sourceUrl: "https://university.example.test/admission",
      checkedAt: "2026-09-19",
      notes: "",
      audience: "school",
    });
  }
  const link = { action: "file", id: withdrawn, number: 1 };
  assert.deepEqual((await rpc(library, student.account, link)).bytes, withdrawnBytes);
  const { revision } = await f.store.get("library/" + withdrawn);
  await admin({ action: "withdraw", id: withdrawn, revision, requestId: randomUUID() });
  async function verify(store, target) {
    const get = async (id, input) => rpc(target, (await store.get("account/" + id)).value, input);
    for (const id of [student.account.id, teacher.account.id]) {
      const list = await get(id, { action: "list" });
      assert.deepEqual(
        list.items.map((item) => item.id),
        [visible],
      );
      await assert.rejects(get(id, link), { status: 404 });
      assert.deepEqual((await get(id, { ...link, id: visible })).bytes, publicBytes);
    }
    assert.deepEqual((await get(f.admin.id, link)).bytes, withdrawnBytes);
  }
  await verify(f.store, library);
  const candidate = await restoreD1(f, drive);
  // Leave only the encrypted backup bytes available to the restored library.
  for (const [id, file] of files) {
    if (file.parents.includes(config.results) || file.parents.includes(config.references))
      media.delete(id);
  }
  await verify(candidate, new D1Library(candidate, candidate.libraryDrive()));
});
