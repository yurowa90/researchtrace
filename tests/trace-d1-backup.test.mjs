import test from "node:test";
import assert from "node:assert/strict";
import { D1Backup, restoreFromManifest } from "../lib/trace/d1-backup.ts";
import { D1Library } from "../lib/trace/d1-library.ts";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { encrypt, hash, randomKey } from "../lib/trace/crypto.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";
import { TraceError } from "../lib/trace/model.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";
import { readFileSync } from "node:fs";
import {
  ALIAS_REUSE_CASE,
  LINK_VIOLATION_CASES,
  enrollment,
  injectDirectoryCase,
  seedIdStudent,
} from "./trace-id-student-fixture.mjs";

class SyntheticDrive {
  objects = new Map();
  logical = new Map();
  calls = [];
  uploads = 0;
  loseUpload = false;
  denyOriginals = false;
  beforeUpload = null;
  async source(id, bytes, scope, mimeType = "application/pdf") {
    this.objects.set(id, {
      id,
      bytes: bytes.slice(),
      scope,
      sha256: await hash(bytes),
      metadata: {
        id,
        name: "synthetic.pdf",
        mimeType,
        bytes: bytes.length,
        version: "1",
        modifiedAt: "2026-01-01T00:00:00Z",
        parentId: "synthetic-parent",
      },
    });
    return id;
  }
  async findByLogicalId(logicalId, scope) {
    this.calls.push({ action: "find", scope });
    const object = this.objects.get(this.logical.get(logicalId));
    if (!object) return null;
    assert.equal(object.scope, scope);
    return { ...object.metadata };
  }
  async readFile(id, options = {}) {
    this.calls.push({ action: "read", scope: options.scope });
    if (this.denyOriginals && options.scope !== "backups")
      throw new Error("Original Drive must never be read during restore");
    const object = this.objects.get(id);
    if (!object || object.scope !== options.scope)
      throw new TraceError("synthetic missing object", 404);
    const sha256 = await hash(object.bytes);
    if (options.sha256 && sha256 !== options.sha256)
      throw new TraceError("synthetic corrupt object", 503);
    return { bytes: object.bytes.slice(), sha256, metadata: { ...object.metadata } };
  }
  async uploadImmutable(logicalId, bytes, type, scope) {
    this.calls.push({ action: "upload", scope });
    this.uploads++;
    if (this.beforeUpload) {
      const before = this.beforeUpload;
      this.beforeUpload = null;
      await before();
    }
    const existing = this.logical.get(logicalId),
      sha256 = await hash(bytes);
    if (existing) {
      const object = this.objects.get(existing);
      assert.equal(object.sha256, sha256);
      return { id: existing, sha256, bytes: bytes.length };
    }
    const id = "synthetic_drive_" + String(this.objects.size).padStart(6, "0");
    await this.source(id, bytes, scope, type);
    this.logical.set(logicalId, id);
    if (this.loseUpload) {
      this.loseUpload = false;
      throw new TraceError("synthetic unknown write", 503);
    }
    return { id, sha256, bytes: bytes.length };
  }
}

async function setup(t, { pdfBytes = 0, library = false } = {}) {
  const { db, store, blobs } = d1Fixture(t),
    f = await fixture(store),
    drive = new SyntheticDrive();
  const student = await f.register("backup-student"),
    teacher = await f.register("backup-teacher", "teacher");
  await f.group([teacher], [student]);
  const entryId = crypto.randomUUID();
  await f.write(
    teacher,
    student,
    "feedback",
    { body: "synthetic feedback body never plaintext on Drive", feedbackPublication: "withdrawn" },
    entryId,
  );
  let pdf, pdfId;
  if (pdfBytes) {
    pdf = new Uint8Array(pdfBytes);
    pdf.set(new TextEncoder().encode("%PDF-1.7\nSYNTHETIC_BACKUP_PDF_ONLY"));
    pdf[pdf.length - 1] = 231;
    pdfId = crypto.randomUUID();
    await f.service.attach(
      f.admin.id,
      pdfId,
      student.student.id,
      2026,
      "synthetic.pdf",
      pdf,
      "application/pdf",
    );
    const physical = await drive.source("original_student_pdf", pdf, "records");
    await store.commit({
      id: crypto.randomUUID(),
      changes: [
        {
          key: "blob/" + pdfId,
          revision: 0,
          value: {
            id: physical,
            sha256: await hash(pdf),
            bytes: pdf.length,
            type: "application/pdf",
          },
        },
      ],
    });
  }
  let libraryBytes;
  if (library) {
    libraryBytes = new TextEncoder().encode("%PDF-1.7\nSYNTHETIC_LIBRARY_COPY");
    const physical = await drive.source("original_library_pdf", libraryBytes, "results"),
      sha256 = await hash(libraryBytes);
    await store.commit({
      id: crypto.randomUUID(),
      changes: [
        {
          key: "library/material_fixture",
          revision: 0,
          value: { id: "material_fixture", latest: 1, published: true, audience: "school" },
        },
        {
          key: "library-version/material_fixture/1",
          revision: 0,
          value: {
            id: "material_fixture",
            number: 1,
            title: "Synthetic library only",
            audience: "school",
            file: { blobId: "library_blob_fixture", sha256, bytes: libraryBytes.length },
          },
        },
        {
          key: "library-blob/library_blob_fixture",
          revision: 0,
          value: { driveId: physical, scope: "results", sha256, size: libraryBytes.length },
        },
      ],
    });
  }
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  const options = {
      storageId: "synthetic-school-storage-0001",
      authSecret: f.secret,
      backupSecret: randomKey(),
    },
    backup = new D1Backup(store, () => drive, options),
    jobId = crypto.randomUUID();
  const actor = { actorId: f.admin.id, version: f.admin.credentialVersion },
    call = (action, extra = {}) =>
      backup.rpc("trace.backup", { ...actor, id: jobId, action, ...extra });
  async function complete() {
    let status = await call("start");
    for (let i = 0; status.status !== "complete" && i < 200; i++) status = await call("step");
    assert.equal(status.status, "complete");
    return status;
  }
  async function rehearse() {
    let status = await call("rehearse");
    for (let i = 0; status.rehearsalStatus !== "complete" && i < 200; i++)
      status = await call("rehearse");
    assert.equal(status.rehearsalStatus, "complete");
    return backup.candidate(jobId);
  }
  async function authParts() {
    const key = randomKey(),
      parts = [];
    let cursor = 2,
      directoryRevision;
    while (cursor !== null) {
      const data = await backup.rpc("trace.recovery", { ...actor, cursor, directoryRevision });
      parts.push(
        await encrypt(key, {
          format: "TRACE-auth-part-v1",
          storageId: options.storageId,
          authSecret: f.secret,
          cursor,
          ...data,
        }),
      );
      cursor = data.nextCursor;
      directoryRevision = data.directoryRevision;
    }
    return { key, parts, recovery: await validateRecovery(parts, key) };
  }
  return {
    ...f,
    db,
    store,
    blobs,
    drive,
    options,
    backup,
    jobId,
    actor,
    call,
    complete,
    rehearse,
    authParts,
    student,
    teacher,
    pdf,
    pdfId,
    libraryBytes,
    entryId,
  };
}

test("D1 backup encrypts metadata and a 15MB PDF, restoring only from encrypted backup objects", async (t) => {
  const f = await setup(t, { pdfBytes: 15_000_000, library: true }),
    originalDirectory = (await f.store.get("directory")).value;
  const complete = await f.complete();
  assert.equal(complete.format, "TRACE-school-backup-v2");
  assert.equal(complete.filesCopied, 2);
  const backupObjects = [...f.drive.objects.values()].filter((o) => o.scope === "backups");
  assert.ok(backupObjects.length >= 4);
  for (const object of backupObjects) {
    assert.ok(object.bytes.length < 20 * 1024 * 1024);
    assert.equal(object.metadata.mimeType, "application/octet-stream");
    for (const privateValue of [
      "SYNTHETIC_BACKUP_PDF_ONLY",
      "synthetic feedback body",
      f.options.authSecret,
      f.options.backupSecret,
      f.student.account.email,
    ])
      assert.equal(Buffer.from(object.bytes).includes(Buffer.from(privateValue)), false);
  }
  f.drive.denyOriginals = true;
  f.drive.calls = [];
  const candidate = await f.rehearse();
  assert.deepEqual((await candidate.get("directory")).value, originalDirectory);
  assert.equal(await hash(await candidate.getBlob(f.pdfId)), await hash(f.pdf));
  assert.equal(
    await hash(await candidate.getLibraryBlob("library_blob_fixture")),
    await hash(f.libraryBytes),
  );
  assert.equal(
    (await candidate.get("entry/" + f.student.student.id + "/" + f.entryId)).value.body,
    "synthetic feedback body never plaintext on Drive",
  );
  const restoredFeedback = (await candidate.get("entry/" + f.student.student.id + "/" + f.entryId))
    .value;
  assert.equal(restoredFeedback.feedbackPublication, "withdrawn");
  assert.equal(restoredFeedback.feedbackPolicyVersion, 2);
  assert.ok(f.drive.calls.every((c) => c.scope === "backups"));
  assert.equal((await candidate.scan({ prefix: "account/" })).rows.length, 0);
  assert.equal((await candidate.scan({ prefix: "session/" })).rows.length, 0);
  assert.equal((await f.store.get("directory")).value.maintenance, true);
  assert.equal((await f.store.get("directory")).value.backupId, undefined);
});

test("D1 encrypted upload response loss reuses prepared IV and the existing ciphertext without originals", async (t) => {
  const f = await setup(t, { pdfBytes: 500 });
  await f.call("start");
  let row;
  for (let i = 0; i < 100; i++) {
    row = await f.store.get("backup/" + f.jobId);
    if (row.value.pending?.kind === "blob") break;
    await f.call("step");
  }
  assert.equal(row.value.pending.kind, "blob");
  const iv = row.value.pending.iv,
    before = f.drive.uploads;
  f.drive.loseUpload = true;
  await assert.rejects(
    () => f.call("step"),
    (e) => e.status === 503,
  );
  assert.equal(f.drive.uploads, before + 1);
  assert.equal((await f.store.get(row.key)).value.pending.iv, iv);
  f.drive.denyOriginals = true;
  await f.call("step");
  assert.ok(
    (await f.store.get(row.key)).value.pending.existingId,
    "existing object is pinned in a separate step",
  );
  await f.call("step");
  assert.equal((await f.store.get(row.key)).value.pending, undefined);
  assert.equal(f.drive.uploads, before + 1);
});

test("D1 backup storage response loss does not duplicate an encrypted part", async (t) => {
  const f = await setup(t);
  await f.call("start");
  await f.call("step");
  const before = f.drive.uploads;
  f.db.loseResponse = true;
  await assert.rejects(
    () => f.call("step"),
    (e) => e.status === 503,
  );
  const job = (await f.store.get("backup/" + f.jobId)).value;
  assert.equal(job.partCount, 1);
  assert.equal(job.pending, undefined);
  await f.call("step");
  assert.equal(f.drive.uploads, before + 1);
});

test("D1 restore imports authentication separately, increments credentials and rejects prior sessions", async (t) => {
  const f = await setup(t),
    auth = await f.authParts();
  await f.complete();
  const candidate = await f.rehearse();
  const result = await f.backup.rpc("trace.restoreAuth", {
    ...f.actor,
    id: f.jobId,
    digest: await hash(JSON.stringify(auth.parts)),
    directoryDigest: auth.recovery.directoryDigest,
    page: 0,
    rows: auth.recovery.rows,
    final: true,
  });
  assert.deepEqual(result, { restored: true, complete: true, productionChanged: false });
  const restoredAuth = new SchoolAuth(candidate, f.secret);
  assert.equal(
    (await candidate.get("account/" + f.admin.id)).value.credentialVersion,
    f.admin.credentialVersion + 1,
  );
  await assert.rejects(
    () => restoredAuth.session(f.adminToken),
    (e) => e.status === 401,
  );
  const pending = await restoredAuth.createPending(f.adminIdentity, "teacher"),
    token = await restoredAuth.finish(pending, { key: f.issued.issuedKey });
  assert.equal((await restoredAuth.session(token)).role, "admin");
  assert.equal((await f.auth.session(f.adminToken)).credentialVersion, f.admin.credentialVersion);
  const view = await new SchoolService(candidate, f.secret).view(await restoredAuth.session(token));
  assert.equal(view.students.length, 1);
  assert.equal(view.maintenance, true);
});

test("offline restore works in an empty separate D1 after source D1 and originals are unavailable", async (t) => {
  const f = await setup(t, { pdfBytes: 1200 }),
    auth = await f.authParts(),
    done = await f.complete(),
    { store: target } = d1Fixture(t);
  f.drive.denyOriginals = true;
  f.db.sql.exec("DELETE FROM trace_school_documents; DELETE FROM trace_school_requests;");
  for (const name of ["get", "getMany", "commit", "scan"])
    f.store[name] = async () => {
      throw new Error("source D1 is unavailable");
    };
  const restored = await restoreFromManifest(target, f.drive, f.options, done.manifest);
  assert.equal(restored.productionChanged, false);
  assert.equal(restored.files, 1);
  assert.equal(await hash(await restored.store.getBlob(f.pdfId)), await hash(f.pdf));
  const repeated = await restoreFromManifest(target, f.drive, f.options, done.manifest);
  assert.equal(repeated.rows, restored.rows);
  const changes = auth.recovery.rows.map((r) => ({ key: r.key, revision: 0, value: r.value }));
  for (const row of auth.recovery.rows)
    if (row.key.startsWith("account/") && row.value.subject)
      changes.push({
        key: "subject/" + (await hash(row.value.subject)),
        revision: 0,
        value: { accountId: row.value.id },
      });
  await restored.store.commit({ id: crypto.randomUUID(), changes });
  const restoredAuth = new SchoolAuth(restored.store, auth.recovery.authSecret),
    pending = await restoredAuth.createPending(f.adminIdentity, "teacher");
  const token = await restoredAuth.finish(pending, { key: f.issued.issuedKey });
  assert.equal((await restoredAuth.session(token)).role, "admin");
});

test("restored library uses normal student authorization and backup-only bytes through a read-only adapter", async (t) => {
  const f = await setup(t, { library: true }),
    auth = await f.authParts();
  await f.complete();
  const candidate = await f.rehearse();
  await f.backup.rpc("trace.restoreAuth", {
    ...f.actor,
    id: f.jobId,
    digest: await hash(JSON.stringify(auth.parts)),
    directoryDigest: auth.recovery.directoryDigest,
    page: 0,
    rows: auth.recovery.rows,
    final: true,
  });
  f.drive.denyOriginals = true;
  f.drive.calls = [];
  const adapter = candidate.libraryDrive(),
    library = new D1Library(candidate, adapter),
    student = { actorId: f.student.account.id, version: f.student.account.credentialVersion + 1 };
  const input = { ...student, action: "file", id: "material_fixture", number: 1 };
  const file = await library.rpc(input);
  assert.equal(await hash(file.bytes), await hash(f.libraryBytes));
  assert.ok(f.drive.calls.every((call) => call.scope === "backups"));
  await assert.rejects(
    () => adapter.copyVerified("original_library_pdf", "new_copy"),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => adapter.listReferenceFiles(),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => adapter.readFile("original_library_pdf"),
    (e) => e.status === 503,
  );
  const current = await candidate.get("library/material_fixture");
  await candidate.commit({
    id: crypto.randomUUID(),
    changes: [
      {
        key: current.key,
        revision: current.revision,
        value: { ...current.value, audience: "teachers" },
      },
    ],
  });
  const calls = f.drive.calls.length;
  await assert.rejects(
    () => library.rpc(input),
    (e) => e.status === 404,
  );
  assert.equal(f.drive.calls.length, calls);
  const teacher = await library.rpc({
    ...input,
    actorId: f.teacher.account.id,
    version: f.teacher.account.credentialVersion + 1,
  });
  assert.equal(await hash(teacher.bytes), await hash(f.libraryBytes));
  const row = await candidate.get("account/" + f.teacher.account.id);
  await candidate.commit({
    id: crypto.randomUUID(),
    changes: [{ key: row.key, revision: row.revision, value: { ...row.value, active: false } }],
  });
  await assert.rejects(
    () =>
      library.rpc({
        ...input,
        actorId: f.teacher.account.id,
        version: f.teacher.account.credentialVersion + 1,
      }),
    (e) => e.status === 403,
  );
  assert.equal((await f.store.get("library/material_fixture")).value.audience, "school");
});

test("20MiB three-chunk PDF restore reads each encrypted chunk only once on final verification", async (t) => {
  const f = await setup(t, { pdfBytes: 20 * 1024 * 1024 });
  await f.complete();
  f.drive.denyOriginals = true;
  await f.call("rehearse");
  let maximumReads = 0,
    status;
  for (let i = 0; i < 100; i++) {
    f.drive.calls = [];
    status = await f.call("rehearse");
    maximumReads = Math.max(
      maximumReads,
      f.drive.calls.filter((call) => call.action === "read").length,
    );
    if (status.rehearsalStatus === "complete") break;
  }
  assert.equal(status.rehearsalStatus, "complete");
  assert.equal(maximumReads, 3);
  assert.equal(await hash(await f.backup.candidate(f.jobId).getBlob(f.pdfId)), await hash(f.pdf));
});

test("authentication restore is atomic when the real SQL batch fails after candidate writes", async (t) => {
  const f = await setup(t),
    auth = await f.authParts();
  await f.complete();
  await f.rehearse();
  f.db.sql.exec(
    "CREATE TRIGGER reject_restored_accounts BEFORE INSERT ON trace_school_documents WHEN NEW.key GLOB 'restore/*/account/*' BEGIN SELECT RAISE(ABORT, 'synthetic authentication insert failure'); END;",
  );
  await assert.rejects(
    async () =>
      f.backup.rpc("trace.restoreAuth", {
        ...f.actor,
        id: f.jobId,
        digest: await hash(JSON.stringify(auth.parts)),
        directoryDigest: auth.recovery.directoryDigest,
        page: 0,
        rows: auth.recovery.rows,
        final: true,
      }),
    (e) => e.status === 503,
  );
  assert.equal((await f.backup.candidate(f.jobId).scan({ prefix: "account/" })).rows.length, 0);
  assert.equal((await f.backup.candidate(f.jobId).get("security")).value, null);
  assert.equal((await f.store.get("backup/" + f.jobId)).value.authRehearsed, undefined);
});

test("D1 backup requires maintenance and current administrator rights, including final CAS", async (t) => {
  const f = await setup(t);
  await assert.rejects(
    () =>
      f.backup.rpc("trace.backup", {
        id: f.jobId,
        action: "start",
        actorId: f.teacher.account.id,
        version: 1,
      }),
    (e) => e.status === 403,
  );
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: false });
  await assert.rejects(
    () => f.call("start"),
    (e) => e.status === 409,
  );
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  await f.call("start");
  await f.call("step");
  const before = (await f.store.get("backup/" + f.jobId)).revision;
  f.drive.beforeUpload = async () => {
    const row = await f.store.get("account/" + f.admin.id);
    await f.store.commit({
      id: crypto.randomUUID(),
      changes: [
        {
          key: row.key,
          revision: row.revision,
          value: { ...row.value, credentialVersion: row.value.credentialVersion + 1 },
        },
      ],
    });
  };
  await assert.rejects(
    () => f.call("step"),
    (e) => e.status === 409,
  );
  assert.equal((await f.store.get("backup/" + f.jobId)).revision, before);
});

test("D1 backup cancel preserves maintenance and incomplete snapshots cannot be rehearsed or exported", async (t) => {
  const f = await setup(t);
  await f.call("start");
  await f.call("step");
  await assert.rejects(
    () => f.call("rehearse"),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => f.backup.rpc("trace.export", { ...f.actor, id: f.jobId, action: "list", area: "root" }),
    (e) => e.status === 400,
  );
  assert.equal((await f.call("cancel")).status, "cancelled");
  assert.equal((await f.call("cancel")).status, "cancelled");
  await assert.rejects(
    () => f.call("step"),
    (e) => e.status === 409,
  );
  assert.equal((await f.store.get("directory")).value.maintenance, true);
  assert.equal((await f.store.get("directory")).value.backupId, undefined);
});

test("D1 encrypted export follows authenticated cursors and cannot select unrelated private files", async (t) => {
  const f = await setup(t, { pdfBytes: 200 });
  await f.complete();
  let cursor,
    files = [];
  do {
    const page = await f.backup.rpc("trace.export", {
      ...f.actor,
      id: f.jobId,
      action: "list",
      cursor,
    });
    assert.equal(page.storageId, f.options.storageId);
    files.push(...page.files);
    cursor = page.nextCursor || undefined;
  } while (cursor);
  assert.ok(files.some((file) => file.area === "originals"));
  for (const file of files) {
    const body = await f.backup.rpc("trace.export", {
      ...f.actor,
      id: f.jobId,
      action: "file",
      fileId: file.id,
      cursor: file.cursor,
    });
    assert.equal(await hash(Buffer.from(body.base64, "base64")), body.sha256);
    assert.equal(body.format, "TRACE-school-backup-v2");
  }
  await assert.rejects(
    () =>
      f.backup.rpc("trace.export", {
        ...f.actor,
        id: f.jobId,
        action: "file",
        fileId: "original_student_pdf",
      }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    () =>
      f.backup.rpc("trace.export", {
        ...f.actor,
        id: f.jobId,
        action: "list",
        cursor: files[0].cursor + "x",
      }),
    (e) => e.status === 400,
  );
});

test("D1 restore rejects wrong keys, corrupted ciphertext, foreign manifest and nonempty destinations", async (t) => {
  const f = await setup(t),
    done = await f.complete(),
    { store: target } = d1Fixture(t);
  await assert.rejects(
    () =>
      restoreFromManifest(
        target,
        f.drive,
        { ...f.options, backupSecret: randomKey() },
        done.manifest,
      ),
    (e) => e.status === 503,
  );
  await assert.rejects(
    () =>
      restoreFromManifest(
        target,
        f.drive,
        { ...f.options, storageId: "another-school-storage-0001" },
        done.manifest,
      ),
    (e) => e.status === 503,
  );
  await target.commit({
    id: crypto.randomUUID(),
    changes: [{ key: "directory", revision: 0, value: { protected: true } }],
  });
  await assert.rejects(
    () => restoreFromManifest(target, f.drive, f.options, done.manifest),
    (e) => e.status === 409,
  );
  const corrupt = f.drive.objects.get(done.manifest.id);
  corrupt.bytes[corrupt.bytes.length - 1] ^= 1;
  await assert.rejects(
    () => f.call("rehearse"),
    (e) => e.status === 503,
  );
});

test("D1 auth recovery pins directory revision and refuses mixing different backup snapshots", async (t) => {
  const f = await setup(t),
    auth = await f.authParts();
  await f.complete();
  await f.rehearse();
  await assert.rejects(
    () => f.backup.rpc("trace.recovery", { ...f.actor, cursor: 2, directoryRevision: 1 }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () =>
      f.backup.rpc("trace.restoreAuth", {
        ...f.actor,
        id: f.jobId,
        digest: randomKey(),
        directoryDigest: randomKey(),
        page: 0,
        rows: auth.recovery.rows,
        final: true,
      }),
    (e) => e.status === 409,
  );
  assert.equal((await f.backup.candidate(f.jobId).scan({ prefix: "account/" })).rows.length, 0);
});

test("teacher-only review data, historical sources, boards and aggregate comparisons survive encrypted D1 restore", async (t) => {
  const f = await setup(t),
    sid = f.student.student.id;
  const records = [
    {
      key: "review-data/" + sid,
      value: {
        format: "TRACE-review-data-v1",
        sourceLabel: "SYNTHETIC_ONLY",
        grades: [],
        attendance: [],
        activities: [],
      },
    },
    {
      key: "review-data-history/" + sid + "/1",
      value: {
        format: "TRACE-review-data-v1",
        sourceLabel: "SYNTHETIC_PREVIOUS",
        grades: [],
        attendance: [],
        activities: [],
      },
    },
    {
      key: "review-board/" + sid,
      value: {
        evaluations: [
          { id: "synthetic-review", status: "draft", summary: "SYNTHETIC_PRIVATE_DRAFT" },
        ],
        comments: [],
      },
    },
    { key: "review-benchmarks", value: [] },
    {
      key: "review-map/" + sid,
      value: {
        layers: [
          { id: "synthetic-map", status: "draft", nodes: [{ note: "SYNTHETIC_PRIVATE_DRAFT" }] },
        ],
        comments: [],
      },
    },
    { key: "review-map-history/" + sid + "/1", value: { layers: [], comments: [] } },
  ];
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: records.map((r) => ({ ...r, revision: 0 })),
  });
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [{ key: "review-map-other/" + sid, revision: 0, value: { excluded: true } }],
  });
  await f.complete();
  const restored = await f.rehearse();
  assert.equal((await restored.get("review-map-other/" + sid)).value, null);
  for (const r of records) assert.deepEqual((await restored.get(r.key)).value, r.value);
  for (const o of f.drive.objects.values())
    if (o.scope === "backups")
      assert.equal(Buffer.from(o.bytes).includes(Buffer.from("SYNTHETIC_PRIVATE_DRAFT")), false);
});

test("pilot feedback survives encrypted restore while similarly named unrelated records are excluded", async (t) => {
  const f = await setup(t),
    feedback = {
      items: [{ id: "synthetic-pilot-feedback", message: "SYNTHETIC_PILOT_OBSERVATION" }],
    };
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      { key: "pilot-feedback", revision: 0, value: feedback },
      { key: "pilot-feedback/unrelated", revision: 0, value: { excluded: true } },
      { key: "pilot-feedback-other", revision: 0, value: { excluded: true } },
    ],
  });
  await f.complete();
  const restored = await f.rehearse();
  assert.deepEqual((await restored.get("pilot-feedback")).value, feedback);
  assert.equal((await restored.get("pilot-feedback/unrelated")).value, null);
  assert.equal((await restored.get("pilot-feedback-other")).value, null);
  for (const object of f.drive.objects.values())
    if (object.scope === "backups")
      assert.equal(
        Buffer.from(object.bytes).includes(Buffer.from("SYNTHETIC_PILOT_OBSERVATION")),
        false,
      );
});

test("restored review source versions and map board revisions retain exact evidence and remain editable", async (t) => {
  const { ReviewService } = await import("../lib/trace/review-service.ts"),
    { RecordMapService } = await import("../lib/trace/record-map-service.ts"),
    { EvidenceService } = await import("../lib/trace/review-evidence.ts"),
    { emptyReviewData } = await import("../lib/trace/review-model.ts");
  const f = await setup(t),
    sid = f.student.student.id,
    review = new ReviewService(f.store, f.secret),
    maps = new RecordMapService(f.store, f.secret);
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: false });
  const data = {
    ...emptyReviewData(),
    sourceLabel: "SYNTHETIC",
    sourceVersion: "v1",
    activities: [
      {
        id: "evidence-a",
        kind: "subject",
        grade: 1,
        semester: 1,
        area: "",
        subject: "SYNTHETIC",
        subjectGroup: "SYNTHETIC",
        credits: 1,
        text: "Synthetic source version one",
        sourcePage: "1",
      },
    ],
  };
  await review.write(f.admin.id, crypto.randomUUID(), sid, "saveData", { revision: 0, data });
  await review.write(f.admin.id, crypto.randomUUID(), sid, "saveData", {
    revision: 1,
    data: {
      ...data,
      sourceVersion: "v2",
      activities: [{ ...data.activities[0], text: "Synthetic source version two" }],
    },
  });
  const mapId = crypto.randomUUID(),
    layer = { title: "SYNTHETIC", dataRevision: 2, status: "draft", nodes: [], edges: [] };
  await maps.write(f.teacher.account.id, mapId, sid, "saveLayer", { revision: 0, layer });
  await maps.write(f.teacher.account.id, crypto.randomUUID(), sid, "saveLayer", {
    revision: 1,
    layer: { ...layer, id: mapId, title: "SYNTHETIC EDIT" },
  });
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  const auth = await f.authParts(),
    done = await f.complete(),
    candidate = await f.rehearse();
  await f.backup.rpc("trace.restoreAuth", {
    ...f.actor,
    id: f.jobId,
    digest: await hash(JSON.stringify(auth.parts)),
    directoryDigest: auth.recovery.directoryDigest,
    page: 0,
    rows: auth.recovery.rows,
    final: true,
  });
  const admin = (await candidate.get("account/" + f.admin.id)).value,
    teacher = (await candidate.get("account/" + f.teacher.account.id)).value;
  assert.equal((await candidate.get("review-data/" + sid)).revision, 2);
  assert.equal((await candidate.get("review-map/" + sid)).revision, 2);
  const evidence = new EvidenceService(candidate);
  assert.equal(
    (await evidence.view(teacher, sid, 1, "evidence-a")).row.text,
    "Synthetic source version one",
  );
  assert.equal(
    (await evidence.view(teacher, sid, 2, "evidence-a")).row.text,
    "Synthetic source version two",
  );
  await new SchoolService(candidate, f.secret).write(admin.id, crypto.randomUUID(), "maintenance", {
    enabled: false,
  });
  await new RecordMapService(candidate, f.secret).write(
    teacher.id,
    crypto.randomUUID(),
    sid,
    "saveLayer",
    { revision: 2, layer: { ...layer, id: mapId, title: "Restored edit" } },
  );
  assert.equal((await candidate.get("review-map/" + sid)).revision, 3);
  assert.ok((await candidate.get("review-map-history/" + sid + "/2")).value);
  await new ReviewService(candidate, f.secret).write(
    admin.id,
    crypto.randomUUID(),
    sid,
    "saveData",
    { revision: 2, data: { ...data, sourceVersion: "v3" } },
  );
  assert.equal((await candidate.get("review-data/" + sid)).revision, 3);
  assert.equal(
    (await evidence.view(teacher, sid, 2, "evidence-a")).row.text,
    "Synthetic source version two",
  );
  const { store: target } = d1Fixture(t),
    offline = await restoreFromManifest(target, f.drive, f.options, done.manifest);
  assert.equal((await offline.store.get("review-data/" + sid)).revision, 2);
  assert.equal((await offline.store.get("review-map/" + sid)).revision, 2);
  await restoreFromManifest(target, f.drive, f.options, done.manifest);
  // Same contents with a wrong revision are not a valid idempotent restore.
  const current = await target.get("review-map/" + sid);
  await target.commit({ id: crypto.randomUUID(), changes: [current] });
  await assert.rejects(
    () => restoreFromManifest(target, f.drive, f.options, done.manifest),
    (error) => error.status === 409,
  );
});

// 3-A2: 키 미발급 학생과 이메일 없는 학생 계정이 섞여도 D1 백업·복구 연습·인증 복원·manifest 복원이 끝나고,
// 복원된 명부에서 accountId null과 재적 이력이 그대로 남는다.
test("D1 backup, rehearsal and restores keep unissued students null and accept email-less student accounts", async (t) => {
  const f = await setup(t);
  const history = [enrollment(2025, "10109", "retained")];
  const unissued = await seedIdStudent(f, {
    number: "10105",
    name: "가상 미발급",
    enrollments: history,
  });
  const issued = await seedIdStudent(f, { number: "10106", name: "가상 발급", key: "k7m?4tx@" });
  const original = (await f.store.get("directory")).value;
  const auth = await f.authParts();
  const done = await f.complete();
  const candidate = await f.rehearse();
  assert.deepEqual((await candidate.get("directory")).value, original);
  const result = await f.backup.rpc("trace.restoreAuth", {
    ...f.actor,
    id: f.jobId,
    digest: await hash(JSON.stringify(auth.parts)),
    directoryDigest: auth.recovery.directoryDigest,
    page: 0,
    rows: auth.recovery.rows,
    final: true,
  });
  assert.deepEqual(result, { restored: true, complete: true, productionChanged: false });
  assert.equal((await candidate.get("account/" + issued.account.id)).value.email, null);

  const { store: target } = d1Fixture(t);
  const restored = await restoreFromManifest(target, f.drive, f.options, done.manifest);
  assert.deepEqual(restored.warnings, []);
  const student = (await restored.store.get("directory")).value.students.find(
    (s) => s.id === unissued.student.id,
  );
  assert.equal(student.accountId, null);
  assert.deepEqual(student.enrollments, history);
});

// 3-A2: D1 복구 연습은 명부 연결·이력 위반이 있으면 실패하고(새 동작),
// 재해 복구용 manifest 복원은 막지 않고 같은 위반 코드를 warnings로 돌려준다.
test("D1 rehearsal refuses link and enrollment violations while manifest restore only warns", async (t) => {
  const { cases } = JSON.parse(
    readFileSync(new URL("./directory-invariant-cases.json", import.meta.url), "utf8"),
  );
  for (const name of [...LINK_VIOLATION_CASES, ALIAS_REUSE_CASE])
    await t.test(name, async (t2) => {
      const c = cases.find((x) => x.name === name);
      const f = await setup(t2);
      await injectDirectoryCase(f, c);
      const done = await f.complete();
      if (c.expected.length)
        await assert.rejects(
          () => f.rehearse(),
          (e) => e.status === 503,
        );
      else await f.rehearse();
      const { store: target } = d1Fixture(t2);
      const restored = await restoreFromManifest(target, f.drive, f.options, done.manifest);
      assert.deepEqual(restored.warnings, c.expected);
    });
});
